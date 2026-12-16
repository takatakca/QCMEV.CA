import { Head, Html, Main, NextScript } from 'next/document';

/**
 * French is the product's default language (a Québec product): the served HTML says so before any script runs.
 * LanguageProvider then sets <html lang> to the visitor's choice (fr-CA, en-CA or es).
 */
export default function Document() {
  return (
    <Html lang="fr-CA">
      <Head>
        <meta name="theme-color" content="#1e3a8a" />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
