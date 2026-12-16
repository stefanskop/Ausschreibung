/**
 * Berechnungen: Positionsbeträge, Summen je ULG/LG/LV, Zusammenstellung.
 */
import type { Leistungsgruppe, Leistungsverzeichnis, Position, Unterleistungsgruppe } from './model.js';
import { betrag, fromScaled, toScaled } from './util/decimal.js';

/** Eventual- und Wahlpositionen zählen nicht zur Angebotssumme (ÖNORM-Konvention). */
export function zaehltZurSumme(p: Position): boolean {
  const art = p.positionsart ?? 'normalposition';
  return art !== 'eventualposition' && art !== 'wahlposition';
}

export function positionsbetrag(p: Position): string | undefined {
  if (p.einheitspreis === undefined || p.einheitspreis === '') return undefined;
  return betrag(p.menge, p.einheitspreis);
}

function sumPositions(positions: Position[]): string {
  let total = 0n;
  for (const p of positions) {
    if (!zaehltZurSumme(p)) continue;
    const b = positionsbetrag(p);
    if (b) total += toScaled(b, 2);
  }
  return fromScaled(total, 2);
}

export function ulgSumme(ulg: Unterleistungsgruppe): string {
  return sumPositions(ulg.grundtexte.flatMap((g) => g.positionen));
}

export function lgSumme(lg: Leistungsgruppe): string {
  return sumPositions(lg.ulgs.flatMap((u) => u.grundtexte.flatMap((g) => g.positionen)));
}

export interface Zusammenstellung {
  leistungsgruppen: { nr: string; ueberschrift: string; summe: string }[];
  leistungssumme: string;
  nachlassProzent: string;
  nachlassBetrag: string;
  gesamtpreisNetto: string;
  ustProzent: string;
  ust: string;
  angebotspreisBrutto: string;
}

export function zusammenstellung(
  lv: Leistungsverzeichnis,
  { nachlassProzent = '0', ustProzent = '20' }: { nachlassProzent?: string; ustProzent?: string } = {},
): Zusammenstellung {
  const lgs = lv.leistungsgruppen.map((lg) => ({ nr: lg.nr, ueberschrift: lg.ueberschrift ?? '', summe: lgSumme(lg) }));
  const ls = lgs.reduce((acc, l) => acc + toScaled(l.summe, 2), 0n);
  // Prozentsätze mit 3 Nachkommastellen
  const nl = -roundDiv(ls * toScaled(nachlassProzent, 3), 100_000n);
  const netto = ls + nl;
  const ust = roundDiv(netto * toScaled(ustProzent, 3), 100_000n);
  return {
    leistungsgruppen: lgs,
    leistungssumme: fromScaled(ls, 2),
    nachlassProzent,
    nachlassBetrag: fromScaled(nl, 2),
    gesamtpreisNetto: fromScaled(netto, 2),
    ustProzent,
    ust: fromScaled(ust, 2),
    angebotspreisBrutto: fromScaled(netto + ust, 2),
  };
}

function roundDiv(a: bigint, b: bigint): bigint {
  const neg = a < 0n;
  const q = ((neg ? -a : a) * 2n + b) / (b * 2n);
  return neg ? -q : q;
}

/** Statistik für Übersichten/Tests */
export function statistik(lv: Leistungsverzeichnis) {
  let ulgs = 0, grundtexte = 0, positionen = 0, mitMenge = 0, eventual = 0;
  for (const lg of lv.leistungsgruppen) for (const u of lg.ulgs) {
    ulgs++;
    for (const g of u.grundtexte) {
      grundtexte++;
      for (const p of g.positionen) {
        positionen++;
        if (p.menge !== undefined) mitMenge++;
        if (p.positionsart === 'eventualposition') eventual++;
      }
    }
  }
  return { leistungsgruppen: lv.leistungsgruppen.length, ulgs, grundtexte, positionen, mitMenge, eventual };
}

/** Prüfsummen LV-Mengen je Leistungsgruppe: alle Positionsmengen und davon die nicht auszuwerfenden (Eventual-, Wahlpositionen) */
export interface PruefsummenZeile { lg: string; ueberschrift: string; summe: string; nichtAuszuwerfen: string; positionen: number }
export function pruefsummenLvMengen(lv: Leistungsverzeichnis): { zeilen: PruefsummenZeile[]; summe: string; nichtAuszuwerfen: string } {
  let gs = 0n, gn = 0n;
  const zeilen = lv.leistungsgruppen.map((lg) => {
    let s = 0n, n = 0n, anzahl = 0;
    for (const u of lg.ulgs) for (const g of u.grundtexte) for (const p of g.positionen) {
      if (p.menge === undefined) continue;
      const m = toScaled(p.menge, 3);
      s += m; anzahl++;
      if (!zaehltZurSumme(p)) n += m;
    }
    gs += s; gn += n;
    return { lg: lg.nr, ueberschrift: lg.ueberschrift ?? '', summe: fromScaled(s, 3), nichtAuszuwerfen: fromScaled(n, 3), positionen: anzahl };
  });
  return { zeilen, summe: fromScaled(gs, 3), nichtAuszuwerfen: fromScaled(gn, 3) };
}
