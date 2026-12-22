import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Response } from 'express';
import { ThrottlerException } from '@nestjs/throttler';
import { Prisma } from '../../generated/prisma/client.js';

const DEFAULT_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
};

/** Error envelope: { error: { code, message, details? } }. Internal errors never leak stack traces. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, code, message, details } = this.normalize(exception);
    res.status(status).json({ error: { code, message, ...(details !== undefined ? { details } : {}) } });
  }

  private normalize(exception: unknown) {
    if (exception instanceof ThrottlerException) {
      return { status: 429, code: 'RATE_LIMITED', message: 'Too many requests, slow down', details: undefined };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse() as string | Record<string, unknown>;
      if (typeof body === 'string') {
        return { status, code: DEFAULT_CODES[status] ?? 'ERROR', message: body, details: undefined };
      }
      const rawMessage = body.message;
      const isValidation = Array.isArray(rawMessage);
      return {
        status,
        code: (body.code as string) ?? (isValidation ? 'VALIDATION_FAILED' : DEFAULT_CODES[status] ?? 'ERROR'),
        message: isValidation ? 'Validation failed' : typeof rawMessage === 'string' ? rawMessage : exception.message,
        details: isValidation ? rawMessage : body.details,
      };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return { status: 409, code: 'CONFLICT', message: 'A record with these details already exists', details: undefined };
      }
      if (exception.code === 'P2025') {
        return { status: 404, code: 'NOT_FOUND', message: 'Record not found', details: undefined };
      }
    }
    this.logger.error(exception instanceof Error ? exception.stack : String(exception));
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong',
      details: undefined,
    };
  }
}
