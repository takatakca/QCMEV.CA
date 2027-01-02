/**
 * Civil date and time in America/Montreal (datTrans AAAAMMJJhhmmss in local wall-clock time). A sale at 23:30 local
 * time belongs to that local day even though it is already the next day in UTC.
 *
 * `utc` here is the offset in force at that moment (-04:00 in summer, -05:00 in winter), so datTrans + utc is the
 * exact instant. It is sent as the transaction's `utc` field: the meaning of that field is SPEC (SPEC_GAPS #30; S1
 * name, not described in any public page). It is NOT the certificate's L= value: Revenu Québec defines that one as
 * the fixed UTC of the business address, -05:00 (or -04:00 for Îles-de-la-Madeleine and Basse-Côte-Nord), see
 * crypto/csr.ts addressUtcOf().
 */

export const TIME_ZONE = 'America/Montreal';
/** MEV-WEB gives its own time, the same all year long (Règlement sur la TVQ, annexe VI, 40°). */
export const MEV_WEB_UTC = '-05:00';

export interface CivilTime {
  /** AAAAMMJJ */
  civilDate: string;
  /** AAAAMMJJhhmmss */
  datTrans: string;
  /** -04:00 (EDT) or -05:00 (EST): the offset in force at that moment (SPEC as the transaction's utc field). */
  utc: string;
  /** ISO-8601 with offset, e.g. 2026-10-24T23:30:00-04:00 */
  iso: string;
}

const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function civilTime(at: Date = new Date()): CivilTime {
  const parts: Record<string, string> = {};
  for (const p of fmt.formatToParts(at)) parts[p.type] = p.value;
  const { year, month, day, hour, minute, second } = parts;
  const wallAsUtc = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
  const offsetMin = Math.round((wallAsUtc - Math.floor(at.getTime() / 1000) * 1000) / 60000);
  const sign = offsetMin < 0 ? '-' : '+';
  const abs = Math.abs(offsetMin);
  const utc = `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  const civilDate = `${year}${month}${day}`;
  return {
    civilDate,
    datTrans: `${civilDate}${hour}${minute}${second}`,
    utc,
    iso: `${year}-${month}-${day}T${hour}:${minute}:${second}${utc}`,
  };
}

/** AAAAMMJJhhmmss in MEV-WEB's time. */
export const mevWebTime = (at: Date = new Date()): string => new Date(at.getTime() - 5 * 3_600_000).toISOString().slice(0, 19).replace(/\D/g, '');

/** The moment when a civil day (AAAA-MM-JJ) begins here. The clocks never change at midnight in Québec. */
export function startOfDay(day: string): Date {
  const five = new Date(`${day}T05:00:00Z`); // midnight in winter, one in the morning in summer
  return new Date(five.getTime() - Number(civilTime(five).datTrans.slice(8, 10)) * 3_600_000);
}

/** "2026-10-24 23:30:00" from AAAAMMJJhhmmss */
export function displayDatTrans(datTrans: string): string {
  const d = datTrans;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)} ${d.slice(8, 10)}:${d.slice(10, 12)}:${d.slice(12, 14)}`;
}
