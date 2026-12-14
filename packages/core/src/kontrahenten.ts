/**
 * Kontrahenten- und Jahresbauverträge: das LV ist ein Tarif, nach dem laufend kleine Aufträge
 * (Abrufe) mit eigenen Rechnungen abgerechnet werden. Je Rechnung Mengen je Tarifposition,
 * Erhöhungen getrennt nach Lohn und Sonstigem je Leistungsgruppe, Zu-/Abschläge auf gewählte
 * Gruppen, Umsatzsteuer. Die Statistik summiert die Mengen aller Rechnungen.
 */
import { zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export interface TarifZuschlag {
  id: string;
  bezeichnung: string;
  /** Prozent, positiv = Zuschlag, negativ = Nachlass */
  prozent: string;
  /** Leistungsgruppen, auf die der Zuschlag wirkt (leer = alle) */
  lgs?: string[];
}

export interface Kontrahententarif {
  /** Erhöhung der Tarifpreise (z.B. Indexanpassung) in %, getrennt nach Lohn und Sonstigem */
  erhoehungLohnProzent?: string;
  erhoehungSonstigesProzent?: string;
  /** Leistungsgruppen, für die die Erhöhung gilt (leer = alle) */
  erhoehungLgs?: string[];
  zuschlaege: TarifZuschlag[];
  ustProzent?: string;
  rechnungen: Tarifrechnung[];
}

export interface Tarifrechnung {
  id: string;
  nr: string;
  datum?: string;
  /** Auftrag bzw. Abruf (Auftragsnummer, Objekt, Adresse) */
  auftrag?: string;
  leistungVon?: string;
  leistungBis?: string;
  text?: string;
  /** Positionsschlüssel → Menge */
  mengen: Record<string, string>;
  /** Abweichende Erhöhung für diese Rechnung (sonst die des Tarifs) */
  erhoehungLohnProzent?: string;
  erhoehungSonstigesProzent?: string;
  bezahlt?: boolean;
}

export const leererTarif = (): Kontrahententarif => ({ zuschlaege: [], rechnungen: [] });

export function tarifrechnungAnlegen(lv: Leistungsverzeichnis): Tarifrechnung {
  lv.kontrahenten ??= leererTarif();
  const nrn = lv.kontrahenten.rechnungen.map((r) => Number(r.nr.replace(/\D/g, '')) || 0);
  const r: Tarifrechnung = { id: newId('kr'), nr: String(Math.max(0, ...nrn) + 1), datum: new Date().toISOString().slice(0, 10), mengen: {} };
  lv.kontrahenten.rechnungen.push(r);
  return r;
}

export interface TarifZeile { key: string; lg: string; stichwort?: string; einheit?: string; menge: string; ep: string; lohn: string; sonstiges: string; betrag: string }

export interface TarifLg {
  lg: string;
  titel?: string;
  lohn: string;
  sonstiges: string;
  erhoehungLohn: string;
  erhoehungSonstiges: string;
  /** Summe inkl. Erhöhung */
  summe: string;
}

export interface TarifrechnungErgebnis {
  zeilen: TarifZeile[];
  lgs: TarifLg[];
  /** Leistungssumme inkl. Erhöhungen */
  leistung: string;
  zuschlaege: { bezeichnung: string; prozent: string; basis: string; betrag: string }[];
  netto: string;
  ustProzent: string;
  ust: string;
  brutto: string;
  /** Mengen zu Positionen, die nicht (mehr) im Tarif sind */
  unbekannt: string[];
}

const pct = (wert: bigint, p: string | undefined) => (p ? divRound(wert * toScaled(p, 4), 1000000n) : 0n);

/** Rechnet eine Tarifrechnung (Beträge auf Cent je Position, Erhöhungen und Zuschläge je LG-Summe) */
export function tarifrechnungRechnen(lv: Leistungsverzeichnis, r: Tarifrechnung): TarifrechnungErgebnis {
  const t = lv.kontrahenten ?? leererTarif();
  const eL = r.erhoehungLohnProzent ?? t.erhoehungLohnProzent;
  const eS = r.erhoehungSonstigesProzent ?? t.erhoehungSonstigesProzent;
  const zeilen: TarifZeile[] = [];
  const lgs = new Map<string, { titel?: string; l: bigint; s: bigint }>();
  const bekannt = new Set<string>();
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    bekannt.add(key);
    const m = r.mengen[key];
    if (!m || toScaled(m, 3) === 0n) continue;
    const m3 = toScaled(m, 3);
    const ep = toScaled(k.pos.einheitspreis ?? '0', 2);
    // Preisanteile: Lohn und Sonstiges, ohne Anteile zählt der ganze EP als Sonstiges
    const pl = k.pos.preisanteilLohn !== undefined ? toScaled(k.pos.preisanteilLohn, 2) : 0n;
    const ps = k.pos.preisanteilLohn !== undefined || k.pos.preisanteilSonstiges !== undefined ? toScaled(k.pos.preisanteilSonstiges ?? '0', 2) : ep;
    const lohn = divRound(m3 * pl, 1000n), sonst = divRound(m3 * ps, 1000n);
    zeilen.push({ key, lg: k.lg.nr, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz, einheit: k.pos.einheit, menge: fromScaled(m3, 3), ep: fromScaled(ep, 2), lohn: fromScaled(lohn, 2), sonstiges: fromScaled(sonst, 2), betrag: fromScaled(lohn + sonst, 2) });
    const g = lgs.get(k.lg.nr) ?? { titel: k.lg.ueberschrift, l: 0n, s: 0n };
    g.l += lohn; g.s += sonst;
    lgs.set(k.lg.nr, g);
  }
  const lgSumme = new Map<string, bigint>();
  let leistung = 0n;
  const lgZeilen = [...lgs].sort(([a], [b]) => a.localeCompare(b, 'de', { numeric: true })).map(([lg, g]): TarifLg => {
    const gilt = !t.erhoehungLgs?.length || t.erhoehungLgs.includes(lg);
    const el = gilt ? pct(g.l, eL) : 0n, es = gilt ? pct(g.s, eS) : 0n;
    const s = g.l + g.s + el + es;
    lgSumme.set(lg, s);
    leistung += s;
    return { lg, titel: g.titel, lohn: fromScaled(g.l, 2), sonstiges: fromScaled(g.s, 2), erhoehungLohn: fromScaled(el, 2), erhoehungSonstiges: fromScaled(es, 2), summe: fromScaled(s, 2) };
  });
  let netto = leistung;
  const zuschlaege = t.zuschlaege.map((z) => {
    const basis = [...lgSumme].filter(([lg]) => !z.lgs?.length || z.lgs.includes(lg)).reduce((a, [, v]) => a + v, 0n);
    const b = pct(basis, z.prozent);
    netto += b;
    return { bezeichnung: z.bezeichnung, prozent: z.prozent, basis: fromScaled(basis, 2), betrag: fromScaled(b, 2) };
  });
  const ustP = t.ustProzent ?? '20';
  const ust = pct(netto, ustP);
  return {
    zeilen, lgs: lgZeilen, leistung: fromScaled(leistung, 2), zuschlaege, netto: fromScaled(netto, 2), ustProzent: ustP, ust: fromScaled(ust, 2), brutto: fromScaled(netto + ust, 2),
    unbekannt: Object.keys(r.mengen).filter((k) => !bekannt.has(k) && toScaled(r.mengen[k] || '0', 3) !== 0n),
  };
}

export interface TarifStatistikZeile { key: string; lg: string; stichwort?: string; einheit?: string; ep: string; mengen: Record<string, string>; menge: string; betrag: string; rechnungen: number }

/** Statistik: Mengen aller (oder ausgewählter) Rechnungen je Tarifposition, gegliedert nach LG */
export function tarifStatistik(lv: Leistungsverzeichnis, o: { von?: string; bis?: string } = {}): { zeilen: TarifStatistikZeile[]; rechnungen: Tarifrechnung[]; summe: string } {
  const rechnungen = (lv.kontrahenten?.rechnungen ?? []).filter((r) => (!o.von || (r.datum ?? '') >= o.von) && (!o.bis || (r.datum ?? '') <= o.bis));
  const zeilen: TarifStatistikZeile[] = [];
  let summe = 0n;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const mengen: Record<string, string> = {};
    let m = 0n;
    for (const r of rechnungen) if (r.mengen[key] && toScaled(r.mengen[key]!, 3) !== 0n) { mengen[r.id] = fromScaled(toScaled(r.mengen[key]!, 3), 3); m += toScaled(r.mengen[key]!, 3); }
    if (m === 0n) continue;
    const ep = toScaled(k.pos.einheitspreis ?? '0', 2);
    const b = divRound(m * ep, 1000n);
    summe += b;
    zeilen.push({ key, lg: k.lg.nr, stichwort: k.pos.stichwort ?? k.pos.stichwortKurz, einheit: k.pos.einheit, ep: fromScaled(ep, 2), mengen, menge: fromScaled(m, 3), betrag: fromScaled(b, 2), rechnungen: Object.keys(mengen).length });
  }
  return { zeilen, rechnungen, summe: fromScaled(summe, 2) };
}
