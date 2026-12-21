/**
 * Stammprojekte („STAMM…“): Vorlagen für neue Projekte. Ein neues Projekt übernimmt die Grundeinstellungen
 * des gewählten Stammprojekts – Kenndaten und Beteiligte, Währung, Preisanteilmodell, verwendete Leistungsbücher,
 * Kopfbereiche, Vergabe- und Abrechnungseinstellungen, Kalkulationsgrundlagen, Schutz und Zweitsprache –,
 * aber keine Positionen, Bieter, Angebote, Rechnungen, Aufmaßblätter oder Zahlungen.
 */
import { createLv } from './lv-ops.js';
import type { Leistungsverzeichnis } from './model.js';

/** Ist das Projekt eine Stammvorlage? (Projektcode, Vorhaben oder LV-Bezeichnung beginnt mit „STAMM“) */
export function istStammprojekt(k: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string }): boolean {
  return [k.lvCode, k.vorhaben, k.lvBezeichnung].some((x) => /^\s*stamm/i.test(x ?? ''));
}

export function lvAusStamm(stamm: Leistungsverzeichnis, init: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string; art?: Leistungsverzeichnis['art'] } = {}): Leistungsverzeichnis {
  const s = structuredClone(stamm);
  const { art, ...kopf } = init;
  const lv = createLv(kopf);
  const { lvCode: _c, vorhaben: _v, lvBezeichnung: _b, bearbeitungsstand: _s, ...kenn } = s.kenndaten;
  lv.art = art ?? (s.art === 'leistungsbuch' ? 'ausschreibungs-lv' : s.art);
  lv.kenndaten = { ...kenn, ...kopf, waehrung: kenn.waehrung ?? 'EUR' };
  if (s.preiserstellungsverfahren) lv.preiserstellungsverfahren = s.preiserstellungsverfahren;
  lv.leistungsbuecher = s.leistungsbuecher;
  lv.kopfbereiche = s.kopfbereiche;
  for (const k of ['schutz', 'zweitsprache', 'stoffgruppen', 'gruppierung'] as const) if (s[k] !== undefined) (lv as unknown as Record<string, unknown>)[k] = s[k];
  if (s.vergabe) {
    const { bieter: _bi, angebote: _a, vorschlagBieterId: _vb, bewertungen: _bw, teilvergabe: _tv, vertiefte: _vt, vermerk, ...rest } = s.vergabe;
    lv.vergabe = { ...rest, bieter: [], angebote: [], ...(vermerk?.verfahren ? { vermerk: { verfahren: vermerk.verfahren } } : {}) };
  }
  if (s.abrechnung) {
    const a = s.abrechnung;
    lv.abrechnung = {
      rechnungen: [], regie: [], nachtraege: [],
      deckungsruecklassProzent: a.deckungsruecklassProzent, haftruecklassProzent: a.haftruecklassProzent, ustProzent: a.ustProzent,
      ...(a.zuschlaege ? { zuschlaege: a.zuschlaege } : {}),
      ...(a.preisgleitung ? { preisgleitung: a.preisgleitung } : {}),
      ...(a.rechnungsangaben ? { rechnungsangaben: a.rechnungsangaben } : {}),
      ...(a.rechnungsverwaltung ? { rechnungsverwaltung: { ...a.rechnungsverwaltung, gestellt: [], zahlungen: [] } } : {}),
    };
  }
  // Umlagen verweisen auf Positionen des Stammprojekts und entfallen
  if (s.kalkulation) lv.kalkulation = { grundlagen: s.kalkulation.grundlagen, positionen: {} };
  return lv;
}
