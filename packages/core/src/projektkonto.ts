/**
 * Projektpartner (Adressen je Projekt) und Projektkonto: Aufträge, geprüfte
 * Rechnungen und Zahlungen je Auftragnehmer mit offenem Betrag.
 */
import { abrechnungsstand } from './abrechnung.js';
import { beteiligterLesen } from './beteiligte.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import { fromScaled, toScaled } from './util/decimal.js';

// --- Projektpartner ------------------------------------------------------------

export const PARTNER_ROLLEN = [
  'Bauherr', 'Projektleitung', 'Architektur', 'Örtliche Bauaufsicht', 'Statik', 'Haustechnikplanung', 'Elektroplanung',
  'Bauphysik', 'Baustellenkoordination (BauKG)', 'Behörde', 'Auftragnehmer', 'Lieferant', 'Sonstige',
] as const;

export interface Partner {
  id: string;
  rolle: string;
  firma?: string;
  ansprechpartner?: string;
  strasse?: string;
  plz?: string;
  ort?: string;
  telefon?: string;
  email?: string;
  /** Verknüpfte LVs (z.B. Auftrag des Auftragnehmers) */
  lvIds?: string[];
  anmerkung?: string;
}

export interface Projektpartner {
  partner: Partner[];
}

export const neuerPartner = (d: Partial<Partner> = {}): Partner => ({ id: newId('pp'), rolle: 'Sonstige', ...d });

/** Platzhalter aus Pflichtfeldern der ONLV („-“) nicht übernehmen */
const leer = (v?: string) => (v && v.trim() !== '-' ? v : undefined);

export const partnerName = (p: Partner) => p.firma?.trim() || p.ansprechpartner?.trim() || '(ohne Namen)';

/** Auftragnehmer aus den Auftrags-LVs, die noch nicht als Partner erfasst sind */
export function auftragnehmerAusLvs(pp: Projektpartner, lvs: Leistungsverzeichnis[]): Partner[] {
  const out: Partner[] = [];
  for (const lv of lvs) {
    if (lv.art !== 'angebots-lv' || !lv.kenndaten.bieter) continue;
    if (pp.partner.some((p) => p.lvIds?.includes(lv.id))) continue;
    const b = beteiligterLesen(lv.kenndaten.bieter);
    const firma = b.art === 'firma' ? b.name : [b.vorname, b.nachname].filter(Boolean).join(' ');
    const vorhanden = out.find((p) => p.firma && p.firma === firma);
    if (vorhanden) { vorhanden.lvIds!.push(lv.id); continue; }
    out.push(neuerPartner({
      rolle: 'Auftragnehmer', firma, ansprechpartner: b.art === 'firma' ? [b.vorname, b.nachname].filter(Boolean).join(' ') || undefined : undefined,
      strasse: leer(b.strasse), plz: leer(b.plz), ort: leer(b.ort), telefon: b.telefon ?? b.kontakt?.telefon, email: b.email ?? b.kontakt?.email, lvIds: [lv.id],
    }));
  }
  return out;
}

// --- Projektkonto --------------------------------------------------------------

export interface Zahlung {
  id: string;
  datum: string;
  lvId: string;
  /** Rechnung, auf die gezahlt wird */
  rechnungNr?: number;
  /** Betrag brutto */
  betrag: string;
  /** Skonto oder sonstiger Abzug zählt wie eine Zahlung */
  art: 'zahlung' | 'skonto' | 'abzug';
  anmerkung?: string;
}

export interface Projektkonto {
  zahlungen: Zahlung[];
}

export const leeresProjektkonto = (): Projektkonto => ({ zahlungen: [] });

export interface KontoRechnung {
  nr: number;
  art: 'teil' | 'schluss';
  status: string;
  datum?: string;
  /** Geprüfter Rechnungsbetrag (nur bei Status geprüft maßgeblich) */
  netto: string;
  brutto: string;
  geprueft: boolean;
  gezahlt: string;
  offen: string;
}

export interface KontoZeile {
  lvId: string;
  bezeichnung: string;
  auftragnehmer?: string;
  auftragNetto: string;
  /** Summe geprüfter Rechnungsbeträge brutto (zur Zahlung freigegeben) */
  freigegeben: string;
  /** Eingereichte, noch nicht geprüfte Rechnungen (laut Auftragnehmer bzw. Entwurf) */
  ungeprueft: number;
  gezahlt: string;
  offen: string;
  rechnungen: KontoRechnung[];
  /** Zahlungen ohne Rechnungszuordnung */
  ohneRechnung: string;
}

export interface KontoAuswertung {
  zeilen: KontoZeile[];
  summe: { auftragNetto: string; freigegeben: string; gezahlt: string; offen: string };
}

const z = (v?: string) => toScaled(v ?? '0', 2);
const s2 = (v: bigint) => fromScaled(v, 2);

export function projektkonto(lvs: Leistungsverzeichnis[], konto: Projektkonto): KontoAuswertung {
  const zeilen: KontoZeile[] = [];
  let sa = 0n, sf = 0n, sg = 0n, so = 0n;
  for (const lv of lvs.filter((l) => l.art === 'angebots-lv')) {
    const st = abrechnungsstand(lv);
    const zahl = konto.zahlungen.filter((x) => x.lvId === lv.id);
    const rechnungen: KontoRechnung[] = st.rechnungen.map((r) => {
      const re = lv.abrechnung?.rechnungen.find((x) => x.id === r.rechnungId);
      const gez = zahl.filter((x) => x.rechnungNr === r.nr).reduce((s, x) => s + z(x.betrag), 0n);
      const geprueft = r.status === 'geprueft';
      return { nr: r.nr, art: r.art, status: r.status, datum: re?.datum, netto: r.netto, brutto: r.brutto, geprueft, gezahlt: s2(gez), offen: s2((geprueft ? z(r.brutto) : 0n) - gez) };
    });
    const freigegeben = rechnungen.filter((r) => r.geprueft).reduce((s, r) => s + z(r.brutto), 0n);
    const gezahlt = zahl.reduce((s, x) => s + z(x.betrag), 0n);
    const ohne = zahl.filter((x) => x.rechnungNr === undefined || !rechnungen.some((r) => r.nr === x.rechnungNr)).reduce((s, x) => s + z(x.betrag), 0n);
    const b = lv.kenndaten.bieter ? beteiligterLesen(lv.kenndaten.bieter) : undefined;
    zeilen.push({
      lvId: lv.id,
      bezeichnung: [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' '),
      auftragnehmer: b ? (b.art === 'firma' ? b.name : [b.vorname, b.nachname].filter(Boolean).join(' ')) : undefined,
      auftragNetto: st.auftragssumme,
      freigegeben: s2(freigegeben),
      ungeprueft: rechnungen.filter((r) => !r.geprueft).length,
      gezahlt: s2(gezahlt),
      offen: s2(freigegeben - gezahlt),
      rechnungen,
      ohneRechnung: s2(ohne),
    });
    sa += z(st.auftragssumme); sf += freigegeben; sg += gezahlt; so += freigegeben - gezahlt;
  }
  return { zeilen, summe: { auftragNetto: s2(sa), freigegeben: s2(sf), gezahlt: s2(sg), offen: s2(so) } };
}
