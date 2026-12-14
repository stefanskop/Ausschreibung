/**
 * Übernahme von Positionen aus einem Leistungsbuch (ONLB) in ein LV.
 *
 * Fehlende Leistungsgruppen/Unterleistungsgruppen werden mit Überschrift und
 * Vorbemerkungen aus dem Leistungsbuch angelegt; die Positionsnummern bleiben
 * erhalten (Standardpositionen dürfen nicht umnummeriert werden).
 */
import { newId, type Grundtextnummer, type Leistungsverzeichnis, type Position } from './model.js';

export interface LbAuswahl {
  /** Grundtextnummer-ID im Leistungsbuch */
  grundtextId: string;
  /** Folgepositions-IDs; leer = alle Positionen des Grundtextes */
  positionIds?: string[];
}

export interface UebernahmeErgebnis {
  neuePositionen: string[];
  bereitsVorhanden: string[];
  /** Neu angelegte Leistungs- und Unterleistungsgruppen */
  neueGruppen?: string[];
}

/** Optionen bei der Übernahme aus einer Vorlage (Leistungsbuch oder anderes LV) */
export interface UebernahmeOptionen {
  /** Einheitspreise und Preisanteile mitnehmen (nur aus LVs) */
  preise?: boolean;
  /** LV-Mengen mitnehmen (sonst 0) */
  mengen?: boolean;
  /** Mengenermittlung (Rechenansätze) mitnehmen; setzt die Menge */
  mengenermittlung?: boolean;
  /** Langtexte mitnehmen (Standard: ja) */
  langtexte?: boolean;
  /** Vorbemerkungen neu angelegter Gruppen mitnehmen (Standard: ja) */
  vorbemerkungen?: boolean;
}

export function uebernehmeAusLeistungsbuch(lv: Leistungsverzeichnis, lb: Leistungsverzeichnis, auswahl: LbAuswahl[], o: UebernahmeOptionen = {}): UebernahmeErgebnis {
  const ergebnis: UebernahmeErgebnis = { neuePositionen: [], bereitsVorhanden: [], neueGruppen: [] };
  const vb = o.vorbemerkungen !== false;
  for (const a of auswahl) {
    const fund = findGrundtext(lb, a.grundtextId);
    if (!fund) continue;
    const { lg: srcLg, ulg: srcUlg, gt: srcGt } = fund;

    let lg = lv.leistungsgruppen.find((l) => l.nr === srcLg.nr);
    if (!lg) {
      lg = {
        id: newId('lg'), nr: srcLg.nr, ueberschrift: srcLg.ueberschrift,
        vorbemerkung: vb ? clone(srcLg.vorbemerkung) : undefined, vorbemerkungskennzeichen: srcLg.vorbemerkungskennzeichen,
        herkunftskennzeichen: srcLg.herkunftskennzeichen, ulgs: [],
      };
      ergebnis.neueGruppen!.push(`LG ${srcLg.nr}`);
      lv.leistungsgruppen.push(lg);
      lv.leistungsgruppen.sort((x, y) => x.nr.localeCompare(y.nr));
    }
    let ulg = lg.ulgs.find((u) => u.nr === srcUlg.nr);
    if (!ulg) {
      ulg = {
        id: newId('ulg'), nr: srcUlg.nr, ueberschrift: srcUlg.ueberschrift,
        vorbemerkung: vb ? clone(srcUlg.vorbemerkung) : undefined, vorbemerkungskennzeichen: srcUlg.vorbemerkungskennzeichen,
        herkunftskennzeichen: srcUlg.herkunftskennzeichen, grundtexte: [],
      };
      ergebnis.neueGruppen!.push(`ULG ${srcLg.nr}${srcUlg.nr}`);
      lg.ulgs.push(ulg);
      lg.ulgs.sort((x, y) => x.nr.localeCompare(y.nr));
    }
    let gt = ulg.grundtexte.find((g) => g.nr === srcGt.nr);
    if (!gt) {
      const grundtext = clone(srcGt.grundtext);
      if (grundtext) grundtext.extra = nurLvElemente(grundtext.extra);
      if (grundtext && o.langtexte === false) grundtext.langtext = undefined;
      gt = { id: newId('gt'), nr: srcGt.nr, grundtext, positionen: [], extra: nurLvElemente(srcGt.extra) };
      ulg.grundtexte.push(gt);
      ulg.grundtexte.sort((x, y) => x.nr.localeCompare(y.nr));
    }
    const gewaehlt = a.positionIds?.length ? srcGt.positionen.filter((p) => a.positionIds!.includes(p.id)) : srcGt.positionen;
    for (const p of gewaehlt) {
      const nr = `${lg.nr}${ulg.nr}${gt.nr}${p.ftnr ?? ''}`;
      if (gt.positionen.some((x) => x.typ === p.typ && x.ftnr === p.ftnr)) {
        ergebnis.bereitsVorhanden.push(nr);
        continue;
      }
      gt.positionen.push(alsLvPosition(p, o, lb.art !== 'leistungsbuch'));
      ergebnis.neuePositionen.push(nr);
    }
    gt.positionen.sort((x, y) => (x.ftnr ?? '').localeCompare(y.ftnr ?? ''));
  }

  // Verwendetes Leistungsbuch im LV vermerken
  for (const quelle of lb.leistungsbuecher) {
    const kennung = (e: typeof quelle) =>
      e.children.find((c) => typeof c !== 'string' && c.name === 'lbkennung');
    const k = JSON.stringify(kennung(quelle));
    if (!lv.leistungsbuecher.some((e) => JSON.stringify(kennung(e)) === k)) {
      lv.leistungsbuecher.unshift(clone(quelle)!);
    }
  }
  return ergebnis;
}

/**
 * Elemente, die nur im Leistungsbuch vorkommen (Kommentare des Herausgebers,
 * Änderungskennzeichnungen zur Vorversion), gehören nicht ins LV.
 */
const NUR_LB = new Set(['kommentar', 'aenderungskennzeichnungen']);
function nurLvElemente<T extends { name: string }>(list: T[] | undefined): T[] | undefined {
  const r = list?.filter((e) => !NUR_LB.has(e.name));
  return r?.length ? r : undefined;
}

function alsLvPosition(p: Position, o: UebernahmeOptionen = {}, ausLv = false): Position {
  const pos: Position = { ...clone(p)!, id: newId('pos'), order: undefined };
  pos.extra = nurLvElemente(pos.extra);
  pos.extraOuter = nurLvElemente(pos.extraOuter);
  if (o.langtexte === false) pos.langtext = undefined;
  if (ausLv) {
    if (!o.preise) { delete pos.einheitspreis; delete pos.preisanteilLohn; delete pos.preisanteilSonstiges; delete pos.pospreis; }
    if (!o.mengenermittlung) delete pos.mengenermittlung;
    if (!o.mengen && !o.mengenermittlung && pos.einheit !== undefined) { pos.menge = '0.00'; delete pos.prognoseMenge; }
    // Abrechnungs- und Bieterdaten gehören nicht in die Vorlage
    delete pos.nachtrag;
  }
  if (pos.einheit !== undefined) {
    pos.positionsart ??= 'normalposition';
    pos.leistungsteil ??= '1';
    pos.menge ??= '0.00';
    pos.nichtAngeboten ??= true;
  }
  return pos;
}

export function findGrundtext(lv: Leistungsverzeichnis, gtId: string) {
  for (const lg of lv.leistungsgruppen)
    for (const ulg of lg.ulgs)
      for (const gt of ulg.grundtexte) if (gt.id === gtId) return { lg, ulg, gt: gt as Grundtextnummer };
  return undefined;
}

function clone<T>(v: T): T {
  return v === undefined ? v : structuredClone(v);
}
