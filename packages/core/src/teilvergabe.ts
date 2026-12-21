/**
 * Teilvergabe (Losvergabe nach Leistungsgruppen): Eine Ausschreibung wird an mehrere Auftragnehmer vergeben.
 * Je Leistungsgruppe wird ein Bieter gewählt; daraus entsteht je Bieter ein Auftrags-LV mit seinen Gruppen.
 *
 * Verglichen werden Nettobeträge nach allen Nachlässen des Bieters. Ein Nachlass auf das ganze LV wird dabei auch
 * auf die einzelnen Leistungsgruppen gerechnet; ob er bei einer Teilvergabe gilt, ist mit dem Bieter zu klären.
 */
import { zaehltZurSumme } from './calc.js';
import type { Leistungsverzeichnis } from './model.js';
import { allePositionen } from './lv-ops.js';
import { fromScaled, toScaled } from './util/decimal.js';
import { angebotsWertung, positionsSchluessel, vergebbareLgs, type Angebot, type AngebotsWertung } from './vergabe.js';

export interface TeilvergabeLg {
  lg: string;
  ueberschrift: string;
  /** Vollständige Angebote für diese Leistungsgruppe, günstigstes zuerst */
  angebote: { bieterId: string; name: string; netto: string; rang: number }[];
  /** Gewählter Bieter (Vorschlag: günstigstes Angebot); undefined = nicht vergeben */
  bieterId?: string;
}

export interface TeilvergabeAuftrag extends Pick<AngebotsWertung, 'summe' | 'nachlass' | 'netto' | 'nachlassText'> {
  bieterId: string;
  name: string;
  lgs: string[];
  /** Der Bieter hat einen Nachlass auf das gesamte LV angeboten */
  nachlassAufGesamtLv: boolean;
}

export interface Teilvergabe {
  lgs: TeilvergabeLg[];
  auftraege: TeilvergabeAuftrag[];
  /** Summe aller Teilaufträge netto */
  netto: string;
  /** Leistungsgruppen ohne gewählten Bieter */
  offen: string[];
  /** Günstigstes vollständiges Angebot über dieselben Leistungsgruppen (Vergabe an einen Bieter) */
  gesamt?: { bieterId: string; name: string; netto: string };
  /** Teilvergabe − günstigstes Gesamtangebot (negativ = Teilvergabe ist günstiger) */
  differenz?: string;
}

/** Wertung eines Angebots nur über bestimmte Leistungsgruppen, mit allen Nachlässen des Bieters */
export function teilWertung(lv: Leistungsverzeichnis, a: Angebot, lgs: string[]): AngebotsWertung {
  return angebotsWertung({ ...lv, leistungsgruppen: lv.leistungsgruppen.filter((l) => lgs.includes(l.nr)) }, a, lv.vergabe?.mengenbasis);
}

export function teilvergabe(lv: Leistungsverzeichnis, zuordnung: Record<string, string> = lv.vergabe?.teilvergabe ?? {}): Teilvergabe {
  const v = lv.vergabe;
  const angebote = (v?.angebote ?? []).filter((a) => !a.ausgeschieden && v!.bieter.some((b) => b.id === a.bieterId));
  const name = (id: string) => v?.bieter.find((b) => b.id === id)?.name ?? '?';
  // Unvollständig ist eine LG, sobald eine Position ohne Preis oder „nicht angeboten“ ist
  const luecken = new Map<Angebot, Set<string>>(angebote.map((a) => [a, new Set<string>()]));
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    for (const a of angebote) if (a.preise[key]?.ep === undefined || a.preise[key]!.nichtAngeboten) luecken.get(a)!.add(k.lg.nr);
  }
  const bietet = (a: Angebot, lg: string) => (!a.teilangebotLgs?.length || a.teilangebotLgs.includes(lg)) && !luecken.get(a)!.has(lg);
  const sortiert = (xs: { bieterId: string; netto: string }[]) => xs
    .sort((x, y) => { const d = toScaled(x.netto, 2) - toScaled(y.netto, 2); return d < 0n ? -1 : d > 0n ? 1 : 0; })
    .map((x, i) => ({ bieterId: x.bieterId, name: name(x.bieterId), netto: x.netto, rang: i + 1 }));

  const lgs: TeilvergabeLg[] = vergebbareLgs(lv).map((nr) => {
    const liste = sortiert(angebote.filter((a) => bietet(a, nr)).map((a) => ({ bieterId: a.bieterId, netto: teilWertung(lv, a, [nr]).netto })));
    const gewaehlt = zuordnung[nr];
    const bieterId = gewaehlt === undefined ? liste[0]?.bieterId : liste.some((x) => x.bieterId === gewaehlt) ? gewaehlt : undefined;
    return { lg: nr, ueberschrift: lv.leistungsgruppen.find((l) => l.nr === nr)?.ueberschrift ?? '', angebote: liste, ...(bieterId ? { bieterId } : {}) };
  });

  const auftraege: TeilvergabeAuftrag[] = [];
  for (const a of angebote) {
    const eigene = lgs.filter((l) => l.bieterId === a.bieterId).map((l) => l.lg);
    if (!eigene.length) continue;
    const w = teilWertung(lv, a, eigene);
    auftraege.push({
      bieterId: a.bieterId, name: name(a.bieterId), lgs: eigene, summe: w.summe, nachlass: w.nachlass, netto: w.netto, nachlassText: w.nachlassText,
      nachlassAufGesamtLv: toScaled(a.nachlassProzent, 3) !== 0n || !!a.nachlassPa,
    });
  }
  const netto = auftraege.reduce((s, x) => s + toScaled(x.netto, 2), 0n);
  const vergeben = lgs.filter((l) => l.bieterId).map((l) => l.lg);
  const gesamt = vergeben.length ? sortiert(angebote.filter((a) => vergeben.every((nr) => bietet(a, nr))).map((a) => ({ bieterId: a.bieterId, netto: teilWertung(lv, a, vergeben).netto })))[0] : undefined;
  return {
    lgs, auftraege, netto: fromScaled(netto, 2), offen: lgs.filter((l) => !l.bieterId).map((l) => l.lg),
    ...(gesamt ? { gesamt: { bieterId: gesamt.bieterId, name: gesamt.name, netto: gesamt.netto }, differenz: fromScaled(netto - toScaled(gesamt.netto, 2), 2) } : {}),
  };
}
