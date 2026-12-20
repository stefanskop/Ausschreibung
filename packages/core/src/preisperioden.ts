/**
 * Preisgleitung nach Preisperioden und Indexgruppen (Gegenstück zu „Preisperioden bestimmen“ und
 * „Indexgruppen festlegen“ des Originals).
 *
 * - Jede Position trägt eine Indexgruppe (IGr, bis zu 2 Zeichen, z.B. „05“).
 * - Eine Preisperiode (PP) gilt ab ihrem Beginn-LZ (Leistungszeitraum JJJJ-MM wie in ÖNORM B 2114);
 *   zwischenliegende Leistungszeiträume gehören zur letzten vorher begonnenen Periode.
 * - Je Periode, Indexgruppe und Preisanteil (Lohn/Sonstiges) wird ein Indexwert eingetragen.
 * - „Erste Preisperiode 0“: PP 0 ist die Urpreisbasis (ihre Indexwerte sind die Basis, keine Umrechnung).
 *   „Erste Preisperiode 1“: die Basiswerte stehen getrennt (urwerte), schon PP 1 wird umgerechnet.
 * - Änderung = Index / Basis − 1 (100,00 → 103,55 = 3,55 %). Liegt der Betrag der Änderung nicht über dem
 *   Schwellenwert, entfällt die Umrechnung für diese Periode, Gruppe und diesen Anteil.
 * - Mehrbetrag je Position und Periode = Menge × (Lohnanteil × Änderung Lohn + Sonstiges × Änderung Sonstiges).
 *   Positionen ohne Preisanteile werden zur Gänze nach dem Index „Sonstiges“ umgerechnet.
 */
import type { Leistungsverzeichnis } from './model.js';
import type { Preisgleitung } from './rechnungswesen.js';
import { allePositionen } from './lv-ops.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';

export interface Indexwerte { lohn?: string; sonstiges?: string }

export interface Preisperiode {
  id: string;
  /** Freie Bezeichnung, sonst „PP n“ */
  bezeichnung?: string;
  /** Erster zugehöriger Leistungszeitraum (JJJJ-MM) */
  beginnLz: string;
  /** Indexgruppe → Indexwerte je Anteil */
  werte: Record<string, Indexwerte>;
}

export type PreisAnteil = 'lohn' | 'sonstiges';

export const preisperiodenAktiv = (pg?: Preisgleitung): pg is Preisgleitung & { perioden: Preisperiode[] } =>
  !!pg?.aktiv && !!pg.perioden?.length;

/** Perioden nach Beginn-LZ sortiert */
export const periodenSortiert = (pg: Preisgleitung): Preisperiode[] => [...(pg.perioden ?? [])].sort((a, b) => a.beginnLz.localeCompare(b.beginnLz));

export function ppBezeichnung(pg: Preisgleitung, i: number): string {
  const p = periodenSortiert(pg)[i];
  return p?.bezeichnung?.trim() || `PP ${i + (pg.erstePreisperiode ?? 0)}`;
}

/** Index der Preisperiode eines Leistungszeitraums (vor der ersten Periode: erste Periode) */
export function ppFuerLz(pg: Preisgleitung, lz: string | undefined): number {
  const pp = periodenSortiert(pg);
  if (!lz) return pp.length - 1;
  let i = 0;
  pp.forEach((p, n) => { if (p.beginnLz <= lz) i = n; });
  return i;
}

/** Basiswerte (Urpreisbasis) einer Indexgruppe */
export function basisWerte(pg: Preisgleitung, igr: string): Indexwerte | undefined {
  if ((pg.erstePreisperiode ?? 0) === 1) return pg.urwerte?.[igr];
  return periodenSortiert(pg)[0]?.werte[igr];
}

/** Indexgruppen, die in Perioden oder Basis vorkommen */
export function indexgruppen(pg: Preisgleitung): string[] {
  const s = new Set<string>(Object.keys(pg.urwerte ?? {}));
  for (const p of pg.perioden ?? []) for (const k of Object.keys(p.werte)) s.add(k);
  return [...s].sort();
}

/** Änderung (und wirksame Änderung nach Schwellenwert) in Prozent mit 4 Nachkommastellen */
export function ppAenderung(pg: Preisgleitung, i: number, igr: string, anteil: PreisAnteil): { aenderungProzent?: string; wirksamProzent?: string; fehler?: string } {
  const pp = periodenSortiert(pg)[i];
  if (!pp) return { fehler: 'Preisperiode fehlt' };
  if (i === 0 && (pg.erstePreisperiode ?? 0) === 0) return { aenderungProzent: '0', wirksamProzent: '0' };
  const basis = basisWerte(pg, igr)?.[anteil];
  const wert = pp.werte[igr]?.[anteil];
  const name = `IGr ${igr} ${anteil === 'lohn' ? 'Lohn' : 'Sonstiges'}`;
  if (!basis) return { fehler: `${name}: kein Basiswert` };
  if (!wert) return { fehler: `${name}: kein Indexwert für ${ppBezeichnung(pg, i)}` };
  const b = toScaled(basis, 4);
  if (b === 0n) return { fehler: `${name}: Basiswert 0` };
  const aend = divRound((toScaled(wert, 4) - b) * 1_000_000n, b);
  const schwelle = toScaled(pg.schwelleProzent ?? '0', 4);
  const wirksam = (aend < 0n ? -aend : aend) > schwelle ? aend : 0n;
  return { aenderungProzent: fromScaled(aend, 4), wirksamProzent: fromScaled(wirksam, 4) };
}

export interface PpPositionsDaten {
  igr?: string;
  ep?: string;
  lohn?: string;
  sonstiges?: string;
}

/** Mengen (Skala 3) je Preisperiode aus Mengen je Leistungszeitraum */
export function mengenJePp(pg: Preisgleitung, jeLz: Map<string, bigint>): bigint[] {
  const out = periodenSortiert(pg).map(() => 0n);
  for (const [lz, m] of jeLz) { const i = ppFuerLz(pg, lz || undefined); if (i >= 0) out[i] = (out[i] ?? 0n) + m; }
  return out;
}

/** Mehr-/Minderbetrag (Skala 2) einer Position aus ihren Mengen je Preisperiode */
export function ppBetragPosition(pg: Preisgleitung, d: PpPositionsDaten, mengen: bigint[], fehler: string[]): bigint {
  const igr = d.igr ?? pg.standardIndexgruppe;
  let summe = 0n;
  mengen.forEach((m, i) => {
    if (m === 0n) return;
    if (i === 0 && (pg.erstePreisperiode ?? 0) === 0) return;
    if (!igr) { const f = 'Positionen ohne Indexgruppe'; if (!fehler.includes(f)) fehler.push(f); return; }
    const anteile: [PreisAnteil, string | undefined][] = d.lohn !== undefined || d.sonstiges !== undefined
      ? [['lohn', d.lohn], ['sonstiges', d.sonstiges]]
      : [['sonstiges', d.ep]];
    for (const [anteil, preis] of anteile) {
      if (!preis || toScaled(preis, 2) === 0n) continue;
      const ae = ppAenderung(pg, i, igr, anteil);
      if (ae.fehler) { if (!fehler.includes(ae.fehler)) fehler.push(ae.fehler); continue; }
      // Menge (3) × Preis (2) = Skala 5; × Prozent (4) / 100 → Skala 2
      summe += divRound(m * toScaled(preis, 2) * toScaled(ae.wirksamProzent!, 4), 1_000_000_000n);
    }
  });
  return summe;
}

/** Leistungszeitraum-Schlüssel einer Rechnung (für Mengen ohne eigene Aufteilung) */
export const lzVonRechnung = (r: { preisgleitungMonat?: string; leistungBis?: string; datum?: string }): string => {
  const m = (d?: string) => (d && /^\d{4}-\d{2}/.test(d) ? d.slice(0, 7) : undefined);
  return r.preisgleitungMonat ?? m(r.leistungBis) ?? m(r.datum) ?? '';
};

/** Indexgruppe für Positionen festlegen (Bereich von/bis nach Positionsnummer oder Leistungsgruppen); leer = entfernen */
export function indexgruppeFestlegen(lv: Leistungsverzeichnis, igr: string, bereich: { von?: string; bis?: string; lgs?: string[]; nurLeere?: boolean } = {}): number {
  const wert = igr.trim().slice(0, 2);
  let n = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    if (bereich.lgs?.length && !bereich.lgs.includes(k.lg.nr)) continue;
    const nr = k.nr + (k.pos.mfv ?? '');
    if (bereich.von && nr < bereich.von) continue;
    if (bereich.bis && nr > bereich.bis && !nr.startsWith(bereich.bis)) continue;
    if (bereich.nurLeere && k.pos.indexgruppe) continue;
    if (wert) k.pos.indexgruppe = wert; else delete k.pos.indexgruppe;
    n++;
  }
  return n;
}
