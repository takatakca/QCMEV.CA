/** Les documents liés : une vente et ses notes de crédit, une note de crédit et sa vente, une copie et son original, une transaction refaite. */
import React from 'react';
import Link from 'next/link';
import type { LinkedSale } from '../lib/api';
import { invoiceMoment, KIND_LABEL, money, STATE_LABEL } from '../lib/sales';

const THE: Record<string, string> = { RECEIPT: 'la facture', CREDIT_NOTE: 'la note de crédit', ADDITION: "l'addition", ESTIMATE: "l'estimation", QUOTE: 'la soumission' };
const link = (s: LinkedSale) => <Link href={`/transactions/${s.id}`} className="text-brand-700 underline">{s.noTrans} du {invoiceMoment(s.datTrans)}</Link>;

/** What this document does to the one it refers to. A closing receipt says it in CloseBill. */
function relation(tx: Props['tx']): string | null {
  if (!tx.related) return null;
  if (tx.printMode === 'RPR' || tx.printMode === 'DUP') return 'Copie de';
  if (tx.documentKind === 'CREDIT_NOTE') return 'Rembourse';
  return tx.related.transactionType === 'RFER' ? 'Corrige' : null;
}

interface Props { tx: { documentKind: string; printMode: string; related: (LinkedSale & { transactionType: string }) | null; creditNotes: Array<LinkedSale & { totalCents: number }>; correctedBy: LinkedSale | null; redoOf: LinkedSale | null } }

export default function LinkedSales({ tx }: Props) {
  const does = relation(tx);
  if (!does && !tx.creditNotes.length && !tx.correctedBy && !tx.redoOf) return null;
  return (
    <div className="text-sm text-gray-600 space-y-1" data-testid="linked">
      {does && tx.related && <p>{does} {THE[tx.related.documentKind]} {link(tx.related)}.</p>}
      {tx.creditNotes.map((n) => (
        <p key={n.id}>{KIND_LABEL.CREDIT_NOTE} {link(n)} : {money(n.totalCents)}{n.mevStatus === 'REJECTED' && `, ${STATE_LABEL.REJECTED.label.toLowerCase()} par le MEV-WEB : rien n'est remboursé`}</p>
      ))}
      {tx.correctedBy && <p>Corrigée par la facture {link(tx.correctedBy)}.</p>}
      {tx.redoOf && <p>Refait la transaction {link(tx.redoOf)}, refusée par le MEV-WEB.</p>}
    </div>
  );
}
