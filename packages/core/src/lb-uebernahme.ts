/**
 * Übernahme von Positionen aus einem Leistungsbuch (ONLB) in ein LV.
 *
 * Fehlende Leistungsgruppen/Unterleistungsgruppen werden mit Überschrift und
 * Vorbemerkungen aus dem Leistungsbuch angelegt; die Positionsnummern bleiben
 * erhalten (Standardpositionen dürfen nicht umnummeriert werden).
 */
import { lgsInObergruppe } from './gruppen.js';
import { allePositionen } from './lv-ops.js';
import { newId, prognosenLoeschen, type Grundtextnummer, type Leistungsverzeichnis, type Position, type RichText } from './model.js';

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
  /** Kalkulationsansätze der Vorlage mitnehmen (nur aus LVs) */
  kalkulation?: boolean;
  /** Stoffgruppen mitnehmen (Standard: ja) */
  stoffgruppen?: boolean;
  /** Inhalte der Ausschreiberlücken mitnehmen (Standard: ja) */
  lueckeninhalte?: boolean;
  /** Kennzeichnung „wesentliche Position“ mitnehmen (Standard: ja) */
  wesentliche?: boolean;
  /** Mengen je Vorlage-Positions-ID (in der Auswahl erfasste LV-Menge; hat Vorrang) */
  mengenJePosition?: Record<string, string>;
  /** Gruppennummern voranstellen: übernommene Leistungsgruppen dieser Obergruppe (und Hauptgruppe) zuordnen */
  obergruppe?: string;
  hauptgruppe?: string;
}

export function uebernehmeAusLeistungsbuch(lv: Leistungsverzeichnis, lb: Leistungsverzeichnis, auswahl: LbAuswahl[], o: UebernahmeOptionen = {}): UebernahmeErgebnis {
  const ergebnis: UebernahmeErgebnis = { neuePositionen: [], bereitsVorhanden: [], neueGruppen: [] };
  const vb = o.vorbemerkungen !== false;
  const lgsBeruehrt = new Set<string>();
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
      const neu = alsLvPosition(p, o, lb.art !== 'leistungsbuch');
      const m = o.mengenJePosition?.[p.id];
      if (m !== undefined && neu.einheit !== undefined) { neu.menge = m; delete neu.mengenermittlung; }
      if (o.kalkulation && lb.art !== 'leistungsbuch' && lb.kalkulation?.positionen[p.id]) {
        lv.kalkulation ??= structuredClone({ ...lb.kalkulation, positionen: {} });
        lv.kalkulation.positionen[neu.id] = clone(lb.kalkulation.positionen[p.id])!;
      }
      gt.positionen.push(neu);
      ergebnis.neuePositionen.push(nr);
      lgsBeruehrt.add(lg.nr);
    }
    gt.positionen.sort((x, y) => (x.ftnr ?? '').localeCompare(y.ftnr ?? ''));
  }

  if (typeof o.obergruppe === 'string' && o.obergruppe.trim() && lgsBeruehrt.size) lgsInObergruppe(lv, [...lgsBeruehrt], o.obergruppe.slice(0, 10), typeof o.hauptgruppe === 'string' ? o.hauptgruppe.slice(0, 10) : undefined);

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
  if (o.stoffgruppen === false) delete pos.stoffgruppe;
  if (o.wesentliche === false && pos.positionsart === 'wesentlicheposition') pos.positionsart = 'normalposition';
  if (o.lueckeninhalte === false && pos.langtext) pos.langtext = lueckenLeeren(pos.langtext);
  if (ausLv) {
    if (!o.preise) { delete pos.einheitspreis; delete pos.preisanteilLohn; delete pos.preisanteilSonstiges; delete pos.pospreis; }
    if (!o.mengenermittlung) delete pos.mengenermittlung;
    if (!o.mengen && !o.mengenermittlung && pos.einheit !== undefined) { pos.menge = '0.00'; prognosenLoeschen(pos); }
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

/** Leert die Inhalte der Ausschreiberlücken (die Lücke selbst bleibt) */
function lueckenLeeren(t: RichText): RichText {
  return t.map((n) => (typeof n === 'string' ? n : n.tag === 'al' ? { ...n, children: [] } : { ...n, children: lueckenLeeren(n.children) }));
}

/**
 * „Stoffgruppen generieren“ bzw. „Einheitspreise generieren“: übernimmt Stoffgruppe bzw. Einheitspreis
 * (mit Preisanteilen) aus gleichnummerigen Positionen eines Vorlage-LV.
 */
export function ausVorlageGenerieren(
  lv: Leistungsverzeichnis, vorlage: Leistungsverzeichnis, art: 'stoffgruppen' | 'einheitspreise' | 'langtexte', o: { ueberschreiben?: boolean; von?: string; bis?: string } = {},
): { gesetzt: number; ohneVorlage: number } {
  const quelle = new Map<string, Position>();
  const quelleGt = new Map<string, Grundtextnummer>();
  for (const k of allePositionen(vorlage)) { quelle.set(k.nr, k.pos); quelleGt.set(`${k.lg.nr}${k.ulg.nr}${k.gt.nr}`, k.gt); }
  let gesetzt = 0, ohneVorlage = 0;
  const gtFertig = new Set<string>();
  const leer = (t?: RichText) => !t || !t.length || (t.length === 1 && typeof t[0] === 'string' && !t[0].trim());
  for (const k of allePositionen(lv)) {
    if (o.von && k.nr < o.von) continue;
    if (o.bis && k.nr > o.bis && !k.nr.startsWith(o.bis)) continue;
    if (art === 'langtexte') {
      // Langtext des Grundtexts (einmal je Grundtext) und der Folgeposition aus der gleichnummerigen Vorlage
      const gtNr = `${k.lg.nr}${k.ulg.nr}${k.gt.nr}`;
      const qgt = quelleGt.get(gtNr);
      if (!gtFertig.has(gtNr)) {
        gtFertig.add(gtNr);
        if (qgt?.grundtext?.langtext && !leer(qgt.grundtext.langtext) && (o.ueberschreiben || leer(k.gt.grundtext?.langtext))) {
          k.gt.grundtext = { ...(k.gt.grundtext ?? {}), langtext: clone(qgt.grundtext.langtext) };
          gesetzt++;
        }
      }
      const q = quelle.get(k.nr);
      if (!o.ueberschreiben && !leer(k.pos.langtext)) continue;
      if (!q || leer(q.langtext)) { if (!qgt) ohneVorlage++; continue; }
      k.pos.langtext = clone(q.langtext);
      gesetzt++;
      continue;
    }
    if (k.pos.einheit === undefined) continue;
    const q = quelle.get(k.nr);
    if (art === 'stoffgruppen') {
      if (k.pos.stoffgruppe && !o.ueberschreiben) continue;
      if (!q?.stoffgruppe) { ohneVorlage++; continue; }
      k.pos.stoffgruppe = q.stoffgruppe;
    } else {
      if (k.pos.einheitspreis !== undefined && !o.ueberschreiben) continue;
      if (q?.einheitspreis === undefined || q.einheit !== k.pos.einheit) { ohneVorlage++; continue; }
      k.pos.einheitspreis = q.einheitspreis;
      k.pos.preisanteilLohn = q.preisanteilLohn;
      k.pos.preisanteilSonstiges = q.preisanteilSonstiges;
      k.pos.pospreis = undefined;
    }
    gesetzt++;
  }
  return { gesetzt, ohneVorlage };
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
