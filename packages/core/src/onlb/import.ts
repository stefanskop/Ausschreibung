/**
 * Import von ONLB-Dateien (ÖNORM A 2063, Leistungsbeschreibung / Standard-
 * leistungsbuch wie LB-HB, LB-HT, LB-VI).
 *
 * Eine ONLB enthält dieselbe Gliederung wie ein LV (LG → ULG → Grundtext →
 * Folgepositionen), aber ohne Mengen. Wir bilden sie daher auf das LV-Modell
 * mit `art: 'leistungsbuch'` ab und können dieselben Funktionen
 * (Anzeige, Suche, Export) wiederverwenden.
 */
import { child, childElements, childText, parseXml, type XmlElement } from '../xml/tree.js';
import { newId, type Leistungsverzeichnis } from '../model.js';
import { readLg } from '../onlv/import.js';

export class OnlbImportError extends Error {}

function findFirst(e: XmlElement, name: string): XmlElement | undefined {
  for (const c of childElements(e)) {
    if (c.name === name) return c;
    const f = findFirst(c, name);
    if (f) return f;
  }
  return undefined;
}

/** Findet das Element, das die LB-Kenndaten enthält (lbkennung, versionsnummer, …). */
function findLbKopf(root: XmlElement): XmlElement | undefined {
  const kennung = findParentOf(root, 'lbkennung');
  return kennung;
}

function findParentOf(e: XmlElement, name: string): XmlElement | undefined {
  for (const c of childElements(e)) {
    if (c.name === name) return e;
    const f = findParentOf(c, name);
    if (f) return f;
  }
  return undefined;
}

export function importOnlb(text: string, dateiname?: string): Leistungsverzeichnis {
  const { root, namespace, rootDeclarations } = parseXml(text);
  if (root.name !== 'onlb') {
    throw new OnlbImportError(`Keine ONLB-Datei: Wurzelelement ist <${root.name}>, erwartet <onlb>`);
  }
  const lgListe = findFirst(root, 'lg-liste');
  if (!lgListe) throw new OnlbImportError('ONLB-Datei enthält keine Leistungsgruppen (lg-liste)');

  const meta = child(root, 'metadaten');
  const kopf = child(root, 'lbkenndaten') ?? findLbKopf(root);
  // Alle übrigen Bereiche (Vorversion, Parameterlisten, Grafiken, ständige Vorbemerkungen …)
  // bleiben in Originalreihenfolge erhalten, damit der ONLB-Export verlustfrei ist.
  const kopfbereiche = childElements(root).filter((e) => e !== meta && e !== kopf && e !== lgListe);
  const kennung = kopf && childText(kopf, 'lbkennung');
  const version = kopf && childText(kopf, 'versionsnummer');
  const bezeichnung = kopf && childText(kopf, 'bezeichnung');

  return {
    id: newId('lb'),
    art: 'leistungsbuch',
    quelle: {
      format: 'ONLB',
      dateiname: dateiname ?? (meta && childText(meta, 'dateiname')),
      namespace,
      rootDeclarations,
      programmsystem: meta && childText(meta, 'programmsystem'),
      programmversion: meta && childText(meta, 'programmversion'),
      erstelltAm: meta && childText(meta, 'erstelltam'),
    },
    kenndaten: {
      lvCode: kennung ? `LB-${kennung}` : undefined,
      lvBezeichnung: bezeichnung,
      vorhaben: [kennung && `LB-${kennung}`, version && `Version ${version}`, kopf && childText(kopf, 'versionsdatum')]
        .filter(Boolean)
        .join(' · '),
    },
    leistungsbuecher: kopf ? [{ ...kopf, name: kopf.name === 'erglb' ? 'erglb' : 'lb' }] : [],
    leistungsgruppen: childElements(lgListe, 'lg').map(readLg),
    kopfbereiche,
  };
}

/** Fasst mehrere Teil-Dateien eines Leistungsbuchs (z.B. eine Datei je LG) zusammen. */
export function mergeLeistungsbuecher(teile: Leistungsverzeichnis[]): Leistungsverzeichnis {
  const [first, ...rest] = teile;
  if (!first) throw new OnlbImportError('Keine Leistungsbuch-Dateien gefunden');
  const lb = structuredClone(first);
  for (const t of rest) {
    for (const lg of t.leistungsgruppen) {
      const vorhanden = lb.leistungsgruppen.find((l) => l.nr === lg.nr);
      if (vorhanden) vorhanden.ulgs.push(...lg.ulgs.filter((u) => !vorhanden.ulgs.some((x) => x.nr === u.nr)));
      else lb.leistungsgruppen.push(lg);
    }
  }
  lb.leistungsgruppen.sort((a, b) => a.nr.localeCompare(b.nr));
  return lb;
}
