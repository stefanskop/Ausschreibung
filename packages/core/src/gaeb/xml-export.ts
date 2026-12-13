/**
 * Export als GAEB DA XML 3.3 für die Austauschphasen
 *   X81 Leistungsbeschreibung, X83 Angebotsaufforderung,
 *   X84 Angebotsabgabe, X86 Auftragserteilung.
 * Je Phase werden nur die Elemente geschrieben, die das Phasenschema zulässt
 * (X83 ohne Preise, X84 ohne Texte außer Bieterergänzungen).
 */
import { beteiligterLesen, type Beteiligter } from '../beteiligte.js';
import { positionsbetrag, zaehltZurSumme } from '../calc.js';
import type { Grundtextnummer, Leistungsgruppe, Leistungsverzeichnis, Position, RichText, Unterleistungsgruppe } from '../model.js';
import { fromScaled, toScaled } from '../util/decimal.js';
import { el, serializeXml, textEl, type XmlElement } from '../xml/tree.js';
import { gaebMlText, gaebTextSchreiben } from './text.js';

export type GaebPhase = '81' | '83' | '84' | '86';
export const GAEB_PHASEN: { phase: GaebPhase; titel: string }[] = [
  { phase: '81', titel: 'X81 Leistungsbeschreibung' },
  { phase: '83', titel: 'X83 Angebotsaufforderung' },
  { phase: '84', titel: 'X84 Angebotsabgabe' },
  { phase: '86', titel: 'X86 Auftragserteilung' },
];

const LAND2: Record<string, string> = { AUT: 'AT', DEU: 'DE', CHE: 'CH', ITA: 'IT', LIE: 'LI', SVN: 'SI', CZE: 'CZ', HUN: 'HU', SVK: 'SK', FRA: 'FR', NLD: 'NL', POL: 'PL' };

const t = (name: string, v: string | undefined) => textEl(name, v);
const fmt = (v: string | undefined, stellen: number) => (v === undefined ? undefined : fromScaled(toScaled(v, stellen), stellen));
const kompakt = (xs: (XmlElement | undefined | false)[]) => xs.filter((x): x is XmlElement => !!x);

function adresse(b: Beteiligter): XmlElement {
  const name = b.art === 'firma' ? b.name : [b.vorname, b.nachname].filter(Boolean).join(' ');
  const namen = (name ?? '-').match(/.{1,40}(\s|$)|.{1,40}/g)?.map((s) => s.trim()).slice(0, 4) ?? ['-'];
  return el('Address', {}, kompakt([
    ...namen.map((n, i) => t(`Name${i + 1}`, n)),
    t('Street', b.strasse), t('PCode', b.plz), t('City', b.ort),
    t('Country', b.land ? LAND2[b.land] ?? b.land : undefined),
    t('Contact', b.art === 'firma' ? [b.vorname, b.nachname].filter(Boolean).join(' ') || undefined : undefined),
    t('Phone', b.telefon), t('Fax', b.fax), t('Email', b.email),
  ]));
}

function stichwort(p: Position): string {
  return p.stichwort ?? [p.stichwortKurz, p.stichwortLuecke].filter(Boolean).join(' ');
}

interface Ctx {
  phase: GaebPhase;
  preise: boolean;
  texte: boolean;
  id: number;
  summe: (b: bigint) => void;
}

function itemElement(ctx: Ctx, gt: Grundtextnummer, p: Position): XmlElement | undefined {
  const textPos = p.einheit === undefined;
  const lt: RichText = [...(gt.grundtext?.langtext ?? []), ...(p.langtext ?? [])];
  if (textPos) {
    if (ctx.phase === '84') return undefined;
    return el('Remark', { ID: `R${++ctx.id}` }, [beschreibung(ctx, stichwort(p), lt)]);
  }
  const attrs: Record<string, string> = { ID: `I${++ctx.id}`, RNoPart: gt.nr };
  if (p.ftnr) attrs.RNoIndex = p.ftnr;
  const marker: (XmlElement | undefined)[] = [];
  if (ctx.phase !== '84') {
    if (p.positionsart === 'eventualposition') marker.push(t('Provis', 'WithoutTotal'));
    else if (p.positionsart === 'wahlposition') marker.push(t('ALNGroupNo', String(Number(p.zz) || 1)), t('ALNSerNo', p.variantennummer ?? '1'));
    else if (p.zz) marker.push(t('ALNBGroupNo', String(Number(p.zz) || 1)), t('ALNBSerNo', '0'));
  }
  const menge = fmt(p.menge ?? '0', 3);
  const preise: (XmlElement | undefined)[] = [];
  if (ctx.preise && p.einheitspreis !== undefined && p.einheitspreis !== '') {
    preise.push(t('UP', fmt(p.einheitspreis, 2)));
    if (p.preisanteilLohn !== undefined || p.preisanteilSonstiges !== undefined) {
      preise.push(t('UPComp1', fmt(p.preisanteilLohn ?? '0', 2)), t('UPComp2', fmt(p.preisanteilSonstiges ?? '0', 2)));
    }
    const gb = positionsbetrag(p);
    preise.push(t('IT', fmt(gb, 2)));
    if (gb && zaehltZurSumme(p)) ctx.summe(toScaled(gb, 2));
  }
  const kinder = ctx.phase === '84'
    ? kompakt([t('Qty', menge), ...preise, bieterBeschreibung(lt)])
    : kompakt([...marker, t('Qty', menge), t('QU', p.einheit || 'Stk'), ...preise, beschreibung(ctx, stichwort(p), lt)]);
  return el('Item', attrs, kinder);
}

function beschreibung(ctx: Ctx, kurz: string, lt: RichText): XmlElement {
  const detail = gaebTextSchreiben(lt);
  const outline = el('OutlineText', {}, [el('OutlTxt', {}, [gaebMlText('TextOutlTxt', kurz.slice(0, 70) || '-')])]);
  if (!detail.length || !ctx.texte) return el('Description', {}, [outline]);
  return el('Description', {}, [el('CompleteText', {}, [el('DetailTxt', {}, detail), outline])]);
}

function bieterBeschreibung(lt: RichText): XmlElement | undefined {
  const detail = gaebTextSchreiben(lt, { nurBieter: true });
  if (!detail.length) return undefined;
  for (const tc of detail) if (!tc.children.some((c) => typeof c !== 'string' && c.children.length)) tc.attrs.Empty = 'Yes';
  return el('Description', {}, [el('CompleteText', {}, [el('DetailTxt', {}, detail)])]);
}

function vorbemerkungRemark(ctx: Ctx, titel: string | undefined, vb: RichText | undefined): XmlElement | undefined {
  if (!vb?.length || ctx.phase === '84') return undefined;
  return el('Remark', { ID: `R${++ctx.id}` }, [beschreibung(ctx, titel ? `Vorbemerkung ${titel}` : 'Vorbemerkung', vb)]);
}

function itemlist(ctx: Ctx, ulg: Unterleistungsgruppe, lgVb?: XmlElement): XmlElement | undefined {
  const items = kompakt([lgVb, vorbemerkungRemark(ctx, ulg.ueberschrift, ulg.vorbemerkung)]);
  for (const gt of ulg.grundtexte) for (const p of gt.positionen) { const i = itemElement(ctx, gt, p); if (i) items.push(i); }
  return items.length ? el('Itemlist', {}, items) : undefined;
}

/** Kategorie mit Summe (Totals ist in X84/X86 Pflicht) */
function kategorie(ctx: Ctx, rno: string, titel: string | undefined, inhalt: (ctx: Ctx) => XmlElement[]): XmlElement {
  let summe = 0n;
  const vorher = ctx.summe;
  ctx.summe = (b) => { summe += b; vorher(b); };
  const body = inhalt(ctx);
  ctx.summe = vorher;
  return el('BoQCtgy', { ID: `C${++ctx.id}`, RNoPart: rno }, kompakt([
    ctx.phase !== '84' && gaebMlText('LblTx', titel ?? ''),
    el('BoQBody', {}, body),
    ctx.preise && el('Totals', {}, [t('Total', fromScaled(summe, 2))!]),
  ]));
}

interface UlgKnoten { seg: string; titel?: string; ulg?: Unterleistungsgruppe; kinder: UlgKnoten[] }

function ulgBaum(lg: Leistungsgruppe): UlgKnoten[] {
  const wurzel: UlgKnoten = { seg: '', kinder: [] };
  for (const ulg of lg.ulgs) {
    const segs = ulg.nr.split('.');
    const titel = (ulg.ueberschrift ?? '').split(' / ');
    let k = wurzel;
    segs.forEach((s, i) => {
      let n = k.kinder.find((x) => x.seg === s);
      if (!n) { n = { seg: s, titel: titel.length === segs.length ? titel[i] : i === segs.length - 1 ? ulg.ueberschrift : undefined, kinder: [] }; k.kinder.push(n); }
      k = n;
    });
    k.ulg = ulg;
  }
  return wurzel.kinder;
}

function knotenInhalt(ctx: Ctx, k: UlgKnoten, lgVb?: XmlElement): XmlElement[] {
  if (k.kinder.length) return k.kinder.map((c, i) => kategorie(ctx, c.seg, c.titel, (x) => knotenInhalt(x, c, i === 0 ? lgVb : undefined)));
  const il = k.ulg ? itemlist(ctx, k.ulg, lgVb) : undefined;
  return il ? [il] : [];
}

function lgInhalt(ctx: Ctx, lg: Leistungsgruppe): XmlElement[] {
  const lgVb = vorbemerkungRemark(ctx, lg.ueberschrift, lg.vorbemerkung);
  if (lg.ulgs.every((u) => u.ohneEbene)) {
    const items = lg.ulgs.map((u, i) => itemlist(ctx, u, i === 0 ? lgVb : undefined)).filter((x): x is XmlElement => !!x);
    return items.length > 1 ? [el('Itemlist', {}, items.flatMap((i) => i.children as XmlElement[]))] : items;
  }
  return ulgBaum(lg).map((k, i) => kategorie(ctx, k.seg, k.titel, (x) => knotenInhalt(x, k, i === 0 ? lgVb : undefined)));
}

function gliederung(lv: Leistungsverzeichnis): XmlElement[] {
  const stufe = (typ: string, werte: string[], num?: boolean) => {
    const len = Math.max(1, ...werte.map((w) => w.length));
    const numerisch = num ?? werte.every((w) => /^\d+$/.test(w));
    return el('BoQBkdn', {}, kompakt([t('Type', typ), t('Length', String(len)), t('Num', numerisch ? 'Yes' : 'No')]));
  };
  const out: XmlElement[] = [];
  const lgs = lv.leistungsgruppen.filter((l) => !l.ohneEbene);
  if (lgs.length) out.push(stufe('BoQLevel', lgs.map((l) => l.nr)));
  const ulgSegs = lv.leistungsgruppen.flatMap((l) => l.ulgs.filter((u) => !u.ohneEbene).map((u) => u.nr.split('.')));
  const tiefe = Math.max(0, ...ulgSegs.map((s) => s.length));
  for (let i = 0; i < tiefe; i++) out.push(stufe('BoQLevel', ulgSegs.map((s) => s[i] ?? '')));
  const gts = lv.leistungsgruppen.flatMap((l) => l.ulgs.flatMap((u) => u.grundtexte.filter((g) => g.positionen.some((p) => p.einheit !== undefined))));
  out.push(stufe('Item', gts.map((g) => g.nr)));
  if (gts.some((g) => g.positionen.some((p) => p.ftnr))) out.push(stufe('Index', ['A'], false));
  return out;
}

export function exportGaebXml(lv: Leistungsverzeichnis, opt: { phase?: GaebPhase } = {}): string {
  const phase = opt.phase ?? '83';
  const ctx: Ctx = { phase, preise: phase === '84' || phase === '86', texte: phase !== '84', id: 0, summe: () => {} };
  const k = lv.kenndaten;
  const jetzt = new Date();
  const cur = k.waehrung || 'EUR';

  const ag = beteiligterLesen(k.auftraggeber);
  const bieter = beteiligterLesen(k.bieter);
  const own = el('OWN', {}, [adresse(ag)]);
  const ctr = el('CTR', {}, [adresse(bieter.name || bieter.nachname ? bieter : { art: 'firma', name: '-' })]);

  let gesamt = 0n;
  ctx.summe = (b) => { gesamt += b; };
  const body: XmlElement[] = [];
  for (const lg of lv.leistungsgruppen) {
    if (lg.ohneEbene) body.push(...lgInhalt(ctx, lg));
    else body.push(kategorie(ctx, lg.nr, lg.ueberschrift, (x) => lgInhalt(x, lg)));
  }

  const name = (k.lvCode || 'LV').slice(0, 20);
  const boqInfo = el('BoQInfo', {}, kompakt([
    t('Name', name),
    phase !== '84' && t('LblBoQ', (k.lvBezeichnung || name).slice(0, 60)),
    phase !== '84' && t('Date', (k.bearbeitungsstand || jetzt.toISOString()).slice(0, 10)),
    phase !== '84' && t('OutlCompl', 'AllTxt'),
    ...gliederung(lv),
    ctx.preise && phase !== '83' && el('Totals', {}, [t('Total', fromScaled(gesamt, 2))!]),
  ]));

  const awardInfo = el('AwardInfo', {}, kompakt([phase !== '86' && t('BoQID', lv.id.slice(0, 30)), t('Cur', cur), t('CurLbl', cur === 'EUR' ? 'Euro' : cur)]));
  const award = el('Award', {}, kompakt([
    t('DP', phase),
    awardInfo,
    phase !== '84' && own,
    (phase === '84' || phase === '86') && ctr,
    el('BoQ', { ID: `B${++ctx.id}` }, [boqInfo, el('BoQBody', {}, body)]),
  ]));

  const vorhaben = (k.vorhaben || k.lvBezeichnung || name).slice(0, 60);
  const prjInfo = el('PrjInfo', {}, kompakt([
    t('NamePrj', vorhaben),
    t('LblPrj', vorhaben),
    phase !== '84' && t('Cur', cur),
    phase !== '84' && t('CurLbl', cur === 'EUR' ? 'Euro' : cur),
  ]));
  const info = el('GAEBInfo', {}, kompakt([
    t('Version', '3.3'), t('VersDate', '2021-05'),
    t('Date', jetzt.toISOString().slice(0, 10)), t('Time', jetzt.toISOString().slice(11, 16)),
    t('ProgSystem', 'Ausschreibung'), t('ProgName', 'Ausschreibung'),
  ]));
  const root = el('GAEB', {}, [info, prjInfo, award]);
  return serializeXml(root, { prefix: '', namespace: `http://www.gaeb.de/GAEB_DA_XML/DA${phase}/3.3`, newline: '\r\n', bom: false });
}

/** Summe aller Grundtexte, die eine Position mit Einheit haben – Hilfe für Tests */
export function gaebPositionsanzahl(lv: Leistungsverzeichnis): number {
  let n = 0;
  for (const lg of lv.leistungsgruppen) for (const u of lg.ulgs) for (const g of u.grundtexte) n += g.positionen.filter((p) => p.einheit !== undefined).length;
  return n;
}
