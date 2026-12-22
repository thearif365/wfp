import { DOCUMENT_MAX_MB } from '@wfp/shared';
import express, { type Request, type Response } from 'express';
import { readStored } from '../services/files';
import { badRequest } from './errors';

/** Uploads: the file is the raw request body, the details are in the address. */
export const rawFile = express.raw({ type: () => true, limit: `${DOCUMENT_MAX_MB}mb` });
export function bytesOf(req: Request): Buffer {
  if (!Buffer.isBuffer(req.body) || !req.body.length) throw badRequest('Pick a file.');
  return req.body;
}
/** Sends a stored file. The browser must not run anything in it, guess another type, or keep it in a shared cache. */
export async function sendStored(req: Request, res: Response, f: { sha256: string; mime: string; name: string }) {
  const bytes = await readStored(req.ctx!.tenantId!, f.sha256);
  res.setHeader('Content-Type', f.mime);
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name).replace(/['()]/g, escape)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
  res.send(bytes);
}
