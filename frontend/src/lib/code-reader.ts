/** Un lecteur de codes (USB, Bluetooth) branché à la caisse : il tape ce qu'il a lu comme un clavier. */
import { useEffect, useRef } from 'react';

const BETWEEN_KEYS_MS = 80; // nobody types forty characters that fast
const A_CODE = 40;
/** A code reader (USB, Bluetooth) types what it read like a keyboard, all at once, then presses Enter, or not. */
export function useCodeReader(onRead: (text: string) => void): void {
  const latest = useRef(onRead);
  useEffect(() => { latest.current = onRead; });
  useEffect(() => {
    let typed = '';
    let last = 0;
    let end = 0;
    const done = () => {
      window.clearTimeout(end);
      const text = typed;
      typed = '';
      if (text.length < A_CODE) return false;
      latest.current(text);
      return true;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.timeStamp - last > BETWEEN_KEYS_MS) typed = '';
      last = e.timeStamp;
      if (e.key === 'Enter') {
        if (done()) { e.preventDefault(); e.stopPropagation(); } // not for the field or the button that has the focus
      } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) {
        typed += e.key;
        window.clearTimeout(end);
        end = window.setTimeout(done, 2 * BETWEEN_KEYS_MS);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); window.clearTimeout(end); };
  }, []);
}

/** Read on another page, to open on « Numériser une facture ». */
let handed: string | null = null;
export const handOver = (text: string) => { handed = text; };
export function takeHanded(): string | null {
  const text = handed;
  handed = null;
  return text;
}
