/**
 * Un document de 42 colonnes, tel que le backend l'a rendu : facture, note de crédit, rapport de l'utilisateur. Le code QR
 * prend la place de sa ligne. À l'écran il s'ajuste à la largeur ; sur papier il remplit le rouleau de 80 ou de 58 mm, ou se
 * centre sur une feuille (classes `receipt` dans globals.css). Seul `printSheet` l'imprime : la commande d'impression du
 * navigateur n'imprime qu'un avis, pour qu'aucune copie ne sorte sans être déclarée.
 */
import React, { forwardRef } from 'react';

const LINK = 'Consulter la transaction en ligne';

interface Props { lines: string[]; qr?: { svg: string; content: string } }

const ReceiptSheet = forwardRef<HTMLDivElement, Props>(function ReceiptSheet({ lines, qr }, ref) {
  const at = qr ? lines.findIndex((l) => l.includes('[CODE QR]')) : -1;
  const before = at < 0 ? lines : lines.slice(0, at);
  const link = at >= 0 && lines[at + 1]?.trim() === LINK; // an electronic document: the link right under the QR
  const after = at < 0 ? [] : lines.slice(at + (link ? 2 : 1));
  return (
    <div ref={ref} className="receipt-sheet" data-testid="receipt">
      <div className="receipt font-mono">
        <pre>{before.join('\n')}</pre>
        {qr && at >= 0 && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`data:image/svg+xml;utf8,${encodeURIComponent(qr.svg)}`} alt="Code QR de la transaction" className="receipt-qr" />
        )}
        {qr && link && <p className="text-center"><a href={qr.content} className="underline">{LINK}</a></p>}
        {after.length > 0 && <pre>{after.join('\n')}</pre>}
      </div>
      <p className="receipt-notice">Pour imprimer ce document, utilisez le bouton « Imprimer » de Takatak MEV.</p>
    </div>
  );
});

export default ReceiptSheet;
