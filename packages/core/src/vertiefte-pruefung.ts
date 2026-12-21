/**
 * Vertiefte Angebotsprüfung: auffällige Preise auswählen, den Bieter schriftlich um Aufklärung ersuchen,
 * seine Antworten festhalten und beurteilen. Das Ergebnis geht in den Vergabevermerk ein.
 *
 * Vorgeschlagen werden Einheitspreise außerhalb der Auffälligkeitsgrenze sowie ein ungewöhnlich niedriger
 * Gesamtpreis. Ob eine Position wesentlich ist und eine Aufklärung nötig ist, entscheidet der Prüfer.
 * Im Aufklärungsschreiben stehen keine Vergleichswerte, weil diese aus Angeboten anderer Bieter stammen.
 */
import { allePositionen } from './lv-ops.js';
import type { Leistungsverzeichnis } from './model.js';
import { betrag, divRound, formatDecimal, fromScaled, toScaled } from './util/decimal.js';
import { positionsSchluessel, preisspiegel } from './vergabe.js';
import { abweichungsanalyse } from './wertung.js';

export type AufklaerungsBeurteilung = 'nachvollziehbar' | 'nicht-nachvollziehbar';
export const BEURTEILUNGEN: Record<AufklaerungsBeurteilung, string> = { nachvollziehbar: 'nachvollziehbar', 'nicht-nachvollziehbar': 'nicht nachvollziehbar' };

export interface AufklaerungsPunkt {
  /** Positionsschlüssel; GESAMTPREIS für den Gesamtpreis */
  schluessel: string;
  /** Grund der Auswahl (intern, nicht im Schreiben) */
  grund: string;
  /** Frage an den Bieter */
  frage: string;
  antwort?: string;
  beurteilung?: AufklaerungsBeurteilung;
  /** Begründung der Beurteilung */
  anmerkung?: string;
}

export interface VertieftePruefung {
  punkte: AufklaerungsPunkt[];
  /** Datum des Schreibens, Frist und Eingang der Antwort */
  aufklaerungAm?: string;
  antwortBis?: string;
  antwortAm?: string;
  /** Einleitungstext des Schreibens (leer = Standardtext) */
  text?: string;
  ergebnis?: 'in-ordnung' | 'ausscheiden';
  begruendung?: string;
  geprueftVon?: string;
}

export const GESAMTPREIS = 'GESAMT';
/** Gesamtpreis gilt als auffällig, wenn er so viel % unter dem Mittel der übrigen Angebote liegt */
export const GESAMTPREIS_GRENZE = '15';

export interface AufklaerungsVorschlag {
  schluessel: string;
  stichwort: string;
  status: 'hoch' | 'niedrig' | 'null' | 'gesamt';
  ep?: string;
  vergleich?: string;
  abweichungProzent?: string;
  auswirkung?: string;
  /** Kostenmäßig bedeutend (80 % der Summe) oder als wesentliche Position gekennzeichnet */
  wesentlich: boolean;
  grund: string;
  frage: string;
}

const FRAGEN = {
  hoch: 'Bitte legen Sie die Kalkulation dieses Einheitspreises offen (Aufwandswerte, Lohn, Material, Geräte, Fremdleistungen, Zuschläge) und erläutern Sie seine Höhe.',
  niedrig: 'Bitte weisen Sie nach, dass alle direkt zuordenbaren Kosten (Lohn, Material, Geräte, Fremdleistungen, Kapital) enthalten sind, und legen Sie Aufwandswerte und Kalkulation dar.',
  null: 'Bitte erläutern Sie, warum diese Leistung ohne Preis angeboten ist und in welcher Position die Kosten enthalten sind.',
  gesamt: 'Bitte erläutern Sie das Zustandekommen des Gesamtpreises und legen Sie die Kalkulation der kostenbestimmenden Positionen vor (z.B. K3- und K7-Blätter).',
} as const;

/** Auffällige Preise eines Bieters, wesentliche zuerst. Bei nur einem Angebot wird mit den LV-Preisen verglichen. */
export function aufklaerungsVorschlaege(lv: Leistungsverzeichnis, bieterId: string): AufklaerungsVorschlag[] {
  const v = lv.vergabe;
  if (!v) return [];
  const ps = preisspiegel(lv);
  const gueltig = ps.bieter.filter((b) => !b.ausgeschieden || b.bieterId === bieterId);
  const vergleich = gueltig.length < 2 ? 'lv' : 'median';
  const an = abweichungsanalyse(lv, bieterId, { vergleich, mengenbasis: v.mengenbasis });
  if (!an) return [];
  // Bedeutend nach dem höheren Betrag aus Angebot und Vergleich, damit unterpreiste Positionen nicht durchfallen
  const gewicht = an.zeilen.map((z) => {
    const a = toScaled(betrag(z.menge, z.ep ?? '0'), 2), b = toScaled(betrag(z.menge, z.vergleich ?? '0'), 2);
    return { key: z.schluessel, g: a > b ? a : b };
  }).sort((a, b) => (a.g > b.g ? -1 : a.g < b.g ? 1 : 0));
  const summe = gewicht.reduce((s, x) => s + x.g, 0n);
  const wesentlich = new Set([...allePositionen(lv)].filter((k) => k.pos.positionsart === 'wesentlicheposition').map((k) => positionsSchluessel(k.nr, k.pos.mfv)));
  let kum = 0n;
  for (const x of gewicht) { if (kum * 100n >= summe * 80n) break; wesentlich.add(x.key); kum += x.g; }
  const name = vergleich === 'lv' ? 'der Kostenschätzung' : 'dem Median der Angebote';
  const out: AufklaerungsVorschlag[] = an.zeilen.flatMap((z): AufklaerungsVorschlag[] => {
    if (z.status !== 'hoch' && z.status !== 'niedrig' && z.status !== 'null') return [];
    const abw = formatDecimal(z.abweichungProzent?.replace('-', ''), 0);
    return [{
      schluessel: z.schluessel, stichwort: z.stichwort, status: z.status, ep: z.ep, vergleich: z.vergleich, abweichungProzent: z.abweichungProzent, auswirkung: z.auswirkung,
      wesentlich: wesentlich.has(z.schluessel),
      grund: z.status === 'null' ? 'Einheitspreis 0' : `Einheitspreis ${abw} % ${z.status === 'hoch' ? 'über' : 'unter'} ${name}`,
      frage: FRAGEN[z.status],
    }];
  }).sort((a, b) => Number(b.wesentlich) - Number(a.wesentlich));
  const eigener = ps.bieter.find((b) => b.bieterId === bieterId)!;
  const andere = ps.bieter.filter((b) => b.bieterId !== bieterId && b.rang);
  if (andere.length && eigener.vollstaendig && !eigener.teilangebot) {
    const mittel = andere.reduce((s, b) => s + toScaled(b.netto, 2), 0n) / BigInt(andere.length);
    const abw = mittel ? divRound((toScaled(eigener.netto, 2) - mittel) * 10000n, mittel) : 0n;
    if (abw < -toScaled(GESAMTPREIS_GRENZE, 2)) {
      const p = fromScaled(-abw, 2);
      out.unshift({ schluessel: GESAMTPREIS, stichwort: 'Gesamtpreis', status: 'gesamt', ep: eigener.netto, vergleich: fromScaled(mittel, 2), abweichungProzent: `-${p}`, wesentlich: true, grund: `Gesamtpreis ${formatDecimal(p, 0)} % unter dem Mittel der übrigen Angebote`, frage: FRAGEN.gesamt });
    }
  }
  return out;
}

export const aufklaerungsPunkt = (v: AufklaerungsVorschlag): AufklaerungsPunkt => ({ schluessel: v.schluessel, grund: v.grund, frage: v.frage });

export function aufklaerungsText(p: Pick<VertieftePruefung, 'text' | 'antwortBis'>): string {
  if (p.text?.trim()) return p.text.trim();
  const frist = p.antwortBis ? ` bis spätestens ${p.antwortBis.split('-').reverse().join('.')}` : '';
  return `Sehr geehrte Damen und Herren,\n\nwir unterziehen Ihr Angebot einer vertieften Prüfung und ersuchen Sie um verbindliche schriftliche Aufklärung zu den nachstehenden Punkten${frist}. Bitte legen Sie Ihrer Antwort die zugehörige Detailkalkulation bei. Ihr Angebot darf durch die Aufklärung nicht geändert werden.\n\nLangt keine oder keine nachvollziehbare Aufklärung ein, müssen wir das Angebot auf Grundlage der vorliegenden Unterlagen beurteilen.`;
}

export interface VertieftePruefungStand {
  punkte: (AufklaerungsPunkt & { stichwort: string; menge?: string; einheit?: string; ep?: string })[];
  offen: number;
  nichtNachvollziehbar: number;
  status: 'ausgewählt' | 'aufgefordert' | 'Frist abgelaufen' | 'beantwortet' | 'abgeschlossen';
}

/** Punkte mit Positionsdaten und Angebotspreis sowie der Stand der Prüfung */
export function vertieftePruefungStand(lv: Leistungsverzeichnis, bieterId: string, heute = new Date().toISOString().slice(0, 10)): VertieftePruefungStand | undefined {
  const p = lv.vergabe?.vertiefte?.[bieterId];
  if (!p) return undefined;
  const a = lv.vergabe!.angebote.find((x) => x.bieterId === bieterId);
  const pos = new Map([...allePositionen(lv)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos]));
  const netto = p.punkte.some((x) => x.schluessel === GESAMTPREIS) ? preisspiegel(lv).bieter.find((b) => b.bieterId === bieterId)?.netto : undefined;
  return {
    punkte: p.punkte.map((x) => {
      if (x.schluessel === GESAMTPREIS) return { ...x, stichwort: 'Gesamtpreis netto', ...(netto ? { ep: netto } : {}) };
      const q = pos.get(x.schluessel);
      return { ...x, stichwort: q?.stichwort ?? [q?.stichwortKurz, q?.stichwortLuecke].filter(Boolean).join(' '), menge: q?.menge, einheit: q?.einheit, ep: a?.preise[x.schluessel]?.ep };
    }),
    offen: p.punkte.filter((x) => !x.beurteilung).length,
    nichtNachvollziehbar: p.punkte.filter((x) => x.beurteilung === 'nicht-nachvollziehbar').length,
    status: p.ergebnis ? 'abgeschlossen' : p.antwortAm ? 'beantwortet' : !p.aufklaerungAm ? 'ausgewählt' : p.antwortBis && p.antwortBis < heute ? 'Frist abgelaufen' : 'aufgefordert',
  };
}
