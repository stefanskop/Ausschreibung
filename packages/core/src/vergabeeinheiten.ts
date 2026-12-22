/**
 * Vergabeeinheiten (Pakete): Ein Gesamt-LV wird nach Leistungsgruppen auf mehrere Vergaben aufgeteilt.
 *
 * Je Vergabeeinheit entsteht ein eigenes Ausschreibungs-LV mit Bezug zum Gesamt-LV. Die Übersicht stellt Budget,
 * Kostenberechnung, Vergabesumme, Rest und Abrechnung gegenüber. Die Stände kommen aus den gespeicherten LVs
 * (Bezug `vergabeeinheit` bzw. `ausschreibungId`), im Gesamt-LV steht nur die Aufteilung.
 */
import { abrechnungsstand } from './abrechnung.js';
import { zusammenstellung } from './calc.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import { fromScaled, toScaled } from './util/decimal.js';
import { aufLgsBeschraenken, preisspiegel, vergebbareLgs } from './vergabe.js';

export interface Vergabeeinheit {
  id: string;
  /** Nummer der Vergabeeinheit, z.B. „VE 01“ */
  nr: string;
  bezeichnung: string;
  /** Leistungsgruppen des Gesamt-LV */
  lgs: string[];
  /** Budget netto */
  budget?: string;
  /** Geplanter Vergabetermin (JJJJ-MM-TT) */
  termin?: string;
  /** Kostengruppe nach ÖNORM B 1801-1 (Standard: Kostengruppe des Gesamt-LV) */
  kostengruppe?: string;
}

/** Bezug eines Paket-LV zum Gesamt-LV */
export interface Vergabeeinheitsbezug {
  gesamtLvId: string;
  einheitId: string;
  lgs: string[];
}

export type VergabeeinheitStatus = 'geplant' | 'ausgeschrieben' | 'angebote' | 'teilvergeben' | 'vergeben';
export const VERGABEEINHEIT_STATUS: Record<VergabeeinheitStatus, string> = {
  geplant: 'geplant', ausgeschrieben: 'ausgeschrieben', angebote: 'Angebote liegen vor', teilvergeben: 'teilweise vergeben', vergeben: 'vergeben',
};

export interface VergabeeinheitZeile {
  einheit: Vergabeeinheit;
  status: VergabeeinheitStatus;
  /** Summe der geschätzten Preise (Paket-LV, sonst Gesamt-LV) */
  berechnet: string;
  /** Günstigstes gewertetes Angebot, solange nicht vergeben */
  bestesAngebot?: { name: string; netto: string };
  /** Auftragssummen inkl. beauftragter Nachträge */
  vergeben: string;
  /** Davon beauftragte Nachträge (vor Nachlass) */
  nachtraege: string;
  /** Kostenberechnung der noch nicht vergebenen Leistungsgruppen */
  offen: string;
  /** Budget − Vergabesumme − noch nicht vergebene Kostenberechnung (negativ = Überschreitung) */
  rest?: string;
  abgerechnet: string;
  /** Ausschreibungs-LV des Pakets */
  lvId?: string;
  auftraege: { lvId: string; bezeichnung: string; summe: string; abgerechnet: string }[];
}

export interface VergabeeinheitenStand {
  zeilen: VergabeeinheitZeile[];
  summe: { budget: string; berechnet: string; vergeben: string; offen: string; rest: string; abgerechnet: string };
  /** Leistungsgruppen ohne Vergabeeinheit */
  ohneEinheit: { lg: string; ueberschrift: string; summe: string }[];
  /** Leistungsgruppen in mehreren Vergabeeinheiten */
  doppelt: string[];
  /** Aufträge aus dem Gesamt-LV, die nicht genau einer Vergabeeinheit zuzuordnen sind */
  uebergreifend: { lvId: string; bezeichnung: string; summe: string }[];
}

const bezeichnungVon = (lv: Leistungsverzeichnis) => [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ') || 'LV';

/** Neue Vergabeeinheit mit der nächsten freien Nummer */
export function neueVergabeeinheit(lv: Leistungsverzeichnis, bezeichnung = '', lgs: string[] = []): Vergabeeinheit {
  const max = Math.max(0, ...(lv.vergabeeinheiten ?? []).map((v) => Number(/\d+/.exec(v.nr)?.[0] ?? 0)));
  return { id: newId('ve'), nr: `VE ${String(max + 1).padStart(2, '0')}`, bezeichnung, lgs };
}

/** Ausschreibungs-LV einer Vergabeeinheit: nur deren Leistungsgruppen, geschätzte Preise bleiben erhalten */
export function vergabeeinheitLv(lv: Leistungsverzeichnis, einheitId: string): Leistungsverzeichnis {
  if (lv.art !== 'ausschreibungs-lv') throw new Error('Vergabeeinheiten gibt es nur bei Ausschreibungs-LVs.');
  const e = lv.vergabeeinheiten?.find((x) => x.id === einheitId);
  if (!e) throw new Error('Vergabeeinheit nicht gefunden. Bitte das LV zuerst speichern.');
  const neu = structuredClone(lv);
  neu.id = newId('lv');
  for (const f of ['vergabe', 'abrechnung', 'vergabeeinheiten', 'externeId', 'bim', 'planung', 'controlling', 'nuAnfragen', 'ausschreibungId'] as const) delete neu[f];
  aufLgsBeschraenken(neu, e.lgs);
  neu.vergabeeinheit = { gesamtLvId: lv.id, einheitId: e.id, lgs: [...e.lgs] };
  neu.kenndaten.lvBezeichnung = `${e.nr} ${e.bezeichnung}`.trim().slice(0, 60);
  if (e.kostengruppe) neu.kostengruppe = e.kostengruppe;
  neu.quelle = { ...(neu.quelle ?? { format: 'NEU' }), dateiname: undefined };
  return neu;
}

/** Stand aller Vergabeeinheiten; `lvs` = LVs desselben Projekts */
export function vergabeeinheitenStand(lv: Leistungsverzeichnis, lvs: Leistungsverzeichnis[]): VergabeeinheitenStand {
  const einheiten = lv.vergabeeinheiten ?? [];
  const jeLg = new Map(zusammenstellung(lv).leistungsgruppen.map((l) => [l.nr, l]));
  const direkte = lvs.filter((l) => l.art === 'angebots-lv' && l.ausschreibungId === lv.id);
  const verwendet = new Set<string>();
  const auftragVon = (l: Leistungsverzeichnis) => {
    const a = abrechnungsstand(l);
    return { lvId: l.id, bezeichnung: bezeichnungVon(l), summe: a.auftragssumme, nachtraege: a.nachtraegeBeauftragt, abgerechnet: a.rechnungen.at(-1)?.gesamtleistung ?? '0.00' };
  };
  const zeilen = einheiten.map((einheit): VergabeeinheitZeile => {
    const paket = lvs.find((l) => l.art === 'ausschreibungs-lv' && l.vergabeeinheit?.gesamtLvId === lv.id && l.vergabeeinheit.einheitId === einheit.id);
    const eigene = direkte.filter((l) => (l.auftragLgs ?? vergebbareLgs(lv)).every((nr) => einheit.lgs.includes(nr)));
    eigene.forEach((l) => verwendet.add(l.id));
    const liste = [...eigene, ...(paket ? lvs.filter((l) => l.art === 'angebots-lv' && l.ausschreibungId === paket.id) : [])];
    const auftraege = liste.map(auftragVon);
    const summen = paket ? new Map(zusammenstellung(paket).leistungsgruppen.map((l) => [l.nr, l.summe])) : new Map(einheit.lgs.map((nr) => [nr, jeLg.get(nr)?.summe ?? '0']));
    const alle = paket ? vergebbareLgs(paket) : einheit.lgs;
    const vergebeneLgs = new Set(liste.flatMap((l) => l.auftragLgs ?? alle));
    const offeneLgs = alle.filter((nr) => !vergebeneLgs.has(nr));
    const plus = (xs: (string | undefined)[]) => xs.reduce((s, x) => s + toScaled(x, 2), 0n);
    const vergeben = plus(auftraege.map((a) => a.summe)), offen = plus(offeneLgs.map((nr) => summen.get(nr)));
    const beste = paket?.vergabe?.angebote.length && !liste.length ? preisspiegel(paket).bieter.find((b) => b.rang === 1) : undefined;
    return {
      einheit,
      status: liste.length ? (offeneLgs.length ? 'teilvergeben' : 'vergeben') : paket?.vergabe?.angebote.length ? 'angebote' : paket ? 'ausgeschrieben' : 'geplant',
      berechnet: fromScaled(plus([...summen.values()]), 2),
      ...(beste ? { bestesAngebot: { name: beste.name, netto: beste.netto } } : {}),
      vergeben: fromScaled(vergeben, 2), nachtraege: fromScaled(plus(auftraege.map((a) => a.nachtraege)), 2), offen: fromScaled(offen, 2),
      ...(einheit.budget ? { rest: fromScaled(toScaled(einheit.budget, 2) - vergeben - offen, 2) } : {}),
      abgerechnet: fromScaled(plus(auftraege.map((a) => a.abgerechnet)), 2),
      ...(paket ? { lvId: paket.id } : {}),
      auftraege: auftraege.map(({ nachtraege: _n, ...a }) => a),
    };
  });
  const sum = (f: (z: VergabeeinheitZeile) => string | undefined) => fromScaled(zeilen.reduce((s, z) => s + toScaled(f(z), 2), 0n), 2);
  const anzahl = new Map<string, number>();
  for (const e of einheiten) for (const nr of e.lgs) anzahl.set(nr, (anzahl.get(nr) ?? 0) + 1);
  return {
    zeilen,
    summe: { budget: sum((z) => z.einheit.budget), berechnet: sum((z) => z.berechnet), vergeben: sum((z) => z.vergeben), offen: sum((z) => z.offen), rest: sum((z) => z.rest), abgerechnet: sum((z) => z.abgerechnet) },
    ohneEinheit: vergebbareLgs(lv).filter((nr) => !anzahl.has(nr)).map((nr) => ({ lg: nr, ueberschrift: jeLg.get(nr)?.ueberschrift ?? '', summe: jeLg.get(nr)?.summe ?? '0.00' })),
    doppelt: [...anzahl].filter(([, n]) => n > 1).map(([nr]) => nr).sort(),
    uebergreifend: direkte.filter((l) => !verwendet.has(l.id)).map(auftragVon).map(({ lvId, bezeichnung, summe }) => ({ lvId, bezeichnung, summe })),
  };
}
