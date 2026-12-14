/**
 * Listen für die Ausschreibung: wesentliche Positionen, Zusatzpositionen (frei formuliert),
 * Lückentexte, Schuttmassenberechnung nach Stoffgruppen; Mengen umrechnen.
 */
import { zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import type { Leistungsverzeichnis, Position, RichNode, RichText } from './model.js';
import { textContent } from './richtext.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

const stichwortVon = (p: Position) => p.stichwort ?? [p.stichwortKurz, p.stichwortLuecke].filter(Boolean).join(' ');

export interface ListenPosition {
  key: string;
  lg: string;
  stichwort: string;
  einheit?: string;
  menge?: string;
  positionsart?: string;
}

const zeile = (k: { nr: string; lg: { nr: string }; pos: Position }): ListenPosition => ({
  key: positionsSchluessel(k.nr, k.pos.mfv), lg: k.lg.nr, stichwort: stichwortVon(k.pos), einheit: k.pos.einheit, menge: k.pos.menge, positionsart: k.pos.positionsart,
});

/** Als wesentlich gekennzeichnete Positionen (ÖNORM-Positionszusatz „wesentliche Position“) */
export function wesentlichePositionen(lv: Leistungsverzeichnis): ListenPosition[] {
  return [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined && k.pos.positionsart === 'wesentlicheposition').map(zeile);
}

/** Frei formulierte Positionen (Herkunftskennzeichen Z) */
export function zusatzpositionen(lv: Leistungsverzeichnis): ListenPosition[] {
  return [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined && k.pos.herkunftskennzeichen?.toUpperCase() === 'Z').map(zeile);
}

export type LueckenArt = 'ausschreiber' | 'bieter' | 'bieter-optional';
export const LUECKEN_ARTEN: Record<LueckenArt, string> = { ausschreiber: 'Ausschreiberlücke', bieter: 'Bieterlücke', 'bieter-optional': 'Bieterlücke (optional)' };

export interface LueckenZeile extends ListenPosition {
  luecken: { art: LueckenArt; text: string }[];
}

function lueckenSammeln(rt: RichText | undefined, out: LueckenZeile['luecken']) {
  const walk = (nodes: RichNode[]) => {
    for (const n of nodes) {
      if (typeof n === 'string') continue;
      const art: LueckenArt | undefined = n.tag === 'al' ? 'ausschreiber' : n.tag === 'bl' ? 'bieter' : n.tag === 'blo' ? 'bieter-optional' : undefined;
      if (art) out.push({ art, text: textContent(n.children).replace(/\s+/g, ' ').trim() });
      else walk(n.children);
    }
  };
  walk(rt ?? []);
}

/** Alle Positionen mit Lückentexten und deren Inhalt (leer = noch offen) */
export function lueckentexte(lv: Leistungsverzeichnis): LueckenZeile[] {
  const out: LueckenZeile[] = [];
  for (const k of allePositionen(lv)) {
    const luecken: LueckenZeile['luecken'] = [];
    lueckenSammeln(k.gt.grundtext?.langtext, luecken);
    lueckenSammeln(k.pos.langtext, luecken);
    if (k.pos.stichwortLuecke) luecken.push({ art: 'ausschreiber', text: k.pos.stichwortLuecke });
    if (luecken.length) out.push({ ...zeile(k), luecken });
  }
  return out;
}

export interface SchuttGruppe {
  stoffgruppe: string;
  faktor?: string;
  einheit?: string;
  positionen: (ListenPosition & { masse?: string })[];
  /** Mengensumme je Positionseinheit */
  mengen: Record<string, string>;
  /** Σ Menge × Faktor (nur mit Faktor) */
  masse?: string;
}

/** Schuttmassenberechnung: Positionsmengen je Stoffgruppe, mit Faktor umgerechnet in die Masse der Stoffgruppe */
export function schuttmassen(lv: Leistungsverzeichnis): SchuttGruppe[] {
  const gruppen = new Map<string, SchuttGruppe & { _m: Map<string, bigint>; _s: bigint }>();
  for (const k of allePositionen(lv)) {
    const sg = k.pos.stoffgruppe?.trim();
    if (!sg || k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const def = lv.stoffgruppen?.[sg];
    let g = gruppen.get(sg);
    if (!g) { g = { stoffgruppe: sg, faktor: def?.faktor, einheit: def?.einheit, positionen: [], mengen: {}, _m: new Map(), _s: 0n }; gruppen.set(sg, g); }
    const m = toScaled(k.pos.menge ?? '0', 3);
    g._m.set(k.pos.einheit, (g._m.get(k.pos.einheit) ?? 0n) + m);
    let masse: string | undefined;
    if (def?.faktor) { const x = divRound(m * toScaled(def.faktor, 4), 10n ** 4n); g._s += x; masse = fromScaled(x, 3); }
    g.positionen.push({ ...zeile(k), ...(masse ? { masse } : {}) });
  }
  return [...gruppen.values()].sort((a, b) => a.stoffgruppe.localeCompare(b.stoffgruppe, 'de', { numeric: true })).map(({ _m, _s, ...g }) => ({
    ...g, mengen: Object.fromEntries([..._m].map(([e, v]) => [e, fromScaled(v, 3)])), ...(g.faktor ? { masse: fromScaled(_s, 3) } : {}),
  }));
}

export interface MengenUmrechnenOptionen {
  /** Prozent (z.B. „10“ für +10 %) oder Faktor */
  art: 'prozent' | 'faktor';
  wert: string;
  /** Nachkommastellen der neuen Mengen (Standard 3; 0 = auf ganze Einheiten) */
  stellen?: number;
  /** Aufrunden statt kaufmännisch runden */
  aufrunden?: boolean;
  lgs?: string[];
}

/** Rechnet die Ausschreibungsmengen um. Positionen mit Mengenermittlung bleiben unverändert (ihre Menge kommt aus dem Ansatz). */
export function mengenUmrechnen(lv: Leistungsverzeichnis, o: MengenUmrechnenOptionen): { zeilen: { key: string; stichwort: string; alt: string; neu: string }[]; mitMengenermittlung: string[] } {
  // Faktor mit 6 Nachkommastellen; Prozent: 1 + p/100
  const f = o.art === 'prozent' ? 10n ** 6n + toScaled(o.wert, 6) / 100n : toScaled(o.wert, 6);
  const nenner = 10n ** 6n;
  const stellen = Math.max(0, Math.min(3, o.stellen ?? 3));
  const schritt = 10n ** BigInt(3 - stellen);
  const zeilen: { key: string; stichwort: string; alt: string; neu: string }[] = [];
  const mitMengenermittlung: string[] = [];
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || k.pos.menge === undefined) continue;
    if (o.lgs?.length && !o.lgs.includes(k.lg.nr)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (k.pos.mengenermittlung?.length) { mitMengenermittlung.push(key); continue; }
    const alt = toScaled(k.pos.menge, 3);
    const roh = alt * f; // Skala 3 + 6
    let neu = divRound(roh, nenner * schritt);
    if (o.aufrunden && neu * nenner * schritt < roh) neu += 1n;
    neu *= schritt;
    if (neu === alt) continue;
    k.pos.menge = fromScaled(neu, 3);
    zeilen.push({ key, stichwort: stichwortVon(k.pos), alt: fromScaled(alt, 3), neu: k.pos.menge });
  }
  return { zeilen, mitMengenermittlung };
}
