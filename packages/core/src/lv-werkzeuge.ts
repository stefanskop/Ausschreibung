/**
 * Werkzeuge für das ganze LV: Preise umrechnen (Prozent, Zielsumme, Währung) mit Protokoll, Gliederung sortieren,
 * LVs anhängen bzw. zu einem Sammel-LV zusammenfügen, Prüfsummen und Vergleich zweier LV-Stände (Mengendifferenzen),
 * Bieterlücken füllen, Zweitsprache, Stoffgruppen und Topzuordnung (Aufteilung der Mengen auf Tops/Wohnungen).
 */
import { positionsbetrag, zaehltZurSumme } from './calc.js';
import { allePositionen } from './lv-ops.js';
import { newId, prognoseSetzen, prognoseVon, type Grundtextnummer, type PrognoseNr, type Leistungsverzeichnis, type Position, type RichNode, type RichText, type Unterleistungsgruppe } from './model.js';
import { fromPlainText, textContent, toPlainText } from './richtext.js';
import { betrag, divRound, fromScaled, normalizeDecimal, toScaled } from './util/decimal.js';
import { positionsSchluessel } from './vergabe.js';

const stichwortVon = (p: Position) => p.stichwort ?? [p.stichwortKurz, p.stichwortLuecke].filter(Boolean).join(' ');

// ---------------------------------------------------------------------------
// Umrechnen

export interface UmrechnenOptionen {
  art: 'prozent' | 'zielsumme' | 'faktor';
  /** Prozent (z.B. „-3“ für −3 %), Zielsumme netto bzw. Faktor/Wechselkurs */
  wert: string;
  /** Nachkommastellen der neuen Einheitspreise (Standard 2) */
  stellen?: number;
  /** Nur diese Leistungsgruppen */
  lgs?: string[];
  /** Neue Währung (bei Faktor = Wechselkurs) */
  waehrung?: string;
  /** Positionsbereich von/bis (Positionsschlüssel bzw. Anfang davon, z.B. „0112“) */
  von?: string;
  bis?: string;
  /** Nur bei „prozent“: getrennte Prozentsätze je Preisanteil (Positionen mit Lohn/Sonstiges) */
  lohnProzent?: string;
  sonstigesProzent?: string;
  /** Eintrag ins Umrechnungsprotokoll des LV (Standard ja) */
  protokollieren?: boolean;
}

export interface UmrechnenProtokoll {
  faktor: string;
  zeilen: { key: string; stichwort: string; menge?: string; alt: string; neu: string; altGb?: string; neuGb?: string }[];
  summeAlt: string;
  summeNeu: string;
  /** Abweichung zur Zielsumme durch Rundung */
  rundungsdifferenz?: string;
}

const SKALA = 8;

/** Rechnet die Einheitspreise (und Preisanteile) um; ändert das LV und liefert ein Protokoll */
export function preiseUmrechnen(lv: Leistungsverzeichnis, o: UmrechnenOptionen): UmrechnenProtokoll {
  const stellen = o.stellen ?? 2;
  const von = o.von?.trim(), bis = o.bis?.trim();
  const imBereich = (key: string) => (!von || key >= von) && (!bis || key.slice(0, bis.length) <= bis);
  const im = [...allePositionen(lv)].filter((k) => k.pos.einheitspreis !== undefined && k.pos.einheit !== undefined && (!o.lgs?.length || o.lgs.includes(k.lg.nr))
    && imBereich(positionsSchluessel(k.nr, k.pos.mfv)));
  const getrennt = o.art === 'prozent' && (o.lohnProzent !== undefined || o.sonstigesProzent !== undefined);
  const summe = (ps = im) => ps.reduce((s, k) => s + (zaehltZurSumme(k.pos) ? toScaled(positionsbetrag(k.pos) ?? '0', 2) : 0n), 0n);
  const summeAlt = summe();
  let faktor: bigint; // skaliert mit 10^SKALA
  const eins = 10n ** BigInt(SKALA);
  if (o.art === 'prozent') faktor = eins + divRound(toScaled(o.wert || '0', SKALA), 100n);
  else if (o.art === 'faktor') faktor = toScaled(o.wert, SKALA);
  else {
    if (summeAlt === 0n) throw new Error('Die Summe der umzurechnenden Positionen ist 0.');
    faktor = divRound(toScaled(o.wert, 2) * eins, summeAlt);
  }
  if (faktor <= 0n) throw new Error('Der Umrechnungsfaktor muss größer als 0 sein.');
  const um = (v: string | undefined) => (v === undefined ? undefined : fromScaled(divRound(toScaled(v, stellen) * faktor, eins), stellen));
  const zeilen: UmrechnenProtokoll['zeilen'] = [];
  const prozentFaktor = (p?: string) => (p === undefined ? faktor : eins + divRound(toScaled(p, SKALA), 100n));
  const umMit = (v: string | undefined, f: bigint) => (v === undefined ? undefined : fromScaled(divRound(toScaled(v, stellen) * f, eins), stellen));
  for (const k of im) {
    const alt = normalizeDecimal(k.pos.einheitspreis)!;
    const altGb = positionsbetrag(k.pos);
    if (getrennt && k.pos.preisanteilLohn !== undefined && k.pos.preisanteilSonstiges !== undefined) {
      k.pos.preisanteilLohn = umMit(k.pos.preisanteilLohn, prozentFaktor(o.lohnProzent));
      k.pos.preisanteilSonstiges = umMit(k.pos.preisanteilSonstiges, prozentFaktor(o.sonstigesProzent));
      k.pos.einheitspreis = fromScaled(toScaled(k.pos.preisanteilLohn!, stellen) + toScaled(k.pos.preisanteilSonstiges!, stellen), stellen);
      k.pos.pospreis = undefined;
      zeilen.push({ key: positionsSchluessel(k.nr, k.pos.mfv), stichwort: stichwortVon(k.pos), menge: normalizeDecimal(k.pos.menge), alt, neu: k.pos.einheitspreis, altGb, neuGb: positionsbetrag(k.pos) });
      continue;
    }
    k.pos.einheitspreis = um(k.pos.einheitspreis);
    k.pos.preisanteilLohn = um(k.pos.preisanteilLohn);
    k.pos.preisanteilSonstiges = um(k.pos.preisanteilSonstiges);
    if (k.pos.preisanteilLohn !== undefined && k.pos.preisanteilSonstiges !== undefined) {
      // Anteile müssen den EP ergeben: Rundungsrest dem sonstigen Anteil zuschlagen
      k.pos.preisanteilSonstiges = fromScaled(toScaled(k.pos.einheitspreis!, stellen) - toScaled(k.pos.preisanteilLohn, stellen), stellen);
    }
    k.pos.pospreis = undefined;
    zeilen.push({ key: positionsSchluessel(k.nr, k.pos.mfv), stichwort: stichwortVon(k.pos), menge: normalizeDecimal(k.pos.menge), alt, neu: k.pos.einheitspreis!, altGb, neuGb: positionsbetrag(k.pos) });
  }
  const waehrungAlt = lv.kenndaten.waehrung ?? 'EUR';
  if (o.waehrung) lv.kenndaten.waehrung = o.waehrung;
  const summeNeu = summe();
  if (o.protokollieren !== false && zeilen.length) {
    const teile = [
      o.art === 'prozent' ? (getrennt ? [o.lohnProzent !== undefined && `Lohn ${o.lohnProzent} %`, o.sonstigesProzent !== undefined && `Sonstiges ${o.sonstigesProzent} %`, `ohne Anteile ${o.wert || '0'} %`].filter(Boolean).join(', ') : `${o.wert} %`)
        : o.art === 'zielsumme' ? `Betrag umlegen auf ${o.wert}` : `Faktor ${o.wert}${o.waehrung ? ` (${waehrungAlt} → ${o.waehrung})` : ''}`,
      o.lgs?.length ? `LG ${o.lgs.join(', ')}` : '',
      von || bis ? `Positionen ${von ?? ''}–${bis ?? ''}` : '',
    ].filter(Boolean);
    (lv.umrechnungen ??= []).push({
      id: newId('um'), datum: new Date().toISOString(), art: o.art, beschreibung: teile.join(' · ').replace(/(\d)\.(\d)/g, '$1,$2'), faktor: fromScaled(faktor, SKALA),
      anzahl: zeilen.length, summeAlt: fromScaled(summeAlt, 2), summeNeu: fromScaled(summeNeu, 2),
      ...(o.waehrung ? { waehrungAlt, waehrungNeu: o.waehrung } : {}),
    });
  }
  return {
    faktor: fromScaled(faktor, SKALA), zeilen, summeAlt: fromScaled(summeAlt, 2), summeNeu: fromScaled(summeNeu, 2),
    ...(o.art === 'zielsumme' ? { rundungsdifferenz: fromScaled(summeNeu - toScaled(o.wert, 2), 2) } : {}),
  };
}

// ---------------------------------------------------------------------------
// Sortieren

const nrVergleich = (a: string | undefined, b: string | undefined) => (a ?? '').localeCompare(b ?? '', 'de', { numeric: true });

/** Sortiert Leistungsgruppen, Unterleistungsgruppen, Grundtexte und Folgepositionen nach ihrer Nummer */
export function lvSortieren(lv: Leistungsverzeichnis): number {
  let geaendert = 0;
  const sort = <T>(arr: T[], key: (x: T) => string | undefined) => {
    const vorher = arr.slice();
    arr.sort((a, b) => nrVergleich(key(a), key(b)));
    if (arr.some((x, i) => x !== vorher[i])) geaendert++;
  };
  sort(lv.leistungsgruppen, (l) => l.nr);
  for (const lg of lv.leistungsgruppen) {
    sort(lg.ulgs, (u) => u.nr);
    for (const ulg of lg.ulgs) {
      sort(ulg.grundtexte, (g) => g.nr);
      for (const gt of ulg.grundtexte) sort(gt.positionen, (p) => `${p.ftnr ?? ''}${p.mfv ?? ''}`);
    }
  }
  return geaendert;
}

// ---------------------------------------------------------------------------
// Zusammenfügen

export interface ZusammenfuegenErgebnis {
  lgs: number;
  positionen: number;
  /** Positionen, die es im Ziel schon gab (nicht übernommen) */
  konflikte: string[];
  /** Umnummerierte Leistungsgruppen (alt → neu) */
  umnummeriert: Record<string, string>;
}

function neueIds<T extends { id: string }>(x: T): T {
  const c = structuredClone(x) as T & { ulgs?: Unterleistungsgruppe[]; grundtexte?: Grundtextnummer[]; positionen?: Position[] };
  c.id = newId(c.id.split('_')[0] || 'x');
  c.ulgs?.forEach((u, i) => { c.ulgs![i] = neueIds(u); });
  c.grundtexte?.forEach((g, i) => { c.grundtexte![i] = neueIds(g); });
  c.positionen?.forEach((p, i) => { c.positionen![i] = { ...p, id: newId('pos') }; });
  return c;
}

/**
 * Fügt die Gliederung von `quelle` in `ziel` ein.
 * - `zusammenfuehren`: gleiche LG/ULG/Grundtext werden zusammengelegt; schon vorhandene Positionen bleiben unverändert (Konflikt)
 * - `anhaengen`: jede Leistungsgruppe der Quelle wird mit der nächsten freien Nummer angehängt
 */
export function lvEinfuegen(ziel: Leistungsverzeichnis, quelle: Leistungsverzeichnis, modus: 'zusammenfuehren' | 'anhaengen' = 'zusammenfuehren'): ZusammenfuegenErgebnis {
  const erg: ZusammenfuegenErgebnis = { lgs: 0, positionen: 0, konflikte: [], umnummeriert: {} };
  for (const lgQ of quelle.leistungsgruppen) {
    const anzahl = lgQ.ulgs.reduce((s, u) => s + u.grundtexte.reduce((t, g) => t + g.positionen.length, 0), 0);
    let lgZ = modus === 'zusammenfuehren' ? ziel.leistungsgruppen.find((l) => l.nr === lgQ.nr) : undefined;
    if (!lgZ) {
      const neu = neueIds(lgQ);
      if (ziel.leistungsgruppen.some((l) => l.nr === neu.nr)) {
        const frei = Math.max(0, ...ziel.leistungsgruppen.map((l) => Number(l.nr) || 0)) + 1;
        neu.nr = String(frei).padStart(lgQ.nr.length || 2, '0');
        erg.umnummeriert[lgQ.nr] = neu.nr;
      }
      ziel.leistungsgruppen.push(neu);
      erg.lgs++;
      erg.positionen += anzahl;
      continue;
    }
    for (const ulgQ of lgQ.ulgs) {
      const ulgZ = lgZ.ulgs.find((u) => u.nr === ulgQ.nr);
      if (!ulgZ) { lgZ.ulgs.push(neueIds(ulgQ)); erg.positionen += ulgQ.grundtexte.reduce((t, g) => t + g.positionen.length, 0); continue; }
      for (const gtQ of ulgQ.grundtexte) {
        const gtZ = ulgZ.grundtexte.find((g) => g.nr === gtQ.nr);
        if (!gtZ) { ulgZ.grundtexte.push(neueIds(gtQ)); erg.positionen += gtQ.positionen.length; continue; }
        for (const p of gtQ.positionen) {
          if (gtZ.positionen.some((x) => (x.ftnr ?? '') === (p.ftnr ?? '') && (x.mfv ?? '') === (p.mfv ?? ''))) {
            erg.konflikte.push(`${lgQ.nr}${ulgQ.nr}${gtQ.nr}${p.ftnr ?? ''}${p.mfv ?? ''}`);
            continue;
          }
          gtZ.positionen.push({ ...structuredClone(p), id: newId('pos') });
          erg.positionen++;
        }
      }
    }
  }
  return erg;
}

// ---------------------------------------------------------------------------
// Prüfsummen und Vergleich

/** FNV-1a (32 Bit) als Hex */
export function pruefzahl(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0').toUpperCase();
}

export interface Pruefsummen {
  leistungsgruppen: number;
  unterleistungsgruppen: number;
  positionen: number;
  summeMengen: string;
  summeEinheitspreise: string;
  gesamtsumme: string;
  /** Prüfzahl über Nummern, Texte, Einheiten und Mengen (ohne Preise) */
  textPruefzahl: string;
  /** Prüfzahl über Nummern und Einheitspreise */
  preisPruefzahl: string;
}

export function pruefsummen(lv: Leistungsverzeichnis): Pruefsummen {
  let n = 0, m = 0n, ep = 0n, gb = 0n;
  const t: string[] = [];
  const p: string[] = [];
  for (const k of allePositionen(lv)) {
    n++;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    m += toScaled(k.pos.menge ?? '0', 3);
    ep += toScaled(k.pos.einheitspreis ?? '0', 2);
    if (zaehltZurSumme(k.pos)) gb += toScaled(positionsbetrag(k.pos) ?? '0', 2);
    t.push([key, stichwortVon(k.pos), toPlainText(k.pos.langtext), k.pos.einheit ?? '', normalizeDecimal(k.pos.menge) ?? ''].join('\u0001'));
    p.push(`${key}\u0001${normalizeDecimal(k.pos.einheitspreis) ?? ''}`);
  }
  return {
    leistungsgruppen: lv.leistungsgruppen.length,
    unterleistungsgruppen: lv.leistungsgruppen.reduce((s, l) => s + l.ulgs.length, 0),
    positionen: n, summeMengen: fromScaled(m, 3), summeEinheitspreise: fromScaled(ep, 2), gesamtsumme: fromScaled(gb, 2),
    textPruefzahl: pruefzahl(t.join('\u0002')), preisPruefzahl: pruefzahl(p.join('\u0002')),
  };
}

export interface LvVergleichZeile {
  key: string;
  stichwort: string;
  einheit?: string;
  art: 'neu' | 'entfallen' | 'geaendert';
  mengeAlt?: string;
  mengeNeu?: string;
  mengeDifferenz?: string;
  epAlt?: string;
  epNeu?: string;
  gbAlt?: string;
  gbNeu?: string;
  gbDifferenz?: string;
  textGeaendert?: boolean;
}

/** Vergleicht zwei LV-Stände (z.B. Ausschreibung ↔ Auftrag oder zwei Versionen) */
export function lvVergleichen(alt: Leistungsverzeichnis, neu: Leistungsverzeichnis): { zeilen: LvVergleichZeile[]; summeAlt: string; summeNeu: string } {
  const karte = (lv: Leistungsverzeichnis) => new Map([...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos]));
  const a = karte(alt), b = karte(neu);
  const gb = (p?: Position) => (p && zaehltZurSumme(p) ? toScaled(positionsbetrag(p) ?? '0', 2) : 0n);
  const zeilen: LvVergleichZeile[] = [];
  let sa = 0n, sb = 0n;
  for (const key of [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => nrVergleich(x, y))) {
    const pa = a.get(key), pb = b.get(key);
    sa += gb(pa); sb += gb(pb);
    const z: LvVergleichZeile = {
      key, stichwort: stichwortVon(pb ?? pa!), einheit: (pb ?? pa)!.einheit, art: !pa ? 'neu' : !pb ? 'entfallen' : 'geaendert',
      mengeAlt: normalizeDecimal(pa?.menge), mengeNeu: normalizeDecimal(pb?.menge), epAlt: normalizeDecimal(pa?.einheitspreis), epNeu: normalizeDecimal(pb?.einheitspreis),
      gbAlt: fromScaled(gb(pa), 2), gbNeu: fromScaled(gb(pb), 2), gbDifferenz: fromScaled(gb(pb) - gb(pa), 2),
    };
    if (pa && pb) {
      const dm = toScaled(pb.menge ?? '0', 3) - toScaled(pa.menge ?? '0', 3);
      z.textGeaendert = stichwortVon(pa) !== stichwortVon(pb) || toPlainText(pa.langtext) !== toPlainText(pb.langtext) || pa.einheit !== pb.einheit;
      if (dm === 0n && z.epAlt === z.epNeu && !z.textGeaendert) continue;
      z.mengeDifferenz = fromScaled(dm, 3);
    } else z.mengeDifferenz = fromScaled(toScaled(pb?.menge ?? '0', 3) - toScaled(pa?.menge ?? '0', 3), 3);
    zeilen.push(z);
  }
  return { zeilen, summeAlt: fromScaled(sa, 2), summeNeu: fromScaled(sb, 2) };
}

// ---------------------------------------------------------------------------
// Bieterlücken

function lueckenWalk(rt: RichText | undefined, fn: (n: Extract<RichNode, { tag: string }>) => void) {
  const walk = (nodes: RichNode[]) => { for (const n of nodes) if (typeof n !== 'string') { if (n.tag === 'bl' || n.tag === 'blo') fn(n); else walk(n.children); } };
  walk(rt ?? []);
}

/** Offene (leere) Bieterlücken je Position */
export function offeneBieterluecken(lv: Leistungsverzeichnis): { key: string; stichwort: string; pflicht: number; optional: number }[] {
  const out: { key: string; stichwort: string; pflicht: number; optional: number }[] = [];
  for (const k of allePositionen(lv)) {
    let pflicht = 0, optional = 0;
    lueckenWalk(k.pos.langtext, (n) => { if (!textContent(n.children).trim()) { if (n.tag === 'bl') pflicht++; else optional++; } });
    if (pflicht || optional) out.push({ key: positionsSchluessel(k.nr, k.pos.mfv), stichwort: stichwortVon(k.pos), pflicht, optional });
  }
  return out;
}

/** Füllt leere Bieterlücken mit einem Text (z.B. „lt. Angebot“ oder „gleichwertig“) */
export function bieterlueckenFuellen(lv: Leistungsverzeichnis, text: string, o: { nurPflicht?: boolean; lgs?: string[] } = {}): number {
  let n = 0;
  for (const k of allePositionen(lv)) {
    if (o.lgs?.length && !o.lgs.includes(k.lg.nr)) continue;
    lueckenWalk(k.pos.langtext, (l) => {
      if (textContent(l.children).trim() || (o.nurPflicht && l.tag === 'blo')) return;
      l.children = [text];
      n++;
    });
  }
  return n;
}

// ---------------------------------------------------------------------------
// Zweitsprache

/** Kopie des LV mit den Texten der Zweitsprache (wo vorhanden), z.B. für den Druck */
export function lvInZweitsprache(lv: Leistungsverzeichnis): Leistungsverzeichnis {
  const c = structuredClone(lv);
  for (const lg of c.leistungsgruppen) {
    if (lg.ueberschriftZweit) lg.ueberschrift = lg.ueberschriftZweit;
    for (const u of lg.ulgs) {
      if (u.ueberschriftZweit) u.ueberschrift = u.ueberschriftZweit;
      for (const g of u.grundtexte) for (const p of g.positionen) {
        if (p.stichwortZweit) { p.stichwort = p.stichwortZweit; p.stichwortKurz = undefined; p.stichwortLuecke = undefined; }
        if (p.langtextZweit) p.langtext = fromPlainText(p.langtextZweit);
      }
    }
  }
  return c;
}

export interface UebersetzungsZeile {
  /** Positionsschlüssel oder „LG 01“ / „ULG 0101“ */
  key: string;
  stichwort: string;
  langtext: string;
  stichwortZweit?: string;
  langtextZweit?: string;
}

export function uebersetzungsTabelle(lv: Leistungsverzeichnis): UebersetzungsZeile[] {
  const out: UebersetzungsZeile[] = [];
  for (const lg of lv.leistungsgruppen) {
    out.push({ key: `LG ${lg.nr}`, stichwort: lg.ueberschrift ?? '', langtext: '', stichwortZweit: lg.ueberschriftZweit });
    for (const u of lg.ulgs) {
      out.push({ key: `ULG ${lg.nr}${u.nr}`, stichwort: u.ueberschrift ?? '', langtext: '', stichwortZweit: u.ueberschriftZweit });
      for (const g of u.grundtexte) for (const p of g.positionen) {
        out.push({ key: `${lg.nr}${u.nr}${g.nr}${p.ftnr ?? ''}${p.mfv ?? ''}`, stichwort: stichwortVon(p), langtext: toPlainText(p.langtext), stichwortZweit: p.stichwortZweit, langtextZweit: p.langtextZweit });
      }
    }
  }
  return out;
}

/** Übernimmt Übersetzungen (nur nicht leere Werte); liefert die Anzahl geänderter Einträge */
export function uebersetzungenUebernehmen(lv: Leistungsverzeichnis, zeilen: Pick<UebersetzungsZeile, 'key' | 'stichwortZweit' | 'langtextZweit'>[]): number {
  const karte = new Map(zeilen.map((z) => [z.key.trim(), z]));
  let n = 0;
  const setze = <T extends object>(o: T, feld: keyof T, wert?: string) => {
    const v = wert?.trim();
    if (!v || (o[feld] as unknown) === v) return false;
    (o[feld] as unknown) = v;
    return true;
  };
  for (const lg of lv.leistungsgruppen) {
    if (setze(lg, 'ueberschriftZweit', karte.get(`LG ${lg.nr}`)?.stichwortZweit)) n++;
    for (const u of lg.ulgs) {
      if (setze(u, 'ueberschriftZweit', karte.get(`ULG ${lg.nr}${u.nr}`)?.stichwortZweit)) n++;
      for (const g of u.grundtexte) for (const p of g.positionen) {
        const z = karte.get(`${lg.nr}${u.nr}${g.nr}${p.ftnr ?? ''}${p.mfv ?? ''}`);
        if (!z) continue;
        const a = setze(p, 'stichwortZweit', z.stichwortZweit);
        const b = setze(p, 'langtextZweit', z.langtextZweit);
        if (a || b) n++;
      }
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// Stoffgruppen und Tops

/** Positionssummen je Stoffgruppe (ohne Zuordnung: „–“) */
export function stoffgruppenAuswertung(lv: Leistungsverzeichnis): { stoffgruppe: string; positionen: number; summe: string; anteil: string }[] {
  const m = new Map<string, { n: number; s: bigint }>();
  let gesamt = 0n;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const s = toScaled(positionsbetrag(k.pos) ?? '0', 2);
    const g = k.pos.stoffgruppe?.trim() || '–';
    const e = m.get(g) ?? { n: 0, s: 0n };
    e.n++; e.s += s; gesamt += s;
    m.set(g, e);
  }
  return [...m].sort(([a], [b]) => nrVergleich(a, b)).map(([stoffgruppe, e]) => ({
    stoffgruppe, positionen: e.n, summe: fromScaled(e.s, 2), anteil: gesamt === 0n ? '0.00' : fromScaled(divRound(e.s * 10000n, gesamt), 2),
  }));
}

export interface TopAuswertung {
  tops: string[];
  zeilen: { key: string; stichwort: string; einheit?: string; ep?: string; menge?: string; topMengen: Record<string, string>; rest: string }[];
  /** Kosten je Top (Topmenge × EP) und nicht zugeordnet */
  summen: Record<string, string>;
  nichtZugeordnet: string;
}

/** Aufteilung der Positionsmengen auf Tops (Wohnungen, Bauteile) mit Kosten je Top */
export function topAuswertung(lv: Leistungsverzeichnis): TopAuswertung {
  const tops = lv.tops ?? [];
  const summen = new Map<string, bigint>(tops.map((t) => [t, 0n]));
  let rest = 0n;
  const zeilen: TopAuswertung['zeilen'] = [];
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || !zaehltZurSumme(k.pos)) continue;
    const ep = k.pos.einheitspreis ?? '0';
    const tm = k.pos.topMengen ?? {};
    let zugeordnet = 0n;
    for (const t of tops) {
      if (tm[t] === undefined) continue;
      zugeordnet += toScaled(tm[t]!, 3);
      summen.set(t, summen.get(t)! + toScaled(betrag(tm[t], ep), 2));
    }
    const r = toScaled(k.pos.menge ?? '0', 3) - zugeordnet;
    rest += toScaled(betrag(fromScaled(r, 3), ep), 2);
    if (Object.keys(tm).length) zeilen.push({ key: positionsSchluessel(k.nr, k.pos.mfv), stichwort: stichwortVon(k.pos), einheit: k.pos.einheit, ep: k.pos.einheitspreis, menge: normalizeDecimal(k.pos.menge), topMengen: tm, rest: fromScaled(r, 3) });
  }
  return { tops, zeilen, summen: Object.fromEntries([...summen].map(([t, s]) => [t, fromScaled(s, 2)])), nichtZugeordnet: fromScaled(rest, 2) };
}

/** Verteilt die Menge einer Position nach Anteilen (z.B. Nutzflächen) auf die Tops; Rundungsrest auf das letzte Top */
export function mengeNachSchluessel(p: Position, anteile: Record<string, string>): void {
  const eintraege = Object.entries(anteile).filter(([, v]) => toScaled(v, 4) > 0n);
  const summe = eintraege.reduce((s, [, v]) => s + toScaled(v, 4), 0n);
  if (!summe) throw new Error('Keine Anteile angegeben.');
  const menge = toScaled(p.menge ?? '0', 3);
  let vergeben = 0n;
  p.topMengen = {};
  eintraege.forEach(([t, v], i) => {
    const m = i === eintraege.length - 1 ? menge - vergeben : divRound(menge * toScaled(v, 4), summe);
    vergeben += m;
    p.topMengen![t] = fromScaled(m, 3);
  });
}


// ---------------------------------------------------------------------------
// Prognosemengen

/** Prognosemenge = LV-Menge × Faktor (z.B. 1,10 für 10 % Mehrmenge), wahlweise nur leere und nur in bestimmten LGs */
export function prognoseBerechnen(lv: Leistungsverzeichnis, o: { faktor: string; nurLeere?: boolean; lgs?: string[]; spalte?: PrognoseNr }): number {
  const f = toScaled(o.faktor, 6);
  const sp = o.spalte ?? 1;
  let n = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined || k.pos.menge === undefined) continue;
    if (o.lgs?.length && !o.lgs.includes(k.lg.nr)) continue;
    if (o.nurLeere && prognoseVon(k.pos, sp) !== undefined) continue;
    prognoseSetzen(k.pos, sp, fromScaled(divRound(toScaled(k.pos.menge, 3) * f, 10n ** 6n), 3));
    n++;
  }
  return n;
}

export type PrognoseQuelle = 'prognose' | 'menge' | 'abgerechnet';

/**
 * Prognosemengen aus einem anderen LV übernehmen (nach Positionsnummer): dessen Prognosemengen,
 * LV-Mengen oder die Mengen seiner letzten Rechnung (z.B. aus einem vergleichbaren, abgerechneten Projekt).
 */
export function prognoseAusLv(ziel: Leistungsverzeichnis, quelle: Leistungsverzeichnis, o: { aus: PrognoseQuelle; nurLeere?: boolean; mengeAus?: (key: string) => string | undefined; spalte?: PrognoseNr; quellSpalte?: PrognoseNr }): { uebernommen: number; nichtGefunden: string[] } {
  const karte = new Map([...allePositionen(quelle)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos]));
  const sp = o.spalte ?? 1;
  let uebernommen = 0;
  const nichtGefunden: string[] = [];
  for (const k of allePositionen(ziel)) {
    if (k.pos.einheit === undefined) continue;
    if (o.nurLeere && prognoseVon(k.pos, sp) !== undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    const q = karte.get(key);
    const wert = o.aus === 'abgerechnet' ? o.mengeAus?.(key) : o.aus === 'menge' ? q?.menge : q && prognoseVon(q, o.quellSpalte ?? sp);
    if (!q || wert === undefined) { if (!q) nichtGefunden.push(key); continue; }
    prognoseSetzen(k.pos, sp, normalizeDecimal(wert));
    uebernommen++;
  }
  return { uebernommen, nichtGefunden };
}

/** Prognosemengen (einer Spalte) als LV-Mengen übernehmen; Positionen mit Mengenermittlung bleiben unverändert */
export function prognoseAlsLvMenge(lv: Leistungsverzeichnis, spalte: PrognoseNr = 1): { geaendert: number; mitMengenermittlung: string[] } {
  let geaendert = 0;
  const mitMengenermittlung: string[] = [];
  for (const k of allePositionen(lv)) {
    const pm = prognoseVon(k.pos, spalte);
    if (k.pos.einheit === undefined || pm === undefined) continue;
    if (k.pos.mengenermittlung?.length) { mitMengenermittlung.push(positionsSchluessel(k.nr, k.pos.mfv)); continue; }
    const neu = fromScaled(toScaled(pm, 3), 3);
    if (k.pos.menge !== undefined && toScaled(k.pos.menge, 3) === toScaled(neu, 3)) continue;
    k.pos.menge = neu;
    geaendert++;
  }
  return { geaendert, mitMengenermittlung };
}

/** Positionsgrenze „von/bis“: Präfixvergleich wie bei der Positionssuche (0301 bis 0302 umfasst 030101A … 030299Z) */
export function imPositionsbereich(key: string, von?: string, bis?: string): boolean {
  const v = von?.trim().toUpperCase(), b = bis?.trim().toUpperCase();
  return (!v || key >= v) && (!b || key.slice(0, b.length) <= b);
}

/**
 * „Prognosemengen erfassen › Übernehmen“: Original- oder geprüfte Abrechnungsmengen (Summe der Aufmaßblätter)
 * innerhalb der Positionsgrenzen in die gewählte Prognosespalte schreiben. Positionen ohne Aufmaß bleiben unverändert.
 */
export function prognoseAusAbrechnung(
  lv: Leistungsverzeichnis,
  mengen: ReadonlyMap<string, { original: string; geprueft: string }>,
  o: { art: 'original' | 'geprueft'; spalte?: PrognoseNr; von?: string; bis?: string; nurLeere?: boolean },
): { uebernommen: number; ohneAufmass: number } {
  const sp = o.spalte ?? 1;
  let uebernommen = 0, ohneAufmass = 0;
  for (const k of allePositionen(lv)) {
    if (k.pos.einheit === undefined) continue;
    const key = positionsSchluessel(k.nr, k.pos.mfv);
    if (!imPositionsbereich(key, o.von, o.bis)) continue;
    if (o.nurLeere && prognoseVon(k.pos, sp) !== undefined) continue;
    const m = mengen.get(key);
    if (!m) { ohneAufmass++; continue; }
    prognoseSetzen(k.pos, sp, normalizeDecimal(o.art === 'original' ? m.original : m.geprueft));
    uebernommen++;
  }
  return { uebernommen, ohneAufmass };
}
