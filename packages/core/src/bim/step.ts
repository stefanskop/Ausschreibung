/**
 * Leser für ISO 10303-21 (STEP-Physical-File), die Textform von IFC-Dateien.
 * Liest nur den DATA-Abschnitt in eine Tabelle #id → Entität; Geometrie wird
 * nicht interpretiert.
 */

export type StepWert = string | number | boolean | null | StepRef | StepEnum | StepTyp | StepWert[];
export interface StepRef { ref: number }
export interface StepEnum { enum: string }
/** Typisierter Wert wie IFCLABEL('x') oder IFCAREAMEASURE(12.5) */
export interface StepTyp { typ: string; wert: StepWert }

export interface StepEntitaet { readonly id: number; readonly typ: string; readonly args: StepWert[] }

/**
 * Massengeometrie (Flächen, Punktlisten) wird bei jedem Zugriff neu gelesen statt
 * aufbewahrt: Große Modelle hätten sonst mehrere hundert MB Speicherbedarf.
 */
const NICHT_MERKEN = new Set(['IFCINDEXEDPOLYGONALFACE', 'IFCINDEXEDPOLYGONALFACEWITHVOIDS', 'IFCCARTESIANPOINTLIST3D', 'IFCCARTESIANPOINTLIST2D',
  'IFCPOLYGONALFACESET', 'IFCTRIANGULATEDFACESET', 'IFCPOLYLOOP', 'IFCFACE', 'IFCFACEOUTERBOUND', 'IFCFACEBOUND', 'IFCSTYLEDITEM']);

/** Entität, deren Parameter erst beim ersten Zugriff gelesen werden */
class Entitaet implements StepEntitaet {
  private gelesen?: StepWert[];
  constructor(readonly id: number, readonly typ: string, private roh: string, private start: number) {}
  get args(): StepWert[] {
    if (this.gelesen) return this.gelesen;
    let args: StepWert[];
    try { args = liste(this.roh, this.start)[0]; } catch (e) { throw new StepFehler(`Fehler in #${this.id}: ${(e as Error).message}`); }
    if (!NICHT_MERKEN.has(this.typ)) this.gelesen = args;
    return args;
  }
}

export interface StepDatei {
  schema: string;
  /** Name aus FILE_NAME (meist Dateiname beim Export) */
  dateiname?: string;
  /** Erzeugendes Programm aus FILE_NAME */
  programm?: string;
  entitaeten: Map<number, StepEntitaet>;
}

export class StepFehler extends Error {}

export const istRef = (w: StepWert | undefined): w is StepRef => typeof w === 'object' && w !== null && !Array.isArray(w) && 'ref' in w;
export const istEnum = (w: StepWert | undefined): w is StepEnum => typeof w === 'object' && w !== null && !Array.isArray(w) && 'enum' in w;
export const istTyp = (w: StepWert | undefined): w is StepTyp => typeof w === 'object' && w !== null && !Array.isArray(w) && 'typ' in w;

/** Dekodiert STEP-Zeichenketten (\X2\…\X0\, \X\hh, \S\c, '') */
export function stepText(roh: string): string {
  let s = roh.replace(/''/g, "'");
  s = s.replace(/\\X2\\((?:[0-9A-F]{4})+)\\X0\\/gi, (_, hex: string) => {
    let out = '';
    for (let i = 0; i < hex.length; i += 4) out += String.fromCharCode(parseInt(hex.slice(i, i + 4), 16));
    return out;
  });
  s = s.replace(/\\X4\\((?:[0-9A-F]{8})+)\\X0\\/gi, (_, hex: string) => {
    let out = '';
    for (let i = 0; i < hex.length; i += 8) out += String.fromCodePoint(parseInt(hex.slice(i, i + 8), 16));
    return out;
  });
  s = s.replace(/\\X\\([0-9A-F]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
  s = s.replace(/\\S\\(.)/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) + 128));
  s = s.replace(/\\P[A-I]\\/g, '');
  return s.replace(/\\\\/g, '\\');
}

/** Zerlegt eine Parameterliste ab Position i (zeigt auf „(“) */
function liste(s: string, start: number): [StepWert[], number] {
  const out: StepWert[] = [];
  let i = start + 1;
  const ws = () => { while (i < s.length && /\s/.test(s[i]!)) i++; };
  ws();
  if (s[i] === ')') return [out, i + 1];
  for (;;) {
    ws();
    const c = s[i];
    let w: StepWert;
    if (c === "'") {
      let j = i + 1;
      let roh = '';
      for (;;) {
        const k = s.indexOf("'", j);
        if (k < 0) throw new StepFehler('Zeichenkette nicht abgeschlossen');
        if (s[k + 1] === "'") { roh += s.slice(j, k + 2); j = k + 2; continue; }
        roh += s.slice(j, k);
        i = k + 1;
        break;
      }
      w = stepText(roh);
    } else if (c === '#') {
      const m = /^#(\d+)/.exec(s.slice(i, i + 20))!;
      w = { ref: Number(m[1]) };
      i += m[0].length;
    } else if (c === '$' || c === '*') {
      w = null;
      i++;
    } else if (c === '.') {
      const k = s.indexOf('.', i + 1);
      const e = s.slice(i + 1, k);
      w = e === 'T' ? true : e === 'F' ? false : e === 'U' ? null : { enum: e };
      i = k + 1;
    } else if (c === '(') {
      const [l, j] = liste(s, i);
      w = l;
      i = j;
    } else if (c === '"') {
      const k = s.indexOf('"', i + 1);
      w = s.slice(i + 1, k);
      i = k + 1;
    } else if (c !== undefined && /[A-Za-z]/.test(c)) {
      const m = /^[A-Za-z0-9_]+/.exec(s.slice(i, i + 80))!;
      i += m[0].length;
      ws();
      if (s[i] !== '(') throw new StepFehler(`„(“ erwartet nach ${m[0]}`);
      const [l, j] = liste(s, i);
      i = j;
      w = { typ: m[0].toUpperCase(), wert: l.length === 1 ? l[0]! : l };
    } else {
      const m = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(s.slice(i, i + 40));
      if (!m) throw new StepFehler(`Unerwartetes Zeichen „${c}“`);
      w = Number(m[0]);
      i += m[0].length;
    }
    out.push(w);
    ws();
    if (s[i] === ',') { i++; continue; }
    if (s[i] === ')') return [out, i + 1];
    throw new StepFehler(`„,“ oder „)“ erwartet, gefunden „${s[i]}“`);
  }
}

/** Teilt den Text in Anweisungen (bis „;“ außerhalb von Zeichenketten), ohne Kommentare */
function* anweisungen(text: string): Generator<string> {
  let start = 0;
  let i = 0;
  const n = text.length;
  let puffer = '';
  while (i < n) {
    const c = text[i];
    if (c === "'") {
      i++;
      while (i < n) {
        if (text[i] === "'") { if (text[i + 1] === "'") { i += 2; continue; } break; }
        i++;
      }
      i++;
      continue;
    }
    if (c === '/' && text[i + 1] === '*') {
      puffer += text.slice(start, i);
      const k = text.indexOf('*/', i + 2);
      i = k < 0 ? n : k + 2;
      start = i;
      continue;
    }
    if (c === ';') {
      yield (puffer + text.slice(start, i)).trim();
      puffer = '';
      start = i + 1;
    }
    i++;
  }
}

export function stepLesen(text: string): StepDatei {
  if (!/ISO-10303-21/.test(text.slice(0, 200))) throw new StepFehler('Keine IFC-Datei im STEP-Format (ISO-10303-21). IFC-XML und IFC-ZIP bitte als .ifc exportieren.');
  const entitaeten = new Map<number, StepEntitaet>();
  let schema = '';
  let dateiname: string | undefined;
  let programm: string | undefined;
  let imDaten = false;
  for (const a of anweisungen(text)) {
    if (!imDaten) {
      if (a.startsWith('FILE_SCHEMA')) {
        const m = /'([^']+)'/.exec(a);
        if (m) schema = m[1]!.toUpperCase();
      } else if (a.startsWith('FILE_NAME')) {
        try {
          const [l] = liste(a, a.indexOf('('));
          if (typeof l[0] === 'string') dateiname = l[0] || undefined;
          const p = [l[5], l[4]].find((x) => typeof x === 'string' && x.trim());
          if (typeof p === 'string') programm = p;
        } catch { /* Kopf optional */ }
      } else if (a === 'DATA') imDaten = true;
      continue;
    }
    if (a === 'ENDSEC') { imDaten = false; continue; }
    const m = /^#(\d+)\s*=\s*([A-Za-z0-9_]+)\s*\(/.exec(a);
    if (!m) continue;
    const id = Number(m[1]);
    entitaeten.set(id, new Entitaet(id, m[2]!.toUpperCase(), a, m[0].length - 1));
  }
  if (!entitaeten.size) throw new StepFehler('Die Datei enthält keine Daten.');
  return { schema, dateiname, programm, entitaeten };
}
