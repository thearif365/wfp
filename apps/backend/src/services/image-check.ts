/**
 * Pictures sent as data URLs (brand logo, print-template logos): only real PNG, JPEG or WebP pictures, checked by
 * their content (the first bytes of the file), not by the name they claim, and under a size limit.
 */
export type ImageProblem = 'type' | 'size' | null;

const DATA_URL = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/;

function looksLike(type: string, b: Buffer) {
  if (type === 'png') return b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (type === 'jpeg') return b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  return b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP';
}

/** What kind of picture the bytes are; null = none we know. */
export const pictureType = (b: Buffer) => (['png', 'jpeg', 'webp'] as const).find((t) => looksLike(t, b)) ?? null;

export function imageProblem(dataUrl: string, maxBytes: number): ImageProblem {
  const m = DATA_URL.exec(dataUrl);
  if (!m) return 'type';
  if (Math.floor((m[2].length * 3) / 4) > maxBytes) return 'size';
  // Any real PNG, JPEG or WebP is fine, whatever it is called (a PNG saved as ".jpg" still shows the same).
  const bytes = Buffer.from(m[2], 'base64');
  return pictureType(bytes) ? null : 'type';
}
