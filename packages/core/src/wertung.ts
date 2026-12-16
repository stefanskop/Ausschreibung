import { toPlainText } from './richtext.js';
/**
 * Auswertungen rund um die Vergabe:
 * - Bestbieterermittlung mit gewichteten Zuschlagskriterien
 * - Preisübernahme aus den Angeboten ins LV (mit Differenzliste vor dem Übernehmen)
 * - ABC-Analyse (welche Positionen machen den Großteil der Summe aus)
 */
import { zaehltZurSumme } from './calc.js';
import { gruppenBezeichnung, obergruppeVon } from './gruppen.js';
import { allePositionen } from './lv-ops.js';
import type { Leistungsverzeichnis, Position } from './model.js';
import { betrag, divRound, fromScaled, toScaled } from './util/decimal.js';
import { leereVergabe, positionsSchluessel, preisspiegel, wertungsMenge, type Mengenbasis, type Zuschlagskriterium } from './vergabe.js';

// ---------------------------------------------------------------------------
// Bestbieterermittlung

export interface BestbieterKriterium {
  id: string;
  /** Erreichte Punkte (Bewertung) bzw. Preispunkte; undefined = nicht bewertet */
  punkte?: string;
  /** Erfüllungsgrad 0–100 % */
  erfuellung?: string;
  /** Gewichtete Punkte (Erfüllungsgrad × Gewicht), Summe aller Kriterien höchstens 100 */
  gewichtet?: string;
}

export interface BestbieterZeile {
  bieterId: string;
  name: string;
  netto: string;
  kriterien: BestbieterKriterium[];
  /** Gesamtpunkte (0–100), nur wenn alle Kriterien bewertet sind */
  gesamt?: string;
  rang?: number;
}

export interface Bestbieterergebnis {
  kriterien: Zuschlagskriterium[];
  gewichtSumme: string;
  /** Hinweise, warum (noch) keine Reihung möglich ist */
  fehler: string[];
  bieter: BestbieterZeile[];
}

/** Prozent mit 2 Stellen als BigInt (×100) */
const P = (s: string | undefined) => toScaled(s, 2);

/**
 * Ermittelt das technisch und wirtschaftlich günstigste Angebot. Gewertet werden nur
 * vollständige, nicht ausgeschiedene Angebote (wie im Preisspiegel gereiht).
 * Preispunkte: linear = Billigstpreis / Angebotspreis; abstand = 1 − Abstand zum Billigstpreis in %.
 */
export function bestbieter(lv: Leistungsverzeichnis): Bestbieterergebnis {
  const v = lv.vergabe ?? leereVergabe();
  const kriterien = v.zuschlagskriterien ?? [];
  const fehler: string[] = [];
  const gewichtSumme = kriterien.reduce((s, k) => s + P(k.gewicht), 0n);
  if (!kriterien.length) fehler.push('Keine Zuschlagskriterien festgelegt.');
  else if (gewichtSumme !== 10000n) fehler.push(`Die Gewichte ergeben zusammen ${fromScaled(gewichtSumme, 2).replace(/\.?0+$/, '')} % statt 100 %.`);
  if (kriterien.length && !kriterien.some((k) => k.art === 'preis')) fehler.push('Der Preis muss als Kriterium enthalten sein.');

  const ps = preisspiegel(lv);
  const gewertet = ps.bieter.filter((b) => b.rang !== undefined);
  const billigst = gewertet.reduce<bigint | undefined>((m, b) => { const n = P(b.netto); return m === undefined || n < m ? n : m; }, undefined);

  const zeilen: BestbieterZeile[] = gewertet.map((b) => {
    let gesamt: bigint | undefined = 0n;
    const ks = kriterien.map((k): BestbieterKriterium => {
      let erfuellung: bigint | undefined; // Prozent ×100
      let punkte: string | undefined;
      if (k.art === 'preis') {
        const n = P(b.netto);
        if (billigst !== undefined && n > 0n) {
          erfuellung = k.formel === 'abstand'
            ? (() => { const e = 10000n - divRound((n - billigst) * 10000n, billigst); return e < 0n ? 0n : e; })()
            : divRound(billigst * 10000n, n);
          punkte = fromScaled(erfuellung, 2);
        }
      } else {
        const roh = v.bewertungen?.[b.bieterId]?.[k.id];
        if (roh !== undefined && roh !== '') {
          const max = P(k.maxPunkte ?? '100');
          let p = P(roh);
          if (p < 0n) p = 0n;
          if (p > max) p = max;
          punkte = fromScaled(p, 2);
          erfuellung = max > 0n ? divRound(p * 10000n, max) : 0n;
        }
      }
      if (erfuellung === undefined) { gesamt = undefined; return { id: k.id, punkte }; }
      const gew = divRound(erfuellung * P(k.gewicht), 10000n);
      if (gesamt !== undefined) gesamt += gew;
      return { id: k.id, punkte, erfuellung: fromScaled(erfuellung, 2), gewichtet: fromScaled(gew, 2) };
    });
    return { bieterId: b.bieterId, name: b.name, netto: b.netto, kriterien: ks, gesamt: gesamt === undefined || fehler.length ? undefined : fromScaled(gesamt, 2) };
  });
  const offen = zeilen.filter((z) => z.gesamt === undefined && !fehler.length);
  if (offen.length) fehler.push(`Noch nicht vollständig bewertet: ${offen.map((z) => z.name).join(', ')}.`);
  if (!fehler.length) {
    // Höchste Punktezahl zuerst; bei Gleichstand entscheidet der niedrigere Preis
    [...zeilen].sort((a, b) => {
      const d = P(b.gesamt) - P(a.gesamt);
      if (d !== 0n) return d > 0n ? 1 : -1;
      const p = P(a.netto) - P(b.netto);
      return p > 0n ? 1 : p < 0n ? -1 : 0;
    }).forEach((z, i) => { z.rang = i + 1; });
  }
  return { kriterien, gewichtSumme: fromScaled(gewichtSumme, 2), fehler, bieter: zeilen };
}

// ---------------------------------------------------------------------------
// Preisübernahme ins LV

export type PreisQuelle = { art: 'bieter'; bieterId: string } | { art: 'billigst' } | { art: 'mittel' } | { art: 'median' };

export interface PreisuebernahmeZeile {
  positionId: string;
  schluessel: string;
  stichwort: string;
  menge?: string;
  einheit?: string;
  alt?: string;
  neu?: string;
  /** Preisanteile (nur bei Übernahme von einem Bieter mit Preisanteilen) */
  lohn?: string;
  sonstiges?: string;
  /** Woher der neue Preis kommt (Bietername oder Verfahren) */
  herkunft: string;
  /** Änderung des Positionspreises (neu − alt) */
  differenz: string;
  geaendert: boolean;
}

export interface Preisuebernahme {
  zeilen: PreisuebernahmeZeile[];
  summeAlt: string;
  summeNeu: string;
  geaendert: number;
}

/**
 * Vorschau: welche Einheitspreise die Übernahme ändern würde. Ausgeschiedene Angebote zählen
 * bei Billigst-, Mittel- und Medianpreisen nicht mit. Nachlässe werden nicht eingerechnet.
 */
export function preisuebernahmeVorschau(lv: Leistungsverzeichnis, quelle: PreisQuelle, optionen: { nurOhnePreis?: boolean } = {}): Preisuebernahme {
  const v = lv.vergabe ?? leereVergabe();
  const name = (id: string) => v.bieter.find((b) => b.id === id)?.name ?? '?';
  const angebote = v.angebote.filter((a) => !a.ausgeschieden || (quelle.art === 'bieter' && a.bieterId === quelle.bieterId));
  const zeilen: PreisuebernahmeZeile[] = [];
  let summeAlt = 0n, summeNeu = 0n, geaendert = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const preise = angebote.map((a) => ({ a, p: a.preise[key] })).filter((x) => x.p?.ep !== undefined && !x.p.nichtAngeboten);
    let neu: string | undefined, lohn: string | undefined, sonstiges: string | undefined, herkunft = '';
    if (quelle.art === 'bieter') {
      const x = preise.find((y) => y.a.bieterId === quelle.bieterId);
      if (x) { neu = x.p!.ep; lohn = x.p!.preisanteilLohn; sonstiges = x.p!.preisanteilSonstiges; herkunft = name(x.a.bieterId); }
    } else if (preise.length) {
      const eps = preise.map((x) => P(x.p!.ep)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      if (quelle.art === 'billigst') {
        const min = eps[0]!;
        const von = preise.filter((x) => P(x.p!.ep) === min).map((x) => name(x.a.bieterId));
        neu = fromScaled(min, 2); herkunft = `Billigst: ${von.join(', ')}`;
      } else if (quelle.art === 'mittel') {
        neu = fromScaled(divRound(eps.reduce((s, x) => s + x, 0n), BigInt(eps.length)), 2); herkunft = `Mittel aus ${eps.length}`;
      } else {
        const m = Math.floor(eps.length / 2);
        neu = fromScaled(eps.length % 2 ? eps[m]! : divRound(eps[m - 1]! + eps[m]!, 2n), 2); herkunft = `Median aus ${eps.length}`;
      }
    }
    const alt = k.pos.einheitspreis || undefined;
    if (neu === undefined || (optionen.nurOhnePreis && alt !== undefined)) {
      if (zaehltZurSumme(k.pos) && alt !== undefined) { const g = P(betrag(k.pos.menge, alt)); summeAlt += g; summeNeu += g; }
      continue;
    }
    const gAlt = alt !== undefined ? P(betrag(k.pos.menge, alt)) : 0n;
    const gNeu = P(betrag(k.pos.menge, neu));
    if (zaehltZurSumme(k.pos)) { summeAlt += gAlt; summeNeu += gNeu; }
    const istNeu = alt === undefined || P(alt) !== P(neu) || (lohn !== undefined && lohn !== k.pos.preisanteilLohn);
    if (istNeu) geaendert++;
    zeilen.push({
      positionId: k.pos.id, schluessel: key, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz ?? '',
      menge: k.pos.menge, einheit: k.pos.einheit, alt, neu, lohn, sonstiges, herkunft,
      differenz: fromScaled(gNeu - gAlt, 2), geaendert: istNeu,
    });
  }
  return { zeilen, summeAlt: fromScaled(summeAlt, 2), summeNeu: fromScaled(summeNeu, 2), geaendert };
}

/** Übernimmt die Preise der Vorschau ins LV (nur die ausgewählten Positionen, ohne Auswahl alle geänderten). */
export function preisuebernahmeAnwenden(lv: Leistungsverzeichnis, vorschau: Preisuebernahme, auswahl?: string[]): number {
  const zeilen = new Map(vorschau.zeilen.filter((z) => z.geaendert && (!auswahl || auswahl.includes(z.positionId))).map((z) => [z.positionId, z]));
  let n = 0;
  for (const k of allePositionen(lv)) {
    const z = zeilen.get(k.pos.id);
    if (!z) continue;
    k.pos.einheitspreis = z.neu;
    k.pos.preisanteilLohn = z.lohn;
    k.pos.preisanteilSonstiges = z.lohn !== undefined ? z.sonstiges : undefined;
    k.pos.pospreis = undefined;
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// ABC-Analyse

export interface AbcZeile {
  positionId: string;
  schluessel: string;
  stichwort: string;
  menge?: string;
  einheit?: string;
  ep: string;
  gb: string;
  /** Anteil an der Summe in % (2 Stellen) */
  anteil: string;
  kumuliert: string;
  klasse: 'A' | 'B' | 'C';
}

export interface AbcAnalyse {
  zeilen: AbcZeile[];
  summe: string;
  /** Anzahl und Summe je Klasse */
  klassen: Record<'A' | 'B' | 'C', { anzahl: number; summe: string; anteil: string }>;
  grenzen: { a: string; b: string };
  quelle: string;
}

/**
 * Sortiert die Positionen nach Positionspreis. Klasse A bis zur Grenze A (Standard 80 % der Summe),
 * B bis zur Grenze B (95 %), der Rest C. Preise aus dem LV oder aus dem Angebot eines Bieters.
 */
export function abcAnalyse(lv: Leistungsverzeichnis, optionen: { bieterId?: string; grenzeA?: string; grenzeB?: string; mengenbasis?: Mengenbasis } = {}): AbcAnalyse {
  const ga = P(optionen.grenzeA ?? '80'), gb = P(optionen.grenzeB ?? '95');
  const angebot = optionen.bieterId ? lv.vergabe?.angebote.find((a) => a.bieterId === optionen.bieterId) : undefined;
  const ep = (k: { nr: string; pos: Position }) => {
    if (!angebot) return k.pos.einheitspreis || undefined;
    const p = angebot.preise[positionsSchluessel(k.nr, k.pos.mfv)];
    return p?.nichtAngeboten ? undefined : p?.ep;
  };
  const roh = [...allePositionen(lv)]
    .filter((k) => k.pos.einheit !== undefined && zaehltZurSumme(k.pos) && ep(k) !== undefined)
    .map((k) => ({ k, ep: ep(k)!, gb: P(betrag(wertungsMenge(k.pos, optionen.mengenbasis), ep(k))) }))
    .sort((a, b) => (a.gb > b.gb ? -1 : a.gb < b.gb ? 1 : 0));
  const summe = roh.reduce((s, x) => s + x.gb, 0n);
  let kum = 0n;
  const klassen = { A: { anzahl: 0, s: 0n }, B: { anzahl: 0, s: 0n }, C: { anzahl: 0, s: 0n } };
  const zeilen = roh.map(({ k, ep: e, gb: g }): AbcZeile => {
    // Klasse nach dem kumulierten Anteil vor dieser Position: die Position, die die Grenze überschreitet, gehört noch dazu
    const vorher = summe ? divRound(kum * 10000n, summe) : 0n;
    kum += g;
    const klasse = vorher < ga ? 'A' : vorher < gb ? 'B' : 'C';
    klassen[klasse].anzahl++; klassen[klasse].s += g;
    return {
      positionId: k.pos.id, schluessel: positionsSchluessel(k.nr, k.pos.mfv), stichwort: k.pos.stichwort ?? k.pos.stichwortKurz ?? '',
      menge: wertungsMenge(k.pos, optionen.mengenbasis), einheit: k.pos.einheit, ep: e, gb: fromScaled(g, 2),
      anteil: fromScaled(summe ? divRound(g * 10000n, summe) : 0n, 2), kumuliert: fromScaled(summe ? divRound(kum * 10000n, summe) : 0n, 2), klasse,
    };
  });
  const k = (x: { anzahl: number; s: bigint }) => ({ anzahl: x.anzahl, summe: fromScaled(x.s, 2), anteil: fromScaled(summe ? divRound(x.s * 10000n, summe) : 0n, 2) });
  const name = angebot ? lv.vergabe?.bieter.find((b) => b.id === angebot.bieterId)?.name : undefined;
  return {
    zeilen, summe: fromScaled(summe, 2), klassen: { A: k(klassen.A), B: k(klassen.B), C: k(klassen.C) },
    grenzen: { a: fromScaled(ga, 2), b: fromScaled(gb, 2) }, quelle: name ? `Angebot ${name}` : 'Preise des LV',
  };
}

// ---------------------------------------------------------------------------
// Preisprüfung: Abweichungsanalyse und idente Positionen

export interface AbweichungsZeile {
  schluessel: string;
  stichwort: string;
  einheit?: string;
  menge?: string;
  ep?: string;
  vergleich?: string;
  /** Abweichung in % gegenüber dem Vergleichswert */
  abweichungProzent?: string;
  /** Menge × (EP − Vergleich): Auswirkung auf die Angebotssumme */
  auswirkung?: string;
  status: 'hoch' | 'niedrig' | 'null' | 'fehlt' | 'nicht-angeboten' | 'ok';
}

export interface Abweichungsanalyse {
  bieter: string;
  vergleich: 'median' | 'mittel' | 'lv';
  grenzeProzent: string;
  zeilen: AbweichungsZeile[];
  summeHoch: string;
  summeNiedrig: string;
  anzahl: Record<AbweichungsZeile['status'], number>;
}

/**
 * Abweichungsanalyse eines Bieters: Einheitspreise gegen den Median bzw. Mittelwert aller gültigen Angebote
 * oder gegen die Preise im LV (Kostenschätzung); auffällig ist eine Abweichung über der Grenze.
 * Sortiert nach der Auswirkung auf die Angebotssumme (Mengenspekulation zuerst).
 */
export function abweichungsanalyse(lv: Leistungsverzeichnis, bieterId: string, o: { vergleich?: 'median' | 'mittel' | 'lv'; grenzeProzent?: string; mengenbasis?: Mengenbasis } = {}): Abweichungsanalyse | undefined {
  const ps = preisspiegel(lv, { mengenbasis: o.mengenbasis });
  const i = ps.bieter.findIndex((b) => b.bieterId === bieterId);
  if (i < 0) return undefined;
  const vergleich = o.vergleich ?? 'median';
  const grenze = toScaled(o.grenzeProzent ?? ps.grenzeProzent ?? '30', 2);
  const lvEp = new Map([...allePositionen(lv)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos.einheitspreis]));
  const anzahl: Abweichungsanalyse['anzahl'] = { hoch: 0, niedrig: 0, null: 0, fehlt: 0, 'nicht-angeboten': 0, ok: 0 };
  let hoch = 0n, niedrig = 0n;
  const zeilen: AbweichungsZeile[] = ps.zeilen.filter((z) => z.zaehlt).map((z) => {
    const c = z.zellen[i]!;
    const basis: AbweichungsZeile = { schluessel: z.schluessel, stichwort: z.stichwort, einheit: z.einheit, menge: z.menge, ep: c.ep, status: 'ok' };
    if (c.ep === undefined) { basis.status = c.nichtAngeboten ? 'nicht-angeboten' : 'fehlt'; anzahl[basis.status]++; return basis; }
    const v = vergleich === 'lv' ? lvEp.get(z.schluessel) : vergleich === 'mittel' ? z.mittel : z.median;
    basis.vergleich = v;
    const ep = toScaled(c.ep, 2);
    if (ep === 0n) basis.status = 'null';
    if (v !== undefined && toScaled(v, 2) > 0n) {
      const vv = toScaled(v, 2);
      const abw = divRound((ep - vv) * 10000n, vv); // Prozent × 100
      basis.abweichungProzent = fromScaled(abw, 2);
      const wirkung = toScaled(betrag(z.menge, fromScaled(ep - vv, 2)), 2);
      basis.auswirkung = fromScaled(wirkung, 2);
      if (basis.status !== 'null') {
        if (abw > grenze) { basis.status = 'hoch'; hoch += wirkung; }
        else if (abw < -grenze) { basis.status = 'niedrig'; niedrig += wirkung; }
      }
    }
    anzahl[basis.status]++;
    return basis;
  });
  const rang = (z: AbweichungsZeile) => (z.status === 'ok' ? 1 : 0);
  zeilen.sort((a, b) => rang(a) - rang(b) || Math.abs(Number(b.auswirkung ?? 0)) - Math.abs(Number(a.auswirkung ?? 0)));
  return { bieter: ps.bieter[i]!.name, vergleich, grenzeProzent: fromScaled(grenze, 2), zeilen, summeHoch: fromScaled(hoch, 2), summeNiedrig: fromScaled(niedrig, 2), anzahl };
}

export interface IdenteGruppe {
  /** Gemeinsame Beschreibung (Stichwort) und Einheit */
  stichwort: string;
  einheit?: string;
  positionen: string[];
  /** Obergruppe/Hauptgruppe je Position („HG 1 / OG 2“), nur bei gegliedertem LV */
  gruppen?: string[];
  /** Je Bieter die Einheitspreise der Positionen (gleiche Reihenfolge); uneinheitlich = unterschiedliche Preise */
  bieter: { name: string; eps: (string | undefined)[]; uneinheitlich: boolean; spanneProzent?: string }[];
}

/**
 * Gleiche Leistungen in verschiedenen Leistungs- oder Unterleistungsgruppen (gleiche Einheit und gleicher Text
 * bzw. gleiche Standardposition): zeigt, ob ein Bieter sie unterschiedlich bepreist hat.
 */
export function identePositionen(lv: Leistungsverzeichnis, opt: { nurHgOg?: boolean } = {}): IdenteGruppe[] {
  const mitGruppen = !!lv.gruppierung?.obergruppen.length;
  const lgVon = new Map<string, string>();
  const ps = preisspiegel(lv);
  const zeilen = new Map(ps.zeilen.map((z) => [z.schluessel, z]));
  const gruppen = new Map<string, { stichwort: string; einheit?: string; keys: string[] }>();
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const gtText = toPlainText(k.gt.grundtext?.langtext).replace(/\s+/g, ' ').trim();
    const text = `${gtText}|${toPlainText(k.pos.langtext).replace(/\s+/g, ' ').trim()}|${k.pos.stichwort ?? k.pos.stichwortKurz ?? ''}`.toLowerCase();
    if (text.replace(/\|/g, '').length < 3) continue;
    const id = `${k.pos.einheit.toLowerCase()}|${text}`;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    lgVon.set(key, k.lg.nr);
    const g = gruppen.get(id) ?? { stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '), einheit: k.pos.einheit, keys: [] };
    g.keys.push(key);
    gruppen.set(id, g);
  }
  const out: IdenteGruppe[] = [];
  for (const g of gruppen.values()) {
    if (g.keys.length < 2) continue;
    const ogs = g.keys.map((k) => obergruppeVon(lv, lgVon.get(k) ?? '')?.nr);
    if (opt.nurHgOg && new Set(ogs.filter(Boolean)).size < 2) continue;
    const bieter = ps.bieter.map((b, i) => {
      const eps = g.keys.map((k) => zeilen.get(k)?.zellen[i]?.ep);
      const werte = eps.filter((x): x is string => x !== undefined).map((x) => toScaled(x, 2));
      const min = werte.length ? werte.reduce((a, c) => (c < a ? c : a)) : 0n;
      const max = werte.length ? werte.reduce((a, c) => (c > a ? c : a)) : 0n;
      return { name: b.name, eps, uneinheitlich: min !== max, spanneProzent: min > 0n && min !== max ? fromScaled(divRound((max - min) * 10000n, min), 2) : undefined };
    });
    out.push({ stichwort: g.stichwort, einheit: g.einheit, positionen: g.keys, ...(mitGruppen ? { gruppen: g.keys.map((k) => gruppenBezeichnung(lv, lgVon.get(k) ?? '')) } : {}), bieter });
  }
  return out.sort((a, b) => Number(b.bieter.some((x) => x.uneinheitlich)) - Number(a.bieter.some((x) => x.uneinheitlich)));
}
