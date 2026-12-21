/**
 * Import von ONLV-Dateien (ÖNORM A 2063, Ausschreibungs-LV).
 *
 * Getestet mit Dateien der Schema-Version 2015-07-15. Das Namespace wird
 * nicht hart geprüft, damit auch neuere Versionen (A 2063-1:2021) gelesen
 * werden können; unbekannte Elemente bleiben in `extra` erhalten.
 */
import {
  child,
  childElements,
  childText,
  parseXml,
  textOf,
  type XmlChild,
  type XmlElement,
} from '../xml/tree.js';
import {
  newId,
  type GruppenEigenschaften,
  type Grundtextnummer,
  type Kenndaten,
  type Leistungsgruppe,
  type Leistungsverzeichnis,
  type Position,
  type RichNode,
  type RichText,
  type Unterleistungsgruppe,
} from '../model.js';

export class OnlvImportError extends Error {}

/** Alle LV-Arten der ÖNORM A 2063 (Wurzel unter <onlv>) */
const ONLV_ARTEN_ALLE = ['entwurfs-lv', 'kostenschaetzungs-lv', 'ausschreibungs-lv', 'angebots-lv', 'alternativangebots-lv', 'abaenderungsangebot-lv',
  'vertrags-lv', 'abrechnungs-lv', 'zusatzangebots-lv', 'vertragsanpassungs-lv'];

export function importOnlv(text: string, dateiname?: string): Leistungsverzeichnis {
  const { root, namespace, rootDeclarations } = parseXml(text);
  if (root.name !== 'onlv') {
    throw new OnlvImportError(`Keine ONLV-Datei: Wurzelelement ist <${root.name}>, erwartet <onlv>`);
  }

  const meta = child(root, 'metadaten');
  const lvEl = childElements(root).find((e) => ONLV_ARTEN_ALLE.includes(e.name));
  if (!lvEl) throw new OnlvImportError('ONLV-Datei enthält kein Leistungsverzeichnis (Ausschreibungs-, Angebots-, Vertrags-, Abrechnungs- oder Zusatzangebots-LV)');

  const kopfbereiche = childElements(root).filter((e) => e !== meta && e !== lvEl);

  const kenndatenEl = child(lvEl, 'kenndaten');
  const gliederung = child(lvEl, 'gliederung-lg');
  const lvKinder = childElements(lvEl);
  const gIndex = gliederung ? lvKinder.indexOf(gliederung) : lvKinder.length;
  const lvExtra = lvKinder.filter((e, i) => e !== kenndatenEl && e !== gliederung && i < gIndex);
  const lvNach = lvKinder.filter((e, i) => e !== kenndatenEl && i > gIndex);
  if (lvExtra.length) {
    // z.B. andere Gliederungsarten – vorerst als Kopfbereich mitführen
    kopfbereiche.push({ name: `__lv__`, attrs: {}, children: lvExtra });
  }
  // Nach der Gliederung: z.B. lv-summe und summenormalausfuehrung im Angebots-LV
  if (lvNach.length) kopfbereiche.push({ name: `__lvnach__`, attrs: {}, children: lvNach });

  const lv: Leistungsverzeichnis = {
    id: newId('lv'),
    // Alle LV-Arten mit Bieter bzw. Auftragnehmer werden als Angebots-LV (mit Preisen) geführt
    art: ['entwurfs-lv', 'kostenschaetzungs-lv', 'ausschreibungs-lv'].includes(lvEl.name) ? 'ausschreibungs-lv' : 'angebots-lv',
    quelle: {
      format: 'ONLV',
      onlvArt: lvEl.name,
      ...(Object.values(lvEl.attrs)[0] ? { onlvArtNr: Object.values(lvEl.attrs)[0] } : {}),
      dateiname: dateiname ?? (meta && childText(meta, 'dateiname')),
      namespace,
      rootDeclarations,
      programmsystem: meta && childText(meta, 'programmsystem'),
      programmversion: meta && childText(meta, 'programmversion'),
      erstelltAm: meta && childText(meta, 'erstelltam'),
    },
    kenndaten: kenndatenEl ? readKenndaten(kenndatenEl) : {},
    leistungsbuecher: [],
    leistungsgruppen: [],
    kopfbereiche,
  };

  if (gliederung) {
    const extra: XmlElement[] = [];
    for (const c of childElements(gliederung)) {
      switch (c.name) {
        case 'preiserstellungsverfahren':
          lv.preiserstellungsverfahren = textOf(c);
          break;
        case 'lb':
        case 'erglb':
          lv.leistungsbuecher.push(c);
          break;
        case 'lg-liste':
          lv.leistungsgruppen = childElements(c, 'lg').map(readLg);
          break;
        default:
          extra.push(c);
      }
    }
    if (extra.length) lv.gliederungExtra = extra;
  }
  return lv;
}

export function readKenndaten(e: XmlElement): Kenndaten {
  const k: Kenndaten = {};
  const extra: XmlElement[] = [];
  for (const c of childElements(e)) {
    switch (c.name) {
      case 'lvcode': k.lvCode = textOf(c); break;
      case 'vorhaben': k.vorhaben = textOf(c); break;
      case 'lvbezeichnung': k.lvBezeichnung = textOf(c); break;
      case 'auftraggeber': k.auftraggeber = c; break;
      case 'vergebendestelle': k.vergebendeStelle = c; break;
      case 'lversteller': k.lvErsteller = c; break;
      case 'bieter_auftragnehmer': k.bieter = c; break;
      case 'bearbeitungsstand': k.bearbeitungsstand = textOf(c); break;
      case 'preisanteilmodell': k.preisanteilmodell = c; break;
      case 'wkz': k.waehrung = textOf(c); break;
      case 'preisbasis': k.preisbasis = textOf(c); break;
      default: extra.push(c);
    }
  }
  if (extra.length) k.extra = extra;
  k.order = childElements(e).map((c) => c.name);
  return k;
}

function readEigenschaften(e: XmlElement | undefined): GruppenEigenschaften {
  const g: GruppenEigenschaften = {};
  if (!e) return g;
  const extra: XmlElement[] = [];
  for (const c of childElements(e)) {
    switch (c.name) {
      case 'ueberschrift': g.ueberschrift = textOf(c); break;
      case 'vorbemerkung': g.vorbemerkung = toRich(c.children); break;
      case 'vorbemerkungskennzeichen': g.vorbemerkungskennzeichen = textOf(c); break;
      case 'herkunftskennzeichen': g.herkunftskennzeichen = textOf(c); break;
      default: extra.push(c);
    }
  }
  if (extra.length) g.extra = extra;
  g.order = childElements(e).map((c) => c.name);
  return g;
}

export function readLg(e: XmlElement): Leistungsgruppe {
  const eig = child(e, 'lg-eigenschaften');
  const liste = child(e, 'ulg-liste');
  const extraOuter = childElements(e).filter((c) => c !== eig && c !== liste);
  return {
    id: newId('lg'),
    nr: e.attrs.nr ?? '',
    ...readEigenschaften(eig),
    ulgs: liste ? childElements(liste, 'ulg').map(readUlg) : [],
    ...(extraOuter.length ? { extraOuter } : {}),
  };
}

function readUlg(e: XmlElement): Unterleistungsgruppe {
  const eig = child(e, 'ulg-eigenschaften');
  const pos = child(e, 'positionen');
  const extraOuter = childElements(e).filter((c) => c !== eig && c !== pos);
  return {
    id: newId('ulg'),
    nr: e.attrs.nr ?? '',
    ...readEigenschaften(eig),
    grundtexte: pos ? childElements(pos, 'grundtextnr').map(readGrundtext) : [],
    ...(extraOuter.length ? { extraOuter } : {}),
  };
}

function readGrundtext(e: XmlElement): Grundtextnummer {
  const gt: Grundtextnummer = { id: newId('gt'), nr: e.attrs.nr ?? '', positionen: [] };
  const extra: XmlElement[] = [];
  for (const c of childElements(e)) {
    if (c.name === 'grundtext') {
      const g: NonNullable<Grundtextnummer['grundtext']> = {};
      const gExtra: XmlElement[] = [];
      for (const gc of childElements(c)) {
        if (gc.name === 'langtext') g.langtext = toRich(gc.children);
        else if (gc.name === 'herkunftskennzeichen') g.herkunftskennzeichen = textOf(gc);
        else gExtra.push(gc);
      }
      if (gExtra.length) g.extra = gExtra;
      g.order = childElements(c).map((x) => x.name);
      gt.grundtext = g;
    } else if (c.name === 'folgeposition' || c.name === 'ungeteilteposition') {
      gt.positionen.push(readPosition(c));
    } else {
      extra.push(c);
    }
  }
  if (extra.length) gt.extra = extra;
  return gt;
}

function readPosition(e: XmlElement): Position {
  const p: Position = { id: newId('pos'), typ: e.name as Position['typ'] };
  if (e.attrs.ftnr !== undefined) p.ftnr = e.attrs.ftnr;
  if (e.attrs.mfv !== undefined) p.mfv = e.attrs.mfv;
  const eig = child(e, 'pos-eigenschaften');
  const outer = childElements(e).filter((c) => c !== eig);
  if (outer.length) p.extraOuter = outer;
  if (!eig) return p;
  const extra: XmlElement[] = [];
  for (const c of childElements(eig)) {
    switch (c.name) {
      case 'stichwort': p.stichwort = textOf(c); break;
      case 'stichwort-kurz': p.stichwortKurz = textOf(c); break;
      case 'stichwort-luecke': p.stichwortLuecke = textOf(c); break;
      case 'langtext': p.langtext = toRich(c.children); break;
      case 'herkunftskennzeichen': p.herkunftskennzeichen = textOf(c); break;
      case 'vorbemerkungskennzeichen': p.vorbemerkungskennzeichen = textOf(c); break;
      case 'einheit': p.einheit = textOf(c); break;
      case 'pzzv': {
        const art = childElements(c)[0];
        p.positionsart = art?.name ?? 'normalposition';
        if (art) {
          p.zz = childText(art, 'zz');
          p.variantennummer = childText(art, 'variantennummer');
          // Unbekannte Positionszusätze unverändert mitführen
          const bekannt = childElements(art).every((x) => x.name === 'zz' || x.name === 'variantennummer');
          if (!bekannt || Object.keys(art.attrs).length) { extra.push(c); p.zz = p.variantennummer = undefined; }
        }
        break;
      }
      case 'leistungsteil': p.leistungsteil = textOf(c); break;
      case 'lvmenge': p.menge = textOf(c); break;
      case 'nichtangeboten': p.nichtAngeboten = textOf(c) || true; break;
      case 'preis':
        p.einheitspreis = childText(c, 'gesamt');
        p.preisanteilLohn = childText(c, 'preisanteil1');
        p.preisanteilSonstiges = childText(c, 'preisanteil2');
        break;
      case 'pospreis': p.pospreis = textOf(c); break;
      default: extra.push(c);
    }
  }
  if (extra.length) p.extra = extra;
  p.order = childElements(eig).map((c) => c.name);
  return p;
}

export function toRich(children: XmlChild[]): RichText {
  const out: RichNode[] = [];
  for (const c of children) {
    if (typeof c === 'string') {
      out.push(c);
    } else {
      const node: RichNode = { tag: c.name, children: toRich(c.children) };
      if (Object.keys(c.attrs).length) node.attrs = { ...c.attrs };
      out.push(node);
    }
  }
  // Einrückungs-Whitespace auf Blockebene (zwischen <p>-Elementen) verwerfen
  return out.filter((n) => typeof n !== 'string' || n.trim() !== '' || !out.some((o) => typeof o !== 'string' && isBlock(o.tag)));
}

const BLOCK_TAGS = new Set(['p', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'table']);
export function isBlock(tag: string): boolean {
  return BLOCK_TAGS.has(tag);
}
