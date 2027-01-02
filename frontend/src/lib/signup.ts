/**
 * Peut-on créer un compte sur ce serveur ? Le propriétaire peut fermer les inscriptions (QCMEV_PUBLIC_REGISTRATION=false) : les pages
 * publiques proposent alors d'écrire, au lieu d'un formulaire qui refuserait à la fin.
 */
import { useEffect, useState } from 'react';
import { getSignup } from './api';
import { PRIVACY_CONTACT_EMAIL } from './site';

export const ASK_FOR_ACCOUNT = `mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent("Takatak MEV — compte d'essai")}`;

let asked: Promise<boolean> | null = null; // once per visit
/** Open until the server says otherwise; when it does not answer, the form itself will say what is wrong. */
export function useSignupOpen(): boolean {
  const [open, setOpen] = useState(true);
  useEffect(() => {
    let here = true;
    asked ??= getSignup().then((r) => r.data.open !== false, () => true);
    void asked.then((yes) => { if (here) setOpen(yes); });
    return () => { here = false; };
  }, []);
  return open;
}
