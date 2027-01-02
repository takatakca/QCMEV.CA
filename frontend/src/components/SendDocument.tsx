/**
 * Remettre un document électronique au client : le PDF fait par le serveur part par courriel ou par message texte, avec les
 * applications de cet appareil (lib/share.ts). Une seule fois, comme le papier ; ensuite, une copie est une reproduction.
 */
import React, { useEffect, useState } from 'react';
import { electronicDocument, markSent } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { saleError } from '../lib/sales';
import { shareFile } from '../lib/share';

const NAME: Record<string, string> = { RECEIPT: 'facture', CREDIT_NOTE: 'note de crédit', ADDITION: 'addition', ESTIMATE: 'estimation', QUOTE: 'soumission' };
const shownAt = (iso: string) => new Date(iso).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' });
/** An e-mail address, or a phone number of 10 to 15 digits: what the API accepts. */
const RECIPIENT = '\\s*([^\\s@]+@[^\\s@]+\\.[^\\s@]+|(\\D{0,2}\\d){10,15})\\s*';

interface Props {
  tx: { id: string; documentKind: string; electronic: 'ready' | 'sent'; sentAt: string | null; sentTo: string | null; establishment: { name: string } | null };
  onSent: () => void;
}

export default function SendDocument({ tx, onSent }: Props) {
  const { t } = useI18n();
  const sent = tx.electronic === 'sent';
  const [file, setFile] = useState<File | null>(null); // read in advance: the share sheet must open right after the click
  const [open, setOpen] = useState(!sent);
  const [to, setTo] = useState('');
  const [copied, setCopied] = useState(false);
  /** Out of the site, but the server does not know it yet: in the downloads, or already in the mail or messages app. */
  const [out, setOut] = useState<'saved' | 'shared' | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let current = true;
    electronicDocument(tx.id).then((f) => { if (current) setFile(f); }).catch(() => { if (current) setError("Le PDF n'a pas pu être préparé. Rechargez la page."); });
    return () => { current = false; };
  }, [tx.id]);

  const name = NAME[tx.documentKind];
  const message = `Votre ${name}${tx.establishment ? ` de ${tx.establishment.name}` : ''}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      let how: Awaited<ReturnType<typeof shareFile>> | null = out;
      if (!how) {
        navigator.clipboard?.writeText(to.trim()).then(() => setCopied(true)).catch(() => undefined); // to paste in the app that opens
        how = await shareFile(file, message);
        if (how === 'cancelled') return;
        setOut(how);
        if (how === 'saved') return; // the person says when it has left
      }
      await markSent(tx.id, to.trim(), sent);
      setOut(null);
      setOpen(false);
      onSent();
    } catch (err: any) {
      setError(err.response?.status < 500 ? saleError(err) : t('login.unavailable'));
      if (err.response?.status === 409) onSent(); // sent from another screen
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card !p-4" data-testid="sending">
      {sent && (
        <p className="text-sm text-gray-600">
          Document envoyé à {tx.sentTo} le {shownAt(tx.sentAt as string)}.{' '}
          {!open && <button type="button" className="text-brand-700 underline" onClick={() => setOpen(true)}>Pas reçu ? Envoyer de nouveau</button>}
        </p>
      )}
      {open && (
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label htmlFor="send-to" className="block text-sm font-medium text-gray-700 mb-1">Courriel ou cellulaire du client</label>
            <div className="flex flex-wrap gap-2">
              <input
                id="send-to" value={to} onChange={(e) => { setTo(e.target.value); setOut(null); setCopied(false); }} required maxLength={200}
                pattern={RECIPIENT} title="Un courriel, ou un numéro de téléphone à 10 chiffres" inputMode="email" autoComplete="off" autoCapitalize="none" autoFocus
                className="flex-1 min-w-0 basis-56 border border-gray-300 rounded-lg px-3 py-2"
              />
              <button type="submit" disabled={busy || !file} className="btn-primary disabled:opacity-50">
                {out === 'saved' ? "C'est envoyé" : out === 'shared' ? "Noter l'envoi" : `Envoyer ${/^[ae]/.test(name) ? "l'" : 'la '}${name}`}
              </button>
            </div>
          </div>
          {out === 'saved' && (
            <p role="status" className="bg-blue-50 border border-blue-200 rounded-lg p-3 text-sm text-blue-900">
              Le PDF est dans vos téléchargements. Joignez-le à {to.includes('@') ? <a href={`mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(message)}`} className="underline">un courriel</a> : 'un message texte'}, puis confirmez ici.
            </p>
          )}
          {copied && <p className="text-sm text-gray-600">L&apos;adresse est copiée : collez-la dans votre message.</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <p className="text-xs text-gray-500">Le PDF part de votre appareil. Ici, seul le début du courriel ou la fin du numéro est gardé, pour le rapport de Revenu Québec.</p>
        </form>
      )}
    </div>
  );
}
