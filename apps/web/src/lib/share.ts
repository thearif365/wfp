/** Saving and sending files made in the browser (PDF and Excel from reports). */

/** Downloads a file. */
export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Sends a file by email. Where the device can share files (phones, Windows Edge and Chrome), its share window opens
 * with the file attached (Mail, Outlook, WhatsApp …): "shared", or "cancelled" when closed. Otherwise the file is
 * saved and a new email opens with the subject filled in, for the user to attach it: "mail".
 */
export async function sendFile(blob: Blob, fileName: string, subject: string): Promise<'shared' | 'cancelled' | 'mail'> {
  const file = new File([blob], fileName, { type: blob.type });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (typeof nav.share === 'function' && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: subject, text: subject });
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
    }
  }
  saveBlob(blob, fileName);
  const a = document.createElement('a');
  a.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`Please find attached: ${fileName}`)}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  return 'mail';
}
