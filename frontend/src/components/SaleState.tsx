/** État d'une transaction au MEV-WEB, en un mot ; l'explication au survol et pour les lecteurs d'écran. */
import React from 'react';
import { STATE_LABEL } from '../lib/sales';

const TONE: Record<string, string> = { ACCEPTED: 'badge-green', PENDING: 'badge-yellow', OFFLINE_PENDING: 'badge-yellow', RETRY_BATCH: 'badge-yellow', REJECTED: 'badge-red' };

export default function SaleState({ state }: { state: string }) {
  const s = STATE_LABEL[state];
  return <span className={TONE[state] ?? 'badge-blue'} title={s?.help}>{s?.label ?? state}</span>;
}
