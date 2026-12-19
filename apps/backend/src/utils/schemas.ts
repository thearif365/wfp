import { isIsoDate } from '@wfp/shared';
import { z } from 'zod';

/** Small zod pieces the routers share (plain-English messages). */
export const date = z.string().refine(isIsoDate, 'Pick a valid date.');
export const num = (msg: string) => z.union([z.number(), z.string()]).transform((v) => Number(String(v).replace(/,/g, ''))).refine(Number.isFinite, msg);
export const int = (msg: string) => num(msg).refine(Number.isInteger, msg);
export const uuid = (msg: string) => z.string({ required_error: msg }).uuid(msg);
export const optUuid = z.string().uuid().optional().nullable().or(z.literal('').transform(() => null));
export const text = (max = 250) => z.string().trim().max(max).optional().nullable();
