/** Une fermeture de caisse : l'écart, ce qu'il faut déposer, le sommaire à imprimer, et le compte à corriger si c'est la dernière. */
import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import DrawerForm, { LOCALE } from '../../components/DrawerForm';
import Layout from '../../components/Layout';
import ReceiptSheet from '../../components/ReceiptSheet';
import { Closing, DrawerCount, getClosing, recountRegister } from '../../lib/api';
import { MessageKey, useI18n } from '../../lib/i18n';
import { printSheet } from '../../lib/print';
import { money } from '../../lib/sales';
import { errorKey, useUser } from '../../lib/session';

export default function ClosingPage() {
  const router = useRouter();
  const { t, lang } = useI18n();
  const me = useUser();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const [closing, setClosing] = useState<Closing | null>(null);
  const [error, setError] = useState<MessageKey | null>(null);
  const [again, setAgain] = useState(false);
  const [busy, setBusy] = useState(false);
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { if (id) getClosing(id).then((r) => setClosing(r.data)).catch((err) => setError(errorKey(err))); }, [id]);

  const recount = async (count: DrawerCount) => {
    if (!closing) return;
    setBusy(true);
    setError(null);
    try {
      setClosing((await recountRegister(closing.id, count)).data);
      setAgain(false);
    } catch (err) {
      setError(errorKey(err));
      await getClosing(closing.id).then((r) => setClosing(r.data)).catch(() => undefined);
    } finally {
      setBusy(false);
    }
  };

  const shown = (cents: number) => money(Math.abs(cents), LOCALE[lang]);
  const off = closing?.differenceCents ?? 0;
  return (
    <Layout>
      <div className="max-w-2xl mx-auto space-y-4">
        <Link href="/closings" className="text-sm text-brand-700 hover:underline">← {t('closings.back')}</Link>
        {error && <div role="alert" className="bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{t(error)}</div>}
        {!closing ? !error && <p className="text-center py-12 text-gray-500">{t('closings.loading')}</p> : (
          <>
            <h2 className="text-2xl font-bold text-gray-900">{t('closings.number', { register: closing.device.name, n: String(closing.number) })}</h2>
            <div className={`rounded-xl border p-4 ${off ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-green-200 bg-green-50 text-green-900'}`} data-testid="closing-result">
              <p className="font-semibold">{off ? t(off > 0 ? 'closings.over' : 'closings.short', { amount: shown(off) }) : t('closings.exact')}</p>
              <p className="mt-1 text-sm">{t('closings.toDeposit', { deposit: shown(closing.depositCents), left: shown(closing.leftCents) })}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => { if (sheet.current) void printSheet(sheet.current); }} className="btn-primary">{t('closings.print')}</button>
              {closing.canRecount && !again && !me?.operatorClosed && <button type="button" onClick={() => setAgain(true)} className="btn-secondary">{t('closings.recount')}</button>}
            </div>
            {again && closing.canRecount && (
              <div className="card !p-4 sm:!p-6 space-y-4">
                <p className="text-sm text-gray-500">{t('closings.recountNote')}</p>
                <DrawerForm start={closing} cashCents={closing.expectedCents - closing.floatCents + closing.paidOutCents} busy={busy} submit="closings.save" onSubmit={recount}>
                  <button type="button" onClick={() => setAgain(false)} className="btn-secondary">{t('closings.cancel')}</button>
                </DrawerForm>
              </div>
            )}
            <div className="card !p-4 sm:!p-6 overflow-x-auto"><ReceiptSheet ref={sheet} lines={closing.text80mm} /></div>
          </>
        )}
      </div>
    </Layout>
  );
}
