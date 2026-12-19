/** Makes a picture from a phone or scanner small enough to send over a slow line. The result is a JPG without the place and camera data. */
export async function shrinkPicture(file: Blob, opts: { max: number; square?: boolean; quality?: number }): Promise<Blob> {
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
  catch { throw new Error('This picture cannot be opened here. Save it as JPG or PNG and pick it again.'); }
  const side = Math.min(picture.width, picture.height);
  const [w, h] = opts.square ? [side, side] : [picture.width, picture.height];
  const scale = Math.min(1, opts.max / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#ffffff'; // a see-through PNG gets white, not black
  g.fillRect(0, 0, canvas.width, canvas.height);
  // A square photo keeps the middle, a little towards the top, where the face is.
  g.drawImage(picture, (picture.width - w) / 2, (picture.height - h) * 0.35, w, h, 0, 0, canvas.width, canvas.height);
  picture.close();
  const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', opts.quality ?? 0.85));
  if (!out) throw new Error('This picture cannot be used. Pick another one.');
  return out;
}

const BIG = 700 * 1024;
/** A document as it will be sent: a big photo is made smaller but stays easy to read; a PDF stays as it is. */
export async function prepareDocument(file: File): Promise<{ blob: Blob; name: string }> {
  const known = ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
  if (file.type === 'application/pdf' || (known && file.size <= BIG)) return { blob: file, name: file.name };
  if (!file.type.startsWith('image/')) throw new Error('Pick a PDF file or a picture.');
  return { blob: await shrinkPicture(file, { max: 2200 }), name: `${file.name.replace(/\.[^.]*$/, '')}.jpg` };
}

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Shows a file in a new tab. The tab is opened at once, during the click, or the browser would block it. */
export async function openInTab(load: () => Promise<Blob>) {
  const tab = window.open('', '_blank');
  try {
    const url = URL.createObjectURL(await load());
    if (tab) tab.location.href = url; else window.location.assign(url);
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (e) { tab?.close(); throw e; }
}
