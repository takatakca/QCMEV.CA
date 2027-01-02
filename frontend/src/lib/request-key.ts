/**
 * One sale, one transaction, even when the answer of the server is lost on the way (Wi-Fi, a phone changing networks). What
 * the person is doing (this sale, the refund of that one) has a key, the same until the server has answered, even after the
 * page is reloaded: the server gives back what that key has issued instead of issuing it twice (same-request.ts).
 */
const PREFIX = 'takatak_request_';
const inMemory: Record<string, string> = {}; // without sessionStorage, a key lasts as long as the page
/** On a shared tablet, what one person was doing is not what the next one does (station.ts, session.ts, entry.ts). */
function mine(what: string): string {
  try {
    if (localStorage.getItem('takatak_station')) return `${JSON.parse(localStorage.getItem('takatak_user') ?? '{}').id ?? ''}_${what}`;
  } catch { /* private window: a tablet cannot be shared there */ }
  return what;
}

export function requestKey(asked: string): string {
  const what = mine(asked);
  let key: string | null = inMemory[what] ?? null;
  try { key ??= sessionStorage.getItem(PREFIX + what); } catch { /* private window */ }
  key ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  inMemory[what] = key;
  try { sessionStorage.setItem(PREFIX + what, key); } catch { /* private window */ }
  return key;
}

/** It is done, or the person says that the next one is another: the next one has a key of its own. */
export function forgetRequest(asked: string): void {
  const what = mine(asked);
  delete inMemory[what];
  try { sessionStorage.removeItem(PREFIX + what); } catch { /* private window */ }
}
