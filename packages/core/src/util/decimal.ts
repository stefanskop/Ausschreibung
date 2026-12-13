/**
 * Exakte Dezimalrechnung für Mengen und Preise.
 *
 * ÖNORM-Konvention: Mengen mit bis zu 3, Preise mit 2 Nachkommastellen.
 * Intern wird mit BigInt in kleinsten Einheiten gerechnet, damit
 * Summen über tausende Positionen centgenau bleiben.
 */

/** Wandelt "1.234,56", "1234.56" oder "1234,56" in einen normierten Dezimal-String. */
export function normalizeDecimal(input: string | number | undefined | null): string | undefined {
  if (input === undefined || input === null) return undefined;
  let s = String(input).trim().replace(/\s/g, '');
  if (s === '') return undefined;
  if (s.includes(',') && s.includes('.')) {
    // Tausendertrennzeichen entfernen: das zuletzt vorkommende Zeichen ist das Dezimalzeichen
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else {
    s = s.replace(',', '.');
  }
  if (!/^-?\d*(\.\d*)?$/.test(s) || s === '-' || s === '.') return undefined;
  return s;
}

/** Dezimal-String → BigInt mit `scale` Nachkommastellen (kaufmännisch gerundet). */
export function toScaled(value: string | undefined, scale: number): bigint {
  const s = normalizeDecimal(value);
  if (!s) return 0n;
  const neg = s.startsWith('-');
  const [intPart = '0', frac = ''] = (neg ? s.slice(1) : s).split('.');
  const padded = (frac + '0'.repeat(scale + 1)).slice(0, scale + 1);
  let n = BigInt((intPart || '0') + padded.slice(0, scale));
  if (Number(padded[scale]) >= 5) n += 1n;
  return neg ? -n : n;
}

export function fromScaled(n: bigint, scale: number): string {
  const neg = n < 0n;
  const abs = (neg ? -n : n).toString().padStart(scale + 1, '0');
  const r = scale ? `${abs.slice(0, -scale)}.${abs.slice(-scale)}` : abs;
  return neg ? `-${r}` : r;
}

/** Division mit kaufmännischer Rundung (half away from zero). */
export function divRound(a: bigint, b: bigint): bigint {
  const neg = (a < 0n) !== (b < 0n);
  const aa = a < 0n ? -a : a;
  const bb = b < 0n ? -b : b;
  const q = (aa * 2n + bb) / (bb * 2n);
  return neg ? -q : q;
}

/** Gesamtbetrag = Menge × Einheitspreis, auf Cent gerundet. */
export function betrag(menge: string | undefined, ep: string | undefined): string {
  const m = toScaled(menge, 3); // tausendstel
  const p = toScaled(ep, 2); // cent
  return fromScaled(divRound(m * p, 1000n), 2);
}

export function sum(values: string[], scale = 2): string {
  return fromScaled(values.reduce((acc, v) => acc + toScaled(v, scale), 0n), scale);
}

/** Formatierung für Anzeige/Druck im österreichischen Format: 1.234,56 */
export function formatDecimal(value: string | undefined, digits = 2): string {
  if (value === undefined || value === '') return '';
  const s = fromScaled(toScaled(value, digits), digits);
  const neg = s.startsWith('-');
  const [i = '0', f] = (neg ? s.slice(1) : s).split('.');
  const grouped = i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${grouped}${f !== undefined ? `,${f}` : ''}`;
}
