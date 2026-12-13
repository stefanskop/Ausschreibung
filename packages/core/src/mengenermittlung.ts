/**
 * Mengenermittlung mit Rechenansätzen (Ausmaß).
 *
 * Eine Ausmaßzeile enthält einen Rechenansatz wie „2 * 3,50 * (0,25 + 0,1)“.
 * Erlaubt sind Zahlen (Komma oder Punkt), + − * / ^, Klammern sowie die
 * Funktionen pi, wurzel(x)/sqrt(x), rund(x; n). Abzugszeilen sind einfach
 * negative Ansätze („-1,2*0,8“). Gerechnet wird exakt mit Dezimalbrüchen,
 * das Ergebnis wird auf 3 Nachkommastellen gerundet.
 */
import { fromScaled, toScaled } from './util/decimal.js';
import { newId } from './model.js';

export interface AusmassZeile {
  id: string;
  /** Beschreibung, z.B. „Achse A–B, EG“ */
  text?: string;
  /** Rechenansatz */
  formel: string;
}

export class FormelFehler extends Error {}

/** Rationale Zahl als Bruch zweier BigInts, damit z.B. 1/3*3 exakt 1 ergibt. */
interface Bruch { z: bigint; n: bigint }
const ggt = (a: bigint, b: bigint): bigint => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
const kuerzen = ({ z, n }: Bruch): Bruch => { if (n < 0n) { z = -z; n = -n; } const g = ggt(z, n); return { z: z / g, n: n / g }; };
const add = (a: Bruch, b: Bruch) => kuerzen({ z: a.z * b.n + b.z * a.n, n: a.n * b.n });
const sub = (a: Bruch, b: Bruch) => add(a, { z: -b.z, n: b.n });
const mul = (a: Bruch, b: Bruch) => kuerzen({ z: a.z * b.z, n: a.n * b.n });
const div = (a: Bruch, b: Bruch) => { if (b.z === 0n) throw new FormelFehler('Division durch 0'); return kuerzen({ z: a.z * b.n, n: a.n * b.z }); };
const ausZahl = (s: string): Bruch => { const [g, f = ''] = s.split('.'); return kuerzen({ z: BigInt(g + f || '0'), n: 10n ** BigInt(f.length) }); };
const ausNumber = (x: number): Bruch => ausZahl(x.toFixed(12));
const alsNumber = (b: Bruch) => Number(b.z) / Number(b.n);

/** Bruch → Dezimalstring mit `stellen` Nachkommastellen (kaufmännisch gerundet) */
function runden(b: Bruch, stellen: number): string {
  const f = 10n ** BigInt(stellen);
  const neg = b.z < 0n;
  const z = neg ? -b.z : b.z;
  const q = (z * f * 2n + b.n) / (b.n * 2n);
  return fromScaled(neg ? -q : q, stellen);
}

export function berechne(formel: string): string {
  const s = formel.replace(/\s+/g, '').replace(/×|x(?=\d|\()/gi, '*').replace(/÷|:/g, '/').replace(/−/g, '-');
  if (!s) return '0.000';
  let i = 0;
  const peek = () => s[i];
  const expect = (c: string) => { if (s[i] !== c) throw new FormelFehler(`„${c}“ erwartet an Stelle ${i + 1}`); i++; };

  const zahl = (): Bruch => {
    const m = /^\d+(?:[.,]\d+)?|^[.,]\d+/.exec(s.slice(i));
    if (!m) throw new FormelFehler(`Zahl erwartet an Stelle ${i + 1}`);
    i += m[0].length;
    return ausZahl(m[0].replace(',', '.').replace(/^\./, '0.'));
  };
  const faktor = (): Bruch => {
    const c = peek();
    if (c === '-') { i++; const v = faktor(); return { z: -v.z, n: v.n }; }
    if (c === '+') { i++; return faktor(); }
    if (c === '(') { i++; const v = ausdruck(); expect(')'); return v; }
    const fn = /^[a-zA-Zäöü]+/.exec(s.slice(i));
    if (fn) {
      const name = fn[0].toLowerCase();
      i += fn[0].length;
      if (name === 'pi') return ausNumber(Math.PI);
      expect('(');
      const a = ausdruck();
      let b: Bruch | undefined;
      if (peek() === ';') { i++; b = ausdruck(); }
      expect(')');
      if (name === 'wurzel' || name === 'sqrt') {
        if (a.z < 0n) throw new FormelFehler('Wurzel aus negativer Zahl');
        return ausNumber(Math.sqrt(alsNumber(a)));
      }
      if (name === 'rund' || name === 'round') return ausZahl(runden(a, b ? Number(b.z / b.n) : 0));
      throw new FormelFehler(`Unbekannte Funktion „${fn[0]}“`);
    }
    return zahl();
  };
  const potenz = (): Bruch => {
    const basis = faktor();
    if (peek() === '^') {
      i++;
      const e = faktor();
      if (e.n !== 1n || e.z < 0n || e.z > 10n) throw new FormelFehler('Nur ganzzahlige Hochzahlen 0–10');
      let r: Bruch = { z: 1n, n: 1n };
      for (let k = 0n; k < e.z; k++) r = mul(r, basis);
      return r;
    }
    return basis;
  };
  const term = (): Bruch => {
    let v = potenz();
    while (peek() === '*' || peek() === '/') {
      const op = s[i++];
      const r = potenz();
      v = op === '*' ? mul(v, r) : div(v, r);
    }
    return v;
  };
  const ausdruck = (): Bruch => {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = s[i++];
      const r = term();
      v = op === '+' ? add(v, r) : sub(v, r);
    }
    return v;
  };
  const v = ausdruck();
  if (i < s.length) throw new FormelFehler(`Unerwartetes Zeichen „${s[i]}“ an Stelle ${i + 1}`);
  return runden(v, 3);
}

/** Ergebnis einer Zeile oder undefined bei fehlerhaftem Ansatz */
export function zeilenErgebnis(z: AusmassZeile): string | undefined {
  try { return berechne(z.formel); } catch { return undefined; }
}

export function ausmassSumme(zeilen: AusmassZeile[] | undefined): string {
  let s = 0n;
  for (const z of zeilen ?? []) s += toScaled(zeilenErgebnis(z) ?? '0', 3);
  return fromScaled(s, 3);
}

export function neueAusmassZeile(formel = '', text?: string): AusmassZeile {
  return { id: newId('am'), formel, text };
}
