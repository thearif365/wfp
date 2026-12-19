import { Prisma } from '@prisma/client';
import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors';
import { logger } from '../utils/logger';

export const notFoundHandler: RequestHandler = (_req, res) =>
  res.status(404).json({ error: { code: 'not_found', message: 'Route not found' } });

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof AppError)
    return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.details } });
  if (err instanceof ZodError)
    return res.status(400).json({ error: { code: 'invalid', message: 'Please check the highlighted fields.', details: err.flatten().fieldErrors } });
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
    return res.status(409).json({ error: { code: 'conflict', message: 'A record with these values already exists.' } });
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003')
    return res.status(409).json({ error: { code: 'in_use', message: 'This record is used elsewhere and cannot be deleted.' } });
  // A record that does not exist, or an ID that is not even well formed (someone typing addresses by hand).
  if (err instanceof Prisma.PrismaClientKnownRequestError && (err.code === 'P2025' || err.code === 'P2023'))
    return res.status(404).json({ error: { code: 'not_found', message: 'Not found.' } });
  if (err?.type === 'entity.parse.failed')
    return res.status(400).json({ error: { code: 'bad_json', message: 'Request body is not valid JSON' } });
  if (err?.type === 'entity.too.large')
    return res.status(413).json({ error: { code: 'too_large', message: 'The file is too big.' } });
  logger.error({ err, reqId: (req as { id?: unknown }).id }, 'unhandled error');
  res.status(500).json({ error: { code: 'internal', message: 'Unexpected error' } });
};
