/**
 * Export eines LV als ONLV-Datei (ÖNORM A 2063, Ausschreibungs-LV).
 */
import { el, prefixFuer, serializeXml, textEl, textOf, type XmlChild, type XmlElement } from '../xml/tree.js';
import type {
  GruppenEigenschaften,
  Grundtextnummer,
  Kenndaten,
  Leistungsgruppe,
  Leistungsverzeichnis,
  Position,
  RichText,
  Unterleistungsgruppe,
} from '../model.js';
import { positionsbetrag } from '../calc.js';
import { A2063_AKTUELL, A2063_NAMESPACE, deklarationenFuer, einheitA2063, type A2063Version } from '../a2063.js';
import { normalizeDecimal, toScaled, fromScaled } from '../util/decimal.js';

/** Betrag mit 2 Nachkommastellen (ÖNORM betrag.type) */
const fmt2 = (v: string) => fromScaled(toScaled(normalizeDecimal(v) ?? '0', 2), 2);

export const ONLV_NAMESPACE_2015 = 'http://www.oenorm.at/schema/A2063/2015-07-15';
export const PROGRAMMNAME = 'Ausschreibung (Open Source)';
export const PROGRAMMVERSION = '0.1.0';

export interface OnlvExportOptions {
  dateiname?: string;
  /** Erstellungszeitpunkt (Standard: jetzt) */
  erstelltAm?: Date;
  /** Schemaversion der ÖNORM A 2063 (Standard: aktuelle Ausgabe 2021) */
  version?: A2063Version;
  /** LV-Art des Datenträgers (Standard: aus dem LV bzw. der eingelesenen Datei) */
  lvArt?: OnlvArt;
  /** Nummer des Zusatzangebots- bzw. Vertragsanpassungs-LV (1–999) */
  lvArtNr?: number;
}

/** LV-Arten, die ausgegeben werden können */
export type OnlvArt = 'ausschreibungs-lv' | 'angebots-lv' | 'vertrags-lv' | 'abrechnungs-lv' | 'zusatzangebots-lv' | 'vertragsanpassungs-lv';
export const ONLV_ARTEN: { art: OnlvArt; text: string }[] = [
  { art: 'ausschreibungs-lv', text: 'Ausschreibungs LV' },
  { art: 'angebots-lv', text: 'Angebots LV' },
  { art: 'vertrags-lv', text: 'Vertrags LV' },
  { art: 'abrechnungs-lv', text: 'Abrechnungs LV' },
  { art: 'zusatzangebots-lv', text: 'Zusatzangebots LV' },
  { art: 'vertragsanpassungs-lv', text: 'Vertragsanpassungs LV' },
];
export const istOnlvArt = (v: unknown): v is OnlvArt => ONLV_ARTEN.some((a) => a.art === v);

/** Nummer eines Zusatzangebots laut Norm (1–999): Ziffern der Nachtragsnummer, sonst laufende Nummer */
export function zusatzangebotNummer(lv: Leistungsverzeichnis, nachtragNr: string): number {
  const ziffern = Number(nachtragNr.replace(/\D/g, ''));
  const n = ziffern || (lv.abrechnung?.nachtraege.findIndex((x) => x.nr === nachtragNr) ?? -1) + 1 || 1;
  return Math.min(Math.max(n, 1), 999);
}

const ZA_STATUS = { eingereicht: 'Beantragt', beauftragt: 'Genehmigt', abgelehnt: 'Abgelehnt' } as const;

/** LV-Art des Datenträgers: Option, eingelesene Art (soweit ausgebbar) oder aus der Art des LV */
export function onlvArtVon(lv: Leistungsverzeichnis, opts: OnlvExportOptions = {}): OnlvArt {
  if (opts.lvArt) return opts.lvArt;
  const q = lv.quelle?.onlvArt;
  if (lv.art === 'angebots-lv' && istOnlvArt(q) && q !== 'ausschreibungs-lv') return q;
  return lv.art === 'angebots-lv' ? 'angebots-lv' : 'ausschreibungs-lv';
}

export function exportOnlv(lv: Leistungsverzeichnis, opts: OnlvExportOptions = {}): string {
  const namespace = A2063_NAMESPACE[opts.version ?? A2063_AKTUELL];
  const rootDeclarations = deklarationenFuer(lv.quelle?.rootDeclarations ?? {
    xmlns: namespace,
    'xmlns:xsi': 'http://www.w3.org/2001/XMLSchema-instance',
    'xsi:schemaLocation': `${namespace} onlv.xsd`,
    'xmlns:on': namespace,
  }, namespace, 'onlv.xsd');
  return serializeXml(buildOnlvTree(lv, opts), { prefix: prefixFuer(rootDeclarations, namespace), namespace, rootDeclarations });
}

export function buildOnlvTree(lv: Leistungsverzeichnis, opts: OnlvExportOptions = {}): XmlElement {
  const metadaten = el('metadaten', {}, compact([
    textEl('erstelltam', formatDateTime(opts.erstelltAm ?? new Date())),
    textEl('dateiname', opts.dateiname ?? lv.quelle?.dateiname ?? `${lv.kenndaten.lvCode ?? 'LV'}.onlv`),
    textEl('programmsystem', PROGRAMMNAME),
    textEl('programmversion', PROGRAMMVERSION),
  ]));

  const art = onlvArtVon(lv, opts);
  const mitPreis = art !== 'ausschreibungs-lv';
  const kenndatenArt: KenndatenArt = art === 'ausschreibungs-lv' ? 'ausschreibung' : art === 'angebots-lv' ? 'angebot' : art === 'vertrags-lv' ? 'vertrag'
    : art === 'vertragsanpassungs-lv' ? 'vertragsanpassung' : 'abrechnung';
  const kopf = lv.kopfbereiche.filter((k) => k.name !== '__lv__' && k.name !== '__lvnach__');
  // Listen der Zusatzangebote und Vertragsanpassungen gibt es nur im Abrechnungs-LV
  const lvExtra = (lv.kopfbereiche.find((k) => k.name === '__lv__')?.children ?? [])
    .filter((e) => art === 'abrechnungs-lv' || typeof e === 'string' || !['zusatzangebote', 'vertragsanpassungen'].includes((e as XmlElement).name)) as XmlElement[];
  const lvNach = lv.kopfbereiche.find((k) => k.name === '__lvnach__')?.children ?? [];
  const nachtraege = lv.abrechnung?.nachtraege ?? [];
  const version = opts.version ?? A2063_AKTUELL;
  // Die Ausgabe 2021 listet die Zusatzangebote im Abrechnungs-LV; 2015 kennt diese Liste nicht
  if (version === '2021' && art === 'abrechnungs-lv' && nachtraege.length && !lvExtra.some((e) => e.name === 'zusatzangebote')) {
    lvExtra.unshift(el('zusatzangebote', {}, nachtraege.map((n) => el('zusatzangebot', { zusatzangebotslvnummer: String(zusatzangebotNummer(lv, n.nr)) }, [
      el('kenndaten', {}, compact([textEl('lvbezeichnung', (n.bezeichnung || `Zusatzangebot ${n.nr}`).slice(0, 60)), textEl('bearbeitungsstand', n.datum)])),
    ]))));
  }
  if (version === '2015') for (let i = lvExtra.length - 1; i >= 0; i--) if (['zusatzangebote', 'vertragsanpassungen'].includes(lvExtra[i]!.name)) lvExtra.splice(i, 1);
  // Positionen aus Zusatzangeboten tragen im Abrechnungs- und Zusatzangebots-LV ihren Status
  // (2021: <status>, 2015: <zusatzangebotslvinfo> mit Nummer und Status)
  const mitStatus = art === 'abrechnungs-lv' || art === 'zusatzangebots-lv' || art === 'vertragsanpassungs-lv';
  const statusEl = version === '2021' ? 'status' : 'zusatzangebotslvinfo';
  const fremd = new Set(mitStatus ? [version === '2021' ? 'zusatzangebotslvinfo' : 'status', ...(version === '2015' ? ['historie'] : [])] : ['status', 'zusatzangebotslvinfo', 'historie']);
  const statusVon = (p: Position): XmlElement | undefined => {
    const n = mitStatus && p.nachtrag ? nachtraege.find((x) => x.nr === p.nachtrag) : undefined;
    if (!n || p.extra?.some((e) => e.name === statusEl)) return undefined;
    return version === '2021' ? textEl('status', ZA_STATUS[n.status])
      : el('zusatzangebotslvinfo', {}, [textEl('zusatzangebotslvnummer', String(zusatzangebotNummer(lv, n.nr)))!, textEl('status', ZA_STATUS[n.status])!]);
  };
  const lgs = lv.leistungsgruppen.map((lg) => ({ ...lg, ulgs: lg.ulgs.map((u) => ({ ...u, grundtexte: u.grundtexte.map((g) => ({ ...g, positionen: g.positionen.map((p) => {
    const st = statusVon(p);
    const extra = p.extra?.filter((e) => !fremd.has(e.name));
    return st || extra?.length !== p.extra?.length ? { ...p, extra: [...(extra ?? []), ...(st ? [st] : [])] } : p;
  }) })) })) }));

  const gliederung = el('gliederung-lg', {}, compact([
    textEl('preiserstellungsverfahren', lv.preiserstellungsverfahren || 'Preisangebotsverfahren'),
    ...lbKopf(lv),
    ...(lv.gliederungExtra ?? []),
    ...(lv.gliederungExtra?.some((e) => e.name === 'svb') ? [] : [el('svb')]),
    el('lg-liste', {}, lgs.map((lg) => writeLg(lg, mitPreis ? 'angebot' : 'lv'))),
  ]));
  // Schema-Reihenfolge: svb liegt zwischen erglb und lg-liste und ist in gliederungExtra

  const nrQuelle = lv.quelle?.onlvArt === art ? Number(lv.quelle.onlvArtNr) || undefined : undefined;
  const artNr = String(Math.min(Math.max(opts.lvArtNr ?? nrQuelle ?? 1, 1), 999));
  const lvAttrs: Record<string, string> = art === 'zusatzangebots-lv' ? { zusatzangebotslvnummer: artNr } : art === 'vertragsanpassungs-lv' ? { vertragsanpassungslvnummer: artNr } : {};
  const lvEl = el(art, lvAttrs, [
    writeKenndaten(lv.kenndaten, 'kenndaten', kenndatenArt, nachtraege[0] ? String(zusatzangebotNummer(lv, nachtraege[0].nr)) : undefined),
    ...lvExtra,
    gliederung,
    ...(lvNach as XmlElement[]),
  ]);

  return el('onlv', {}, [metadaten, ...onlvKopf(kopf, lv, version), lvEl]);
}

const heute = () => new Date().toISOString().slice(0, 10);

/** LB-Kenndaten für eine eigene (freie) Leistungsbeschreibung */
export function lbKenndatenStandard(lv: Leistungsverzeichnis, name = 'lb'): XmlElement {
  const herausgeber = lv.kenndaten.lvErsteller ?? lv.kenndaten.auftraggeber;
  return el(name, {}, [
    textEl('bezeichnung', lv.art === 'leistungsbuch' ? (lv.kenndaten.lvBezeichnung || 'Leistungsbeschreibung') : 'Freie Leistungsbeschreibung')!,
    herausgeber ? { ...herausgeber, name: 'herausgeber' } : kontaktPlatzhalter('herausgeber', 'Herausgeber'),
    textEl('lbkennung', lbKennung(lv.art === 'leistungsbuch' ? lv.kenndaten.lvCode : undefined))!,
    textEl('versionsnummer', '1')!,
    textEl('versionsdatum', heute())!,
    textEl('status', 'Entwurf')!,
  ]);
}

/** LB-Kennung nach Schema: 1–10 Zeichen A–Z, Punkt, Bindestrich */
export function lbKennung(v?: string): string {
  const k = (v ?? '').toUpperCase().replace(/^LB-/, '').replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/[^A-Z.-]/g, '').slice(0, 10);
  return k || 'FREI';
}

/** Eingelesene LB-Kenndaten um fehlende Pflichtangaben ergänzen (Herausgeber, Status) */
export function lbKenndatenErgaenzen(e: XmlElement, lv: Leistungsverzeichnis): XmlElement {
  const kinder = e.children.filter((c): c is XmlElement => typeof c !== 'string');
  const std = lbKenndatenStandard(lv, e.name).children as XmlElement[];
  const reihenfolge = ['bezeichnung', 'herausgeber', 'lbkennung', 'versionsnummer', 'versionsdatum', 'status', 'downloadurl', 'bezeichnungteilausgabe'];
  const out: XmlElement[] = [];
  for (const n of reihenfolge) {
    const x = kinder.find((c) => c.name === n) ?? (reihenfolge.indexOf(n) < 6 ? std.find((c) => c.name === n) : undefined);
    if (!x) continue;
    if (n === 'status') out.push(textEl('status', /frei/i.test(textOf(x) ?? '') ? 'freigegeben' : 'Entwurf')!);
    else if (n === 'lbkennung') out.push(textEl('lbkennung', lbKennung(textOf(x)))!);
    else out.push(x);
  }
  return { ...e, children: [...out, ...kinder.filter((c) => !reihenfolge.includes(c.name))] };
}

/** <lb> und <erglb> im Gliederungskopf (Pflicht: die Leistungsbeschreibung, auf der das LV beruht) */
export function lbKopf(lv: Leistungsverzeichnis): XmlElement[] {
  // Laut Schema genau eine LB und höchstens eine ergänzende LB; eine zweite <lb> wird zur <erglb>
  const lbs = lv.leistungsbuecher.filter((e) => e.name === 'lb');
  const lb = lbs[0];
  const erg = lv.leistungsbuecher.find((e) => e.name === 'erglb') ?? (lbs[1] ? { ...lbs[1], name: 'erglb' } : undefined);
  return [lb ? lbKenndatenErgaenzen(lb, lv) : lbKenndatenStandard(lv), ...(erg ? [lbKenndatenErgaenzen(erg, lv)] : [])];
}

/** Reihenfolge der Kopfbereiche laut onlv-header.group */
const ONLV_KOPF = ['grafiktabelle', 'leistungsteiltabelle', 'zztabelle', 'akztabelle', 'hilfsberechnungen', 'zugelassenenachlaesse', 'parameterliste', 'parameterlisten', 'kennwerte'];

/** Mit Preisanteilen (Lohn/Sonstiges) laut Preisanteilmodell der Kenndaten */
export function hatPreisanteilModell(lv: Leistungsverzeichnis): boolean {
  return !!lv.kenndaten.preisanteilmodell?.children.some((c) => typeof c !== 'string' && c.name === 'preisanteile');
}

/** Leistungsteiltabelle mit einem Leistungsteil (Pflicht im ONLV- und ONRE-Kopf) */
export function leistungsteiltabelleStandard(mitAnteilen: boolean): XmlElement {
  return el('leistungsteiltabelle', {}, [el('leistungsteil', { nr: '1' }, [
    textEl('bezeichnung', 'Leistungsteil 1')!,
    ...(mitAnteilen ? [el('definition-preisanteil1', {}, [el('festpreise')]), el('definition-preisanteil2', {}, [el('festpreise')])] : [el('definition', {}, [el('festpreise')])]),
  ])]);
}

/** Leistungsteil ohne Definition (ältere Dateien) mit Festpreisen ergänzen */
export function leistungsteiltabelleErgaenzen(t: XmlElement, mitAnteilen: boolean): XmlElement {
  return { ...t, children: t.children.map((c) => {
    if (typeof c === 'string' || c.name !== 'leistungsteil') return c;
    const kinder = c.children.filter((x): x is XmlElement => typeof x !== 'string');
    if (kinder.some((x) => x.name.startsWith('definition'))) return c;
    const bez = kinder.find((x) => x.name === 'bezeichnung') ?? textEl('bezeichnung', `Leistungsteil ${c.attrs.nr ?? 1}`)!;
    return { ...c, children: [bez, ...leistungsteiltabelleStandard(mitAnteilen).children.flatMap((l) => typeof l === 'string' ? [] : l.children.slice(1))] };
  }) };
}

/** Kopfbereiche des ONLV: Pflichtbereiche ergänzen, Schemareihenfolge herstellen, versionsfremde Bereiche weglassen */
function onlvKopf(kopf: XmlElement[], lv: Leistungsverzeichnis, version: A2063Version): XmlElement[] {
  const mitAnteilen = hatPreisanteilModell(lv);
  const liste = kopf
    // Parameterliste 2015 und Parameterlisten 2021 sind nicht austauschbar
    .filter((k) => !(version === '2021' && k.name === 'parameterliste') && !(version === '2015' && k.name === 'parameterlisten'))
    .map((k) => (k.name === 'leistungsteiltabelle' ? leistungsteiltabelleErgaenzen(k, mitAnteilen) : k));
  const namen = new Set(liste.map((k) => k.name));
  if (!namen.has('grafiktabelle')) liste.push(el('grafiktabelle'));
  if (!namen.has('leistungsteiltabelle')) liste.push(leistungsteiltabelleStandard(mitAnteilen));
  if (!namen.has('zugelassenenachlaesse')) liste.push(el('zugelassenenachlaesse', {}, [el('aufsummen'), el('hierarchiestufen', {}, [el('auflvsumme')])]));
  const rang = (n: string) => { const i = ONLV_KOPF.indexOf(n); return i < 0 ? ONLV_KOPF.length : i; };
  return liste.map((k, i) => ({ k, i })).sort((a, b) => rang(a.k.name) - rang(b.k.name) || a.i - b.i).map((x) => x.k);
}

// ---------------------------------------------------------------------------

/**
 * Ordnet bekannte und unbekannte Unterelemente: zuerst in der Reihenfolge der
 * Quelldatei (`order`), danach neu hinzugekommene in Standardreihenfolge.
 */
function ordered(
  known: Record<string, XmlElement | undefined>,
  extra: XmlElement[] | undefined,
  order: string[] | undefined,
  defaultOrder: string[],
): XmlElement[] {
  const pool = new Map<string, XmlElement[]>();
  const add = (e: XmlElement) => pool.set(e.name, [...(pool.get(e.name) ?? []), e]);
  for (const n of defaultOrder) {
    const k = known[n];
    if (k) add(k);
  }
  for (const e of extra ?? []) add(e);

  const out: XmlElement[] = [];
  const take = (n: string) => {
    const list = pool.get(n);
    if (list?.length) out.push(list.shift()!);
  };
  for (const n of order ?? []) take(n);
  for (const n of defaultOrder) while (pool.get(n)?.length) take(n);
  for (const [, list] of pool) out.push(...list);
  return out;
}

/** Welche Pflichtangaben der Kenndaten das Schema verlangt */
/** Kenndaten-Typ: abrechnung gilt für Abrechnungs- und Zusatzangebots-LV sowie für ONRE */
export type KenndatenArt = 'ausschreibung' | 'angebot' | 'vertrag' | 'abrechnung' | 'vertragsanpassung';

/** Kontakt-Platzhalter, wenn eine Pflichtangabe fehlt (wird bei der Datenträgerprüfung gemeldet) */
export function kontaktPlatzhalter(name: string, text: string): XmlElement {
  return el(name, {}, [el('firma', {}, [textEl('name', text)!])]);
}

export function writeKenndaten(k: Kenndaten, name = 'kenndaten', art?: KenndatenArt, zusatzangebotNr?: string): XmlElement {
  const hat = (n: string) => k.extra?.some((e) => e.name === n);
  const auftrag = art === 'vertrag' || art === 'abrechnung' || art === 'vertragsanpassung';
  // Elemente, die es nur in bestimmten LV-Arten gibt
  const erlaubt = (e: XmlElement) => (e.name === 'auftragcode' ? auftrag : e.name === 'bieternummer' ? art === 'angebot' || art === 'vertrag' || !art
    : e.name === 'zusatzangebotslvnummer' ? art === 'vertragsanpassung' : e.name === 'bieter_auftragnehmer' ? art !== 'ausschreibung' : true);
  const preisbasisFehlt = art && !k.preisbasis && !hat('preisbasis') && !hat('angebotsfrist');
  return el(name, {}, ordered(
    {
      lvcode: textEl('lvcode', k.lvCode || (art ? 'LV' : undefined)),
      vorhaben: textEl('vorhaben', k.vorhaben || (art ? 'Vorhaben' : undefined)),
      lvbezeichnung: textEl('lvbezeichnung', k.lvBezeichnung || (art ? 'Leistungsverzeichnis' : undefined)),
      auftraggeber: k.auftraggeber ?? (art ? kontaktPlatzhalter('auftraggeber', 'Auftraggeber') : undefined),
      vergebendestelle: k.vergebendeStelle,
      lversteller: k.lvErsteller,
      bearbeitungsstand: textEl('bearbeitungsstand', k.bearbeitungsstand),
      preisanteilmodell: k.preisanteilmodell ?? el('preisanteilmodell', {}, [el('keinepreisanteile')]),
      wkz: textEl('wkz', k.waehrung ?? 'EUR'),
      preisbasis: textEl('preisbasis', k.preisbasis || (preisbasisFehlt ? new Date().toISOString().slice(0, 10) : undefined)),
      bieter_auftragnehmer: art === 'ausschreibung' ? undefined : k.bieter ?? (art ? kontaktPlatzhalter('bieter_auftragnehmer', 'Auftragnehmer') : undefined),
      auftragcode: auftrag && !hat('auftragcode') ? textEl('auftragcode', k.lvCode || '1') : undefined,
      // Vertragsanpassung: Zusatzangebot, auf das sie sich bezieht (in der Ausgabe 2015 Pflicht)
      zusatzangebotslvnummer: art === 'vertragsanpassung' && !hat('zusatzangebotslvnummer') ? textEl('zusatzangebotslvnummer', zusatzangebotNr ?? '1') : undefined,
    },
    art ? k.extra?.filter(erlaubt) : k.extra,
    k.order,
    ['lvcode', 'vorhaben', 'lvbezeichnung', 'auftraggeber', 'vergebendestelle', 'lversteller',
      'bearbeitungsstand', 'preisanteilmodell', 'wkz', 'preisbasis', 'angebotsfrist', 'bieter_auftragnehmer', 'bieternummer', 'auftragcode', 'zusatzangebotslvnummer'],
  ));
}

/** Änderungskennzeichnung im Leistungsbuch (Pflicht bei LG, ULG, Positionen und SVB) */
export function aenderungskennzeichnung(lbVersion: string): XmlElement {
  return el('aenderungskennzeichnungen', {}, [textEl('lbversion', lbVersion)!]);
}

/** Reihenfolge der LB-Elemente laut lb-element-basisdaten.group */
const LB_BASIS = ['grafiklinks', 'kommentar', 'aenderungskennzeichnungen', 'herkunftskennzeichen', 'nichtinteilausgabe'];

function writeEigenschaften(name: string, g: GruppenEigenschaften, modus: Modus = 'lv', lbVersion = '1'): XmlElement {
  const lb = modus === 'lb';
  return el(name, {}, ordered(
    {
      ueberschrift: textEl('ueberschrift', g.ueberschrift || (lb ? '-' : '')),
      vorbemerkung: g.vorbemerkung ? el('vorbemerkung', {}, fromRich(g.vorbemerkung)) : undefined,
      vorbemerkungskennzeichen: lb ? undefined : textEl('vorbemerkungskennzeichen', g.vorbemerkungskennzeichen),
      aenderungskennzeichnungen: lb && !g.extra?.some((e) => e.name === 'aenderungskennzeichnungen') ? aenderungskennzeichnung(lbVersion) : undefined,
      herkunftskennzeichen: textEl('herkunftskennzeichen', g.herkunftskennzeichen),
    },
    lb ? g.extra?.filter((e) => e.name !== 'vorbemerkungskennzeichen') : g.extra,
    lb ? undefined : g.order,
    lb ? ['ueberschrift', 'vorbemerkung', ...LB_BASIS] : ['ueberschrift', 'vorbemerkung', 'vorbemerkungskennzeichen', 'herkunftskennzeichen'],
  ));
}

/** 'lv' = Leistungsverzeichnis (ONLV), 'lb' = Leistungsbeschreibung (ONLB, ohne Mengen) */
export type Modus = 'lv' | 'lb' | 'angebot';

export function writeLg(lg: Leistungsgruppe, modus: Modus = 'lv', lbVersion = '1'): XmlElement {
  return el('lg', { nr: lg.nr }, [
    writeEigenschaften('lg-eigenschaften', lg, modus, lbVersion),
    el('ulg-liste', {}, lg.ulgs.map((u) => writeUlg(u, modus, lbVersion))),
    ...(lg.extraOuter ?? []),
  ]);
}

function writeUlg(ulg: Unterleistungsgruppe, modus: Modus, lbVersion: string): XmlElement {
  return el('ulg', { nr: ulg.nr }, [
    writeEigenschaften('ulg-eigenschaften', ulg, modus, lbVersion),
    el('positionen', {}, ulg.grundtexte.map((g) => writeGrundtext(g, modus, lbVersion))),
    ...(ulg.extraOuter ?? []),
  ]);
}

function writeGrundtext(gt: Grundtextnummer, modus: Modus, lbVersion: string): XmlElement {
  const children: XmlElement[] = [];
  // Folgepositionen brauchen laut Schema einen (ggf. leeren) Grundtext
  if (!gt.grundtext && gt.positionen.some((p) => (p.typ ?? (p.ftnr ? 'folgeposition' : '')) === 'folgeposition')) children.push(el('grundtext'));
  if (gt.grundtext) {
    const g = gt.grundtext;
    children.push(el('grundtext', {}, ordered(
      {
        langtext: g.langtext ? el('langtext', {}, fromRich(g.langtext)) : undefined,
        herkunftskennzeichen: textEl('herkunftskennzeichen', g.herkunftskennzeichen),
      },
      g.extra,
      g.order,
      ['langtext', 'herkunftskennzeichen'],
    )));
  }
  children.push(...gt.positionen.map((p) => writePosition(p, modus, lbVersion)));
  children.push(...(gt.extra ?? []));
  return el('grundtextnr', { nr: gt.nr }, children);
}

function writePzzv(p: Position): XmlElement {
  return el('pzzv', {}, [el(p.positionsart ?? 'normalposition', {}, [
    textEl('zz', p.zz || undefined),
    textEl('variantennummer', p.variantennummer || undefined),
  ].filter((x): x is XmlElement => !!x))]);
}

function writePosition(p: Position, modus: Modus = 'lv', lbVersion = '1'): XmlElement {
  const attrs: Record<string, string> = {};
  // Positionsart fehlt bei manchen alten Datenständen: aus der Folgetextnummer ableiten
  const typ = p.typ ?? (p.ftnr ? 'folgeposition' : 'ungeteilteposition');
  if (typ === 'folgeposition') attrs.ftnr = p.ftnr ?? '';
  // Mehrfachverwendung gibt es nur im LV, nicht in der Leistungsbeschreibung
  if (modus !== 'lb') attrs.mfv = p.mfv ?? '';
  const lb = modus === 'lb';
  const hasPzzvExtra = p.extra?.some((e) => e.name === 'pzzv');
  // Im Leistungsbuch gibt es keine Mengen, Positionsarten oder Leistungsteile
  const mengenPos = modus !== 'lb' && (p.einheit !== undefined || p.menge !== undefined);
  const eig = el('pos-eigenschaften', {}, ordered(
    {
      stichwort: p.stichwortKurz === undefined ? textEl('stichwort', p.stichwort ?? '') : undefined,
      'stichwort-kurz': textEl('stichwort-kurz', p.stichwortKurz),
      'stichwort-luecke': textEl('stichwort-luecke', p.stichwortLuecke),
      langtext: p.langtext && p.langtext.length ? el('langtext', {}, fromRich(p.langtext)) : undefined,
      herkunftskennzeichen: textEl('herkunftskennzeichen', p.herkunftskennzeichen),
      vorbemerkungskennzeichen: lb ? undefined : textEl('vorbemerkungskennzeichen', p.vorbemerkungskennzeichen),
      aenderungskennzeichnungen: lb && !p.extra?.some((e) => e.name === 'aenderungskennzeichnungen') ? aenderungskennzeichnung(lbVersion) : undefined,
      einheit: textEl('einheit', einheitA2063(p.einheit)),
      pzzv: !hasPzzvExtra && mengenPos ? writePzzv(p) : undefined,
      leistungsteil: modus !== 'lb' ? textEl('leistungsteil', p.leistungsteil ?? (mengenPos ? '1' : undefined)) : undefined,
      // LV-Menge laut Schema mit höchstens 2 Nachkommastellen
      lvmenge: modus !== 'lb' && p.menge !== undefined && p.menge !== '' ? textEl('lvmenge', fmt2(p.menge)) : undefined,
      // Ohne Preis ist die Position „nicht angeboten“ (Pflicht laut Schema, auch im Ausschreibungs-LV)
      nichtangeboten: modus !== 'lb' && (p.nichtAngeboten || (mengenPos && !p.extra?.some((e) => e.name === 'berechnetemengen'))) && !(modus === 'angebot' && p.einheitspreis)
        ? textEl('nichtangeboten', typeof p.nichtAngeboten === 'string' ? p.nichtAngeboten : '')
        : undefined,
      preis: modus === 'angebot' && mengenPos && p.einheitspreis ? el('preis', {}, [
        ...(p.preisanteilLohn !== undefined && p.preisanteilSonstiges !== undefined
          ? [el('preisanteil1', {}, [fmt2(p.preisanteilLohn)]), el('preisanteil2', {}, [fmt2(p.preisanteilSonstiges)])]
          : []),
        el('gesamt', {}, [fmt2(p.einheitspreis)]),
      ]) : undefined,
      pospreis: modus === 'angebot' && mengenPos && p.einheitspreis ? el('pospreis', {}, [positionsbetrag(p) ?? '0.00']) : undefined,
    },
    // In der Leistungsbeschreibung nur die dort erlaubten Zusatzelemente
    lb ? p.extra?.filter((e) => LB_BASIS.includes(e.name)) : p.extra,
    // Leistungsbeschreibung immer in Schemareihenfolge (Quellen ohne Änderungskennzeichnung)
    lb ? undefined : p.order,
    lb ? ['stichwort', 'stichwort-kurz', 'stichwort-luecke', 'langtext', ...LB_BASIS, 'einheit']
      : ['stichwort', 'stichwort-kurz', 'stichwort-luecke', 'langtext', 'status', 'historie', 'zusatzangebotslvinfo', 'herkunftskennzeichen', 'vorbemerkungskennzeichen',
        'einheit', 'pzzv', 'leistungsteil', 'lvmenge', 'nichtangeboten', 'preis', 'pospreis'],
  ));
  return el(typ, attrs, [eig, ...(p.extraOuter ?? [])]);
}

export function fromRich(rt: RichText): XmlChild[] {
  return rt.map((n) =>
    typeof n === 'string' ? n : el(n.tag, n.attrs ?? {}, fromRich(n.children)),
  );
}

function compact<T>(arr: (T | undefined)[]): T[] {
  return arr.filter((x): x is T => x !== undefined);
}

export function formatDateTime(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
