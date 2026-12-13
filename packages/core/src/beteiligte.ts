/**
 * Beteiligte (Auftraggeber, vergebende Stelle, LV-Ersteller) als Formular.
 *
 * In der Datei sind Beteiligte ein Kontakt nach ÖNORM A 2063:
 *   kontakt = firma (name, kommunikation?, kontaktperson?) | person (nachname, vorname?, kommunikation?)
 *   kommunikation = adresse? (strasse?, ort, plz, land), telefon?, fax?, email?, www?, zusatzinfo?
 *
 * Gespeichert wird weiterhin der XML-Teilbaum, damit unbekannte Angaben erhalten bleiben.
 * Diese Funktionen lesen bzw. ändern ihn gezielt.
 */
import type { Kenndaten } from './model.js';
import { child, el, textOf, type XmlElement } from './xml/tree.js';

export interface Kommunikation {
  strasse?: string;
  plz?: string;
  ort?: string;
  /** ISO 3166-1 Alpha-3, z.B. AUT */
  land?: string;
  telefon?: string;
  fax?: string;
  email?: string;
  www?: string;
}

export interface Beteiligter extends Kommunikation {
  art: 'firma' | 'person';
  /** Firmenname (nur bei art = firma) */
  name?: string;
  /** Bei Firma: Kontaktperson; bei Person: die Person selbst */
  nachname?: string;
  vorname?: string;
  /** Kommunikationsdaten der Kontaktperson (nur bei Firma) */
  kontakt?: Kommunikation;
}

export type BeteiligtenRolle = 'auftraggeber' | 'vergebendeStelle' | 'lvErsteller' | 'bieter';

export const BETEILIGTE: { rolle: BeteiligtenRolle; tag: string; titel: string; nurAngebot?: boolean }[] = [
  { rolle: 'auftraggeber', tag: 'auftraggeber', titel: 'Auftraggeber' },
  { rolle: 'vergebendeStelle', tag: 'vergebendestelle', titel: 'Vergebende Stelle' },
  { rolle: 'lvErsteller', tag: 'lversteller', titel: 'LV-Ersteller (Planer)' },
  { rolle: 'bieter', tag: 'bieter_auftragnehmer', titel: 'Bieter / Auftragnehmer', nurAngebot: true },
];

const REIHENFOLGE: Record<string, string[]> = {
  firma: ['name', 'kommunikation', 'kontaktperson'],
  person: ['nachname', 'vorname', 'kommunikation'],
  kontaktperson: ['nachname', 'vorname', 'kommunikation'],
  kommunikation: ['adresse', 'telefon', 'fax', 'email', 'www', 'zusatzinfo'],
  adresse: ['strasse', 'ort', 'plz', 'land'],
};

const t = (e: XmlElement | undefined, ...pfad: string[]): string | undefined => {
  let cur = e;
  for (const p of pfad) cur = cur && child(cur, p);
  const v = textOf(cur);
  return v === undefined || v === '' ? undefined : v;
};

function kommLesen(k: XmlElement | undefined): Kommunikation {
  return {
    strasse: t(k, 'adresse', 'strasse'),
    plz: t(k, 'adresse', 'plz'),
    ort: t(k, 'adresse', 'ort'),
    land: t(k, 'adresse', 'land'),
    telefon: t(k, 'telefon'),
    fax: t(k, 'fax'),
    email: t(k, 'email'),
    www: t(k, 'www'),
  };
}

export function beteiligterLesen(e: XmlElement | undefined): Beteiligter {
  const firma = e && child(e, 'firma');
  const person = e && child(e, 'person');
  if (person && !firma) {
    return { art: 'person', nachname: t(person, 'nachname'), vorname: t(person, 'vorname'), ...kommLesen(child(person, 'kommunikation')) };
  }
  const kp = firma && child(firma, 'kontaktperson');
  return {
    art: 'firma',
    name: t(firma, 'name'),
    ...kommLesen(firma && child(firma, 'kommunikation')),
    nachname: t(kp, 'nachname'),
    vorname: t(kp, 'vorname'),
    kontakt: kommLesen(kp && child(kp, 'kommunikation')),
  };
}

/** Setzt den Text eines Unterelements; leerer Wert entfernt es. Neue Elemente werden schemagerecht einsortiert. */
function setzen(parent: XmlElement, name: string, wert: string | undefined) {
  const i = parent.children.findIndex((c) => typeof c !== 'string' && c.name === name);
  const v = wert?.trim();
  if (!v) {
    if (i >= 0) parent.children.splice(i, 1);
    return;
  }
  if (i >= 0) (parent.children[i] as XmlElement).children = [v];
  else einsortieren(parent, el(name, {}, [v]));
}

function einsortieren(parent: XmlElement, neu: XmlElement) {
  const ord = REIHENFOLGE[parent.name] ?? [];
  const pos = ord.indexOf(neu.name);
  const idx = parent.children.findIndex((c) => typeof c !== 'string' && ord.indexOf(c.name) > pos);
  if (idx < 0) parent.children.push(neu);
  else parent.children.splice(idx, 0, neu);
}

function holen(parent: XmlElement, name: string): XmlElement {
  const vorhanden = child(parent, name);
  if (vorhanden) return vorhanden;
  const neu = el(name);
  einsortieren(parent, neu);
  return neu;
}

/** Entfernt leere Container (rekursiv). */
function aufraeumen(e: XmlElement) {
  e.children = e.children.filter((c) => {
    if (typeof c === 'string') return true;
    if (c.name in REIHENFOLGE) aufraeumen(c);
    return !(c.name in REIHENFOLGE) || c.children.some((x) => typeof x !== 'string' || x.trim() !== '');
  });
}

function kommSchreiben(owner: XmlElement, k: Kommunikation) {
  const komm = holen(owner, 'kommunikation');
  const adr = holen(komm, 'adresse');
  setzen(adr, 'strasse', k.strasse);
  setzen(adr, 'ort', k.ort);
  setzen(adr, 'plz', k.plz);
  setzen(adr, 'land', k.land?.toUpperCase());
  // ort, plz und land sind in einer Adresse Pflicht – unvollständige Adressen ergänzen
  if (adr.children.length && (!child(adr, 'ort') || !child(adr, 'plz') || !child(adr, 'land'))) {
    if (!child(adr, 'ort')) setzen(adr, 'ort', '-');
    if (!child(adr, 'plz')) setzen(adr, 'plz', '-');
    if (!child(adr, 'land')) setzen(adr, 'land', 'AUT');
  }
  setzen(komm, 'telefon', k.telefon);
  setzen(komm, 'fax', k.fax);
  setzen(komm, 'email', k.email);
  setzen(komm, 'www', k.www);
}

/**
 * Schreibt die Formularwerte in den XML-Teilbaum (Kopie). Unbekannte Elemente bleiben erhalten.
 * Gibt undefined zurück, wenn keine Angaben mehr vorhanden sind.
 */
export function beteiligterSchreiben(alt: XmlElement | undefined, tag: string, b: Beteiligter): XmlElement | undefined {
  const e: XmlElement = alt ? structuredClone(alt) : el(tag);
  e.name = tag;
  const andere = b.art === 'firma' ? 'person' : 'firma';
  e.children = e.children.filter((c) => typeof c === 'string' || c.name !== andere);
  const k = holen(e, b.art);
  if (b.art === 'firma') {
    setzen(k, 'name', b.name ?? (b.nachname || b.vorname || b.ort ? '-' : undefined));
    kommSchreiben(k, b);
    const kp = holen(k, 'kontaktperson');
    setzen(kp, 'nachname', b.nachname ?? (b.vorname || hatWerte(b.kontakt) ? '-' : undefined));
    setzen(kp, 'vorname', b.vorname);
    kommSchreiben(kp, b.kontakt ?? {});
  } else {
    setzen(k, 'nachname', b.nachname ?? (b.vorname || hatWerte(b) ? '-' : undefined));
    setzen(k, 'vorname', b.vorname);
    kommSchreiben(k, b);
  }
  aufraeumen(e);
  return e.children.some((c) => typeof c !== 'string') ? e : undefined;
}

function hatWerte(k: Kommunikation | undefined): boolean {
  return !!k && Object.entries(k).some(([key, v]) => key !== 'art' && typeof v === 'string' && v.trim() !== '');
}

export function beteiligterSetzen(k: Kenndaten, rolle: BeteiligtenRolle, b: Beteiligter) {
  const tag = BETEILIGTE.find((x) => x.rolle === rolle)!.tag;
  k[rolle] = beteiligterSchreiben(k[rolle], tag, b);
}

/** Einzeilige Darstellung, z.B. für PDF-Deckblatt und Übersichten */
export function beteiligterKurz(b: Beteiligter): string {
  const person = [b.vorname, b.nachname].filter(Boolean).join(' ');
  const ort = [b.plz, b.ort].filter(Boolean).join(' ');
  return [b.art === 'firma' ? b.name : person, b.strasse, ort].filter(Boolean).join(', ');
}
