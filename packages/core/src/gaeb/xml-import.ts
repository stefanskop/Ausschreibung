/**
 * Import von GAEB DA XML 3.x (Austauschphasen X80–X86).
 *
 * GAEB gliedert frei (bis zu 5 Ebenen + Position + Index). Abgebildet wird:
 *   1. Ebene → Leistungsgruppe, weitere Ebenen → Unterleistungsgruppe,
 *   Position (RNoPart) → Grundtextnummer, Index (RNoIndex) → Folgeposition.
 * Fehlende Ebenen werden als interne Gruppen (`ohneEbene`) ergänzt, damit
 * beim GAEB-Export die ursprüngliche Gliederung wieder entsteht.
 */
import { beteiligterSetzen } from '../beteiligte.js';
import { createLv } from '../lv-ops.js';
import {
  newId,
  type Grundtextnummer,
  type Leistungsgruppe,
  type Leistungsverzeichnis,
  type Position,
  type RichText,
  type Unterleistungsgruppe,
} from '../model.js';
import { fromScaled, normalizeDecimal, toScaled } from '../util/decimal.js';
import { child, childElements, childText, parseXml, type XmlElement } from '../xml/tree.js';
import { gaebKurztext, gaebTextLesen } from './text.js';
import { toPlainText } from '../richtext.js';

const LAND3: Record<string, string> = { AT: 'AUT', DE: 'DEU', CH: 'CHE', IT: 'ITA', LI: 'LIE', SI: 'SVN', CZ: 'CZE', HU: 'HUN', SK: 'SVK', FR: 'FRA', NL: 'NLD', PL: 'POL' };

export class GaebFehler extends Error {}

interface Ebene { rno: string; titel?: string }

export function importGaebXml(text: string, dateiname?: string): Leistungsverzeichnis {
  const { root, namespace } = parseXml(text);
  if (root.name !== 'GAEB') throw new GaebFehler('Keine GAEB-DA-XML-Datei (Wurzelelement GAEB fehlt).');
  const award = child(root, 'Award');
  if (!award) {
    if (child(root, 'Vergabe')) throw new GaebFehler('GAEB DA XML 2.x (deutsche Elementnamen) wird nicht unterstützt. Bitte als DA XML 3.x exportieren.');
    throw new GaebFehler('Die GAEB-Datei enthält kein Leistungsverzeichnis (Award fehlt).');
  }
  const boq = child(award, 'BoQ');
  if (!boq) throw new GaebFehler('Die GAEB-Datei enthält kein Leistungsverzeichnis (BoQ fehlt).');

  const info = child(root, 'GAEBInfo');
  const prj = child(root, 'PrjInfo');
  const awardInfo = child(award, 'AwardInfo');
  const boqInfo = child(boq, 'BoQInfo');
  const dp = childText(award, 'DP') ?? (/\.[xX](\d\d)$/.exec(dateiname ?? '')?.[1]) ?? '83';

  const lv = createLv({
    lvCode: childText(boqInfo ?? award, 'Name')?.trim().slice(0, 20),
    vorhaben: (childText(prj ?? award, 'NamePrj') ?? childText(prj ?? award, 'LblPrj'))?.trim(),
    lvBezeichnung: (childText(boqInfo ?? award, 'LblBoQ') ?? childText(prj ?? award, 'LblPrj'))?.trim(),
  });
  lv.art = ['84', '85', '86', '87'].includes(dp) ? 'angebots-lv' : 'ausschreibungs-lv';
  lv.quelle = {
    format: 'GAEB', dateiname, namespace,
    programmsystem: childText(info ?? root, 'ProgSystem'), programmversion: childText(info ?? root, 'ProgSystemVersion'),
    erstelltAm: childText(info ?? root, 'Date'), gaebPhase: dp, gaebVersion: childText(info ?? root, 'Version'),
  };
  const cur = childText(awardInfo ?? award, 'Cur') ?? childText(prj ?? root, 'Cur');
  if (cur) lv.kenndaten.waehrung = cur;
  const datum = childText(boqInfo ?? award, 'Date');
  if (datum && /^\d{4}-\d\d-\d\d/.test(datum)) lv.kenndaten.bearbeitungsstand = datum.slice(0, 10);

  const adresse = (e: XmlElement | undefined) => {
    const a = e && child(e, 'Address');
    if (!a) return;
    const name = [1, 2, 3, 4].map((i) => childText(a, `Name${i}`)?.trim()).filter(Boolean).join(' ');
    const land = childText(a, 'Country')?.trim().toUpperCase();
    return {
      art: 'firma' as const, name: name || undefined,
      strasse: childText(a, 'Street')?.trim(), plz: childText(a, 'PCode')?.trim(), ort: childText(a, 'City')?.trim(),
      land: land ? (land.length === 2 ? LAND3[land] ?? land : land) : undefined,
      telefon: childText(a, 'Phone')?.trim(), fax: childText(a, 'Fax')?.trim(), email: childText(a, 'Email')?.trim(),
      nachname: childText(a, 'Contact')?.trim(),
    };
  };
  const own = adresse(child(award, 'OWN'));
  if (own?.name) beteiligterSetzen(lv.kenndaten, 'auftraggeber', own);
  const ctr = adresse(child(award, 'CTR') ?? child(award, 'Bidder'));
  if (ctr?.name && lv.art === 'angebots-lv') beteiligterSetzen(lv.kenndaten, 'bieter', ctr);

  const body = child(boq, 'BoQBody');
  if (body) leseBody(lv, body, []);
  return lv;
}

function gruppeFuer(lv: Leistungsverzeichnis, pfad: Ebene[]): Unterleistungsgruppe {
  const lgNr = pfad[0]?.rno ?? '00';
  let lg: Leistungsgruppe | undefined = lv.leistungsgruppen.find((l) => l.nr === lgNr);
  if (!lg) {
    lg = { id: newId('lg'), nr: lgNr, ueberschrift: pfad[0]?.titel ?? '', ulgs: [] };
    if (!pfad.length) lg.ohneEbene = true;
    lv.leistungsgruppen.push(lg);
  }
  const rest = pfad.slice(1);
  const ulgNr = rest.length ? rest.map((e) => e.rno).join('.') : '00';
  let ulg = lg.ulgs.find((u) => u.nr === ulgNr);
  if (!ulg) {
    ulg = { id: newId('ulg'), nr: ulgNr, ueberschrift: rest.length ? rest.map((e) => e.titel ?? e.rno).join(' / ') : lg.ueberschrift ?? '', grundtexte: [] };
    if (!rest.length) ulg.ohneEbene = true;
    lg.ulgs.push(ulg);
  }
  return ulg;
}

function leseBody(lv: Leistungsverzeichnis, body: XmlElement, pfad: Ebene[]) {
  for (const c of childElements(body)) {
    if (c.name === 'BoQCtgy') {
      const ebene: Ebene = { rno: c.attrs.RNoPart ?? '', titel: gaebKurztext(child(c, 'LblTx')) };
      const unter = child(c, 'BoQBody');
      const neuerPfad = [...pfad, ebene];
      if (unter) leseBody(lv, unter, neuerPfad);
      else gruppeFuer(lv, neuerPfad);
    } else if (c.name === 'Itemlist') {
      leseItemlist(lv, c, gruppeFuer(lv, pfad));
    }
  }
}

function leseItemlist(lv: Leistungsverzeichnis, list: XmlElement, ulg: Unterleistungsgruppe) {
  let hinweise = 0;
  for (const e of childElements(list)) {
    if (e.name === 'Remark' || e.name === 'MarkupItem' && !child(e, 'QU')) {
      const lt = gaebTextLesen(child(child(child(e, 'Description') ?? e, 'CompleteText') ?? e, 'DetailTxt'));
      const kurz = gaebKurztext(child(child(child(child(child(e, 'Description') ?? e, 'CompleteText') ?? e, 'OutlineText') ?? e, 'OutlTxt') ?? e, 'TextOutlTxt'));
      if (!ulg.grundtexte.length && (!kurz || /^vorbemerkung/i.test(kurz))) {
        // Hinweistext vor der ersten Position: Vorbemerkung der Gruppe
        ulg.vorbemerkung = [...(ulg.vorbemerkung ?? []), ...(kurz && !lt.length ? [{ tag: 'p', children: [kurz] }] : []), ...lt];
        continue;
      }
      hinweise++;
      const pos: Position = { id: newId('pos'), typ: 'ungeteilteposition', stichwort: kurz ?? stichwortAus(lt) ?? 'Hinweis', langtext: lt, herkunftskennzeichen: 'Z' };
      ulg.grundtexte.push({ id: newId('gt'), nr: `H${hinweise}`, positionen: [pos] });
    } else if (e.name === 'Item' || e.name === 'MarkupItem') {
      const pos = leseItem(e);
      const nr = e.attrs.RNoPart ?? '';
      const index = e.attrs.RNoIndex;
      const letzter: Grundtextnummer | undefined = ulg.grundtexte[ulg.grundtexte.length - 1];
      if (index) {
        pos.typ = 'folgeposition';
        pos.ftnr = index;
        if (letzter && letzter.nr === nr) { letzter.positionen.push(pos); continue; }
      }
      ulg.grundtexte.push({ id: newId('gt'), nr, positionen: [pos] });
    }
  }
}

function stichwortAus(lt: RichText): string | undefined {
  const t = toPlainText(lt).replace(/\s+/g, ' ').trim();
  return t ? (t.length > 70 ? `${t.slice(0, 67)}…` : t) : undefined;
}

function leseItem(e: XmlElement): Position {
  const desc = child(e, 'Description');
  const complete = desc && child(desc, 'CompleteText');
  const detail = complete && child(complete, 'DetailTxt');
  const outl = (complete && child(complete, 'OutlineText')) ?? (desc && child(desc, 'OutlineText'));
  const kurz = gaebKurztext(outl && child(child(outl, 'OutlTxt') ?? outl, 'TextOutlTxt'));
  const lt = gaebTextLesen(detail);
  const pos: Position = {
    id: newId('pos'),
    typ: 'ungeteilteposition',
    stichwort: kurz ?? stichwortAus(lt) ?? '',
    langtext: lt,
    herkunftskennzeichen: 'Z',
    positionsart: 'normalposition',
  };
  const qu = childText(e, 'QU')?.trim();
  const pauschal = childText(e, 'LumpSumItem') === 'Yes';
  pos.einheit = qu || (pauschal ? 'psch' : 'Stk');
  const qty = childText(e, 'Qty');
  pos.menge = normalizeDecimal(qty) ?? (pauschal ? '1' : childText(e, 'QtyTBD') === 'Yes' ? undefined : '0');
  const up = normalizeDecimal(childText(e, 'UP'));
  if (up !== undefined) pos.einheitspreis = up;
  const comps = [1, 2, 3, 4, 5, 6].map((i) => normalizeDecimal(childText(e, `UPComp${i}`))).filter((x): x is string => x !== undefined);
  if (comps.length) {
    pos.preisanteilLohn = comps[0];
    if (comps.length > 1) pos.preisanteilSonstiges = fromScaled(comps.slice(1).reduce((s, x) => s + toScaled(x, 2), 0n), 2);
  }
  const it = normalizeDecimal(childText(e, 'IT'));
  if (it !== undefined) pos.pospreis = it;
  const provis = childText(e, 'Provis');
  const aln = childText(e, 'ALNGroupNo');
  const alnB = childText(e, 'ALNBGroupNo');
  if (provis === 'WithoutTotal') pos.positionsart = 'eventualposition';
  else if (aln) {
    pos.positionsart = 'wahlposition';
    pos.zz = aln.trim().padStart(2, '0').slice(-2);
    pos.variantennummer = String(Math.min(9, Math.max(1, Number(childText(e, 'ALNSerNo') ?? 1) || 1)));
  } else if (alnB) {
    pos.zz = alnB.trim().padStart(2, '0').slice(-2);
  }
  if (childText(e, 'NotAppl') === 'Yes') pos.positionsart = 'eventualposition';
  return pos;
}
