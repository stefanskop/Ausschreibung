/**
 * Mengenermittlung mit Rechenansätzen (Ausmaß).
 *
 * Eine Ausmaßzeile enthält einen Rechenansatz wie „2 * 3,50 * (0,25 + 0,1)“.
 * Erlaubt sind Zahlen (Komma oder Punkt), + − * / ^, Klammern sowie die
 * Funktionen pi, wurzel(x)/sqrt(x), rund(x; n). Abzugszeilen sind einfach
 * negative Ansätze („-1,2*0,8“). Gerechnet wird exakt mit Dezimalbrüchen,
 * das Ergebnis wird auf 3 Nachkommastellen gerundet.
 *
 * Zeilen können als Variable benannt werden („L“ = 12,40) und in anderen
 * Ansätzen verwendet werden („L*2,5“), ebenso LV-weite Variablen. Mengen
 * anderer Positionen werden mit eckigen Klammern verwiesen: „[01.12.02A]*0,1“.
 * Text in Hochkommas oder Anführungszeichen ist eine Erläuterung und wird nicht gerechnet.
 */
import { fromScaled, toScaled } from './util/decimal.js';
import { newId } from './model.js';

export interface AusmassZeile {
  id: string;
  /** Beschreibung, z.B. „Achse A–B, EG“ */
  text?: string;
  /** Rechenansatz */
  formel: string;
  /** Variablenname: das Ergebnis der Zeile ist in anderen Ansätzen unter diesem Namen verwendbar */
  variable?: string;
  /** Hilfsansatz: wird gerechnet, zählt aber nicht zur Summe */
  hilfe?: boolean;
  /** Aus dem BIM-Modell übernommen (ID der Zuordnungsregel) */
  bim?: string;
  /** Aus dem Bautagebuch übernommen (ID der Mengenangabe) */
  bautagebuch?: string;
}

/** LV-weite Variable (z.B. Raumhöhe, Geschoßfläche), in allen Ansätzen des LV verwendbar */
export interface AusmassVariable {
  id: string;
  name: string;
  formel: string;
  text?: string;
}

/** Umgebung für Variablen und Mengenverweise */
export interface RechenUmgebung {
  /** Variablen von außerhalb der Zeilenliste (z.B. LV-weit) */
  variablen?: AusmassVariable[];
  /** Menge einer anderen Position zu ihrem Schlüssel (Positionsnummer ohne Punkte, z.B. „011202A“) */
  menge?: (schluessel: string) => string | undefined;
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

const FUNKTIONEN = new Set(['pi', 'wurzel', 'sqrt', 'rund', 'round']);
const NAME = /^[A-Za-zÄÖÜäöüß_][A-Za-z0-9ÄÖÜäöüß_]*/;

/** Prüft einen Variablennamen; gibt eine Fehlermeldung zurück oder undefined */
export function variablenNameFehler(name: string): string | undefined {
  const m = NAME.exec(name);
  if (!m || m[0] !== name) return 'Name muss mit einem Buchstaben beginnen und darf nur Buchstaben, Ziffern und _ enthalten';
  if (FUNKTIONEN.has(name.toLowerCase()) || name.toLowerCase() === 'x') return `„${name}“ ist reserviert`;
  return undefined;
}

/** Schlüssel eines Mengenverweises: „01.12.02 A“ → „011202A“ */
export const verweisSchluessel = (ref: string) => ref.replace(/[^0-9A-Za-z]/g, '').toUpperCase();

interface Aufloeser {
  variable: (name: string) => Bruch;
  menge: (ref: string) => Bruch;
}

function rechne(formel: string, env: Aufloeser): Bruch {
  // Erläuterungen in Hochkommas oder Anführungszeichen („138,30 'Wanddämmung'“) zählen nicht
  const s = formel.replace(/'[^']*'?|"[^"]*"?/g, '').replace(/\s+/g, '').replace(/×/g, '*').replace(/(?<=[\d)\]])x(?=[\d(\[])/gi, '*').replace(/÷|:/g, '/').replace(/−/g, '-');
  if (!s) return { z: 0n, n: 1n };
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
    if (c === '[') {
      const ende = s.indexOf(']', i);
      if (ende < 0) throw new FormelFehler('„]“ fehlt beim Mengenverweis');
      const ref = s.slice(i + 1, ende);
      i = ende + 1;
      if (!verweisSchluessel(ref)) throw new FormelFehler('Leerer Mengenverweis');
      return env.menge(ref);
    }
    const fn = NAME.exec(s.slice(i));
    if (fn) {
      const name = fn[0].toLowerCase();
      i += fn[0].length;
      if (name === 'pi') return ausNumber(Math.PI);
      if (peek() !== '(') return env.variable(fn[0]);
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
  return v;
}

const ohneUmgebung: Aufloeser = {
  variable: (n) => { throw new FormelFehler(`Unbekannte Variable „${n}“`); },
  menge: (r) => { throw new FormelFehler(`Mengenverweis [${r}] ist hier nicht möglich`); },
};

/** Rechnet einen einzelnen Ansatz ohne Variablen (Ergebnis auf 3 Stellen) */
export function berechne(formel: string): string {
  return runden(rechne(formel, ohneUmgebung), 3);
}

export interface ZeilenWert { wert?: string; fehler?: string }

export interface AusmassAuswertung {
  /** Ergebnis je Zeilen-ID */
  zeilen: Record<string, ZeilenWert>;
  /** Summe der gültigen Zeilen ohne Hilfsansätze */
  summe: string;
  /** true, wenn mindestens eine Zeile fehlerhaft ist */
  fehlerhaft: boolean;
}

/**
 * Wertet eine Zeilenliste mit Variablen und Mengenverweisen aus.
 * Variablen dürfen in beliebiger Reihenfolge definiert sein; Zirkelbezüge
 * werden erkannt. Zeilenvariablen haben Vorrang vor Variablen der Umgebung.
 */
export function ausmassAuswerten(zeilen: AusmassZeile[] | undefined, umgebung: RechenUmgebung = {}, stellen = 3): AusmassAuswertung {
  type Def = { formel: string; ebene: 'zeile' | 'global'; doppelt?: boolean };
  const defs = new Map<string, Def>();
  for (const v of umgebung.variablen ?? []) {
    const k = v.name.trim().toLowerCase();
    if (k && !variablenNameFehler(v.name.trim())) defs.set(k, { formel: v.formel, ebene: 'global' });
  }
  const zeilenDefs = new Set<string>();
  for (const z of zeilen ?? []) {
    const k = z.variable?.trim().toLowerCase();
    if (!k) continue;
    if (zeilenDefs.has(k)) { defs.get(k)!.doppelt = true; continue; }
    zeilenDefs.add(k);
    defs.set(k, { formel: z.formel, ebene: 'zeile' });
  }
  const memo = new Map<string, Bruch | FormelFehler>();
  const laufend = new Set<string>();
  const env: Aufloeser = {
    variable: (name) => {
      const k = name.toLowerCase();
      const d = defs.get(k);
      if (!d) throw new FormelFehler(`Unbekannte Variable „${name}“`);
      if (d.doppelt) throw new FormelFehler(`Variable „${name}“ ist mehrfach definiert`);
      const m = memo.get(k);
      if (m instanceof FormelFehler) throw new FormelFehler(`Variable „${name}“: ${m.message}`);
      if (m) return m;
      if (laufend.has(k)) throw new FormelFehler(`Zirkelbezug über „${name}“`);
      laufend.add(k);
      try {
        const v = rechne(d.formel, env);
        memo.set(k, v);
        return v;
      } catch (e) {
        const f = e instanceof FormelFehler ? e : new FormelFehler(String(e));
        memo.set(k, f);
        throw e;
      } finally {
        laufend.delete(k);
      }
    },
    menge: (ref) => {
      if (!umgebung.menge) return ohneUmgebung.menge(ref);
      const m = umgebung.menge(verweisSchluessel(ref));
      if (m === undefined) throw new FormelFehler(`Position [${ref}] hat keine Menge`);
      return ausZahl(m);
    },
  };
  const erg: Record<string, ZeilenWert> = {};
  let summe = 0n;
  let fehlerhaft = false;
  for (const z of zeilen ?? []) {
    try {
      const name = z.variable?.trim();
      if (name) { const nf = variablenNameFehler(name); if (nf) throw new FormelFehler(nf); }
      const v = name ? env.variable(name) : rechne(z.formel, env);
      const w = runden(v, stellen);
      erg[z.id] = { wert: w };
      if (!z.hilfe) summe += toScaled(w, stellen);
    } catch (e) {
      erg[z.id] = { fehler: e instanceof FormelFehler ? e.message : 'Ungültiger Ansatz' };
      fehlerhaft = true;
    }
  }
  return { zeilen: erg, summe: fromScaled(summe, stellen), fehlerhaft };
}

/** Ergebnis einer Zeile ohne Bezug zu anderen Zeilen oder undefined bei fehlerhaftem Ansatz */
export function zeilenErgebnis(z: AusmassZeile): string | undefined {
  try { return berechne(z.formel); } catch { return undefined; }
}

/** Summe einer Zeilenliste (Variablen innerhalb der Liste und aus der Umgebung werden aufgelöst) */
export function ausmassSumme(zeilen: AusmassZeile[] | undefined, umgebung?: RechenUmgebung): string {
  return ausmassAuswerten(zeilen, umgebung).summe;
}

export function neueAusmassZeile(formel = '', text?: string): AusmassZeile {
  return { id: newId('am'), formel, text };
}

export function newAusmassVariable(name = '', formel = '', text?: string): AusmassVariable {
  return { id: newId('var'), name, formel, text };
}

/** Werte der Umgebungsvariablen je Variablen-ID (für Anzeige und Ausdruck) */
export function variablenWerte(umgebung: RechenUmgebung): Record<string, ZeilenWert> {
  const vars = umgebung.variablen ?? [];
  const namen = new Map<string, number>();
  for (const v of vars) { const k = v.name.trim().toLowerCase(); namen.set(k, (namen.get(k) ?? 0) + 1); }
  const a = ausmassAuswerten(vars.map((v) => ({ id: v.id, formel: v.name.trim() || '?' })), umgebung).zeilen;
  for (const v of vars) {
    const nf = variablenNameFehler(v.name.trim());
    if (nf) a[v.id] = { fehler: nf };
    else if ((namen.get(v.name.trim().toLowerCase()) ?? 0) > 1) a[v.id] = { fehler: `Variable „${v.name.trim()}“ ist mehrfach definiert` };
  }
  return a;
}

/** Einzelner Rechenansatz mit Variablen (z.B. in der Kalkulation); Ergebnis auf `stellen` Nachkommastellen */
export function formelWert(formel: string, variablen: AusmassVariable[] = [], stellen = 6): ZeilenWert {
  return ausmassAuswerten([{ id: 'f', formel }], { variablen }, stellen).zeilen.f ?? { fehler: 'Ungültiger Ansatz' };
}

/** Ist die Eingabe eine reine Zahl (dann kein Rechenansatz)? */
export const istReineZahl = (v: string) => /^\s*-?[\d.]*[,.]?\d*\s*$/.test(v) && /\d/.test(v);
