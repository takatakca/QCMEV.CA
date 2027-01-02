/** Le haut d'une facture, rendu par le serveur comme il s'imprime. */
import React from 'react';

export default function InvoiceHeader({ lines }: { lines: string[] }) {
  return (
    <div className="border border-dashed border-gray-300 rounded-lg bg-white px-3 py-2 font-mono text-xs text-center text-gray-900 break-words" data-testid="invoice-header">
      {lines.map((line, i) => <div key={i}>{line}</div>)}
    </div>
  );
}
