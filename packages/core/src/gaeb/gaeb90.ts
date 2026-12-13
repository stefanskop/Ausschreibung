/**
 * Lesen von GAEB 90 (D81–D86, P8x): Festformat mit 80 Zeichen je Zeile.
 *
 *   Stelle 1–2   Satzart, Stelle 75–80 Satznummer
 *   00 Vorsatz · 01–04 Projekt/Beteiligte · 08 Währung
 *   11 Beginn LV-Gruppe (OZ) · 12 Bezeichnung der Gruppe · 31 Ende der Gruppe
 *   21 Position: OZ (9), Positionsart, Menge (8,3 ohne Komma), Einheit (4)
 *   22/23 Preise: EP (8,2) + Zehntelcent, GB (10,2)
 *   25 Kurztext (mehrere Zeilen) · 26 Langtext (mehrere Zeilen) · 99 Ende
 *
 * Der Leser ist bewusst tolerant (Felder werden über Muster statt starrer
 * Spalten erkannt), weil Programme das Format unterschiedlich genau einhalten.
 * Die Gliederung ergibt sich aus den Gruppensätzen 11/31: die Positionsnummer
 * ist der Teil der OZ nach der Gruppen-OZ.
 */
import { createLv } from '../lv-ops.js';
import { newId, type Leistungsgruppe, type Leistungsverzeichnis, type Position, type RichElement, type Unterleistungsgruppe } from '../model.js';
import { fromScaled } from '../util/decimal.js';

/** IBM-850 (DOS) Zeichen 0x80–0xFF */
const CP850 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';

/** Dekodiert GAEB-90-Bytes (IBM 850 oder Windows-1252/ISO 8859-1). */
export function decodeGaeb90(bytes: Uint8Array): string {
  // Typische Umlaute in CP850: ä 0x84, ö 0x94, ü 0x81, ß 0xE1, Ä 0x8E, Ö 0x99, Ü 0x9A
  let cp850 = 0, latin = 0;
  for (const b of bytes) {
    if ([0x84, 0x94, 0x81, 0x8e, 0x99, 0x9a].includes(b)) cp850++;
    if ([0xe4, 0xf6, 0xfc, 0xdf, 0xc4, 0xd6, 0xdc].includes(b)) latin++;
  }
  if (cp850 > latin) return Array.from(bytes, (b) => (b < 0x80 ? String.fromCharCode(b) : CP850[b - 0x80]!)).join('');
  return new TextDecoder('windows-1252').decode(bytes);
}

export function istGaeb90(text: string): boolean {
  const zeilen = text.split(/\r?\n/).filter((z) => z.trim()).slice(0, 5);
  return zeilen.length > 0 && zeilen[0]!.startsWith('00') && zeilen.every((z) => /^\d\d/.test(z));
}

interface Gruppe { oz: string; titel: string[]; lg?: Leistungsgruppe; ulg?: Unterleistungsgruppe }

const zahl = (ziffern: string, stellen: number) => {
  const n = BigInt(ziffern || '0');
  return fromScaled(n, stellen);
};

export function importGaeb90(text: string, dateiname?: string): Leistungsverzeichnis {
  const zeilen = text.split(/\r?\n/).map((z) => z.replace(/\s+$/, '')).filter((z) => z.length >= 2);
  if (!zeilen.length || !zeilen[0]!.startsWith('00')) throw new Error('Keine GAEB-90-Datei (Vorsatz 00 fehlt).');
  const daten = (z: string) => z.slice(2, 74);
  const kopf = zeilen[0]!;
  const dp = /(8\d)/.exec(kopf.slice(2, 12))?.[1] ?? /\.[dDpP](\d\d)$/.exec(dateiname ?? '')?.[1] ?? '83';

  const lv = createLv();
  lv.art = ['84', '85', '86'].includes(dp) ? 'angebots-lv' : 'ausschreibungs-lv';
  lv.quelle = { format: 'GAEB90', dateiname, gaebPhase: dp, gaebVersion: '90' };

  const stapel: Gruppe[] = [];
  let pos: Position | undefined;
  let textArt: 'kurz' | 'lang' | undefined;
  let kurz: string[] = [];
  let lang: string[] = [];
  let hinweise = 0;

  const ulgFuer = (): Unterleistungsgruppe => {
    const ebenen = stapel.filter((g) => g.oz);
    const lgOz = ebenen[0]?.oz ?? '00';
    let lg = lv.leistungsgruppen.find((l) => l.nr === lgOz);
    if (!lg) {
      lg = { id: newId('lg'), nr: lgOz, ueberschrift: ebenen[0]?.titel.join(' ').trim() ?? '', ulgs: [] };
      if (!ebenen.length) lg.ohneEbene = true;
      lv.leistungsgruppen.push(lg);
    }
    const rest = ebenen.slice(1);
    const nr = rest.length ? rest.map((g, i) => g.oz.slice(ebenen[i]!.oz.length)).join('.') : '00';
    let ulg = lg.ulgs.find((u) => u.nr === nr);
    if (!ulg) {
      ulg = { id: newId('ulg'), nr, ueberschrift: rest.length ? rest.map((g) => g.titel.join(' ').trim()).join(' / ') : lg.ueberschrift ?? '', grundtexte: [] };
      if (!rest.length) ulg.ohneEbene = true;
      lg.ulgs.push(ulg);
    }
    return ulg;
  };

  const absatzText = (z: string[]) => {
    // Zeilen mit Silbentrennung („sta-“) zusammenfügen, Leerzeilen trennen Absätze
    const absaetze: string[] = [];
    let cur = '';
    for (const roh of z) {
      const t = roh.trim();
      if (!t) { if (cur) absaetze.push(cur); cur = ''; continue; }
      if (cur.endsWith('-') && /^[a-zäöüß]/.test(t)) cur = cur.slice(0, -1) + t;
      else cur = cur ? `${cur} ${t}` : t;
    }
    if (cur) absaetze.push(cur);
    return absaetze;
  };

  const positionAbschliessen = () => {
    if (!pos) return;
    const k = absatzText(kurz).join(' ');
    pos.stichwort = k || pos.stichwort;
    pos.langtext = absatzText(lang).map((t): RichElement => ({ tag: 'p', children: [t] }));
    if (!pos.stichwort) pos.stichwort = (absatzText(lang)[0] ?? '').slice(0, 70);
    pos = undefined; kurz = []; lang = []; textArt = undefined;
  };

  for (const z of zeilen) {
    const art = z.slice(0, 2);
    const d = daten(z);
    switch (art) {
      case '01': case '02': {
        const t = d.trim();
        if (art === '01' && t && !lv.kenndaten.lvBezeichnung) lv.kenndaten.lvBezeichnung = t;
        if (art === '02' && t && !lv.kenndaten.vorhaben) lv.kenndaten.vorhaben = t;
        break;
      }
      case '08': {
        const w = /\b(EUR|CHF|USD|DM)\b/.exec(d)?.[1];
        if (w) lv.kenndaten.waehrung = w === 'DM' ? 'DEM' : w;
        break;
      }
      case '10': case '11': {
        positionAbschliessen();
        const oz = d.slice(0, 9).trim();
        // Gruppen schließen, deren OZ kein Präfix der neuen ist
        while (stapel.length && !oz.startsWith(stapel[stapel.length - 1]!.oz)) stapel.pop();
        stapel.push({ oz, titel: [] });
        break;
      }
      case '12': if (stapel.length) stapel[stapel.length - 1]!.titel.push(d.trim()); break;
      case '31': positionAbschliessen(); stapel.pop(); break;
      case '20': case '21': {
        positionAbschliessen();
        const m = /^(.{1,9}?)\s*([NGAEMBZ]{1,3})?\s+(\d{11})\s*(\S.{0,3})?/.exec(d) ?? /^(\S+)\s*()\s*(\d{1,11})\s*(\S{1,4})?/.exec(d);
        const oz = (m?.[1] ?? d.slice(0, 9)).trim();
        const flags = m?.[2] ?? '';
        const ulg = ulgFuer();
        const gruppenOz = stapel.filter((g) => g.oz).at(-1)?.oz ?? '';
        const nr = oz.startsWith(gruppenOz) ? oz.slice(gruppenOz.length) || oz : oz;
        pos = {
          id: newId('pos'), typ: 'ungeteilteposition', herkunftskennzeichen: 'Z', stichwort: '',
          einheit: (m?.[4] ?? '').trim() || 'Stk',
          menge: m?.[3] ? zahl(m[3], 3) : '0',
          positionsart: flags.includes('E') ? 'eventualposition' : flags.includes('A') ? 'wahlposition' : 'normalposition',
        };
        if (pos.positionsart === 'wahlposition') { pos.zz = '01'; pos.variantennummer = '1'; }
        ulg.grundtexte.push({ id: newId('gt'), nr, positionen: [pos] });
        break;
      }
      case '22': case '23': {
        if (!pos) break;
        const m = /(\d{10})(\d)?\s*(\d{12})?/.exec(d.slice(9));
        if (m) {
          pos.einheitspreis = zahl(m[1]!, 2);
          if (m[3]) pos.pospreis = zahl(m[3], 2);
        }
        break;
      }
      case '25': if (pos) { textArt = 'kurz'; kurz.push(d); } break;
      case '26': if (pos) { textArt = 'lang'; lang.push(d); } else if (stapel.length) {
        // Langtext ohne Position: Hinweistext der Gruppe
        const ulg = ulgFuer();
        if (!ulg.grundtexte.length) ulg.vorbemerkung = [...(ulg.vorbemerkung ?? []), { tag: 'p', children: [d.trim()] }];
        else { hinweise++; ulg.grundtexte.push({ id: newId('gt'), nr: `H${hinweise}`, positionen: [{ id: newId('pos'), typ: 'ungeteilteposition', stichwort: d.trim().slice(0, 70), langtext: [{ tag: 'p', children: [d.trim()] }] }] }); }
      } break;
      case '99': positionAbschliessen(); break;
      default: if (textArt === 'lang' && /^2[7-9]/.test(art)) lang.push(d);
    }
  }
  positionAbschliessen();
  return lv;
}
