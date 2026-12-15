/**
 * Tabellenansicht „LV bearbeiten“: das ganze LV als fortlaufende Zeilen (Gruppen, Grundtexte, Positionen)
 * mit Zeilennummer, Gliederungsart (GR) und den Kennzeichen-Spalten.
 */
import { positionsbetrag, zaehltZurSumme } from './calc.js';
import type { Leistungsverzeichnis, Position } from './model.js';
import { positionsnummer } from './model.js';
import { toPlainText } from './richtext.js';

export type TabellenGr = 'LG' | 'UG' | 'GP' | '' | '--';

export interface LvTabellenZeile {
  /** laufende Zeilennummer ab 1 */
  zeile: number;
  /** Gruppe (LG/UG), Grundtext (GP) oder Position */
  art: 'lg' | 'ulg' | 'gp' | 'pos';
  id: string;
  posNr: string;
  kurztext: string;
  gr: TabellenGr;
  /** Positionsart: W = Wahl, E = Eventual */
  p: '' | 'W' | 'E';
  zz: string;
  v: string;
  w: boolean;
  h: string;
  menge?: string;
  einheit?: string;
  lohn?: string;
  sonstiges?: string;
  ep?: string;
  betrag?: string;
  /** zählt nicht zur Summe (Wahl-/Eventualposition) */
  ausser?: boolean;
  ue: boolean;
  lt: string;
  m: string;
  /** Nachtrag/Zusatzangebot */
  za: string;
  /** Position mit Mengenberechnung */
  mengenberechnung: boolean;
  /** Langtext vorhanden */
  langtext: boolean;
  pos?: Position;
}

const erste = (t: string, n = 70) => { const z = t.split(/\r?\n/).map((x) => x.trim()).find(Boolean) ?? ''; return z.length > n ? `${z.slice(0, n - 1)}…` : z; };
export const kurztextVon = (p: Position) => p.stichwort ?? [p.stichwortKurz, p.stichwortLuecke].filter(Boolean).join(' ');

export function lvTabelle(lv: Leistungsverzeichnis): LvTabellenZeile[] {
  const out: LvTabellenZeile[] = [];
  const leer = { p: '' as const, zz: '', v: '', w: false, ue: false, lt: '', m: '', za: '', mengenberechnung: false, langtext: false };
  const push = (z: Omit<LvTabellenZeile, 'zeile'>) => out.push({ ...z, zeile: out.length + 1 });
  for (const lg of lv.leistungsgruppen) {
    if (!lg.ohneEbene) push({ ...leer, art: 'lg', id: lg.id, posNr: lg.nr, kurztext: lg.ueberschrift ?? '', gr: 'LG', h: lg.herkunftskennzeichen ?? '', langtext: !!lg.vorbemerkung });
    for (const ulg of lg.ulgs) {
      if (!ulg.ohneEbene) push({ ...leer, art: 'ulg', id: ulg.id, posNr: `${lg.nr}${ulg.nr}`, kurztext: ulg.ueberschrift ?? '', gr: 'UG', h: ulg.herkunftskennzeichen ?? '', langtext: !!ulg.vorbemerkung });
      for (const gt of ulg.grundtexte) {
        const geteilt = gt.positionen.some((p) => p.typ === 'folgeposition');
        if (geteilt) push({ ...leer, art: 'gp', id: gt.id, posNr: `${lg.nr}${ulg.nr}${gt.nr}`, kurztext: erste(toPlainText(gt.grundtext?.langtext)), gr: 'GP', h: gt.grundtext?.herkunftskennzeichen ?? '', langtext: !!gt.grundtext?.langtext });
        for (const p of gt.positionen) {
          const art = p.positionsart ?? '';
          push({
            art: 'pos', id: p.id, pos: p, posNr: `${positionsnummer(lg, ulg, gt, p)}${p.mfv ?? ''}`, kurztext: kurztextVon(p),
            gr: p.einheit === undefined ? '--' : '',
            p: art === 'wahlposition' ? 'W' : art === 'eventualposition' ? 'E' : '',
            zz: p.zz ?? '', v: p.variantennummer ?? '', w: art === 'wesentlicheposition', h: p.herkunftskennzeichen ?? '',
            menge: p.menge, einheit: p.einheit, lohn: p.preisanteilLohn, sonstiges: p.preisanteilSonstiges, ep: p.einheitspreis,
            betrag: p.einheit === undefined ? undefined : positionsbetrag(p), ausser: !zaehltZurSumme(p),
            ue: !!p.uebertrag, lt: p.leistungsteil ?? '', m: p.markierung ?? '', za: p.nachtrag ?? '',
            mengenberechnung: !!p.mengenermittlung?.length, langtext: !!p.langtext,
          });
        }
      }
    }
  }
  return out;
}

/** Spalten, deren Werte sich gesammelt eintragen oder löschen lassen („Spaltenwerte eintragen“ / F5) */
export type SammelSpalte = 'zz' | 'lt' | 'm' | 'ue' | 'v' | 'prognose' | 'ep';
export const SAMMEL_SPALTEN: Record<SammelSpalte, string> = {
  zz: 'ZZ (Zuordnungskennzeichen)', lt: 'LT (Leistungsteil)', m: 'M (Markierung)', ue: 'Ü (Übertrag)',
  v: 'V (Variante)', prognose: 'Prognosemenge', ep: 'Einheitspreis',
};

export interface SammelBereich {
  /** nur Positionen dieser LG bzw. ULG (IDs) */
  lgId?: string;
  ulgId?: string;
  /** nur Positionen mit dieser Markierung */
  markierung?: string;
  /** nur diese Positionen */
  ids?: string[];
}

/**
 * Trägt einen Wert in eine Spalte aller Positionen des Bereichs ein; leerer Wert löscht.
 * Texte ohne Menge werden übersprungen. Rückgabe: Anzahl geänderter Positionen.
 */
export function spaltenwerteSetzen(lv: Leistungsverzeichnis, spalte: SammelSpalte, wert: string | undefined, bereich: SammelBereich = {}): number {
  const w = wert?.trim() || undefined;
  let n = 0;
  for (const lg of lv.leistungsgruppen) {
    if (bereich.lgId && lg.id !== bereich.lgId) continue;
    for (const ulg of lg.ulgs) {
      if (bereich.ulgId && ulg.id !== bereich.ulgId) continue;
      for (const gt of ulg.grundtexte) for (const p of gt.positionen) {
        if (p.einheit === undefined) continue;
        if (bereich.markierung && p.markierung !== bereich.markierung) continue;
        if (bereich.ids && !bereich.ids.includes(p.id)) continue;
        const vorher = JSON.stringify(p);
        switch (spalte) {
          case 'zz': p.zz = w?.toUpperCase().slice(0, 2); break;
          case 'lt': p.leistungsteil = w; break;
          case 'm': { const m = w?.toUpperCase().slice(0, 1); p.markierung = m && /^[A-Z0-9]$/.test(m) ? m : undefined; break; }
          case 'ue': p.uebertrag = w ? true : undefined; break;
          case 'v': p.variantennummer = w?.slice(0, 1); break;
          case 'prognose': p.prognoseMenge = w; break;
          case 'ep': p.einheitspreis = w; break;
        }
        for (const k of ['zz', 'leistungsteil', 'markierung', 'uebertrag', 'variantennummer', 'prognoseMenge', 'einheitspreis'] as const) if (p[k] === undefined) delete p[k];
        if (JSON.stringify(p) !== vorher) n++;
      }
    }
  }
  return n;
}
