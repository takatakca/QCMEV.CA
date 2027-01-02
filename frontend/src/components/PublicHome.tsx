/**
 * L'accueil de qui n'est pas connecté (pages/index.tsx) : ce qu'est la caisse, où en est sa certification, et la caisse elle-même à
 * essayer, avec le vrai choix d'articles (MenuPicker) et la facture qu'elle imprimerait. Les mots : lib/home-content.ts.
 * Les images sont de vrais écrans, refaits par tools/demo-video/home-screens.mjs.
 */
import React, { useState } from 'react';
import localFont from 'next/font/local';
import Link from 'next/link';
import MenuPicker from './MenuPicker';
import SignUpLink from './SignUpLink';
import styles from './PublicHome.module.css';
import { CERTIFIED_LIST, HOME, HomePicture } from '../lib/home-content';
import { useI18n } from '../lib/i18n';
import type { SaleLine } from '../lib/price-changes';
import { withItem } from '../lib/menu';
import { money } from '../lib/sales';
import { SAMPLE_MENU, SAMPLE_QR, SAMPLE_START, sampleReceipt } from '../lib/sample-sale';
import { PRIVACY_CONTACT_EMAIL } from '../lib/site';

const montserrat = localFont({ src: '../fonts/montserrat-latin-wght-normal.woff2', weight: '100 900', display: 'swap' });
/** Taille des images, en pixels affichés : la page garde leur place avant qu'elles arrivent. */
const PICTURES: Record<HomePicture, [number, number]> = { menu: [528, 558], comptant: [494, 90], table: [390, 576], remboursement: [526, 232], fermeture: [614, 308] };
const LOCALE = { fr: 'fr-CA', en: 'en-CA', es: 'es' } as const;
const wide = 'mx-auto w-full max-w-6xl px-5 sm:px-8';
const heading = `${styles.title} text-[clamp(1.75rem,3.4vw,2.5rem)]`;
const primary = 'inline-block rounded-lg bg-takatak-electric px-5 py-3 font-bold text-takatak-navy hover:bg-takatak-cyan focus:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-takatak-navy';

function Register() {
  const { lang } = useI18n();
  const t = HOME[lang].demo;
  const [lines, setLines] = useState<SaleLine[]>(SAMPLE_START);
  const [touched, setTouched] = useState<{ name: string; n: number } | null>(null);
  const receipt = sampleReceipt(lines);
  const line = (text: string, i: number) => {
    const added = touched && / x /.test(text) && text.includes(touched.name);
    return <div key={added ? `${i}-${touched.n}` : i} className={added ? styles.added : undefined}>{text}</div>;
  };
  return (
    <>
      <div className="lg:col-start-1" data-testid="demo">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="font-semibold text-white">{t.invite}</p>
          {touched && <button type="button" onClick={() => { setLines(SAMPLE_START); setTouched(null); }} className="text-sm text-takatak-silver underline underline-offset-4 hover:text-white">{t.reset}</button>}
        </div>
        <div className="text-gray-900"><MenuPicker menu={SAMPLE_MENU} lines={lines} onPick={(item) => { setLines((l) => withItem(l, item)); setTouched((was) => ({ name: item.name, n: (was?.n ?? 0) + 1 })); }} /></div>
        {/* On a phone the invoice is further down: its total follows here. */}
        <p role="status" className="mt-3 font-semibold text-white lg:sr-only" data-testid="demo-total">{t.total.replace('{total}', money(receipt.totalCents, LOCALE[lang]))}</p>
      </div>
      <figure className={`${styles.printer} mx-auto w-full max-w-[24rem] -mb-28 lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-end`}>
        <figcaption className="mb-4 text-sm text-takatak-silver">{t.note}</figcaption>
        <div className={styles.slot} />
        <div className={styles.outlet}>
          <div className={`${styles.paper} font-mono`} data-testid="sample" aria-label={t.label} role="group">
            <div className={styles.lines}>{receipt.before.map(line)}</div>
            <svg className={styles.qr} viewBox={`0 0 ${SAMPLE_QR.size} ${SAMPLE_QR.size}`} shapeRendering="crispEdges" role="img" aria-label="Code QR"><path d={SAMPLE_QR.path} /></svg>
            <div className={styles.lines}>{receipt.after.map(line)}</div>
          </div>
        </div>
      </figure>
    </>
  );
}

export default function PublicHome() {
  const { lang, t: word } = useI18n();
  const t = HOME[lang];
  return (
    <div className={`${montserrat.className} bg-takatak-white text-takatak-navy`} data-visitor>
      <section className="bg-takatak-navy text-takatak-white">
        <div className={`${wide} grid gap-x-16 gap-y-10 pt-10 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_24rem] lg:pb-12`}>
          <div>
            <h1 className={`${styles.title} text-[clamp(2.25rem,5.4vw,3.75rem)] text-white`}>{t.h1}</h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-takatak-silver">{t.lead}</p>
            <p className="mt-5 max-w-xl border-l-4 border-amber-400 pl-4 font-semibold text-amber-200" data-testid="not-certified">
              {t.status} <a href="#certification" className="whitespace-nowrap font-normal underline underline-offset-4 hover:text-white">{t.certification.title}</a>
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-8 gap-y-4">
              <SignUpLink className={primary}>{t.create}</SignUpLink>
              <Link href="/login" className="font-semibold text-white underline underline-offset-4 hover:text-takatak-cyan">{t.signIn}</Link>
            </div>
          </div>
          <Register />
        </div>
      </section>

      <section className={`${wide} pb-20 pt-40`} aria-labelledby="day">
        <h2 id="day" className={heading}>{t.day.title}</h2>
        <ol className="mt-8 divide-y divide-takatak-silver border-y border-takatak-silver">
          {t.day.rows.map((r) => (
            <li key={r.picture} className="grid gap-x-10 gap-y-4 py-10 md:grid-cols-[7.5rem_minmax(0,1fr)] lg:grid-cols-[7.5rem_minmax(0,1fr)_minmax(0,1.15fr)]">
              <p className="text-xl font-bold tabular-nums text-takatak-blue">{r.time}</p>
              <div className="max-w-md">
                <h3 className="text-xl font-bold">{r.title}</h3>
                <p className="mt-2 leading-relaxed">{r.text}</p>
              </div>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/accueil/${r.picture}.webp`} alt={r.alt} width={PICTURES[r.picture][0]} height={PICTURES[r.picture][1]} loading="lazy" decoding="async"
                   className={`h-auto rounded-lg border border-takatak-silver bg-white md:col-start-2 lg:col-start-3 ${r.picture === 'table' ? 'w-full max-w-[18rem]' : 'w-full'}`} />
            </li>
          ))}
        </ol>
      </section>

      <section id="certification" className="scroll-mt-16 bg-white" aria-labelledby="certification-title">
        <div className={`${wide} grid gap-x-16 gap-y-8 py-20 lg:grid-cols-2`}>
          <div>
            <h2 id="certification-title" className={heading}>{t.certification.title}</h2>
            <p className="mt-4 max-w-lg leading-relaxed">{t.certification.text}</p>
          </div>
          <div>
            <ol className="space-y-4">
              {t.certification.steps.map((s) => (
                <li key={s.text} className="flex gap-4">
                  <span className={`w-20 shrink-0 font-bold ${s.done ? 'text-green-800' : 'text-amber-800'}`}>{s.done ? t.certification.done : t.certification.next}</span>
                  <span>{s.text}</span>
                </li>
              ))}
            </ol>
            <p className="mt-6 leading-relaxed">{t.certification.until} <a href={CERTIFIED_LIST} hrefLang="fr" rel="noreferrer" className="font-semibold text-takatak-blue underline underline-offset-4">{t.certification.list}</a>.</p>
          </div>
        </div>
      </section>

      <section className={`${wide} py-20`} aria-labelledby="questions">
        <h2 id="questions" className={heading}>{t.questions.title}</h2>
        <div className="mt-6 max-w-3xl divide-y divide-takatak-silver border-y border-takatak-silver">
          {t.questions.items.map((i, n) => (
            <details key={i.q} open={n === 0} className="py-4">
              <summary className="cursor-pointer text-lg font-bold">{i.q}</summary>
              <p className="mt-2 leading-relaxed">{i.a}{n === t.questions.items.length - 1 && <> <Link href="/confidentialite" className="font-semibold text-takatak-blue underline underline-offset-4">{t.questions.privacy}</Link></>}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="bg-takatak-navy text-takatak-white">
        <div className={`${wide} pb-24 pt-20`}>
          <h2 className={`${heading} text-white`}>{t.last.title}</h2>
          <p className="mt-3 text-takatak-silver">{t.last.text}</p>
          <SignUpLink className={`${primary} mt-6`}>{t.create}</SignUpLink>
          <footer className="mt-20 flex flex-col gap-3 border-t border-takatak-midnight pt-6 text-sm text-takatak-silver sm:flex-row sm:flex-wrap sm:gap-x-8">
            <p className="sm:flex-1 sm:basis-96">{t.footer}</p>
            <Link href="/aide" className="underline underline-offset-4 hover:text-white">{word('title.help')}</Link>
            <Link href="/confidentialite" className="underline underline-offset-4 hover:text-white">{word('footer.privacy')}</Link>
            <a href={`mailto:${PRIVACY_CONTACT_EMAIL}?subject=${encodeURIComponent('Takatak MEV')}`} className="underline underline-offset-4 hover:text-white">{word('help.contact')}</a>
          </footer>
        </div>
      </section>
    </div>
  );
}
