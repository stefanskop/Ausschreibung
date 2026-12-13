/**
 * Wahlpositionen, Varianten und Aufzahlungen (ÖNORM A 2063 / B 2063).
 *
 * - Eine Wahlposition gehört über das Zuordnungskennzeichen (ZZ) zu einer Gruppe
 *   von Normalpositionen und trägt eine Variantennummer 1–9. Sie zählt nicht zur
 *   Angebotssumme.
 * - Die Variantenzusammenstellung ersetzt je ZZ die Normalpositionen durch die
 *   Wahlpositionen der gewählten Variante.
 * - Aufzahlungen (Az) sind normale Positionen, die sich im Text auf eine
 *   Bezugsposition beziehen.
 */
import { positionsbetrag, zaehltZurSumme } from './calc.js';
import { addFolgeposition, addPosition, allePositionen, findPosition } from './lv-ops.js';
import type { Leistungsverzeichnis, Position, RichText } from './model.js';
import { fromScaled, toScaled } from './util/decimal.js';

const ZEICHEN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Nächstes freies Zuordnungskennzeichen ("01", "02", …) */
export function naechstesZz(lv: Leistungsverzeichnis): string {
  const belegt = new Set<string>();
  for (const { pos } of allePositionen(lv)) if (pos.zz) belegt.add(pos.zz);
  for (let i = 1; i < 36 * 36; i++) {
    const zz = ZEICHEN[Math.floor(i / 36)]! + ZEICHEN[i % 36]!;
    if (!belegt.has(zz)) return zz;
  }
  throw new Error('Keine freien Zuordnungskennzeichen mehr.');
}

function kopieAls(p: Position, data: Partial<Position>): Partial<Position> {
  const { id: _id, ftnr: _ftnr, typ: _typ, ...rest } = structuredClone(p);
  return { ...rest, herkunftskennzeichen: 'Z', einheitspreis: undefined, preisanteilLohn: undefined, preisanteilSonstiges: undefined, ...data };
}

/** Legt eine Position direkt hinter der Bezugsposition an (Folgeposition im selben Grundtext, sonst neuer Grundtext). */
function nebenAnlegen(lv: Leistungsverzeichnis, bezugId: string, data: Partial<Position>): Position | undefined {
  const k = findPosition(lv, bezugId);
  if (!k) return undefined;
  if (k.pos.typ === 'folgeposition') return addFolgeposition(k.gt, data);
  const { gt, pos } = addPosition(k.ulg, { ...data, typ: 'ungeteilteposition', ftnr: undefined });
  if (k.gt.grundtext) gt.grundtext = structuredClone(k.gt.grundtext);
  return pos;
}

/**
 * Legt zu einer Normalposition eine Wahlposition an. Die Normalposition erhält
 * (falls noch nicht vorhanden) ein Zuordnungskennzeichen; die Wahlposition die
 * nächste freie Variantennummer dieser Gruppe.
 */
export function wahlpositionAnlegen(lv: Leistungsverzeichnis, bezugId: string): Position | undefined {
  const k = findPosition(lv, bezugId);
  if (!k) return undefined;
  if (k.pos.positionsart === 'wahlposition' || k.pos.positionsart === 'eventualposition') {
    throw new Error('Eine Wahlposition kann nur zu einer Normalposition angelegt werden.');
  }
  if (!k.pos.zz) k.pos.zz = naechstesZz(lv);
  const zz = k.pos.zz;
  const belegt = new Set<string>();
  for (const { pos } of allePositionen(lv)) if (pos.zz === zz && pos.positionsart === 'wahlposition') belegt.add(pos.variantennummer ?? '');
  const v = '123456789'.split('').find((x) => !belegt.has(x));
  if (!v) throw new Error(`Gruppe ${zz} hat bereits 9 Varianten.`);
  return nebenAnlegen(lv, bezugId, kopieAls(k.pos, {
    positionsart: 'wahlposition', zz, variantennummer: v,
    stichwort: `${k.pos.stichwort ?? k.pos.stichwortKurz ?? ''} (Wahl ${v})`.trim(),
    stichwortKurz: undefined, stichwortLuecke: undefined,
  }));
}

/** Legt eine Aufzahlungsposition (Az) zur Bezugsposition an. */
export function aufzahlungAnlegen(lv: Leistungsverzeichnis, bezugId: string): Position | undefined {
  const k = findPosition(lv, bezugId);
  if (!k) return undefined;
  const sw = k.pos.stichwort ?? k.pos.stichwortKurz ?? '';
  const langtext: RichText = [{
    tag: 'p',
    children: [`Aufzahlung (Az) auf Position ${k.nr}${k.pos.mfv ?? ''} (${sw}) für `, { tag: 'bl', children: [] }, '.'],
  }];
  return nebenAnlegen(lv, bezugId, {
    stichwort: `Az ${sw}`.slice(0, 60), stichwortKurz: undefined, stichwortLuecke: undefined,
    langtext, herkunftskennzeichen: 'Z', einheit: k.pos.einheit, menge: k.pos.menge,
    positionsart: 'normalposition', zz: undefined, variantennummer: undefined,
  });
}

export interface Variante {
  zz: string;
  variantennummer: string;
  /** Wahlpositionen dieser Variante (Positionsnummern) */
  positionen: string[];
  /** Summe der ersetzten Normalpositionen der Gruppe */
  normalSumme: string;
  /** Summe der Wahlpositionen */
  wahlSumme: string;
  /** Leistungssumme, wenn diese Variante statt der Normalausführung beauftragt wird */
  leistungssumme: string;
  differenz: string;
}

/** Variantenzusammenstellung: je ZZ und Variantennummer die Auswirkung auf die Leistungssumme. */
export function variantenzusammenstellung(lv: Leistungsverzeichnis): Variante[] {
  let ls = 0n;
  const normal = new Map<string, bigint>();
  const wahl = new Map<string, { summe: bigint; positionen: string[] }>();
  for (const { pos, nr } of allePositionen(lv)) {
    const b = toScaled(positionsbetrag(pos) ?? '0', 2);
    if (zaehltZurSumme(pos)) {
      ls += b;
      if (pos.zz) normal.set(pos.zz, (normal.get(pos.zz) ?? 0n) + b);
    } else if (pos.positionsart === 'wahlposition' && pos.zz) {
      const key = `${pos.zz}|${pos.variantennummer ?? ''}`;
      const w = wahl.get(key) ?? { summe: 0n, positionen: [] };
      w.summe += b;
      w.positionen.push(nr + (pos.mfv ?? ''));
      wahl.set(key, w);
    }
  }
  return [...wahl.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, w]) => {
      const [zz, v] = key.split('|') as [string, string];
      const n = normal.get(zz) ?? 0n;
      const summe = ls - n + w.summe;
      return {
        zz, variantennummer: v, positionen: w.positionen,
        normalSumme: fromScaled(n, 2), wahlSumme: fromScaled(w.summe, 2),
        leistungssumme: fromScaled(summe, 2), differenz: fromScaled(summe - ls, 2),
      };
    });
}
