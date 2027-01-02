/** The help of the site (frontend/src/lib/help.ts): it quotes only what is on the screens, and says the same thing in the three languages. */
import * as fs from 'fs';
import * as path from 'path';
import { findTopics, GROUP_IDS, GROUPS, HELP, OFFICIAL, TopicId, topicsFor, topicsIn } from '../../frontend/src/lib/help';

const src = path.join(__dirname, '../../frontend/src');
const files = (fs.readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));
/** As one reads it: one kind of apostrophe and of space, whatever the code writes. */
const read = (text: string) => text.replace(/&apos;|\\'|[’']/g, "'").replace(/\\?[\u00a0\u202f]|\\u00a0/g, ' ').replace(/\s+/g, ' ');
const screens = read(files.filter((f) => f !== path.join('lib', 'help.ts')).map((f) => fs.readFileSync(path.join(src, f), 'utf8')).join('\n'));
/** A button that the code writes in two parts. */
const IN_TWO: Record<string, string[]> = { "Annuler l'addition": ['Annuler {THAT[tx.documentKind]}', "ADDITION: \"l'addition\""] };
const shown = (words: string) => (IN_TWO[read(words)] ?? [read(words)]).every((part) => screens.includes(part));
const QUOTED = { fr: /« (.+?) »/g, en: /“(.+?)”/g, es: /« (.+?) »/g } as const;
const LANGS = ['fr', 'en', 'es'] as const;
const all = GROUP_IDS.flatMap(topicsIn);
const text = (lang: (typeof LANGS)[number], id: TopicId) => [HELP[lang].topics[id].q, ...HELP[lang].topics[id].a.flat()].join('\n');

describe('the help of the site', () => {
  it.each(LANGS)('every word that it quotes is on a screen (%s)', (lang) => {
    const quoted = all.flatMap((id) => [...text(lang, id).matchAll(QUOTED[lang])].map(([, words]) => [id, words]));
    expect(quoted.length).toBeGreaterThan(50);
    expect(quoted.filter(([, words]) => !shown(words))).toEqual([]);
  });

  it('the same answers in the three languages: as many steps, and the same words of the French screens', () => {
    const shape = (lang: (typeof LANGS)[number]) => all.map((id) => [id, HELP[lang].topics[id].a.map((b) => (Array.isArray(b) ? b.length : 'text')), [...text(lang, id).matchAll(QUOTED[lang])].length]);
    expect(shape('en')).toEqual(shape('fr'));
    expect(shape('es')).toEqual(shape('fr'));
    for (const lang of LANGS) expect([Object.keys(HELP[lang].topics).sort(), Object.keys(HELP[lang].groups).sort()]).toEqual([[...all].sort(), [...GROUP_IDS].sort()]);
    expect(new Set(all).size).toBe(all.length);
  });

  it('in English and in Spanish, a word of a French screen is translated next to it', () => {
    const french = new Set(all.flatMap((id) => [...text('fr', id).matchAll(QUOTED.fr)].map(([, w]) => w)));
    for (const lang of ['en', 'es'] as const) {
      const alone = all.flatMap((id) => [...text(lang, id).matchAll(new RegExp(`${QUOTED[lang].source}(?! \\()`, 'g'))].map(([, w]) => w)).filter((w) => french.has(w));
      // The same word in both languages, or one that the sentence explains.
      expect([lang, alone.filter((w) => !['Menu', 'Transactions', 'Reproduction', 'Articles (CSV)'].includes(w))]).toEqual([lang, []]);
    }
  });

  it('each page where a question is offered exists', () => {
    const pages = new Set(files.filter((f) => f.startsWith('pages')).map((f) => `/${f.slice(6).replace(/\.tsx$/, '').split(path.sep).join('/')}`.replace(/\/index$/, '') || '/'));
    expect(GROUP_IDS.flatMap((g) => Object.values<readonly string[]>(GROUPS[g]).flat()).filter((p) => !pages.has(p))).toEqual([]);
    for (const id of Object.keys(OFFICIAL)) expect(all).toContain(id);
    expect(topicsFor('/closings')).toEqual(['closing']);
    expect(topicsFor('/nulle-part')).toEqual([]);
    for (const p of pages) expect([p, topicsFor(p).length <= 8]).toEqual([p, true]);
  });

  it('a search finds the words, with or without accents, in any order', () => {
    expect(findTopics('fr', '')).toEqual(all);
    expect(findTopics('fr', 'separer')).toContain('split');
    expect(findTopics('fr', 'QR rembourser')).toEqual(['refund']);
    expect(findTopics('fr', "l'imprimante")).toEqual(['printer']);
    expect(findTopics('en', 'split bill')).toContain('split');
    expect(findTopics('es', 'contraseña olvido')).toEqual(['password']);
    expect(findTopics('fr', 'zzz')).toEqual([]);
  });
});
