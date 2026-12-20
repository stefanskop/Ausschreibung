/**
 * K-Blätter (K3 Mittellohnpreis, K6 Gesamtzuschlag, K7 Preisermittlung) aus einem anderen Projekt übernehmen.
 * Quelle ist ein anderes LV des Programms oder eine K-Blätter-Arbeitsmappe (Excel). Die K7-Blätter werden über
 * die Positionsnummer (inkl. Variante) zugeordnet; Positionen mit anderer Einheit werden nicht überschrieben.
 */
import { allePositionen } from './lv-ops.js';
import { kalkulationFormelnRechnen, leereKalkulation, type Kalkulationsgrundlagen, type PositionsKalkulation } from './kalkulation.js';
import { newId, type Leistungsverzeichnis } from './model.js';
import { positionsSchluessel } from './vergabe.js';

export interface KBlattPosition extends PositionsKalkulation {
  /** Einheit der Quellposition (zum Abgleich) */
  einheit?: string;
  kurztext?: string;
}

export interface KBlaetter {
  /** Bezeichnung der Quelle (Projekt bzw. Datei) */
  quelle: string;
  grundlagen?: Kalkulationsgrundlagen;
  /** Positionsschlüssel (Positionsnummer + Variante) → K7 */
  positionen: Record<string, KBlattPosition>;
}

export interface KImportOptionen {
  /** K3: Arbeitskräfte, Aufzahlungen, Lohnnebenkosten, lohngebundene Kosten, K3-Satz */
  k3?: boolean;
  /** K6: Gesamtzuschläge Lohn und Sonstiges */
  k6?: boolean;
  /** K7: nur Positionen ohne eigene Kalkulation, alle überschreiben oder keine */
  k7?: 'leere' | 'alle' | 'keine';
  /** Kalkulationsvariablen übernehmen (gleichnamige werden ersetzt) */
  variablen?: boolean;
  /** Nur diese Positionsschlüssel (leer = alle) */
  nurPositionen?: string[];
}

export interface KImportErgebnis {
  k3: boolean;
  k6: boolean;
  variablen: number;
  /** übernommene K7-Blätter */
  k7: number;
  /** bereits kalkuliert (bei „leere“) */
  vorhanden: string[];
  /** Positionsnummern ohne Gegenstück im Ziel-LV */
  ohneZiel: string[];
  /** Positionen mit abweichender Einheit (nicht übernommen) */
  andereEinheit: string[];
}

const kopie = <T>(x: T): T => structuredClone(x);

/** K-Blätter eines LV für die Übernahme in ein anderes Projekt */
export function kBlaetterAusLv(lv: Leistungsverzeichnis): KBlaetter {
  const k = lv.kalkulation;
  const positionen: Record<string, KBlattPosition> = {};
  if (k) {
    for (const x of allePositionen(lv)) {
      const pk = k.positionen[x.pos.id];
      if (!pk) continue;
      positionen[positionsSchluessel(x.nr, x.pos.mfv)] = { ...kopie(pk), einheit: x.pos.einheit, kurztext: x.pos.stichwort ?? x.pos.stichwortKurz };
    }
  }
  return {
    quelle: [lv.kenndaten.vorhaben, [lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – '),
    grundlagen: k ? kopie(k.grundlagen) : undefined,
    positionen,
  };
}

const einheitGleich = (a?: string, b?: string) => !a || !b || a.trim().toLowerCase().replace('²', '2').replace('³', '3') === b.trim().toLowerCase().replace('²', '2').replace('³', '3');

/** Übernimmt die gewählten K-Blätter in die Kalkulation des Ziel-LV (legt sie bei Bedarf an) */
export function kBlaetterImportieren(ziel: Leistungsverzeichnis, q: KBlaetter, o: KImportOptionen): KImportErgebnis {
  const e: KImportErgebnis = { k3: false, k6: false, variablen: 0, k7: 0, vorhanden: [], ohneZiel: [], andereEinheit: [] };
  const k = (ziel.kalkulation ??= leereKalkulation());
  const g = q.grundlagen;
  if (g && o.k3 && g.arbeitskraefte.length) {
    k.grundlagen.arbeitskraefte = g.arbeitskraefte.map((a) => ({ ...a, id: newId('ak') }));
    k.grundlagen.aufzahlungenProzent = g.aufzahlungenProzent;
    k.grundlagen.lohnnebenkostenProzent = g.lohnnebenkostenProzent;
    k.grundlagen.lohngebundenJeStunde = g.lohngebundenJeStunde;
    k.grundlagen.k3 = g.k3 ? kopie(g.k3) : undefined;
    e.k3 = true;
  }
  if (g && o.k6) {
    k.grundlagen.zuschlagLohn = kopie(g.zuschlagLohn);
    k.grundlagen.zuschlagSonstiges = kopie(g.zuschlagSonstiges);
    e.k6 = true;
  }
  if (g?.variablen?.length && o.variablen) {
    const l = [...(k.grundlagen.variablen ?? [])];
    for (const v of g.variablen) {
      const i = l.findIndex((x) => x.name.trim().toLowerCase() === v.name.trim().toLowerCase());
      const n = { ...v, id: newId('var') };
      if (i >= 0) l[i] = n; else l.push(n);
      e.variablen++;
    }
    k.grundlagen.variablen = l;
  }
  if ((o.k7 ?? 'leere') !== 'keine') {
    const nachSchluessel = new Map([...allePositionen(ziel)].filter((x) => x.pos.einheit !== undefined).map((x) => [positionsSchluessel(x.nr, x.pos.mfv), x.pos]));
    const nur = o.nurPositionen?.length ? new Set(o.nurPositionen) : undefined;
    for (const [schluessel, qp] of Object.entries(q.positionen)) {
      if (nur && !nur.has(schluessel)) continue;
      const pos = nachSchluessel.get(schluessel);
      if (!pos) { e.ohneZiel.push(schluessel); continue; }
      if (!einheitGleich(qp.einheit, pos.einheit)) { e.andereEinheit.push(schluessel); continue; }
      if (o.k7 !== 'alle' && k.positionen[pos.id]) { e.vorhanden.push(schluessel); continue; }
      const { einheit: _e, kurztext: _k, ...pk } = kopie(qp);
      k.positionen[pos.id] = { ...pk, komponenten: pk.komponenten.map((c) => ({ ...c, id: newId('kk') })), variablen: pk.variablen?.map((v) => ({ ...v, id: newId('var') })) };
      if (!k.positionen[pos.id]!.variablen?.length) delete k.positionen[pos.id]!.variablen;
      e.k7++;
    }
  }
  kalkulationFormelnRechnen(k);
  return e;
}
