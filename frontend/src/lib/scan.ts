/**
 * Lire le code QR d'une facture, par la caméra ou sur une photo. Tout se fait dans cet appareil : seul le texte du code part au
 * serveur, qui dit de quelle transaction il vient (backend/src/transactions/sales.ts). Un lecteur de codes : lib/code-reader.ts.
 */
import jsQR from 'jsqr';

interface Detector { detect(picture: HTMLCanvasElement): Promise<Array<{ rawValue: string }>> }
interface DetectorClass { new (options: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> }
export type QrReader = (picture: HTMLCanvasElement) => Promise<string | null>;

const ours: QrReader = async (picture) => {
  const { data, width, height } = picture.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, picture.width, picture.height);
  return jsQR(data, width, height, { inversionAttempts: 'dontInvert' })?.data || null;
};

/** The reader of the device itself when it has one (Android), better in poor light. Without it, or once it has failed: ours. */
export async function qrReader(): Promise<QrReader> {
  const Native = (window as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const formats = await Native?.getSupportedFormats().catch(() => []);
  if (!Native || !formats?.includes('qr_code')) return ours;
  const device = new Native({ formats: ['qr_code'] });
  let works = true;
  return async (picture) => {
    if (works) {
      try { return (await device.detect(picture))[0]?.rawValue || null; } catch { works = false; }
    }
    return ours(picture);
  };
}

/** What the frame on the screen shows: the square in the middle of the picture of the camera. */
export function drawSquare(video: HTMLVideoElement, onto: HTMLCanvasElement): void {
  const side = Math.min(video.videoWidth, video.videoHeight);
  const size = Math.min(side, 1000); // the code of an invoice has some 97 squares a side
  if (onto.width !== size) { onto.width = size; onto.height = size; }
  onto.getContext('2d', { willReadFrequently: true })!.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size);
}

/** A photo of a whole invoice, or of its code alone: looked at in several sizes. */
export async function readPhoto(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const photo = new Image();
    photo.src = url;
    await photo.decode();
    const read = await qrReader();
    const canvas = document.createElement('canvas');
    for (const longest of [1600, 900, 2600]) {
      const scale = Math.min(1, longest / Math.max(photo.naturalWidth, photo.naturalHeight));
      canvas.width = Math.round(photo.naturalWidth * scale);
      canvas.height = Math.round(photo.naturalHeight * scale);
      canvas.getContext('2d', { willReadFrequently: true })!.drawImage(photo, 0, 0, canvas.width, canvas.height);
      const text = await read(canvas);
      if (text) return text;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
