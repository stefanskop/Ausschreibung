/**
 * Weitere Seiten der „Allgemeinen Projektdaten“ (ÖNORM A 2063): zugelassene Aufschläge/Nachlässe,
 * Umsatzsteuertabelle, Ausschreibungsvarianten, Teilangebote, Zusatzangebote, Kennwerte und ständige
 * Vorbemerkungen. Die Angaben gelten je LV und gehen in Druck, Preisspiegel und Kennwertauswertung ein.
 */
import { allePositionen } from './lv-ops.js';
import { zusammenstellung } from './calc.js';
import type { Leistungsverzeichnis } from './model.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';

export interface UstGruppe {
  /** Kennzeichen 0–9 (0 = Normalsteuersatz) */
  gruppe: string;
  prozent: string;
  bezeichnung?: string;
}

export interface Teilangebot {
  nr: string;
  bezeichnung: string;
  /** Leistungsgruppen, die zum Teilangebot gehören */
  lgs: string[];
}

export interface Kennwert {
  bezeichnung: string;
  wert: string;
  einheit?: string;
}

export interface ErweiterteProjektdaten {
  /** Zugelassene Aufschläge/Nachlässe im Angebot */
  zugelassen?: { gesamt?: boolean; leistungsgruppen?: boolean; positionen?: boolean; aufschlaege?: boolean; bemerkung?: string };
  ustTabelle?: UstGruppe[];
  /** Bezeichnungen der Ausschreibungsvarianten 1–9 */
  varianten?: { nr: string; bezeichnung: string }[];
  teilangebote?: Teilangebot[];
  /** Zusatzangebote: Alternativ- und Abänderungsangebote */
  zusatzangebote?: { alternativ?: boolean; abaenderung?: boolean; nurMitHauptangebot?: boolean; bemerkung?: string };
  kennwerte?: Kennwert[];
  staendigeVorbemerkungen?: string;
}

export const STANDARD_UST: UstGruppe[] = [{ gruppe: '0', prozent: '20', bezeichnung: 'Normalsteuersatz' }];

/** Umsatzsteuertabelle des LV (ohne Eintrag: 20 % Normalsteuersatz) */
export function ustTabelle(lv: Leistungsverzeichnis): UstGruppe[] {
  return lv.projektdaten?.ustTabelle?.length ? lv.projektdaten.ustTabelle : STANDARD_UST;
}

/** Im LV verwendete Variantennummern (Wahl- und Normalpositionen einer Variante) mit Anzahl der Positionen */
export function variantenImLv(lv: Leistungsverzeichnis): { nr: string; positionen: number; bezeichnung?: string }[] {
  const n = new Map<string, number>();
  for (const k of allePositionen(lv)) {
    const v = k.pos.variantennummer?.trim();
    if (v && v !== '0') n.set(v, (n.get(v) ?? 0) + 1);
  }
  const bez = new Map((lv.projektdaten?.varianten ?? []).map((x) => [x.nr, x.bezeichnung]));
  const alle = new Set([...n.keys(), ...bez.keys()]);
  return [...alle].sort().map((nr) => ({ nr, positionen: n.get(nr) ?? 0, bezeichnung: bez.get(nr) }));
}

/** Kosten je Kennwert (LV-Summe netto ÷ Kennwert), z.B. € je m² BGF */
export function kennwertAuswertung(lv: Leistungsverzeichnis): { bezeichnung: string; wert: string; einheit?: string; jeEinheit?: string }[] {
  const summe = toScaled(zusammenstellung(lv).leistungssumme ?? '0', 2);
  return (lv.projektdaten?.kennwerte ?? []).map((k) => {
    const w = toScaled(k.wert || '0', 3);
    return { ...k, jeEinheit: w > 0n ? fromScaled(divRound(summe * 1000n, w), 2) : undefined };
  });
}

/** Teilangebot, zu dem eine Leistungsgruppe gehört */
export function teilangebotVonLg(lv: Leistungsverzeichnis, lgNr: string): Teilangebot | undefined {
  return lv.projektdaten?.teilangebote?.find((t) => t.lgs.includes(lgNr));
}

/** Entfernt leere Angaben, damit das LV keine leeren Objekte mitführt */
export function projektdatenBereinigen(p: ErweiterteProjektdaten | undefined): ErweiterteProjektdaten | undefined {
  if (!p) return undefined;
  const n: ErweiterteProjektdaten = { ...p };
  if (n.zugelassen && !Object.values(n.zugelassen).some(Boolean)) delete n.zugelassen;
  if (n.zusatzangebote && !Object.values(n.zusatzangebote).some(Boolean)) delete n.zusatzangebote;
  for (const k of ['ustTabelle', 'varianten', 'teilangebote', 'kennwerte'] as const) if (!n[k]?.length) delete n[k];
  if (!n.staendigeVorbemerkungen?.trim()) delete n.staendigeVorbemerkungen;
  return Object.keys(n).length ? n : undefined;
}
