/**
 * Abrechnung eines beauftragten LV (Auftrags-LV mit Einheitspreisen):
 * Teil- und Schlussrechnungen, Rechnungsprüfung, Rücklässe, Regie und Nachträge.
 *
 * Rechnungen werden – wie in Österreich üblich – kumulativ geführt: jede
 * Rechnung enthält die Gesamtleistung bis zum Leistungsstichtag; davon werden
 * die bisherigen Rechnungen abgezogen.
 *
 * - Eingereichte Menge = Angabe des Auftragnehmers, geprüfte Menge = Ergebnis der Rechnungsprüfung.
 *   Ist eine Rechnung geprüft, wird mit der geprüften Menge gerechnet (fehlt sie, mit der eingereichten).
 * - Deckungsrücklass (Teilrechnungen) und Haftrücklass (Schlussrechnung) in Prozent der Gesamtleistung.
 * - Nachtragspositionen (Position.nachtrag = Nachtragsnummer) zählen erst, wenn der Nachtrag beauftragt ist.
 */
import { zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { indexgruppen, lzVonRechnung, mengenJePp, ppAenderung, ppBetragPosition, ppBezeichnung, ppFuerLz, preisperiodenAktiv } from './preisperioden.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { betrag, divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { ausmassAuswerten, FormelFehler, type AusmassZeile, type RechenUmgebung } from './mengenermittlung.js';
import { positionsSchluessel } from './vergabe.js';
import type { Kostensplit } from './kostensplit.js';
import type { Aufmassblatt } from './aufmassblatt.js';
import type { Rechnungsverwaltung } from './rechnungsverwaltung.js';
import { indexAenderung, indexFuerLg, monatVon, type Haftbrief, type Preisgleitung, type Rechnungsangaben, type ZuschlagNachlass } from './rechnungswesen.js';

export interface RechnungsMenge {
  /** Kumulierte Menge laut Auftragnehmer */
  eingereicht?: string;
  /** Kumulierte Menge laut Prüfung */
  geprueft?: string;
  /** Ausmaß des Auftragnehmers (ergibt die eingereichte Menge) */
  ausmass?: AusmassZeile[];
  /** Prüfvermerk */
  vermerk?: string;
  /** Aufteilung der kumulierten Menge auf Leistungszeiträume (JJJJ-MM), z.B. aus einer ONRE-Datei */
  zeitraeume?: { lz: string; menge: string; akz?: string }[];
}

export interface Rechnung {
  id: string;
  /** Laufende Nummer (1, 2, …) */
  nr: number;
  art: 'teil' | 'schluss';
  /** Art der Teilrechnung laut ÖNORM A 2063 (Standard: Abschlagsrechnung) */
  rechnungsart?: 'abschlag' | 'teilschluss' | 'regie';
  /** Teilschlussrechnung: Nummer der zugehörigen Abschlagsrechnung und abgerechneter Bereich */
  teilschluss?: { arnr?: number; vonPos?: string; bisPos?: string; lzVon?: string; lzBis?: string };
  datum?: string;
  /** Leistungsstichtag */
  leistungBis?: string;
  status: 'entwurf' | 'eingereicht' | 'geprueft';
  /** Rechnungsbetrag netto laut Auftragnehmer (für den Vergleich) */
  betragAn?: string;
  mengen: Record<string, RechnungsMenge>;
  /** Prozentsätze (Standard aus der Abrechnung) */
  deckungsruecklassProzent?: string;
  haftruecklassProzent?: string;
  anmerkung?: string;
  /** Mengen wurden aus den Aufmaßblättern übernommen */
  ausBlaettern?: boolean;
  /** Rechnungsnummer des Auftragnehmers */
  rechnungsNrAn?: string;
  /** Eingang beim Auftraggeber (Beginn der Zahlungsfrist) */
  eingangAm?: string;
  leistungVon?: string;
  /** Leistungsmonat für die Preisgleitung (JJJJ-MM, sonst aus „Leistung bis“) */
  preisgleitungMonat?: string;
  /** Rücklass durch diesen Haftbrief abgelöst */
  haftbriefId?: string;
}

export interface RegieEintrag {
  id: string;
  datum?: string;
  beschreibung: string;
  menge: string;
  einheit: string;
  /** Einheitspreis (Regiesatz) */
  ep: string;
  /** Mit welcher Rechnung erstmals abgerechnet (Nummer) */
  rechnungNr?: number;
  anerkannt?: boolean;
}

export interface Nachtrag {
  id: string;
  /** Nachtragsnummer, z.B. „N01“ */
  nr: string;
  bezeichnung: string;
  status: 'eingereicht' | 'beauftragt' | 'abgelehnt';
  datum?: string;
  /** Angebotsbetrag laut Auftragnehmer */
  betragAn?: string;
}

export interface Abrechnung {
  rechnungen: Rechnung[];
  regie: RegieEintrag[];
  nachtraege: Nachtrag[];
  deckungsruecklassProzent?: string;
  haftruecklassProzent?: string;
  ustProzent?: string;
  aufmassblaetter?: Aufmassblatt[];
  zuschlaege?: ZuschlagNachlass[];
  preisgleitung?: Preisgleitung;
  haftbriefe?: Haftbrief[];
  rechnungsangaben?: Rechnungsangaben;
  /** Rechnungsverwaltung: Zusatzzeilen, Skonto, gestellte Rechnungen, erhaltene Zahlungen */
  rechnungsverwaltung?: Rechnungsverwaltung;
  /** Aufteilung der Rechnungen auf Kostenträger */
  kostensplit?: Kostensplit;
}

export const leereAbrechnung = (): Abrechnung => ({ rechnungen: [], regie: [], nachtraege: [] });

/** Zählt die Position zur Auftrags- bzw. Abrechnungssumme? (Nachträge nur, wenn beauftragt) */
export function zaehltInAbrechnung(lv: Leistungsverzeichnis, p: Position): boolean {
  if (!zaehltZurSumme(p) || p.einheit === undefined) return false;
  if (!p.nachtrag) return true;
  return lv.abrechnung?.nachtraege.some((n) => n.nr === p.nachtrag && n.status === 'beauftragt') ?? false;
}

/**
 * Darf eine Position in einer Rechnung abgerechnet werden? Anders als bei der
 * Auftragssumme zählen Eventualpositionen mit, sobald Mengen eingetragen sind
 * (sie wurden dann gesondert beauftragt und ausgeführt). Nicht gewählte
 * Wahlpositionen bleiben ausgenommen.
 */
export function abrechenbar(lv: Leistungsverzeichnis, p: Position): boolean {
  if (p.einheit === undefined || p.positionsart === 'wahlposition') return false;
  if (!p.nachtrag) return true;
  return lv.abrechnung?.nachtraege.some((n) => n.nr === p.nachtrag && n.status === 'beauftragt') ?? false;
}

/**
 * Rechenumgebung für das Ausmaß einer Rechnung: LV-weite Variablen und
 * Mengenverweise auf die eingereichten Mengen anderer Positionen derselben Rechnung.
 */
export function rechnungsUmgebung(r: Rechnung, lv?: Leistungsverzeichnis): RechenUmgebung {
  const laufend = new Set<string>();
  const cache = new Map<string, string | undefined>();
  const umg: RechenUmgebung = {
    variablen: lv?.ausmassVariablen,
    menge: (key) => {
      const m = r.mengen[key];
      if (!m) return undefined;
      if (m.eingereicht !== undefined || !m.ausmass?.length) return m.eingereicht;
      if (cache.has(key)) return cache.get(key);
      if (laufend.has(key)) throw new FormelFehler(`Zirkelbezug über Position [${key}]`);
      laufend.add(key);
      try {
        const a = ausmassAuswerten(m.ausmass, umg);
        if (a.fehlerhaft) throw new FormelFehler(`Ausmaß von [${key}] ist fehlerhaft`);
        cache.set(key, a.summe);
        return a.summe;
      } finally {
        laufend.delete(key);
      }
    },
  };
  return umg;
}

/** Eingereichte Menge (Angabe des AN oder Summe seines Ausmaßes) */
export function eingereichteMenge(r: Rechnung, key: string, lv?: Leistungsverzeichnis): string | undefined {
  const m = r.mengen[key];
  if (!m) return undefined;
  return m.eingereicht ?? (m.ausmass?.length ? ausmassAuswerten(m.ausmass, rechnungsUmgebung(r, lv)).summe : undefined);
}

/** Menge einer Rechnungsposition (geprüft vor eingereicht vor Ausmaß) */
export function rechnungsMenge(r: Rechnung, key: string, lv?: Leistungsverzeichnis): string | undefined {
  const m = r.mengen[key];
  if (!m) return undefined;
  const eingereicht = eingereichteMenge(r, key, lv);
  return r.status === 'geprueft' ? m.geprueft ?? eingereicht : eingereicht;
}

const pct = (basis: bigint, prozent: string | undefined) => (toScaled(prozent ?? '0', 6) * basis * 2n + 100_000_000n) / 200_000_000n;

export interface RechnungsErgebnis {
  rechnungId: string;
  nr: number;
  art: Rechnung['art'];
  status: Rechnung['status'];
  /** Kumulierte Leistung aus LV-Positionen (Menge × EP) */
  leistungPositionen: string;
  /** Kumulierte Regieleistungen */
  leistungRegie: string;
  nachlassProzent: string;
  nachlass: string;
  /** Weitere Aufschläge und Nachlässe (kumuliert) */
  zuschlaege: { id: string; bezeichnung: string; prozent: string; basis: string; betrag: string; entfallen?: boolean; begrenzt?: boolean }[];
  /** Preisgleitung kumuliert und je Abrechnungsperiode */
  preisgleitung: string;
  preisgleitungPerioden: { nr: number; monat?: string; basis: string; betrag: string; aenderungen: { index: string; aenderungProzent?: string; wirksamProzent?: string }[]; fehler: string[] }[];
  /** Bei Preisperioden: kumulierte Menge je Position und Preisperiode */
  ppMengen?: Record<string, string[]>;
  /** Leistung LV-Positionen kumuliert je Leistungsgruppe */
  leistungJeLg: Record<string, string>;
  /** Gesamtleistung kumuliert netto (nach Nachlass, Aufschlägen und Preisgleitung) */
  gesamtleistung: string;
  ruecklassArt: 'Deckungsrücklass' | 'Haftrücklass';
  ruecklassProzent: string;
  ruecklass: string;
  /** Durch Haftbrief abgelöster Teil des Rücklasses */
  ruecklassAbgeloest?: string;
  /** Abzüglich bisherige Rechnungen (deren Gesamtleistung − Rücklass) */
  bisherige: string;
  /** Rechnungsbetrag netto */
  netto: string;
  ustProzent: string;
  ust: string;
  brutto: string;
  /** Rechnungsbetrag laut Auftragnehmer und Differenz zur Prüfung */
  betragAn?: string;
  differenzAn?: string;
  /** Positionen mit Menge über der Auftragsmenge (Mehrmengen) */
  mehrmengen: { pos: string; auftrag: string; menge: string }[];
  /** Positionen mit geprüfter Menge ≠ eingereichter Menge */
  korrigiert: { pos: string; eingereicht: string; geprueft: string }[];
}

export interface Abrechnungsstand {
  /** Auftragssumme netto (inkl. beauftragter Nachträge, nach Nachlass) */
  auftragssumme: string;
  auftragssummeOhneNachtraege: string;
  nachtraegeBeauftragt: string;
  rechnungen: RechnungsErgebnis[];
  /** Abgerechnet (letzte Rechnung, kumuliert) in Prozent der Auftragssumme */
  abgerechnetProzent: string;
  /** Je Position: Auftragsmenge und kumulierte Mengen je Rechnung */
  positionen: { key: string; nr: string; stichwort: string; einheit?: string; ep?: string; auftragsmenge?: string; nachtrag?: string; positionsart?: string; mengen: (string | undefined)[] }[];
}

export function abrechnungsstand(lv: Leistungsverzeichnis): Abrechnungsstand {
  const a = lv.abrechnung ?? leereAbrechnung();
  const nlP = lv.nachlassProzent ?? '0';
  const ustP = a.ustProzent ?? '20';
  const rechnungen = [...a.rechnungen].sort((x, y) => x.nr - y.nr);
  const pos = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);

  let auftrag = 0n, auftragOhneNt = 0n;
  const auftragJeLg = new Map<string, bigint>();
  const ohneNtJeLg = new Map<string, bigint>();
  for (const k of pos) {
    if (!zaehltInAbrechnung(lv, k.pos)) continue;
    const b = toScaled(betrag(k.pos.menge, k.pos.einheitspreis ?? '0'), 2);
    auftrag += b;
    auftragJeLg.set(k.lg.nr, (auftragJeLg.get(k.lg.nr) ?? 0n) + b);
    if (!k.pos.nachtrag) { auftragOhneNt += b; ohneNtJeLg.set(k.lg.nr, (ohneNtJeLg.get(k.lg.nr) ?? 0n) + b); }
  }
  const nachlassVon = (x: bigint) => -pct(x, nlP);

  let vorher = 0n; // bisher in Rechnung gestellt (netto nach Rücklass)
  let vorigeJeLg = new Map<string, bigint>();
  let pgKum = 0n;
  const pgPerioden: RechnungsErgebnis['preisgleitungPerioden'] = [];
  const ppAktiv = preisperiodenAktiv(a.preisgleitung);
  const lzKum = new Map<string, Map<string, bigint>>();
  const summeLgs = (m: Map<string, bigint>, lgs?: string[]) => [...m].filter(([lg]) => !lgs?.length || lgs.includes(lg)).reduce((s, [, v]) => s + v, 0n);
  const ergebnisse: RechnungsErgebnis[] = rechnungen.map((r) => {
    let lp = 0n;
    const jeLg = new Map<string, bigint>();
    const mehrmengen: RechnungsErgebnis['mehrmengen'] = [];
    const korrigiert: RechnungsErgebnis['korrigiert'] = [];
    const ppFehler: string[] = [];
    const ppMengen: Record<string, string[]> = {};
    let ppKum = 0n;
    for (const k of pos) {
      const key = positionsSchluessel(k.nr, k.pos.mfv);
      const m = rechnungsMenge(r, key, lv);
      if (m === undefined) continue;
      if (abrechenbar(lv, k.pos)) {
        const b = toScaled(betrag(m, k.pos.einheitspreis ?? '0'), 2);
        lp += b;
        jeLg.set(k.lg.nr, (jeLg.get(k.lg.nr) ?? 0n) + b);
        if (ppAktiv) {
          // Kumulierte Menge je Leistungszeitraum: Aufteilung aus der Datei, sonst Zuwachs im LZ der Rechnung
          const mk = toScaled(m, 3);
          const zr = r.mengen[key]?.zeitraeume;
          let jeLz: Map<string, bigint>;
          if (zr?.length && zr.reduce((s, x) => s + toScaled(x.menge, 3), 0n) === mk) {
            jeLz = new Map();
            for (const x of zr) jeLz.set(x.lz, (jeLz.get(x.lz) ?? 0n) + toScaled(x.menge, 3));
          } else {
            jeLz = new Map(lzKum.get(key) ?? []);
            const zuw = mk - [...jeLz.values()].reduce((s, v) => s + v, 0n);
            if (zuw !== 0n) { const lz = lzVonRechnung(r); jeLz.set(lz, (jeLz.get(lz) ?? 0n) + zuw); }
          }
          lzKum.set(key, jeLz);
          const jePp = mengenJePp(a.preisgleitung!, jeLz);
          ppMengen[key] = jePp.map((v) => fromScaled(v, 3));
          ppKum += ppBetragPosition(a.preisgleitung!, { igr: k.pos.indexgruppe, ep: k.pos.einheitspreis, lohn: k.pos.preisanteilLohn, sonstiges: k.pos.preisanteilSonstiges }, jePp, ppFehler);
        }
      }
      if (k.pos.menge !== undefined && toScaled(m, 3) > toScaled(k.pos.menge, 3)) mehrmengen.push({ pos: key, auftrag: normalizeDecimal(k.pos.menge)!, menge: m });
      const rm = r.mengen[key];
      const ein = eingereichteMenge(r, key, lv);
      if (rm?.geprueft !== undefined && ein !== undefined && toScaled(rm.geprueft, 3) !== toScaled(ein, 3)) korrigiert.push({ pos: key, eingereicht: ein, geprueft: rm.geprueft });
    }
    let regie = 0n;
    for (const e of a.regie) {
      if (e.rechnungNr === undefined || e.rechnungNr > r.nr) continue;
      if (r.status === 'geprueft' && e.anerkannt === false) continue;
      regie += toScaled(betrag(e.menge, e.ep), 2);
    }
    const schluss = r.art === 'schluss';
    // Weitere Aufschläge und Nachlässe auf die Positionsleistung (je Geltungsbereich)
    const zuschlaege: RechnungsErgebnis['zuschlaege'] = [];
    let zs = 0n;
    for (const z of a.zuschlaege ?? []) {
      const leistung = summeLgs(jeLg, z.lgs);
      const auftragBereich = summeLgs(auftragJeLg, z.lgs);
      let basis = leistung;
      let begrenzt = false;
      if (z.grenzeMehrProzent !== undefined && z.grenzeMehrProzent !== '') {
        const grenze = auftragBereich + pct(auftragBereich, z.grenzeMehrProzent);
        if (basis > grenze) { basis = grenze; begrenzt = true; }
      }
      const entfallen = schluss && z.grenzeMinderProzent !== undefined && z.grenzeMinderProzent !== ''
        && leistung < auftragBereich - pct(auftragBereich, z.grenzeMinderProzent);
      const b = entfallen ? 0n : (z.art === 'nachlass' ? -1n : 1n) * pct(basis, z.prozent);
      zs += b;
      zuschlaege.push({ id: z.id, bezeichnung: z.bezeichnung, prozent: z.art === 'nachlass' ? `-${normalizeDecimal(z.prozent)}` : normalizeDecimal(z.prozent)!, basis: fromScaled(basis, 2), betrag: fromScaled(b, 2), ...(entfallen ? { entfallen } : {}), ...(begrenzt ? { begrenzt } : {}) });
    }
    const summe = lp + regie + zs;
    const nl = nachlassVon(summe);
    // Preisgleitung: Leistungszuwachs dieser Periode je Indexreihe (nach Nachlass) × wirksame Indexänderung
    const pg = a.preisgleitung;
    if (ppAktiv) {
      const lz = lzVonRechnung(r);
      const i = ppFuerLz(pg!, lz || undefined);
      const kum = ppKum - pct(ppKum, nlP);
      const aenderungen: { index: string; aenderungProzent?: string; wirksamProzent?: string }[] = [];
      for (const igr of indexgruppen(pg!)) for (const an of ['lohn', 'sonstiges'] as const) {
        const ae = ppAenderung(pg!, i, igr, an);
        if (!ae.fehler) aenderungen.push({ index: `${ppBezeichnung(pg!, i)} IGr ${igr} ${an === 'lohn' ? 'Lohn' : 'Sonstiges'}`, aenderungProzent: ae.aenderungProzent, wirksamProzent: ae.wirksamProzent });
      }
      pgPerioden.push({ nr: r.nr, monat: lz || undefined, basis: fromScaled(lp, 2), betrag: fromScaled(kum - pgKum, 2), aenderungen, fehler: ppFehler });
      pgKum = kum;
    } else if (pg?.aktiv) {
      const monat = r.preisgleitungMonat ?? monatVon(r.leistungBis) ?? monatVon(r.datum);
      const fehler: string[] = [];
      const aenderungen: { index: string; aenderungProzent?: string; wirksamProzent?: string }[] = [];
      let basis = 0n, periode = 0n;
      const lgs = new Set([...jeLg.keys(), ...vorigeJeLg.keys()]);
      for (const lg of lgs) {
        const zuwachs = (jeLg.get(lg) ?? 0n) - (vorigeJeLg.get(lg) ?? 0n);
        if (zuwachs === 0n) continue;
        const idx = indexFuerLg(pg, lg);
        if (!idx) continue;
        const netto = zuwachs - pct(zuwachs, nlP);
        const ae = indexAenderung(pg, idx, monat);
        if (ae.fehler) { if (!fehler.includes(ae.fehler)) fehler.push(ae.fehler); continue; }
        if (!aenderungen.some((x) => x.index === idx.bezeichnung)) aenderungen.push({ index: idx.bezeichnung, aenderungProzent: ae.aenderungProzent, wirksamProzent: ae.wirksamProzent });
        basis += netto;
        periode += divRound(netto * toScaled(ae.wirksamProzent!, 4), 1_000_000n);
      }
      pgKum += periode;
      pgPerioden.push({ nr: r.nr, monat, basis: fromScaled(basis, 2), betrag: fromScaled(periode, 2), aenderungen, fehler });
    }
    vorigeJeLg = jeLg;
    const gesamt = summe + nl + pgKum;
    const rlP = schluss ? r.haftruecklassProzent ?? a.haftruecklassProzent ?? '3' : r.deckungsruecklassProzent ?? a.deckungsruecklassProzent ?? '0';
    let rl = pct(gesamt, rlP);
    let abgeloest: bigint | undefined;
    const hb = r.haftbriefId ? a.haftbriefe?.find((h) => h.id === r.haftbriefId) : undefined;
    if (hb && !hb.zurueckgegeben) {
      abgeloest = rl < toScaled(hb.betrag, 2) ? rl : toScaled(hb.betrag, 2);
      rl -= abgeloest;
    }
    const angefordert = gesamt - rl;
    const netto = angefordert - vorher;
    const ust = pct(netto, ustP);
    const e: RechnungsErgebnis = {
      rechnungId: r.id, nr: r.nr, art: r.art, status: r.status,
      leistungPositionen: fromScaled(lp, 2), leistungRegie: fromScaled(regie, 2),
      nachlassProzent: nlP, nachlass: fromScaled(nl, 2), zuschlaege,
      preisgleitung: fromScaled(pgKum, 2), preisgleitungPerioden: [...pgPerioden],
      ...(ppAktiv ? { ppMengen } : {}),
      leistungJeLg: Object.fromEntries([...jeLg].map(([k, v]) => [k, fromScaled(v, 2)])),
      gesamtleistung: fromScaled(gesamt, 2),
      ruecklassArt: schluss ? 'Haftrücklass' : 'Deckungsrücklass', ruecklassProzent: rlP, ruecklass: fromScaled(-rl, 2),
      ...(abgeloest !== undefined ? { ruecklassAbgeloest: fromScaled(abgeloest, 2) } : {}),
      bisherige: fromScaled(-vorher, 2), netto: fromScaled(netto, 2), ustProzent: ustP, ust: fromScaled(ust, 2), brutto: fromScaled(netto + ust, 2),
      mehrmengen, korrigiert,
    };
    if (r.betragAn !== undefined) {
      e.betragAn = normalizeDecimal(r.betragAn);
      e.differenzAn = fromScaled(netto - toScaled(r.betragAn, 2), 2);
    }
    vorher = angefordert;
    return e;
  });

  // Nachlässe laut Angebot (je LG, nach Preisanteilen) mindern schon die Auftragssumme
  const mitZuschlag = (jeLg: Map<string, bigint>) => (a.zuschlaege ?? []).filter((z) => z.imAuftrag)
    .reduce((s, z) => s + (z.art === 'nachlass' ? -1n : 1n) * pct(summeLgs(jeLg, z.lgs), z.prozent), 0n);
  const auftragVorNachlass = auftrag + mitZuschlag(auftragJeLg), ohneNtVorNachlass = auftragOhneNt + mitZuschlag(ohneNtJeLg);
  const gesamtAuftrag = auftragVorNachlass + nachlassVon(auftragVorNachlass);
  const letzte = ergebnisse.at(-1);
  const abgerechnet = letzte ? toScaled(letzte.gesamtleistung, 2) : 0n;
  return {
    auftragssumme: fromScaled(gesamtAuftrag, 2),
    auftragssummeOhneNachtraege: fromScaled(ohneNtVorNachlass + nachlassVon(ohneNtVorNachlass), 2),
    nachtraegeBeauftragt: fromScaled(auftrag - auftragOhneNt, 2),
    rechnungen: ergebnisse,
    abgerechnetProzent: gesamtAuftrag === 0n ? '0.0' : fromScaled((abgerechnet * 1000n * 2n + gesamtAuftrag) / (gesamtAuftrag * 2n), 1),
    positionen: pos.map((k) => {
      const key = positionsSchluessel(k.nr, k.pos.mfv);
      return {
        key, nr: k.nr + (k.pos.mfv ?? ''), stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '),
        einheit: k.pos.einheit, ep: k.pos.einheitspreis, auftragsmenge: k.pos.menge, nachtrag: k.pos.nachtrag, positionsart: k.pos.positionsart,
        mengen: rechnungen.map((r) => rechnungsMenge(r, key, lv)),
      };
    }),
  };
}

/** Neue Rechnung anlegen; übernimmt die Mengen der vorigen Rechnung als Ausgangsstand. */
export function rechnungAnlegen(lv: Leistungsverzeichnis, art: Rechnung['art'] = 'teil'): Rechnung {
  lv.abrechnung ??= leereAbrechnung();
  const a = lv.abrechnung;
  if (a.rechnungen.some((r) => r.art === 'schluss')) throw new Error('Es gibt bereits eine Schlussrechnung.');
  const vorige = [...a.rechnungen].sort((x, y) => y.nr - x.nr)[0];
  const mengen: Record<string, RechnungsMenge> = {};
  if (vorige) {
    for (const [k, m] of Object.entries(vorige.mengen)) {
      const v = rechnungsMenge(vorige, k, lv);
      if (v !== undefined) mengen[k] = { eingereicht: v };
    }
  }
  const r: Rechnung = { id: newId('re'), nr: (vorige?.nr ?? 0) + 1, art, status: 'entwurf', datum: new Date().toISOString().slice(0, 10), mengen };
  a.rechnungen.push(r);
  return r;
}

/** Nachtrag anlegen; Nachtragspositionen werden im LV mit `nachtrag = nr` gekennzeichnet. */
export function nachtragAnlegen(lv: Leistungsverzeichnis, bezeichnung: string): Nachtrag {
  lv.abrechnung ??= leereAbrechnung();
  const nrs = lv.abrechnung.nachtraege.map((n) => Number(n.nr.replace(/\D/g, '')) || 0);
  const n: Nachtrag = { id: newId('nt'), nr: `N${String(Math.max(0, ...nrs) + 1).padStart(2, '0')}`, bezeichnung, status: 'eingereicht', datum: new Date().toISOString().slice(0, 10) };
  lv.abrechnung.nachtraege.push(n);
  return n;
}

/** Summe der Nachtragspositionen (Menge × EP, vor Nachlass) */
export function nachtragssumme(lv: Leistungsverzeichnis, nr: string): string {
  let s = 0n;
  for (const k of allePositionen(lv)) if (k.pos.nachtrag === nr && zaehltZurSumme(k.pos) && k.pos.einheit !== undefined) s += toScaled(betrag(k.pos.menge, k.pos.einheitspreis ?? '0'), 2);
  return fromScaled(s, 2);
}
