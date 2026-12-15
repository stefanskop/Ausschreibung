/**
 * Stundenkontrolle über Bauarbeitsschlüssel (BAS): Soll-Stunden aus Kalkulation × Leistungsmenge,
 * Ist-Stunden aus den Stundenberichten, BAS-Vergleich und Stundennachkalkulation je Position.
 */
import { rechnungsMenge } from './abrechnung.js';
import { summenblatt } from './aufmassblatt.js';
import { zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import type { BasStunden } from './unternehmer.js';
import type { Bautagebuch, BautagebuchStunden } from './bautagebuch.js';
import { divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export const BAS_NICHT_ZUGEORDNET = '0';

export interface StundenFilter {
  /** Nur bis zu diesem Leistungszeitraum (Rechnungsnummer) */
  bisLz?: number;
  /** Nur dieses Bauteil (Soll aus den Aufmaßblättern des Bauteils) */
  bauteil?: string;
}

const basNr = (b?: string) => (b ?? '').trim() || BAS_NICHT_ZUGEORDNET;

/** Leistungsmenge je Position für den Filter */
function leistungsmengen(lv: Leistungsverzeichnis, f: StundenFilter): (key: string) => string | undefined {
  if (f.bauteil !== undefined) {
    const m = new Map(summenblatt(lv, { bauteil: f.bauteil, bisRechnung: f.bisLz, mitAbgrenzung: true }).zeilen.map((z) => [z.key, z.geprueft]));
    return (key) => m.get(key);
  }
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => b.nr - a.nr);
  const r = f.bisLz === undefined ? rechnungen[0] : rechnungen.find((x) => x.nr <= f.bisLz!);
  return (key) => {
    if (f.bisLz === undefined) { const manuell = lv.controlling?.leistung?.[key]; if (manuell !== undefined) return manuell; }
    return r ? rechnungsMenge(r, key, lv) : undefined;
  };
}

const istGefiltert = (s: BasStunden, f: StundenFilter) =>
  (f.bisLz === undefined || s.lz === undefined || s.lz <= f.bisLz) && (f.bauteil === undefined || s.bauteil === f.bauteil);

interface PosSoll { key: string; posId: string; stichwort?: string; einheit?: string; bas: string; aw: bigint; menge: bigint; lvMenge: bigint; prognoseMenge?: bigint; soll: bigint }

function sollJePosition(lv: Leistungsverzeichnis, f: StundenFilter): PosSoll[] {
  const kalk = lv.kalkulation;
  const menge = leistungsmengen(lv, f);
  const out: PosSoll[] = [];
  for (const k of allePositionen(lv)) {
    if (!zaehltZurSumme(k.pos) || k.pos.einheit === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const pk = kalk?.positionen[k.pos.id];
    const m = toScaled(menge(key) ?? '0', 3);
    const aw = toScaled(pk?.aufwandswert ?? '0', 4);
    out.push({
      key, posId: k.pos.id, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz, einheit: k.pos.einheit, bas: basNr(pk?.bas), aw, menge: m,
      lvMenge: toScaled(k.pos.menge ?? '0', 3), prognoseMenge: k.pos.prognoseMenge ? toScaled(k.pos.prognoseMenge, 3) : undefined,
      soll: divRound(aw * m, 10n ** 5n),
    });
  }
  return out;
}

function istJeBas(lv: Leistungsverzeichnis, f: StundenFilter): Map<string, bigint> {
  const m = new Map<string, bigint>();
  for (const s of lv.controlling?.basStunden ?? []) if (istGefiltert(s, f)) m.set(basNr(s.bas), (m.get(basNr(s.bas)) ?? 0n) + toScaled(s.stunden || '0', 2));
  return m;
}

export interface BasVergleichZeile {
  nr: string;
  bezeichnung: string;
  sollStunden: string;
  istStunden: string;
  /** Ist − Soll */
  delta: string;
  /** (Ist − Soll) / Soll in %; „?“ wenn nur Soll oder nur Ist vorhanden */
  deltaProzent: string;
  positionen: string[];
}

const nrSort = (a: string, b: string) => (Number(a) - Number(b)) || a.localeCompare(b);

/** BAS-Vergleich: Soll- gegen Ist-Stunden je Bauarbeitsschlüssel */
export function basVergleich(lv: Leistungsverzeichnis, f: StundenFilter = {}): { zeilen: BasVergleichZeile[]; summe: { soll: string; ist: string; delta: string } } {
  const tabelle = new Map((lv.controlling?.basTabelle ?? []).map((b) => [basNr(b.nr), b.bezeichnung]));
  const soll = new Map<string, { h: bigint; pos: string[] }>();
  for (const p of sollJePosition(lv, f)) {
    if (!p.soll) continue;
    const x = soll.get(p.bas) ?? { h: 0n, pos: [] };
    x.h += p.soll; x.pos.push(p.key); soll.set(p.bas, x);
  }
  const ist = istJeBas(lv, f);
  const nrn = [...new Set([...soll.keys(), ...ist.keys()])].sort(nrSort);
  let ss = 0n, si = 0n;
  const zeilen = nrn.map((nr) => {
    const s = soll.get(nr)?.h ?? 0n, i = ist.get(nr) ?? 0n;
    ss += s; si += i;
    return {
      nr, bezeichnung: tabelle.get(nr) ?? (nr === BAS_NICHT_ZUGEORDNET ? 'nicht zugeordnet' : ''),
      sollStunden: fromScaled(s, 2), istStunden: fromScaled(i, 2), delta: fromScaled(i - s, 2),
      deltaProzent: s && i ? fromScaled(divRound((i - s) * 10000n, s), 2) : '?',
      positionen: soll.get(nr)?.pos ?? [],
    };
  });
  return { zeilen, summe: { soll: fromScaled(ss, 2), ist: fromScaled(si, 2), delta: fromScaled(si - ss, 2) } };
}

export interface NachkalkulationZeile {
  key: string;
  stichwort?: string;
  einheit?: string;
  bas: string;
  menge: string;
  /** kalkulierter Aufwandswert h/EH */
  sollAw: string;
  sollStunden: string;
  /** auf die Position verteilte Ist-Stunden */
  istStunden: string;
  /** nachkalkulierter Aufwandswert h/EH */
  istAw: string;
  /** Abweichung des Aufwandswerts in % */
  abweichungProzent?: string;
  /** Menge für die Hochrechnung (LV- oder Prognosemenge) */
  prognoseMenge: string;
  /** Soll-Stunden für die Prognosemenge */
  sollGesamt: string;
  /** Ist-Stunden hochgerechnet auf die Prognosemenge */
  prognoseStunden: string;
}

/**
 * Stundennachkalkulation: Die Ist-Stunden je BAS werden auf dessen Positionen im Verhältnis der Soll-Stunden verteilt.
 * Stunden von Schlüsseln ohne Soll (nicht zugeordnete Stunden) werden über alle Positionen im Verhältnis der Soll-Stunden aufgeteilt.
 * Ausgewertet werden alle Positionen mit Leistungsmenge ≠ 0; die Prognose rechnet linear auf die LV- bzw. Prognosemenge hoch.
 */
export function stundennachkalkulation(lv: Leistungsverzeichnis, opt: StundenFilter & { prognose?: 'lv' | 'prognose' } = {}): {
  zeilen: NachkalkulationZeile[]; nichtZugeordnet: string; summe: { soll: string; ist: string; sollGesamt: string; prognose: string; abweichungProzent?: string };
} {
  const pos = sollJePosition(lv, opt).filter((p) => p.menge !== 0n);
  const ist = istJeBas(lv, opt);
  const sollBas = new Map<string, bigint>();
  for (const p of pos) sollBas.set(p.bas, (sollBas.get(p.bas) ?? 0n) + p.soll);
  let frei = 0n;
  for (const [nr, h] of ist) if (!sollBas.get(nr)) frei += h;
  const sollGes = pos.reduce((s, p) => s + p.soll, 0n);
  const zeilen: NachkalkulationZeile[] = [];
  let sS = 0n, sI = 0n, sG = 0n, sP = 0n;
  for (const p of pos) {
    const sb = sollBas.get(p.bas) ?? 0n;
    let i = sb ? divRound((ist.get(p.bas) ?? 0n) * p.soll, sb) : 0n;
    i += sollGes ? divRound(frei * p.soll, sollGes) : divRound(frei, BigInt(pos.length));
    const pm = opt.prognose === 'prognose' && p.prognoseMenge !== undefined ? p.prognoseMenge : p.lvMenge;
    const prog = pm > p.menge ? divRound(i * pm, p.menge) : i;
    const sollGesamt = divRound(p.aw * pm, 10n ** 5n);
    const istAw = divRound(i * 10n ** 5n, p.menge); // Skala 4
    sS += p.soll; sI += i; sG += sollGesamt; sP += prog;
    zeilen.push({
      key: p.key, stichwort: p.stichwort, einheit: p.einheit, bas: p.bas, menge: fromScaled(p.menge, 3),
      sollAw: fromScaled(p.aw, 4), sollStunden: fromScaled(p.soll, 2), istStunden: fromScaled(i, 2), istAw: fromScaled(istAw, 4),
      ...(p.aw ? { abweichungProzent: fromScaled(divRound((istAw - p.aw) * 10000n, p.aw), 2) } : {}),
      prognoseMenge: fromScaled(pm, 3), sollGesamt: fromScaled(sollGesamt, 2), prognoseStunden: fromScaled(prog, 2),
    });
  }
  return {
    zeilen, nichtZugeordnet: fromScaled(frei, 2),
    summe: { soll: fromScaled(sS, 2), ist: fromScaled(sI, 2), sollGesamt: fromScaled(sG, 2), prognose: fromScaled(sP, 2), ...(sS ? { abweichungProzent: fromScaled(divRound((sI - sS) * 10000n, sS), 2) } : {}) },
  };
}

const zahl = (t: string) => normalizeDecimal(t.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const datumIso = (t: string) => {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t.trim());
  if (m) return `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  return /^\d{4}-\d{2}(-\d{2})?$/.test(t.trim()) ? t.trim() : undefined;
};

/**
 * Stundenberichte aus CSV lesen. Spalten werden über die Kopfzeile erkannt
 * (BAS, Datum, Stunden, LZ, Bauteil, Text); ohne Kopfzeile gilt die Reihenfolge BAS;Datum;Stunden;LZ;Bauteil;Text.
 */
export function basStundenCsvLesen(text: string): { stunden: BasStunden[]; fehler: string[] } {
  const zeilen = text.replace(/^﻿/, '').split(/\r?\n/).filter((z) => z.trim());
  const trenner = [';', '\t', ','].find((t) => zeilen[0]?.includes(t)) ?? ';';
  const teile = (z: string) => z.split(trenner).map((x) => x.replace(/^"|"$/g, '').trim());
  let spalten = { bas: 0, datum: 1, stunden: 2, lz: 3, bauteil: 4, text: 5 } as Record<string, number>;
  const kopf = zeilen[0] ? teile(zeilen[0]).map((x) => x.toLowerCase()) : [];
  if (kopf.some((k) => /bas|stunden/.test(k))) {
    const finde = (re: RegExp) => kopf.findIndex((k) => re.test(k));
    spalten = { bas: finde(/bas|schlüssel|schluessel/), datum: finde(/datum|monat|tag/), stunden: finde(/stunden|std|^h$/), lz: finde(/^lz|zeitraum/), bauteil: finde(/bauteil|^bt/), text: finde(/text|bemerk|tätig|name/) };
    zeilen.shift();
  }
  const stunden: BasStunden[] = [], fehler: string[] = [];
  zeilen.forEach((z, i) => {
    const t = teile(z);
    const get = (k: string) => (spalten[k]! >= 0 ? t[spalten[k]!] ?? '' : '');
    const h = zahl(get('stunden'));
    const bas = get('bas');
    if (!bas || h === undefined) { fehler.push(`Zeile ${i + 1}: BAS oder Stunden fehlen`); return; }
    const lz = Number.parseInt(get('lz'), 10);
    stunden.push({
      id: newId('bh'), bas, stunden: h,
      ...(datumIso(get('datum')) ? { datum: datumIso(get('datum')) } : {}),
      ...(Number.isFinite(lz) ? { lz } : {}),
      ...(get('bauteil') ? { bauteil: get('bauteil') } : {}),
      ...(get('text') ? { text: get('text') } : {}),
    });
  });
  return { stunden, fehler };
}

/** Ist-Stunden je BAS und Monat (JJJJ-MM) für die Übersicht */
export function basStundenJeMonat(lv: Leistungsverzeichnis): { monate: string[]; zeilen: { bas: string; jeMonat: Record<string, string>; summe: string }[] } {
  const m = new Map<string, Map<string, bigint>>();
  const monate = new Set<string>();
  for (const s of lv.controlling?.basStunden ?? []) {
    const mon = s.datum?.slice(0, 7) ?? 'ohne Datum';
    monate.add(mon);
    const x = m.get(basNr(s.bas)) ?? new Map<string, bigint>();
    x.set(mon, (x.get(mon) ?? 0n) + toScaled(s.stunden || '0', 2));
    m.set(basNr(s.bas), x);
  }
  return {
    monate: [...monate].sort(),
    zeilen: [...m].sort(([a], [b]) => nrSort(a, b)).map(([bas, x]) => ({
      bas, jeMonat: Object.fromEntries([...x].map(([k, v]) => [k, fromScaled(v, 2)])), summe: fromScaled([...x.values()].reduce((s, v) => s + v, 0n), 2),
    })),
  };
}

export interface OffeneBautagebuchStunden extends BautagebuchStunden { datum: string }

/** Stundenberichte des Bautagebuchs zu diesem LV, die noch nicht in die Stundenkontrolle übernommen sind */
export function bautagebuchStundenOffen(tb: Bautagebuch | undefined, lv: Leistungsverzeichnis): OffeneBautagebuchStunden[] {
  const uebernommen = new Set((lv.controlling?.basStunden ?? []).map((s) => s.herkunft).filter(Boolean));
  return (tb?.eintraege ?? []).flatMap((e) => (e.stunden ?? [])
    .filter((s) => s.lvId === lv.id && s.bas.trim() && toScaled(s.stunden || '0', 2) !== 0n && !uebernommen.has(`btb:${s.id}`))
    .map((s) => ({ ...s, datum: e.datum })))
    .sort((a, b) => a.datum.localeCompare(b.datum) || nrSort(a.bas, b.bas));
}

/** Übernimmt Bautagebuch-Stunden als Ist-Stunden; der Leistungszeitraum ergibt sich aus der Rechnung, deren Zeitraum das Datum enthält */
export function bautagebuchStundenUebernehmen(lv: Leistungsverzeichnis, offen: OffeneBautagebuchStunden[]): number {
  const c = (lv.controlling ??= { buchungen: [] });
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])];
  for (const s of offen) {
    const r = rechnungen.find((x) => x.leistungVon && x.leistungBis && x.leistungVon <= s.datum && s.datum <= x.leistungBis);
    (c.basStunden ??= []).push({
      id: newId('bh'), bas: s.bas.trim(), stunden: normalizeDecimal(s.stunden.replace(',', '.')) ?? '0', datum: s.datum, herkunft: `btb:${s.id}`,
      ...(r ? { lz: r.nr } : {}), ...(s.bauteil ? { bauteil: s.bauteil } : {}), ...(s.text ? { text: s.text } : {}),
    });
  }
  return offen.length;
}
