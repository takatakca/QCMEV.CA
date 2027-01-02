/** Fichiers qui sortent du site : vers les téléchargements, ou vers le courriel et les messages de cet appareil. */

export function saveFile(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Opens the share sheet of the device with this file attached: the person picks the mail or the messages app. Without one
 * (Firefox, an address in http://), the file goes to the downloads. To call from a click, without waiting before it.
 */
export async function shareFile(file: File, text: string): Promise<'shared' | 'saved' | 'cancelled'> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: text, text });
      return 'shared';
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return 'cancelled';
    }
  }
  saveFile(file, file.name);
  return 'saved';
}
