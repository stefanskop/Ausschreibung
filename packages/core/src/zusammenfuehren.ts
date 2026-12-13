/**
 * Zusammenführen paralleler Änderungen (Drei-Wege-Merge).
 *
 * basis  = Stand, den ich geladen habe
 * meins  = mein bearbeiteter Stand
 * fremd  = inzwischen von jemand anderem gespeicherter Stand
 *
 * Verglichen wird je Element (Kenndaten-Feld, LG, ULG, Grundtext, Position).
 * Hat nur eine Seite ein Element geändert, wird diese Änderung übernommen.
 * Haben beide dasselbe Element unterschiedlich geändert, gewinnt der fremde
 * (bereits gespeicherte) Stand und das Element wird als Konflikt gemeldet.
 */
import type {
  Grundtextnummer,
  Leistungsgruppe,
  Leistungsverzeichnis,
  Position,
  Unterleistungsgruppe,
} from './model.js';

type Art = 'kopf' | 'lg' | 'ulg' | 'gt' | 'pos';

interface Eintrag {
  art: Art;
  /** Schlüssel des übergeordneten Elements ('' = LV) */
  parent: string;
  index: number;
  /** Daten ohne Kinder */
  daten: Record<string, unknown>;
  /** Anzeige für Konfliktmeldungen */
  bezeichnung: string;
}

export interface Konflikt {
  schluessel: string;
  art: Art;
  bezeichnung: string;
  /** 'beide-geaendert' | 'geloescht-und-geaendert' */
  grund: 'beide-geaendert' | 'fremd-geloescht' | 'selbst-geloescht';
}

export interface MergeErgebnis {
  lv: Leistungsverzeichnis;
  konflikte: Konflikt[];
  /** Anzahl eigener Änderungen, die übernommen wurden */
  uebernommen: number;
  /** Hinweise, z.B. doppelte Positionsnummern */
  hinweise: string[];
}

function ohne<T extends object>(o: T, ...keys: (keyof T)[]): Record<string, unknown> {
  const r = { ...o } as Record<string, unknown>;
  for (const k of keys) delete r[k as string];
  return r;
}

function zerlegen(lv: Leistungsverzeichnis): Map<string, Eintrag> {
  const m = new Map<string, Eintrag>();
  const { leistungsgruppen: _lg, kenndaten, ...kopfRest } = lv;
  m.set('kopf', { art: 'kopf', parent: '', index: 0, daten: kopfRest as Record<string, unknown>, bezeichnung: 'LV-Kopf' });
  for (const [k, v] of Object.entries(kenndaten)) {
    m.set(`kd:${k}`, { art: 'kopf', parent: '', index: 0, daten: { v }, bezeichnung: `Projektdaten (${k})` });
  }
  lv.leistungsgruppen.forEach((lg, i) => {
    m.set(`lg:${lg.id}`, { art: 'lg', parent: '', index: i, daten: ohne(lg, 'ulgs'), bezeichnung: `LG ${lg.nr}` });
    lg.ulgs.forEach((u, j) => {
      m.set(`ulg:${u.id}`, { art: 'ulg', parent: `lg:${lg.id}`, index: j, daten: ohne(u, 'grundtexte'), bezeichnung: `ULG ${lg.nr}${u.nr}` });
      u.grundtexte.forEach((g, k) => {
        m.set(`gt:${g.id}`, { art: 'gt', parent: `ulg:${u.id}`, index: k, daten: ohne(g, 'positionen'), bezeichnung: `Grundtext ${lg.nr}${u.nr}${g.nr}` });
        g.positionen.forEach((p, l) => {
          m.set(`pos:${p.id}`, {
            art: 'pos', parent: `gt:${g.id}`, index: l, daten: { ...p },
            bezeichnung: `Position ${lg.nr}${u.nr}${g.nr}${p.ftnr ?? ''}${p.mfv ?? ''}`,
          });
        });
      });
    });
  });
  return m;
}

/** Stabile Serialisierung (Schlüssel sortiert, undefined ausgelassen) */
function stabil(v: unknown): string {
  if (v === undefined) return 'u';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stabil).join(',')}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stabil(o[k])}`).join(',')}}`;
}

const gleich = (a: Eintrag | undefined, b: Eintrag | undefined) =>
  a === b || (!!a && !!b && a.parent === b.parent && stabil(a.daten) === stabil(b.daten));

export function zusammenfuehren(basis: Leistungsverzeichnis, meins: Leistungsverzeichnis, fremd: Leistungsverzeichnis): MergeErgebnis {
  const B = zerlegen(basis), M = zerlegen(meins), F = zerlegen(fremd);
  const ergebnis = new Map<string, Eintrag>();
  const konflikte: Konflikt[] = [];
  let uebernommen = 0;
  const schluessel = new Set([...B.keys(), ...M.keys(), ...F.keys()]);

  for (const k of schluessel) {
    const b = B.get(k), m = M.get(k), f = F.get(k);
    let wahl: Eintrag | undefined;
    if (gleich(m, b)) wahl = f;
    else if (gleich(f, b)) { wahl = m; uebernommen++; }
    else if (gleich(m, f)) wahl = f;
    else {
      // Beide Seiten haben geändert
      const e = (m ?? f ?? b)!;
      if (!f) {
        // fremd gelöscht, ich geändert: meine Änderung behalten (nichts geht verloren)
        wahl = m;
        konflikte.push({ schluessel: k, art: e.art, bezeichnung: e.bezeichnung, grund: 'fremd-geloescht' });
      } else if (!m) {
        wahl = f;
        konflikte.push({ schluessel: k, art: e.art, bezeichnung: e.bezeichnung, grund: 'selbst-geloescht' });
      } else {
        wahl = f;
        konflikte.push({ schluessel: k, art: e.art, bezeichnung: e.bezeichnung, grund: 'beide-geaendert' });
      }
    }
    if (wahl) ergebnis.set(k, wahl);
  }

  // Fehlende Eltern ergänzen (z.B. fremd hat ULG gelöscht, ich habe darin eine Position geändert)
  let geaendert = true;
  while (geaendert) {
    geaendert = false;
    for (const e of [...ergebnis.values()]) {
      if (e.parent && !ergebnis.has(e.parent)) {
        const eltern = M.get(e.parent) ?? B.get(e.parent) ?? F.get(e.parent);
        if (eltern) {
          ergebnis.set(e.parent, eltern);
          if (!konflikte.some((x) => x.schluessel === e.parent)) {
            konflikte.push({ schluessel: e.parent, art: eltern.art, bezeichnung: eltern.bezeichnung, grund: 'fremd-geloescht' });
          }
          geaendert = true;
        }
      }
    }
  }
  return { ...aufbauen(ergebnis), konflikte, uebernommen };
}

function aufbauen(m: Map<string, Eintrag>): { lv: Leistungsverzeichnis; hinweise: string[] } {
  const kinder = new Map<string, [string, Eintrag][]>();
  for (const [k, e] of m) {
    if (e.art === 'kopf') continue;
    const l = kinder.get(e.parent) ?? [];
    l.push([k, e]);
    kinder.set(e.parent, l);
  }
  const sortiert = (parent: string) => (kinder.get(parent) ?? []).sort((a, b) => a[1].index - b[1].index);
  const hinweise: string[] = [];
  const nachNr = <T extends { nr: string }>(xs: T[], wo: string): T[] => {
    xs.sort((a, b) => a.nr.localeCompare(b.nr));
    for (let i = 1; i < xs.length; i++) if (xs[i]!.nr === xs[i - 1]!.nr) hinweise.push(`Nummer ${wo}${xs[i]!.nr} ist doppelt vergeben – bitte umnummerieren.`);
    return xs;
  };

  const kenndaten: Record<string, unknown> = {};
  for (const [k, e] of m) if (k.startsWith('kd:')) kenndaten[k.slice(3)] = e.daten.v;
  const lv = {
    ...structuredClone(m.get('kopf')!.daten),
    kenndaten: structuredClone(kenndaten),
    leistungsgruppen: nachNr(sortiert('').map(([k, e]): Leistungsgruppe => {
      const lgNr = String(e.daten.nr);
      return {
        ...(structuredClone(e.daten) as Omit<Leistungsgruppe, 'ulgs'>),
        ulgs: nachNr(sortiert(k).map(([ku, eu]): Unterleistungsgruppe => ({
          ...(structuredClone(eu.daten) as Omit<Unterleistungsgruppe, 'grundtexte'>),
          grundtexte: nachNr(sortiert(ku).map(([kg, eg]): Grundtextnummer => {
            const positionen = sortiert(kg).map(([, ep]) => structuredClone(ep.daten) as unknown as Position);
            positionen.sort((a, b) => (a.ftnr ?? '').localeCompare(b.ftnr ?? ''));
            for (let i = 1; i < positionen.length; i++) {
              const a = positionen[i - 1]!, b = positionen[i]!;
              if (a.ftnr && a.ftnr === b.ftnr && a.mfv === b.mfv) hinweise.push(`Position ${lgNr}${eu.daten.nr}${eg.daten.nr}${a.ftnr} ist doppelt vorhanden – bitte prüfen.`);
            }
            return { ...(structuredClone(eg.daten) as Omit<Grundtextnummer, 'positionen'>), positionen };
          }).filter((g) => g.positionen.length > 0), `${lgNr}${eu.daten.nr}`),
        })), lgNr),
      };
    }), ''),
  } as unknown as Leistungsverzeichnis;
  return { lv, hinweise };
}
