import { CallHandler, ExecutionContext, Injectable, NestInterceptor, StreamableFile } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { map, Observable } from 'rxjs';
import { Paginated } from './pagination.js';

/** Handlers marked with this send their own body (file streams, 404s for files). */
export const RAW_RESPONSE = 'rawResponse';

/** Success envelope: { data } or { data, meta } for paginated lists. */
@Injectable()
export class ResponseInterceptor implements NestInterceptor {
  constructor(private readonly reflector?: Reflector) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    // Socket acks have their own shape ({ ok, data | error }).
    if (ctx.getType() !== 'http') return next.handle();
    if (this.reflector?.get<boolean>(RAW_RESPONSE, ctx.getHandler())) return next.handle();
    return next.handle().pipe(
      map((result: unknown) => {
        // File downloads are sent as-is.
        if (result instanceof StreamableFile) return result;
        if (result instanceof Paginated) {
          return {
            data: result.items,
            meta: {
              page: result.page,
              pageSize: result.pageSize,
              total: result.total,
              totalPages: Math.ceil(result.total / result.pageSize),
            },
          };
        }
        return { data: result ?? null };
      }),
    );
  }
}
