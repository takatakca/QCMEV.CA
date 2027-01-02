/** État d'une transaction, ou d'un rapport (`report`), au MEV-WEB, en un mot ; l'explication au survol et pour les lecteurs d'écran. */
import React from 'react';
import { REPORT_STATE, STATE_LABEL, stateName } from '../lib/sales';

const TONE: Record<string, string> = { ACCEPTED: 'badge-green', PENDING: 'badge-yellow', OFFLINE_PENDING: 'badge-yellow', RETRY_BATCH: 'badge-yellow', REJECTED: 'badge-red' };

export default function SaleState({ state, settledAt, report = false }: { state: string; settledAt?: string | null; report?: boolean }) {
  const help = settledAt ? 'Refaite, ou rien à transmettre : elle ne compte plus dans les ventes.' : STATE_LABEL[state]?.help;
  return <span className={(!settledAt && TONE[state]) || 'badge-blue'} title={report ? undefined : help}>{report ? REPORT_STATE[state] ?? state : stateName({ mevStatus: state, settledAt })}</span>;
}
