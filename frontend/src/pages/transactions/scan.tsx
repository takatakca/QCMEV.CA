/**
 * Un client revient avec sa facture : on montre son code QR à la caméra, et la vente s'ouvre, pour la rembourser, la corriger ou
 * en refaire une copie. Sans caméra : une photo, ou un lecteur de codes (lib/scan.ts).
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/router';
import Link from 'next/link';
import Layout from '../../components/Layout';
import { findScanned } from '../../lib/api';
import { takeHanded, useCodeReader } from '../../lib/code-reader';
import { scanError } from '../../lib/sales';
import { drawSquare, qrReader, readPhoto } from '../../lib/scan';
import { lastSalesList } from '../../lib/session';

const LOOK_EVERY_MS = 120;
const AGAIN_AFTER_MS = 3_000;

export default function ScanPage() {
  const router = useRouter();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<'off' | 'opening' | 'on' | 'none'>('off');
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  const asked = useRef(''); // a code still in front of the camera is asked once

  const find = async (text: string) => {
    asked.current = text;
    setBusy(true);
    setSaid('');
    try {
      const { data } = await findScanned(text);
      await router.replace(`/transactions/${data.id}`); // « Retour » goes back to the list, not to the camera
    } catch (err: any) {
      setSaid(scanError(err));
      setBusy(false);
      if (err.response?.status !== 404) window.setTimeout(() => { asked.current = ''; }, AGAIN_AFTER_MS); // the connection, not the code
    }
  };
  const latest = useRef(find);
  useEffect(() => { latest.current = find; });

  useEffect(() => {
    const text = takeHanded();
    if (text) void latest.current(text); // a code reader has read it already: no camera to open
    else setCamera('opening');
  }, []);
  useCodeReader((text) => { void find(text); });

  const wanted = camera === 'opening' || camera === 'on';
  useEffect(() => {
    if (!wanted) return;
    let stream: MediaStream | undefined;
    let timer = 0;
    let left = false;
    const stop = () => { left = true; window.clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
    const start = async () => {
      const read = await qrReader();
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } } });
      const screen = video.current;
      if (left || !screen) return stop(); // gone while the browser was asking
      screen.srcObject = stream;
      await screen.play();
      setCamera('on');
      const canvas = document.createElement('canvas');
      const look = async () => {
        const text = await seen().catch(() => null); // a picture that cannot be read: the next one
        if (!left && text && text !== asked.current) await latest.current(text);
        if (!left) timer = window.setTimeout(look, LOOK_EVERY_MS);
      };
      const seen = async () => {
        if (!screen.videoWidth) return null;
        drawSquare(screen, canvas);
        return read(canvas);
      };
      await look();
    };
    start().catch(() => { if (!left) { stop(); setCamera('none'); } });
    return stop;
  }, [wanted]);

  const photo = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setSaid('');
    const text = await readPhoto(file).catch(() => null);
    if (text) return latest.current(text);
    setBusy(false);
    setSaid('Aucun code QR lisible sur cette photo. Approchez-vous du code, sans reflet.');
  }, []);

  return (
    <Layout>
      <div className="mx-auto max-w-md space-y-4">
        <Link href={lastSalesList()} className="inline-block text-sm text-brand-700 hover:underline">← Retour aux transactions</Link>
        <h2 className="text-xl font-bold text-gray-900 sm:text-2xl">Numériser une facture</h2>

        {wanted && (
          <>
            <p className="text-sm text-gray-700">Placez le code QR de la facture dans le cadre : la transaction s&apos;ouvre toute seule.</p>
            <div className="relative aspect-square overflow-hidden rounded-2xl bg-gray-900">
              <video ref={video} muted playsInline aria-label="Image de la caméra" className="h-full w-full object-cover" data-testid="camera" />
              <div aria-hidden="true" className="absolute inset-[14%] rounded-xl border-4 border-white/80" />
              {camera === 'opening' && <p className="absolute inset-x-0 bottom-3 px-4 text-center text-sm text-white">La caméra s&apos;ouvre. Le navigateur demande peut-être la permission.</p>}
            </div>
          </>
        )}
        {camera === 'none' && <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="no-camera">La caméra ne s&apos;ouvre pas : il n&apos;y en a pas, ou le navigateur n&apos;a pas la permission. Prenez une photo de la facture, ou utilisez un lecteur de codes.</p>}

        <p role="status" className="text-sm text-gray-700">{busy && 'Recherche de la transaction...'}</p>
        {said && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700" data-testid="scan-said">{said}</p>}

        <div className="flex flex-wrap gap-2">
          {!wanted && <button type="button" onClick={() => { setSaid(''); setCamera('opening'); }} className="btn-primary">{camera === 'none' ? 'Réessayer la caméra' : 'Ouvrir la caméra'}</button>}
          <label className="btn-secondary cursor-pointer focus-within:ring-2 focus-within:ring-brand-500">
            Prendre une photo
            <input type="file" accept="image/*" capture="environment" disabled={busy} className="sr-only" onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
        </div>
        <p className="text-sm text-gray-700">Un lecteur de codes USB ou Bluetooth marche ici, et dans la liste des transactions.</p>
        <p className="text-xs text-gray-600">Les images restent dans cet appareil : elles ne sont ni gardées, ni envoyées.</p>
      </div>
    </Layout>
  );
}
