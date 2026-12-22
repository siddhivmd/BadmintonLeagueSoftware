import { BadRequestException, Controller, Get, Global, Injectable, Logger, Module, Param, Req, Res, SetMetadata } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { LocalDisk, S3Disk, serveFile, StorageDisk, StorageModule as DiskModule } from '@nestjs/storage';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Public } from '../common/auth/decorators.js';
import { RAW_RESPONSE } from '../common/http/response.interceptor.js';
import { env } from '../config/env.js';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const UPLOADS_PREFIX = '/uploads/';
const FOLDERS = ['players', 'owners'] as const;
type Folder = (typeof FOLDERS)[number];
/** Only keys this service creates: a folder and a random UUID file name. */
const KEY = /^(players|owners)\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/;
const MIME = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

/** Detect the real image type from its first bytes; the client's mimetype is not trusted. */
export function sniffImage(buf: Buffer): keyof typeof MIME | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** The storage key behind an uploads URL, or null for anything this service did not create. */
export function keyFromUrl(url: string | null | undefined): string | null {
  if (!url?.startsWith(UPLOADS_PREFIX)) return null;
  const key = url.slice(UPLOADS_PREFIX.length);
  return KEY.test(key) ? key : null;
}

/** Local disk in development; any S3-compatible bucket (kept private) when STORAGE_DRIVER=s3. */
export function createDisk(): StorageDisk {
  const { storage, uploadDir } = env();
  if (storage.driver === 'local') return new LocalDisk({ root: uploadDir });
  return new S3Disk({
    bucket: storage.bucket,
    region: storage.region,
    endpoint: storage.endpoint,
    forcePathStyle: storage.forcePathStyle,
    prefix: storage.prefix,
    serverSideEncryption: 'AES256',
    // Omitted: the disk reads AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY from the environment.
  });
}

/**
 * Image storage. File names are random UUIDs, never user input. URLs stay `/uploads/<key>`
 * whatever the driver: the API streams the file, so the bucket never needs public access.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger('Storage');

  constructor(private readonly disk: StorageDisk) {}

  async saveImage(file: Express.Multer.File | undefined, folder: Folder): Promise<string> {
    if (!file?.buffer?.length) throw new BadRequestException({ code: 'FILE_REQUIRED', message: 'Choose an image to upload' });
    if (file.size > MAX_IMAGE_BYTES) throw new BadRequestException({ code: 'FILE_TOO_LARGE', message: 'Images must be 2 MB or smaller' });
    const ext = sniffImage(file.buffer);
    if (!ext) throw new BadRequestException({ code: 'FILE_TYPE', message: 'Only JPG, PNG or WebP images are allowed' });
    const key = `${folder}/${randomUUID()}.${ext}`;
    await this.disk.put(key, file.buffer, { contentType: MIME[ext], cacheControl: 'public, max-age=31536000, immutable' });
    return `${UPLOADS_PREFIX}${key}`;
  }

  /** Best effort: a missing file is not an error. Only touches files this service created. */
  async remove(url: string | null | undefined): Promise<void> {
    const key = keyFromUrl(url);
    if (!key) return;
    await this.disk.delete(key).catch((e: Error) => this.logger.warn(`Could not delete ${url}: ${e.message}`));
  }

  /** Streams an uploaded image (with range and conditional-request support). */
  serve(key: string, req: Request, res: Response) {
    return serveFile(this.disk, key, { req, res, disposition: 'inline', cacheControl: 'public, max-age=31536000, immutable' });
  }
}

/** Public, like before: player and owner photos are shown on the big screen. Outside /api/v1. */
@ApiExcludeController()
@Controller('uploads')
export class UploadsController {
  constructor(private readonly storage: StorageService) {}

  @Get(':folder/:name')
  @Public()
  @SetMetadata(RAW_RESPONSE, true)
  async get(@Param('folder') folder: string, @Param('name') name: string, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const key = `${folder}/${name}`;
    if (!(FOLDERS as readonly string[]).includes(folder) || !KEY.test(key)) {
      res.status(404);
      return { error: { code: 'NOT_FOUND', message: 'File not found' } };
    }
    return this.storage.serve(key, req, res);
  }
}

@Global()
@Module({
  imports: [DiskModule.forRootAsync({ useFactory: () => ({ default: 'uploads', disks: { uploads: createDisk() } }) })],
  controllers: [UploadsController],
  providers: [StorageService],
  exports: [StorageService],
})
export class StorageModule {}
