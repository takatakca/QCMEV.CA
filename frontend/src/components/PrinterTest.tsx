/** Page d'essai de l'imprimante de factures : aucune vente, rien au MEV-WEB. Elle montre si les 42 colonnes sortent entières. */
import React, { useEffect, useRef, useState } from 'react';
import { printSheet } from '../lib/print';
import ReceiptSheet from './ReceiptSheet';

const WIDTH = 42;
const center = (s: string) => ' '.repeat(Math.floor((WIDTH - s.length) / 2)) + s;
const LINES = [
  center("PAGE D'ESSAI"),
  center("Ceci n'est pas une facture"),
  '='.repeat(WIDTH),
  '123456789012345678901234567890123456789012',
  'La ligne du dessus finit par 2, à droite.',
  'Accents : é è ê ë à â ç î ô œ ù É À Ç',
  'Montant :                       1 234,56 $',
  '='.repeat(WIDTH),
];

export default function PrinterTest() {
  const sheet = useRef<HTMLDivElement>(null);
  const [printing, setPrinting] = useState(0); // the sheet is on the page only while it prints: the page itself prints normally

  useEffect(() => {
    if (!printing || !sheet.current) return;
    const done = () => setPrinting(0);
    window.addEventListener('afterprint', done);
    void printSheet(sheet.current);
    return () => window.removeEventListener('afterprint', done);
  }, [printing]);

  return (
    <div className="card">
      <h3 className="font-semibold text-gray-900 mb-2">Imprimante de factures</h3>
      <p className="text-sm text-gray-600 mb-3">
        Une facture remplit un rouleau de 80 ou de 58 mm, ou se centre sur une feuille. Dans la fenêtre d&apos;impression, choisissez votre
        imprimante et son papier, puis décochez « En-têtes et pieds de page ». Le navigateur garde ces choix.
      </p>
      <button type="button" onClick={() => setPrinting((n) => n + 1)} className="btn-secondary text-sm">Imprimer une page d&apos;essai</button>
      {printing > 0 && <div className="hidden print:block"><ReceiptSheet ref={sheet} lines={LINES} /></div>}
    </div>
  );
}
