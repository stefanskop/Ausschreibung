/**
 * FIBU-Schnittstelle: wesentliche Angaben gestellter Rechnungen werden in eine projektübergreifende
 * XML-Sammeldatei geschrieben, die ein Finanzbuchhaltungsprogramm einliest (Aufbau wie im Original):
 *
 *   <Rechnungen Version="1.0">
 *     <Rechnungsnummernvergabe><Rechnungsnummer/><Maske/></Rechnungsnummernvergabe>
 *     <Rechnung>  (0..n)
 *       Dateiname, Projektnummer, Projektbezeichnung, Waehrung, Rechnungsnummer, UST, LeistungssummeNetto,
 *       (DeckungsruecklassVorUst | DeckungsruecklassNachUst | Haftruecklass)?, Nettobetrag, USTbetrag, BruttoBetrag,
 *       InfoFeld (Bezeichnung, Wert) 0..n
 *     </Rechnung>
 *   </Rechnungen>
 *
 * Das einlesende Programm darf übernommene Rechnung-Knoten löschen; der Knoten Rechnungsnummernvergabe und die
 * Datei selbst bleiben bestehen. Rechnungsnummer = Startwert bzw. die zuletzt exportierte Nummer; in der Maske
 * kennzeichnet „X“ die hochzuzählenden Stellen (z.B. „    XXXX“ zählt in A94-0001/HB/01 nur „0001“ hoch).
 * Rechnungen, die bereits in der Rechnungsverwaltung stehen, werden nicht exportiert.
 */
import type { Leistungsverzeichnis } from './model.js';
import { abrechnungsstand } from './abrechnung.js';
import { rechnungSummen, type RechnungSummenOptionen } from './rechnungsverwaltung.js';
import { child, childElements, childText, el, parseXml, serializeXml, textEl, textOf, type XmlElement } from './xml/tree.js';
import { divRound, fromScaled, toScaled } from './util/decimal.js';

export interface FibuInfoFeld { bezeichnung: string; wert: string }

export interface FibuRechnung {
  dateiname?: string;
  projektnummer?: string;
  projektbezeichnung?: string;
  waehrung: string;
  rechnungsnummer: string;
  ust: string;
  leistungssummeNetto: string;
  ruecklass?: { art: 'DeckungsruecklassVorUst' | 'DeckungsruecklassNachUst' | 'Haftruecklass'; betrag: string };
  nettobetrag: string;
  ustBetrag: string;
  bruttoBetrag: string;
  infofelder: FibuInfoFeld[];
}

export interface FibuSammeldatei {
  version: string;
  /** Startwert bzw. zuletzt exportierte Rechnungsnummer */
  rechnungsnummer: string;
  maske: string;
  rechnungen: FibuRechnung[];
}

export const leereFibuSammeldatei = (): FibuSammeldatei => ({ version: '1.0', rechnungsnummer: '', maske: '', rechnungen: [] });

/** Nächste Rechnungsnummer: die mit „X“ markierten Stellen werden als Zahl um 1 erhöht (ohne Maske: letzte Ziffernfolge) */
export function naechsteRechnungsnummer(letzte: string, maske: string): string {
  if (!letzte) return '';
  let stellen: number[] = [];
  for (let i = 0; i < maske.length; i++) if (maske[i]!.toUpperCase() === 'X' && i < letzte.length) stellen.push(i);
  if (!stellen.length) {
    const m = /(\d+)(?!.*\d)/.exec(letzte);
    if (!m) return `${letzte}1`;
    stellen = Array.from({ length: m[1]!.length }, (_, k) => m.index + k);
  }
  const zeichen = [...letzte];
  // von rechts nach links mit Übertrag zählen; Nicht-Ziffern an markierten Stellen gelten als 0
  for (let k = stellen.length - 1; k >= 0; k--) {
    const i = stellen[k]!;
    const d = /\d/.test(zeichen[i]!) ? Number(zeichen[i]) : 0;
    if (d < 9) { zeichen[i] = String(d + 1); return zeichen.join(''); }
    zeichen[i] = '0';
  }
  return zeichen.join('');
}

export function fibuLesen(xml: string | undefined): FibuSammeldatei {
  if (!xml?.trim()) return leereFibuSammeldatei();
  const { root } = parseXml(xml);
  if (root.name.replace(/^.*:/, '') !== 'Rechnungen') throw new Error('Keine FIBU-Sammeldatei (Wurzel <Rechnungen> erwartet).');
  const vg = child(root, 'Rechnungsnummernvergabe');
  return {
    version: root.attrs.Version ?? '1.0',
    rechnungsnummer: (vg && childText(vg, 'Rechnungsnummer')) ?? '',
    maske: (vg && childText(vg, 'Maske')) ?? '',
    rechnungen: childElements(root, 'Rechnung').map((r) => {
      const t = (n: string) => childText(r, n) ?? undefined;
      const rl = (['DeckungsruecklassVorUst', 'DeckungsruecklassNachUst', 'Haftruecklass'] as const).find((n) => child(r, n));
      return {
        dateiname: t('Dateiname'), projektnummer: t('Projektnummer'), projektbezeichnung: t('Projektbezeichnung'),
        waehrung: t('Waehrung') ?? 'EUR', rechnungsnummer: t('Rechnungsnummer') ?? '', ust: t('UST') ?? '0',
        leistungssummeNetto: t('LeistungssummeNetto') ?? '0',
        ...(rl ? { ruecklass: { art: rl, betrag: textOf(child(r, rl)) ?? '0' } } : {}),
        nettobetrag: t('Nettobetrag') ?? '0', ustBetrag: t('USTbetrag') ?? '0', bruttoBetrag: t('BruttoBetrag') ?? '0',
        infofelder: childElements(r, 'InfoFeld').map((f) => ({ bezeichnung: childText(f, 'Bezeichnung') ?? '', wert: childText(f, 'Wert') ?? '' })),
      };
    }),
  };
}

export function fibuSchreiben(d: FibuSammeldatei): string {
  const kinder = (xs: (XmlElement | undefined)[]) => xs.filter((x): x is XmlElement => !!x);
  const root = el('Rechnungen', { Version: d.version || '1.0' }, [
    el('Rechnungsnummernvergabe', {}, kinder([textEl('Rechnungsnummer', d.rechnungsnummer), textEl('Maske', d.maske)])),
    ...d.rechnungen.map((r) => el('Rechnung', {}, kinder([
      textEl('Dateiname', r.dateiname ?? ''), textEl('Projektnummer', r.projektnummer ?? ''), textEl('Projektbezeichnung', r.projektbezeichnung ?? ''),
      textEl('Waehrung', r.waehrung), textEl('Rechnungsnummer', r.rechnungsnummer), textEl('UST', r.ust), textEl('LeistungssummeNetto', r.leistungssummeNetto),
      r.ruecklass ? textEl(r.ruecklass.art, r.ruecklass.betrag) : undefined,
      textEl('Nettobetrag', r.nettobetrag), textEl('USTbetrag', r.ustBetrag), textEl('BruttoBetrag', r.bruttoBetrag),
      ...r.infofelder.map((f) => el('InfoFeld', {}, kinder([textEl('Bezeichnung', f.bezeichnung), textEl('Wert', f.wert)]))),
    ]))),
  ]);
  return serializeXml(root, { prefix: '', namespace: '', rootDeclarations: {}, bom: false });
}

/** Ist die Rechnungsnummer bereits in der Rechnungsverwaltung (gestellte Rechnungen) erfasst? */
export function inRechnungsverwaltung(lv: Leistungsverzeichnis, rechnungsnummer: string): boolean {
  const n = rechnungsnummer.trim().toLowerCase();
  return !!n && !!lv.abrechnung?.rechnungsverwaltung?.gestellt.some((g) => g.nr.trim().toLowerCase() === n);
}

/** Rechnung-Knoten für die FIBU aus Abrechnungsstand und Summenblock */
export function fibuRechnung(lv: Leistungsverzeichnis, nr: number, o: RechnungSummenOptionen & { rechnungsnummer: string; dateiname?: string; projektnummer?: string; projektbezeichnung?: string }): FibuRechnung {
  const e = abrechnungsstand(lv).rechnungen.find((x) => x.nr === nr);
  if (!e) throw new Error(`Rechnung ${nr} nicht gefunden`);
  const s = rechnungSummen(lv, nr, o);
  const ustP = toScaled(s.ustProzent, 3);
  const brutto = toScaled(s.zahlungsbetrag, 2) + toScaled(s.skonto, 2);
  // USt-Anteil des Forderungsbetrags; mit „abzüglich bisherige Rechnungen“ direkt aus dem Summenblock
  const ust = s.mitBisherigen && toScaled(s.abzueglich, 2) === 0n && toScaled(s.korrekturen, 2) === 0n && toScaled(s.ruecklassNachUst, 2) === 0n
    ? toScaled(s.ust, 2)
    : divRound(brutto * ustP, 100_000n + ustP);
  const rlVor = toScaled(e.ruecklass, 2);
  const ruecklass: FibuRechnung['ruecklass'] = toScaled(s.ruecklassNachUst, 2) !== 0n
    ? { art: 'DeckungsruecklassNachUst', betrag: s.ruecklassNachUst }
    : rlVor !== 0n ? { art: e.ruecklassArt === 'Haftrücklass' ? 'Haftruecklass' : 'DeckungsruecklassVorUst', betrag: fromScaled(-rlVor, 2) } : undefined;
  const ang = lv.abrechnung?.rechnungsangaben;
  return {
    dateiname: o.dateiname, projektnummer: o.projektnummer ?? lv.kenndaten.lvCode, projektbezeichnung: o.projektbezeichnung ?? ([lv.kenndaten.vorhaben, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' – ') || undefined),
    waehrung: lv.kenndaten.waehrung ?? 'EUR', rechnungsnummer: o.rechnungsnummer, ust: s.ustProzent,
    leistungssummeNetto: e.gesamtleistung,
    ...(ruecklass ? { ruecklass } : {}),
    nettobetrag: fromScaled(brutto - ust, 2), ustBetrag: fromScaled(ust, 2), bruttoBetrag: fromScaled(brutto, 2),
    infofelder: (ang?.infofelder ?? []).filter((f) => f.bezeichnung.trim()),
  };
}

/** Rechnung an die Sammeldatei anhängen; die exportierte Nummer wird zur aktuellen Nummer der Nummernvergabe */
export function fibuEintragen(d: FibuSammeldatei, r: FibuRechnung): FibuSammeldatei {
  if (d.rechnungen.some((x) => x.rechnungsnummer.trim().toLowerCase() === r.rechnungsnummer.trim().toLowerCase())) {
    throw new Error(`Rechnung ${r.rechnungsnummer} steht bereits in der FIBU-Sammeldatei.`);
  }
  return { ...d, rechnungsnummer: r.rechnungsnummer, rechnungen: [...d.rechnungen, r] };
}
