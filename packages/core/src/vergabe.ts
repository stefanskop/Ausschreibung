/**
 * Ausschreibung und Vergabe: Bieter, Angebote, Rechenprüfung, Preisspiegel,
 * Spekulationsprüfung und Auftrags-LV.
 *
 * Angebote werden am Ausschreibungs-LV gespeichert (`lv.vergabe`). Die Preise
 * sind je Position über den Positionsschlüssel (Positionsnummer + MFV)
 * zugeordnet, damit sie unabhängig von internen IDs aus Bieterdateien
 * übernommen werden können.
 */
import { positionsbetrag, zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { newId, type Leistungsverzeichnis, type Position } from './model.js';
import { betrag, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { beteiligterSchreiben } from './beteiligte.js';

export interface Bieter {
  id: string;
  name: string;
  strasse?: string;
  plz?: string;
  ort?: string;
  telefon?: string;
  email?: string;
  kontaktperson?: string;
  /** Datum, an dem die Ausschreibungsunterlagen versendet wurden */
  versendetAm?: string;
  notiz?: string;
}

export interface AngebotsPreis {
  /** Einheitspreis laut Angebot */
  ep?: string;
  preisanteilLohn?: string;
  preisanteilSonstiges?: string;
  /** Positionspreis wie vom Bieter angegeben (für die Rechenprüfung) */
  gbBieter?: string;
  nichtAngeboten?: boolean;
  /** Menge in der Bieterdatei, falls abweichend */
  mengeBieter?: string;
}

export interface Angebot {
  id: string;
  bieterId: string;
  eingelangtAm?: string;
  /** Dateiname der eingelesenen Angebotsdatei */
  quelle?: string;
  /** Nachlass in Prozent (positiv = Nachlass, negativ = Aufschlag) */
  nachlassProzent?: string;
  /** Angebot ausgeschieden (z.B. formale Mängel) */
  ausgeschieden?: boolean;
  anmerkung?: string;
  preise: Record<string, AngebotsPreis>;
}

export interface Vergabe {
  bieter: Bieter[];
  angebote: Angebot[];
  /** Abweichung vom Median, ab der ein Einheitspreis als auffällig gilt (Prozent, Standard 30) */
  spekulationsgrenzeProzent?: string;
  /** Gewählter Bieter für den Vergabevorschlag */
  vorschlagBieterId?: string;
}

export const leereVergabe = (): Vergabe => ({ bieter: [], angebote: [] });

/** Schlüssel einer Position: Positionsnummer + Mehrfachverwendungskennzeichen */
export const positionsSchluessel = (nr: string, mfv?: string) => `${nr}${mfv ?? ''}`;

/** Positionen mit Menge (nur diese werden bepreist) */
function bepreisbar(lv: Leistungsverzeichnis) {
  return [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);
}

// ---------------------------------------------------------------------------
// Angebot einlesen und prüfen

export interface Pruefbericht {
  /** Positionen des LV ohne Preis im Angebot */
  ohnePreis: string[];
  /** Als „nicht angeboten“ gekennzeichnet */
  nichtAngeboten: string[];
  /** Positionen in der Bieterdatei, die es im LV nicht gibt */
  unbekannt: string[];
  /** Menge in der Bieterdatei weicht ab */
  mengenAbweichungen: { pos: string; lv: string; bieter: string }[];
  /** Positionspreis des Bieters ≠ Menge × EP */
  rechenfehler: { pos: string; bieter: string; richtig: string }[];
  /** Angebotssumme laut Bieter (falls in der Datei angegeben) */
  summeBieter?: string;
  anzahlPreise: number;
}

/** Preise aus einer Angebotsdatei (z.B. Angebots-ONLV), die als LV eingelesen wurde. */
export function angebotAusLv(ausschreibung: Leistungsverzeichnis, datei: Leistungsverzeichnis, bieterId: string, quelle?: string): { angebot: Angebot; bericht: Pruefbericht } {
  const preise: Record<string, AngebotsPreis> = {};
  const bieterPos = new Map<string, Position>();
  for (const k of allePositionen(datei)) bieterPos.set(positionsSchluessel(k.nr, k.pos.mfv), k.pos);
  for (const [key, p] of bieterPos) {
    if (p.einheit === undefined) continue;
    const ep = normalizeDecimal(p.einheitspreis);
    preise[key] = {
      ep,
      preisanteilLohn: normalizeDecimal(p.preisanteilLohn),
      preisanteilSonstiges: normalizeDecimal(p.preisanteilSonstiges),
      gbBieter: normalizeDecimal(p.pospreis),
      nichtAngeboten: ep === undefined && p.nichtAngeboten !== undefined && p.nichtAngeboten !== false ? true : undefined,
      mengeBieter: normalizeDecimal(p.menge),
    };
  }
  const angebot: Angebot = { id: newId('ang'), bieterId, quelle, eingelangtAm: new Date().toISOString().slice(0, 10), preise };
  return { angebot, bericht: pruefen(ausschreibung, angebot) };
}

/** Preise aus einer Tabelle (z.B. ausgefüllte Excel-Datei): Positionsnummer → EP */
export function angebotAusTabelle(ausschreibung: Leistungsverzeichnis, zeilen: { nr: string; ep?: string; gb?: string; menge?: string }[], bieterId: string, quelle?: string): { angebot: Angebot; bericht: Pruefbericht } {
  const preise: Record<string, AngebotsPreis> = {};
  for (const z of zeilen) {
    const key = z.nr.replace(/\s+/g, '');
    if (!key) continue;
    preise[key] = { ep: normalizeDecimal(z.ep), gbBieter: normalizeDecimal(z.gb), mengeBieter: normalizeDecimal(z.menge) };
  }
  const angebot: Angebot = { id: newId('ang'), bieterId, quelle, eingelangtAm: new Date().toISOString().slice(0, 10), preise };
  return { angebot, bericht: pruefen(ausschreibung, angebot) };
}

/** Rechenprüfung und Vollständigkeitsprüfung eines Angebots */
export function pruefen(lv: Leistungsverzeichnis, angebot: Angebot): Pruefbericht {
  const r: Pruefbericht = { ohnePreis: [], nichtAngeboten: [], unbekannt: [], mengenAbweichungen: [], rechenfehler: [], anzahlPreise: 0 };
  const bekannt = new Set<string>();
  for (const k of bepreisbar(lv)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    bekannt.add(key);
    const p = angebot.preise[key];
    if (p?.nichtAngeboten) { r.nichtAngeboten.push(key); continue; }
    if (!p || p.ep === undefined) { r.ohnePreis.push(key); continue; }
    r.anzahlPreise++;
    if (p.mengeBieter !== undefined && k.pos.menge !== undefined && toScaled(p.mengeBieter, 3) !== toScaled(k.pos.menge, 3)) {
      r.mengenAbweichungen.push({ pos: key, lv: normalizeDecimal(k.pos.menge)!, bieter: p.mengeBieter });
    }
    if (p.gbBieter !== undefined) {
      const richtig = betrag(k.pos.menge, p.ep);
      if (toScaled(richtig, 2) !== toScaled(p.gbBieter, 2)) r.rechenfehler.push({ pos: key, bieter: p.gbBieter, richtig });
    }
  }
  for (const key of Object.keys(angebot.preise)) if (!bekannt.has(key)) r.unbekannt.push(key);
  return r;
}

// ---------------------------------------------------------------------------
// Preisspiegel

export interface PreisspiegelBieter {
  bieterId: string;
  angebotId: string;
  name: string;
  /** Summe der Normalpositionen (Menge × EP, geprüft) */
  summe: string;
  nachlassProzent: string;
  nachlass: string;
  /** Gesamtpreis netto nach Nachlass */
  netto: string;
  /** Rang nach Netto (1 = Billigstbieter); ausgeschiedene/unvollständige ohne Rang */
  rang?: number;
  differenzZumBesten?: string;
  differenzProzent?: string;
  vollstaendig: boolean;
  ausgeschieden: boolean;
  /** Anzahl auffälliger Einheitspreise */
  auffaellig: number;
}

export interface PreisspiegelZelle {
  ep?: string;
  gb?: string;
  nichtAngeboten?: boolean;
  /** Abweichung vom Median in Prozent */
  abweichung?: string;
  auffaellig?: 'hoch' | 'niedrig' | 'null';
  billigst?: boolean;
}

export interface PreisspiegelZeile {
  schluessel: string;
  lg: string;
  stichwort: string;
  menge?: string;
  einheit?: string;
  positionsart?: string;
  zaehlt: boolean;
  zellen: PreisspiegelZelle[];
  min?: string;
  mittel?: string;
  median?: string;
}

export interface Preisspiegel {
  bieter: PreisspiegelBieter[];
  zeilen: PreisspiegelZeile[];
  /** Summen je LG und Bieter */
  lgSummen: { nr: string; ueberschrift: string; summen: string[] }[];
  grenzeProzent: string;
}

const median = (xs: bigint[]): bigint | undefined => {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2n;
};

/** Prozent-Abweichung a gegenüber b, 1 Nachkommastelle */
const prozent = (a: bigint, b: bigint): string => (b === 0n ? '0.0' : fromScaled(((a - b) * 1000n * 2n + b) / (b * 2n), 1));

export function preisspiegel(lv: Leistungsverzeichnis): Preisspiegel {
  const v = lv.vergabe ?? leereVergabe();
  const grenze = toScaled(v.spekulationsgrenzeProzent ?? '30', 2);
  const angebote = v.angebote.filter((a) => v.bieter.some((b) => b.id === a.bieterId));
  const name = (a: Angebot) => v.bieter.find((b) => b.id === a.bieterId)?.name ?? '?';
  const positionen = bepreisbar(lv);

  const summen = angebote.map(() => 0n);
  const vollstaendig = angebote.map(() => true);
  const auffaellig = angebote.map(() => 0);
  const lgSummenMap = new Map<string, { nr: string; ueberschrift: string; summen: bigint[] }>();

  const zeilen: PreisspiegelZeile[] = positionen.map((k) => {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const zaehlt = zaehltZurSumme(k.pos);
    const lgS = lgSummenMap.get(k.lg.id) ?? { nr: k.lg.nr, ueberschrift: k.lg.ueberschrift ?? '', summen: angebote.map(() => 0n) };
    lgSummenMap.set(k.lg.id, lgS);
    const eps: (bigint | undefined)[] = angebote.map((a) => {
      const p = a.preise[key];
      return p?.ep !== undefined && !p.nichtAngeboten ? toScaled(p.ep, 2) : undefined;
    });
    const gueltig = eps.filter((x, i): x is bigint => x !== undefined && !angebote[i]!.ausgeschieden);
    const med = median(gueltig);
    const min = gueltig.length ? gueltig.reduce((a, b) => (b < a ? b : a)) : undefined;
    const zellen: PreisspiegelZelle[] = angebote.map((a, i) => {
      const p = a.preise[key];
      const ep = eps[i];
      if (ep === undefined) {
        if (zaehlt) vollstaendig[i] = false;
        return { nichtAngeboten: p?.nichtAngeboten };
      }
      const gb = betrag(k.pos.menge, fromScaled(ep, 2));
      if (zaehlt) {
        summen[i]! += toScaled(gb, 2);
        lgS.summen[i]! += toScaled(gb, 2);
      }
      const z: PreisspiegelZelle = { ep: fromScaled(ep, 2), gb, billigst: !a.ausgeschieden && ep === min && gueltig.length > 1 };
      if (med !== undefined && med > 0n && gueltig.length >= 2) {
        const abw = toScaled(prozent(ep, med), 2);
        z.abweichung = prozent(ep, med);
        if (abw > grenze) z.auffaellig = 'hoch';
        else if (abw < -grenze) z.auffaellig = 'niedrig';
      }
      if (ep === 0n) z.auffaellig = 'null';
      if (z.auffaellig && !a.ausgeschieden) auffaellig[i]!++;
      return z;
    });
    const mittel = gueltig.length ? gueltig.reduce((a, b) => a + b, 0n) / BigInt(gueltig.length) : undefined;
    return {
      schluessel: key, lg: k.lg.nr,
      stichwort: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '),
      menge: k.pos.menge, einheit: k.pos.einheit, positionsart: k.pos.positionsart, zaehlt, zellen,
      min: min !== undefined ? fromScaled(min, 2) : undefined,
      mittel: mittel !== undefined ? fromScaled(mittel, 2) : undefined,
      median: med !== undefined ? fromScaled(med, 2) : undefined,
    };
  });

  const bieter: PreisspiegelBieter[] = angebote.map((a, i) => {
    const s = summen[i]!;
    const np = a.nachlassProzent ?? '0';
    const nl = -((s * toScaled(np, 3) * 2n + 100_000n) / 200_000n);
    return {
      bieterId: a.bieterId, angebotId: a.id, name: name(a),
      summe: fromScaled(s, 2), nachlassProzent: np, nachlass: fromScaled(nl, 2), netto: fromScaled(s + nl, 2),
      vollstaendig: vollstaendig[i]!, ausgeschieden: !!a.ausgeschieden, auffaellig: auffaellig[i]!,
    };
  });
  const wertbar = bieter.filter((b) => !b.ausgeschieden && b.vollstaendig).sort((a, b) => Number(toScaled(a.netto, 2) - toScaled(b.netto, 2)));
  const bester = wertbar[0];
  wertbar.forEach((b, i) => {
    b.rang = i + 1;
    if (bester) {
      const d = toScaled(b.netto, 2) - toScaled(bester.netto, 2);
      b.differenzZumBesten = fromScaled(d, 2);
      b.differenzProzent = prozent(toScaled(b.netto, 2), toScaled(bester.netto, 2));
    }
  });

  return {
    bieter,
    zeilen,
    lgSummen: [...lgSummenMap.values()].map((l) => ({ nr: l.nr, ueberschrift: l.ueberschrift, summen: l.summen.map((x) => fromScaled(x, 2)) })),
    grenzeProzent: fromScaled(grenze, 2),
  };
}

// ---------------------------------------------------------------------------
// Auftrags-LV

/**
 * Erstellt aus dem Ausschreibungs-LV und dem Angebot eines Bieters ein
 * bepreistes LV (Angebots-LV des Auftragnehmers) als Grundlage für Auftrag und Abrechnung.
 */
export function auftragsLv(lv: Leistungsverzeichnis, bieterId: string): Leistungsverzeichnis {
  const v = lv.vergabe;
  const b = v?.bieter.find((x) => x.id === bieterId);
  const a = v?.angebote.find((x) => x.bieterId === bieterId);
  if (!b || !a) throw new Error('Für diesen Bieter liegt kein Angebot vor.');
  const neu = structuredClone(lv);
  neu.id = newId('lv');
  neu.art = 'angebots-lv';
  delete neu.vergabe;
  neu.quelle = { ...(neu.quelle ?? { format: 'NEU' }), dateiname: undefined };
  neu.kenndaten.lvBezeichnung = `${lv.kenndaten.lvBezeichnung ?? ''} – Auftrag ${b.name}`.trim().slice(0, 60);
  neu.kenndaten.bieter = beteiligterSchreiben(undefined, 'bieter_auftragnehmer', {
    art: 'firma', name: b.name, strasse: b.strasse, plz: b.plz, ort: b.ort, land: b.ort ? 'AUT' : undefined,
    telefon: b.telefon, email: b.email, nachname: b.kontaktperson,
  });
  for (const k of allePositionen(neu)) {
    if (k.pos.einheit === undefined) continue;
    const p = a.preise[positionsSchluessel(k.nr, k.pos.mfv)];
    k.pos.einheitspreis = p?.nichtAngeboten ? undefined : p?.ep;
    k.pos.preisanteilLohn = p?.preisanteilLohn;
    k.pos.preisanteilSonstiges = p?.preisanteilSonstiges;
    k.pos.nichtAngeboten = p?.nichtAngeboten || undefined;
    k.pos.pospreis = undefined;
  }
  if (a.nachlassProzent && a.nachlassProzent !== '0') neu.nachlassProzent = a.nachlassProzent;
  return neu;
}

/** Summe eines Angebots ohne Preisspiegel (z.B. für Listen) */
export function angebotssumme(lv: Leistungsverzeichnis, a: Angebot): string {
  let s = 0n;
  for (const k of bepreisbar(lv)) {
    if (!zaehltZurSumme(k.pos)) continue;
    const p = a.preise[positionsSchluessel(k.nr, k.pos.mfv)];
    if (p?.ep !== undefined && !p.nichtAngeboten) s += toScaled(positionsbetrag({ ...k.pos, einheitspreis: p.ep }) ?? '0', 2);
  }
  return fromScaled(s, 2);
}
