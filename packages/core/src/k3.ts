/**
 * Bruttomittellohn / Personalpreis (K3-Satz) in Anlehnung an ÖNORM B 2061.
 *
 * Ein K3-Satz beschreibt die Partie (Beschäftigungsgruppen aus einer Lohntafel, Anzahl,
 * Überzahlung), die Arbeitszeit (Überstunden mit Zuschlag), Zulagen, die bezahlten
 * Nichtleistungszeiten und Sonderzahlungen, die Abgaben des Dienstgebers und die
 * lohngebundenen Kosten. Daraus ergeben sich die Werte, die die Kalkulation braucht:
 *
 *   Mittellohn ML (gewichtet, inkl. Überzahlung)
 *   Aufzahlungen in % von ML  = Überstundenzuschläge + Zulagen + weitere Aufzahlungen
 *   Umgelegte Lohnnebenkosten in % von (ML + Aufzahlungen):
 *       Z = (Nichtleistungsstunden + Sonderzahlungsstunden) / produktive Stunden
 *       LNK = Z + (1 + Z) × Σ Abgaben auf den Bruttolohn + Σ Abgaben auf den Lohn
 *   Lohngebundene Kosten je Stunde (je Tag ÷ Stunden je Tag)
 *   Mittellohnkosten = (ML + Aufz.) × (1 + LNK) + lohngebundene Kosten
 *
 * Mit „In die Kalkulation übernehmen“ werden diese Werte in die Kalkulationsgrundlagen
 * geschrieben; die Kalkulation rechnet damit wie bisher weiter (Gesamtzuschlag → Mittellohnpreis).
 * Alle mitgelieferten Werte sind Beispielwerte und müssen vom Anwender geprüft werden.
 */
import { newId } from './model.js';
import type { Arbeitskraft, Kalkulationsgrundlagen } from './kalkulation.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';

export interface Lohngruppe {
  id: string;
  /** Kurzbezeichnung der Beschäftigungsgruppe, z.B. „A“, „B1“, „C“ */
  gruppe: string;
  bezeichnung?: string;
  /** Kollektivvertraglicher Stundenlohn */
  kvLohn: string;
}

export interface Lohntafel {
  id: string;
  mandantId?: string;
  name: string;
  gueltigAb?: string;
  gruppen: Lohngruppe[];
}

export interface K3Partie {
  id: string;
  bezeichnung: string;
  /** Beschäftigungsgruppe der Lohntafel */
  gruppe?: string;
  anzahl: string;
  kvLohn: string;
  /** Überzahlung in % des KV-Lohns */
  ueberzahlungProzent?: string;
}

export interface K3Zulage {
  id: string;
  bezeichnung: string;
  betragJeStunde: string;
  /** Anteil der Stunden, für die die Zulage anfällt, in % */
  anteilProzent: string;
}

export interface K3Abgabe {
  id: string;
  bezeichnung: string;
  prozent: string;
  /** brutto: auf den Bruttolohn inkl. Nichtleistungszeiten und Sonderzahlungen; lohn: auf den Lohn der produktiven Stunden */
  basis: 'brutto' | 'lohn';
}

export interface K3Kosten {
  id: string;
  bezeichnung: string;
  betrag: string;
  je: 'stunde' | 'tag';
}

export interface K3Satz {
  id: string;
  mandantId?: string;
  name: string;
  lohntafelId?: string;
  anmerkung?: string;
  partie: K3Partie[];
  arbeitszeit: {
    wochenstunden: string;
    tageJeWoche: string;
    ueberstundenJeWoche?: string;
    ueberstundenZuschlagProzent?: string;
  };
  zulagen: K3Zulage[];
  /** Weitere Aufzahlungen in % des Mittellohns */
  aufzahlungenProzent?: string;
  zeiten: {
    urlaubstage?: string;
    feiertage?: string;
    krankenstandstage?: string;
    sonstigeTage?: string;
    /** Bezahlte Ausfallstunden je Jahr (z.B. Schlechtwetter, soweit vom Dienstgeber getragen) */
    ausfallstunden?: string;
    /** Sonderzahlungen in Monatslöhnen (Urlaubszuschuss, Weihnachtsremuneration) */
    sonderzahlungenMonate?: string;
  };
  abgaben: K3Abgabe[];
  lohngebunden: K3Kosten[];
}

export interface K3Ergebnis {
  anzahl: string;
  /** Gewichteter Mittellohn inkl. Überzahlung je Stunde */
  mittellohn: string;
  ueberstundenProzent: string;
  zulagenProzent: string;
  /** Summe der Aufzahlungen in % des Mittellohns */
  aufzahlungenProzent: string;
  aufzahlungen: string;
  stundenJeTag: string;
  bezahlteStunden: string;
  nichtleistungsStunden: string;
  produktiveStunden: string;
  sonderzahlungsStunden: string;
  /** Anteil Nichtleistungszeiten und Sonderzahlungen in % */
  zeitanteilProzent: string;
  abgabenBruttoProzent: string;
  abgabenLohnProzent: string;
  /** Umgelegte Lohnnebenkosten in % von (Mittellohn + Aufzahlungen) */
  lohnnebenkostenProzent: string;
  lohnnebenkosten: string;
  lohngebundenJeStunde: string;
  mittellohnkosten: string;
  hinweise: string[];
}

const S = 8;
const E = 10n ** BigInt(S);
const z = (v: string | undefined) => toScaled(v && v.trim() ? v.replace(',', '.') : '0', S);
const mal = (a: bigint, b: bigint) => divRound(a * b, E);
const durch = (a: bigint, b: bigint) => (b === 0n ? 0n : divRound(a * E, b));
const aus = (v: bigint, stellen: number) => fromScaled(divRound(v, 10n ** BigInt(S - stellen)), stellen);
const P100 = 100n * E;

/** Bezahlte Wochen je Jahr = 365 / 7 */
const jahresStunden = (wochenstunden: bigint) => divRound(wochenstunden * 365n, 7n);

export function k3Rechnen(s: K3Satz): K3Ergebnis {
  const hinweise: string[] = [];
  let n = 0n, summe = 0n;
  for (const p of s.partie) {
    const k = z(p.anzahl);
    const lohn = z(p.kvLohn) + divRound(z(p.kvLohn) * z(p.ueberzahlungProzent), P100);
    n += k;
    summe += mal(k, lohn);
  }
  if (n === 0n) hinweise.push('Die Partie ist leer.');
  const ml = durch(summe, n);

  const w = z(s.arbeitszeit.wochenstunden);
  const tage = z(s.arbeitszeit.tageJeWoche);
  const ue = z(s.arbeitszeit.ueberstundenJeWoche);
  const ueAnteil = durch(ue, w + ue);
  const ueProzent = mal(ueAnteil, z(s.arbeitszeit.ueberstundenZuschlagProzent));
  let zulagenJeStunde = 0n;
  for (const zl of s.zulagen) zulagenJeStunde += divRound(z(zl.betragJeStunde) * z(zl.anteilProzent), P100);
  const zulProzent = ml === 0n ? 0n : durch(zulagenJeStunde * 100n, ml);
  const aufzProzent = ueProzent + zulProzent + z(s.aufzahlungenProzent);
  const aufz = divRound(ml * aufzProzent, P100);

  const stdTag = durch(w, tage);
  if (w === 0n) hinweise.push('Wochenstunden fehlen.');
  if (tage === 0n) hinweise.push('Arbeitstage je Woche fehlen.');
  const bezahlt = jahresStunden(w);
  const zt = s.zeiten;
  const nlTage = z(zt.urlaubstage) + z(zt.feiertage) + z(zt.krankenstandstage) + z(zt.sonstigeTage);
  const nl = mal(nlTage, stdTag) + z(zt.ausfallstunden);
  const produktiv = bezahlt - nl;
  if (produktiv <= 0n) hinweise.push('Die Nichtleistungszeiten sind größer als die bezahlte Arbeitszeit.');
  const sz = divRound(mal(z(zt.sonderzahlungenMonate), bezahlt), 12n);
  const zeitanteil = produktiv > 0n ? durch((nl + sz) * 100n, produktiv) : 0n;

  let abgBrutto = 0n, abgLohn = 0n;
  for (const a of s.abgaben) (a.basis === 'lohn' ? (abgLohn += z(a.prozent)) : (abgBrutto += z(a.prozent)));
  // LNK = Z + (1 + Z) × ΣB + ΣL (alles in %)
  const lnkProzent = zeitanteil + abgBrutto + divRound(zeitanteil * abgBrutto, P100) + abgLohn;
  const lnk = divRound((ml + aufz) * lnkProzent, P100);

  let geb = 0n;
  for (const k of s.lohngebunden) geb += k.je === 'tag' ? durch(z(k.betrag), stdTag) : z(k.betrag);
  const mlk = ml + aufz + lnk + geb;

  return {
    anzahl: aus(n, 2),
    mittellohn: aus(ml, 4),
    ueberstundenProzent: aus(ueProzent, 4),
    zulagenProzent: aus(zulProzent, 4),
    aufzahlungenProzent: aus(aufzProzent, 4),
    aufzahlungen: aus(aufz, 4),
    stundenJeTag: aus(stdTag, 4),
    bezahlteStunden: aus(bezahlt, 2),
    nichtleistungsStunden: aus(nl, 2),
    produktiveStunden: aus(produktiv, 2),
    sonderzahlungsStunden: aus(sz, 2),
    zeitanteilProzent: aus(zeitanteil, 4),
    abgabenBruttoProzent: aus(abgBrutto, 4),
    abgabenLohnProzent: aus(abgLohn, 4),
    lohnnebenkostenProzent: aus(lnkProzent, 4),
    lohnnebenkosten: aus(lnk, 4),
    lohngebundenJeStunde: aus(geb, 4),
    mittellohnkosten: aus(mlk, 4),
    hinweise,
  };
}

/** Stand des K3-Satzes, der in die Kalkulation übernommen wurde (für Ausdruck und Nachvollziehbarkeit) */
export interface K3Uebernahme {
  satzId: string;
  name: string;
  am: string;
  satz: K3Satz;
  ergebnis: K3Ergebnis;
}

/**
 * Schreibt Partie, Aufzahlungen, Lohnnebenkosten und lohngebundene Kosten des K3-Satzes in die
 * Kalkulationsgrundlagen. Zuschläge (K6) bleiben unverändert.
 */
export function k3InKalkulation(g: Kalkulationsgrundlagen, s: K3Satz, am = new Date().toISOString()): K3Ergebnis {
  const e = k3Rechnen(s);
  g.arbeitskraefte = s.partie.map((p): Arbeitskraft => ({
    id: newId('ak'),
    bezeichnung: [p.bezeichnung, p.gruppe ? `(${p.gruppe})` : ''].filter(Boolean).join(' '),
    anzahl: p.anzahl,
    stundenlohn: aus(z(p.kvLohn) + divRound(z(p.kvLohn) * z(p.ueberzahlungProzent), P100), 4),
  }));
  g.aufzahlungenProzent = e.aufzahlungenProzent;
  g.lohnnebenkostenProzent = e.lohnnebenkostenProzent;
  g.lohngebundenJeStunde = e.lohngebundenJeStunde;
  g.k3 = { satzId: s.id, name: s.name, am, satz: structuredClone(s), ergebnis: e };
  return e;
}

/** KV-Löhne der Partie aus der Lohntafel aktualisieren (nach Beschäftigungsgruppe) */
export function k3LoehneAktualisieren(s: K3Satz, tafel: Lohntafel): { geaendert: number; fehlend: string[] } {
  const nachGruppe = new Map(tafel.gruppen.map((g) => [g.gruppe.trim().toLowerCase(), g]));
  let geaendert = 0;
  const fehlend: string[] = [];
  for (const p of s.partie) {
    if (!p.gruppe?.trim()) continue;
    const g = nachGruppe.get(p.gruppe.trim().toLowerCase());
    if (!g) { fehlend.push(p.gruppe); continue; }
    if (z(g.kvLohn) !== z(p.kvLohn)) { p.kvLohn = g.kvLohn; geaendert++; }
  }
  s.lohntafelId = tafel.id;
  return { geaendert, fehlend };
}

/** Neue Lohntafel mit Beispielgruppen (Werte sind Platzhalter, bitte mit dem gültigen Kollektivvertrag ersetzen) */
export const neueLohntafel = (name = 'Lohntafel'): Lohntafel => ({
  id: newId('lt'),
  name,
  gruppen: [
    { id: newId('lg'), gruppe: 'A', bezeichnung: 'Vorarbeiter', kvLohn: '22.00' },
    { id: newId('lg'), gruppe: 'B', bezeichnung: 'Facharbeiter', kvLohn: '19.50' },
    { id: newId('lg'), gruppe: 'C', bezeichnung: 'Angelernter Bauarbeiter', kvLohn: '17.50' },
    { id: newId('lg'), gruppe: 'D', bezeichnung: 'Hilfsarbeiter', kvLohn: '16.50' },
  ],
});

/** Neuer K3-Satz mit Beispielwerten (bitte prüfen und an Kollektivvertrag und Betrieb anpassen) */
export const neuerK3Satz = (name = 'K3-Satz'): K3Satz => ({
  id: newId('k3'),
  name,
  partie: [
    { id: newId('kp'), bezeichnung: 'Vorarbeiter', gruppe: 'A', anzahl: '1', kvLohn: '22.00', ueberzahlungProzent: '10' },
    { id: newId('kp'), bezeichnung: 'Facharbeiter', gruppe: 'B', anzahl: '3', kvLohn: '19.50', ueberzahlungProzent: '5' },
    { id: newId('kp'), bezeichnung: 'Hilfsarbeiter', gruppe: 'D', anzahl: '1', kvLohn: '16.50' },
  ],
  arbeitszeit: { wochenstunden: '39', tageJeWoche: '5', ueberstundenJeWoche: '3', ueberstundenZuschlagProzent: '50' },
  zulagen: [{ id: newId('kz'), bezeichnung: 'Erschwerniszulage', betragJeStunde: '1.20', anteilProzent: '20' }],
  zeiten: { urlaubstage: '25', feiertage: '10', krankenstandstage: '10', sonstigeTage: '2', ausfallstunden: '0', sonderzahlungenMonate: '2' },
  abgaben: [
    { id: newId('ka'), bezeichnung: 'Sozialversicherung (Dienstgeberanteil)', prozent: '21', basis: 'brutto' },
    { id: newId('ka'), bezeichnung: 'Betriebliche Vorsorge', prozent: '1.53', basis: 'brutto' },
    { id: newId('ka'), bezeichnung: 'Dienstgeberbeitrag und Zuschlag', prozent: '4.1', basis: 'brutto' },
    { id: newId('ka'), bezeichnung: 'Kommunalsteuer', prozent: '3', basis: 'brutto' },
  ],
  lohngebunden: [
    { id: newId('kl'), bezeichnung: 'Fahrtkosten', betrag: '12.00', je: 'tag' },
    { id: newId('kl'), bezeichnung: 'Kleingerät und Schutzausrüstung', betrag: '0.50', je: 'stunde' },
  ],
});
