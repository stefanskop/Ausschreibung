/**
 * Datenaustausch rund um das LV: Teil-LV zum Auspreisen (z.B. für Nachunternehmer), Preise aus einem
 * ausgepreisten LV zurückholen und Datenträger prüfen (Plausibilität einer eingelesenen Datei).
 */
import { zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { offeneBieterluecken, pruefsummen, type Pruefsummen } from './lv-werkzeuge.js';
import { newId, prognosenLoeschen, type Leistungsverzeichnis } from './model.js';
import { betrag, divRound, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

export interface TeilLvOptionen {
  /** Nur diese Leistungsgruppen */
  lgs?: string[];
  /** Nur diese Positionen (IDs); gilt zusätzlich zu `lgs` */
  positionIds?: string[];
  /** Einheitspreise mitgeben (Standard: nein, zum Auspreisen) */
  mitPreisen?: boolean;
  bezeichnung?: string;
  /** Positionsbereich von/bis (Positionsschlüssel bzw. Anfang davon) */
  von?: string;
  bis?: string;
  /** Nur Positionen mit dieser Markierung (A–Z/0–9) */
  markierung?: string;
  /** Nur Positionen dieses Zusatzangebots/Nachtrags */
  nachtrag?: string;
  /** LV-Art des Datenträgers (Standard: Angebots-LV mit, Ausschreibungs-LV ohne Preise) */
  art?: 'ausschreibungs-lv' | 'angebots-lv';
  /** Preisanteile weglassen (nur Einheitspreis) */
  ohnePreisanteile?: boolean;
  /** Abrechnungs- und Vergabedaten nicht entfernen (für den vollständigen Datenträger) */
  vollstaendig?: boolean;
}

/** Erstellt ein eigenständiges Teil-LV (ohne Vergabe-, Abrechnungs- und Kalkulationsdaten) */
export function teilLv(lv: Leistungsverzeichnis, o: TeilLvOptionen = {}): Leistungsverzeichnis {
  const c = structuredClone(lv);
  c.id = newId('lv');
  // Mit Preisen als Angebots-LV, damit die Preise im Datenträger stehen
  c.art = o.art ?? (o.mitPreisen ? 'angebots-lv' : 'ausschreibungs-lv');
  if (!o.vollstaendig) {
    delete c.vergabe; delete c.abrechnung; delete c.kalkulation; delete c.bim; delete c.externeId; delete c.ausschreibungId;
    delete c.auftragLgs; delete c.auftragBieterId; delete c.vergabeeinheiten; delete c.vergabeeinheit; delete c.preisspeicher; delete c.preisstand;
    c.nachlassProzent = undefined;
    c.kenndaten.bieter = undefined;
  }
  const von = o.von?.trim(), bis = o.bis?.trim(), mark = o.markierung?.trim().toUpperCase();
  if (o.bezeichnung) c.kenndaten.lvBezeichnung = o.bezeichnung;
  const ids = o.positionIds?.length ? new Set(o.positionIds) : undefined;
  c.leistungsgruppen = c.leistungsgruppen.filter((lg) => !o.lgs?.length || o.lgs.includes(lg.nr));
  const original = new Map([...allePositionen(lv)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos.id]));
  for (const lg of c.leistungsgruppen) {
    for (const u of lg.ulgs) {
      for (const g of u.grundtexte) {
        g.positionen = g.positionen.filter((p) => {
          const key = positionsSchluessel(`${lg.nr}${u.nr}${g.nr}${p.ftnr ?? ''}`, p.mfv);
          return (!ids || ids.has(original.get(key) ?? '')) && (!von || key >= von) && (!bis || key.slice(0, bis.length) <= bis)
            && (!mark || p.markierung === mark) && (!o.nachtrag || p.nachtrag === o.nachtrag);
        });
        for (const p of g.positionen) {
          if (!o.vollstaendig) p.id = newId('pos');
          if (!o.vollstaendig) { delete p.nachtrag; prognosenLoeschen(p); delete p.topMengen; }
          if (!o.mitPreisen) { p.einheitspreis = undefined; p.preisanteilLohn = undefined; p.preisanteilSonstiges = undefined; p.pospreis = undefined; }
          if (o.ohnePreisanteile) { p.preisanteilLohn = undefined; p.preisanteilSonstiges = undefined; }
        }
      }
      u.grundtexte = u.grundtexte.filter((g) => g.positionen.length);
    }
    lg.ulgs = lg.ulgs.filter((u) => u.grundtexte.length);
  }
  c.leistungsgruppen = c.leistungsgruppen.filter((lg) => lg.ulgs.length);
  if (!c.leistungsgruppen.length) throw new Error('Die Auswahl enthält keine Positionen.');
  return c;
}

export interface PreisUebernahme {
  uebernommen: number;
  unveraendert: number;
  /** Positionen der Quelle ohne Gegenstück im Ziel */
  nichtGefunden: string[];
  /** Positionen mit anderer Einheit (nicht übernommen) */
  einheitAbweichend: string[];
}

/** Übernimmt Einheitspreise (und Preisanteile) aus einem ausgepreisten LV nach Positionsnummer */
export function preiseAusLv(ziel: Leistungsverzeichnis, quelle: Leistungsverzeichnis, o: { nurLeere?: boolean; aufschlagProzent?: string } = {}): PreisUebernahme {
  const zielKarte = new Map([...allePositionen(ziel)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos]));
  const erg: PreisUebernahme = { uebernommen: 0, unveraendert: 0, nichtGefunden: [], einheitAbweichend: [] };
  const faktor = 10000n + toScaled(o.aufschlagProzent ?? '0', 2);
  const auf = (v?: string) => (v === undefined ? undefined : fromScaled(divRound(toScaled(v, 2) * faktor, 10000n), 2));
  for (const k of allePositionen(quelle)) {
    if (k.pos.einheit === undefined || k.pos.einheitspreis === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const z = zielKarte.get(key);
    if (!z) { erg.nichtGefunden.push(key); continue; }
    if ((z.einheit ?? '').toLowerCase() !== (k.pos.einheit ?? '').toLowerCase()) { erg.einheitAbweichend.push(key); continue; }
    if (o.nurLeere && z.einheitspreis !== undefined) { erg.unveraendert++; continue; }
    const neu = auf(k.pos.einheitspreis);
    if (z.einheitspreis !== undefined && toScaled(z.einheitspreis, 2) === toScaled(neu!, 2)) { erg.unveraendert++; continue; }
    z.einheitspreis = neu;
    z.preisanteilLohn = auf(k.pos.preisanteilLohn);
    z.preisanteilSonstiges = k.pos.preisanteilLohn !== undefined && z.preisanteilLohn !== undefined
      ? fromScaled(toScaled(neu!, 2) - toScaled(z.preisanteilLohn, 2), 2)
      : auf(k.pos.preisanteilSonstiges);
    z.nichtAngeboten = undefined;
    z.pospreis = undefined;
    erg.uebernommen++;
  }
  return erg;
}

export interface PruefMeldung {
  stufe: 'fehler' | 'warnung' | 'hinweis';
  ort?: string;
  text: string;
}

export interface DatentraegerBericht {
  format?: string;
  dateiname?: string;
  art: Leistungsverzeichnis['art'];
  programm?: string;
  kenndaten: { lvCode?: string; vorhaben?: string; lvBezeichnung?: string; waehrung?: string };
  summen: Pruefsummen;
  meldungen: PruefMeldung[];
}

/** Plausibilitätsprüfung eines eingelesenen LV (Datenträger betrachten und prüfen) */
export function datentraegerPruefen(lv: Leistungsverzeichnis): DatentraegerBericht {
  const m: PruefMeldung[] = [];
  const gesehen = new Set<string>();
  const angebot = lv.art === 'angebots-lv';
  for (const lg of lv.leistungsgruppen) {
    if (!/^\d{2}$/.test(lg.nr)) m.push({ stufe: 'warnung', ort: `LG ${lg.nr}`, text: 'Leistungsgruppennummer ist nicht zweistellig' });
    if (!lg.ulgs.length) m.push({ stufe: 'hinweis', ort: `LG ${lg.nr}`, text: 'Leistungsgruppe ohne Unterleistungsgruppen' });
    if (!lg.ueberschrift?.trim()) m.push({ stufe: 'warnung', ort: `LG ${lg.nr}`, text: 'Überschrift fehlt' });
    for (const u of lg.ulgs) {
      if (!u.grundtexte.length) m.push({ stufe: 'hinweis', ort: `ULG ${lg.nr}${u.nr}`, text: 'Unterleistungsgruppe ohne Positionen' });
      for (const g of u.grundtexte) if (!g.positionen.length) m.push({ stufe: 'warnung', ort: `${lg.nr}${u.nr}${g.nr}`, text: 'Grundtext ohne Folgeposition' });
    }
  }
  const wahlGruppen = new Map<string, { normal: number; wahl: number }>();
  for (const k of allePositionen(lv)) {
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (gesehen.has(key)) m.push({ stufe: 'fehler', ort: key, text: 'Positionsnummer mehrfach vergeben' });
    gesehen.add(key);
    if (!(k.pos.stichwort ?? k.pos.stichwortKurz)?.trim()) m.push({ stufe: 'warnung', ort: key, text: 'Stichwort fehlt' });
    if (k.pos.einheit === undefined) continue;
    if (!k.pos.einheit.trim()) m.push({ stufe: 'fehler', ort: key, text: 'Einheit fehlt' });
    if (k.pos.menge === undefined || toScaled(k.pos.menge, 3) === 0n) {
      if (k.pos.positionsart !== 'wahlposition') m.push({ stufe: 'warnung', ort: key, text: 'Menge fehlt oder ist 0' });
    }
    if (k.pos.zz) {
      const w = wahlGruppen.get(k.pos.zz) ?? { normal: 0, wahl: 0 };
      if (k.pos.positionsart === 'wahlposition') w.wahl++; else w.normal++;
      wahlGruppen.set(k.pos.zz, w);
    }
    if (angebot) {
      if (k.pos.einheitspreis === undefined && zaehltZurSumme(k.pos) && k.pos.nichtAngeboten !== 'true') m.push({ stufe: 'warnung', ort: key, text: 'Einheitspreis fehlt' });
      if (k.pos.preisanteilLohn !== undefined && k.pos.preisanteilSonstiges !== undefined && k.pos.einheitspreis !== undefined
        && toScaled(k.pos.preisanteilLohn, 2) + toScaled(k.pos.preisanteilSonstiges, 2) !== toScaled(k.pos.einheitspreis, 2)) {
        m.push({ stufe: 'fehler', ort: key, text: 'Lohn + Sonstiges ergibt nicht den Einheitspreis' });
      }
      if (k.pos.pospreis !== undefined && k.pos.einheitspreis !== undefined) {
        const soll = betrag(k.pos.menge, k.pos.einheitspreis);
        if (toScaled(soll, 2) !== toScaled(k.pos.pospreis, 2)) m.push({ stufe: 'fehler', ort: key, text: `Positionspreis ${k.pos.pospreis} statt ${soll} (Menge × EP)` });
      }
    }
    if (k.pos.positionsart === 'wahlposition' && !k.pos.zz) m.push({ stufe: 'warnung', ort: key, text: 'Wahlposition ohne Zuordnungskennzeichen' });
  }
  for (const [zz, w] of wahlGruppen) if (w.wahl && !w.normal) m.push({ stufe: 'warnung', ort: `ZZ ${zz}`, text: 'Wahlpositionen ohne zugehörige Normalposition' });
  if (angebot) {
    const l = offeneBieterluecken(lv).filter((x) => x.pflicht);
    if (l.length) m.push({ stufe: 'warnung', text: `${l.length} Positionen mit leeren Pflicht-Bieterlücken (${l.slice(0, 5).map((x) => x.key).join(', ')}${l.length > 5 ? ' …' : ''})` });
  }
  if (!lv.kenndaten.lvBezeichnung && !lv.kenndaten.vorhaben) m.push({ stufe: 'hinweis', text: 'Weder Vorhaben noch LV-Bezeichnung angegeben' });
  const summen = pruefsummen(lv);
  if (!summen.positionen) m.push({ stufe: 'fehler', text: 'Die Datei enthält keine Positionen' });
  const nachRang = { fehler: 0, warnung: 1, hinweis: 2 };
  return {
    format: lv.quelle?.format, dateiname: lv.quelle?.dateiname, art: lv.art,
    programm: [lv.quelle?.programmsystem, lv.quelle?.programmversion].filter(Boolean).join(' ') || undefined,
    kenndaten: { lvCode: lv.kenndaten.lvCode, vorhaben: lv.kenndaten.vorhaben, lvBezeichnung: lv.kenndaten.lvBezeichnung, waehrung: lv.kenndaten.waehrung },
    summen, meldungen: m.sort((a, b) => nachRang[a.stufe] - nachRang[b.stufe]),
  };
}

