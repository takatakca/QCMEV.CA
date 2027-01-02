import { Head, Html, Main, NextScript } from 'next/document';

/** Before the first paint: someone signed in never sees the public home page go by (styles/globals.css, pages/_app.tsx). */
const SIGNED_IN = "try{if(localStorage.getItem('takatak_token'))document.documentElement.dataset.session=''}catch(e){}";

/**
 * French is the product's default language (a Québec product): the served HTML says so before any script runs.
 * LanguageProvider then sets <html lang> to the visitor's choice (fr-CA, en-CA or es).
 */
export default function Document() {
  return (
    <Html lang="fr-CA">
      <Head>
        <meta name="theme-color" content="#1a2d7a" />
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <script dangerouslySetInnerHTML={{ __html: SIGNED_IN }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
