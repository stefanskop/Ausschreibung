/**
 * Auswertung von IFC-Modellen (IFC2x3, IFC4, IFC4x3) für die Mengenermittlung:
 * Bauteile mit Typ, Geschoß, Material, Eigenschaften und Mengen aus den
 * Mengensätzen (Qto_…BaseQuantities bzw. eigenen IfcElementQuantity).
 */
import { newId } from '../model.js';
import { IfcGeometrie, type Geometriemengen } from './geometrie.js';
import { istEnum, istRef, istTyp, stepLesen, type StepDatei, type StepEntitaet, type StepWert } from './step.js';

export type MengenArt = 'laenge' | 'flaeche' | 'volumen' | 'anzahl' | 'gewicht' | 'zeit';

export const MENGEN_EINHEIT: Record<MengenArt, string> = { laenge: 'm', flaeche: 'm2', volumen: 'm3', anzahl: 'Stk', gewicht: 'kg', zeit: 'h' };

export interface BimMenge { wert: number; art: MengenArt }

export interface BimElement {
  /** IFC GlobalId */
  gid: string;
  /** IFC-Klasse, z.B. „IfcWall“ */
  klasse: string;
  name?: string;
  /** Typname (IfcTypeObject) bzw. ObjectType */
  typ?: string;
  geschoss?: string;
  material?: string;
  tag?: string;
  /** Mengen je Name, z.B. „NetSideArea“ (bei Namensgleichheit „Satz.Name“) */
  mengen: Record<string, BimMenge>;
  /** Eigenschaften „Pset.Name“ → Wert als Text */
  eigenschaften: Record<string, string>;
}

export interface BimModell {
  id: string;
  dateiname: string;
  schema: string;
  programm?: string;
  projekt?: string;
  importiertAm: string;
  elemente: BimElement[];
}

/**
 * Dreiecksnetz des Modells für die 3D-Ansicht. Koordinaten in cm (ganzzahlig) relativ zu `ursprung` (m);
 * je Bauteil ein Abschnitt der Dreiecksliste.
 */
export interface BimNetz {
  ursprung: [number, number, number];
  punkte: number[];
  dreiecke: number[];
  teile: { gid: string; klasse: string; von: number; anzahl: number }[];
}

/** Kurzinfo des Modells, wird im LV gespeichert (die Bauteile liegen getrennt) */
export type BimModellInfo = Omit<BimModell, 'elemente'> & { anzahlElemente: number };

/** Bauteilklassen, die als Elemente gelesen werden (IfcElement-Untertypen und Räume) */
const ELEMENT_KLASSEN = new Set([
  'IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE', 'IFCSLAB', 'IFCSLABSTANDARDCASE', 'IFCSLABELEMENTEDCASE',
  'IFCBEAM', 'IFCBEAMSTANDARDCASE', 'IFCCOLUMN', 'IFCCOLUMNSTANDARDCASE', 'IFCDOOR', 'IFCDOORSTANDARDCASE',
  'IFCWINDOW', 'IFCWINDOWSTANDARDCASE', 'IFCROOF', 'IFCSTAIR', 'IFCSTAIRFLIGHT', 'IFCRAMP', 'IFCRAMPFLIGHT', 'IFCRAILING',
  'IFCCOVERING', 'IFCCURTAINWALL', 'IFCPLATE', 'IFCPLATESTANDARDCASE', 'IFCMEMBER', 'IFCMEMBERSTANDARDCASE',
  'IFCFOOTING', 'IFCPILE', 'IFCBUILDINGELEMENTPROXY', 'IFCCHIMNEY', 'IFCSHADINGDEVICE', 'IFCREINFORCINGBAR',
  'IFCREINFORCINGMESH', 'IFCTENDON', 'IFCFURNISHINGELEMENT', 'IFCFURNITURE', 'IFCSPACE', 'IFCEARTHWORKSFILL', 'IFCEARTHWORKSCUT',
  'IFCFLOWSEGMENT', 'IFCFLOWFITTING', 'IFCFLOWTERMINAL', 'IFCFLOWCONTROLLER', 'IFCFLOWMOVINGDEVICE', 'IFCFLOWSTORAGEDEVICE',
  'IFCENERGYCONVERSIONDEVICE', 'IFCDISTRIBUTIONCONTROLELEMENT', 'IFCPIPESEGMENT', 'IFCPIPEFITTING', 'IFCDUCTSEGMENT',
  'IFCDUCTFITTING', 'IFCCABLESEGMENT', 'IFCCABLECARRIERSEGMENT', 'IFCSANITARYTERMINAL', 'IFCAIRTERMINAL', 'IFCLIGHTFIXTURE',
  'IFCOUTLET', 'IFCSWITCHINGDEVICE', 'IFCVALVE', 'IFCPUMP', 'IFCBOILER', 'IFCSPACEHEATER', 'IFCTANK', 'IFCDISCRETEACCESSORY',
  'IFCMECHANICALFASTENER', 'IFCBUILDINGELEMENTPART', 'IFCELEMENTASSEMBLY', 'IFCTRANSPORTELEMENT', 'IFCGEOGRAPHICELEMENT',
]);

/** Schreibweise der IFC-Klassen: IFCWALLSTANDARDCASE → IfcWallStandardCase */
const KLASSEN_NAMEN = new Map<string, string>();
for (const n of ['IfcWall', 'IfcWallStandardCase', 'IfcWallElementedCase', 'IfcSlab', 'IfcSlabStandardCase', 'IfcSlabElementedCase', 'IfcBeam',
  'IfcBeamStandardCase', 'IfcColumn', 'IfcColumnStandardCase', 'IfcDoor', 'IfcDoorStandardCase', 'IfcWindow', 'IfcWindowStandardCase', 'IfcRoof',
  'IfcStair', 'IfcStairFlight', 'IfcRamp', 'IfcRampFlight', 'IfcRailing', 'IfcCovering', 'IfcCurtainWall', 'IfcPlate', 'IfcPlateStandardCase',
  'IfcMember', 'IfcMemberStandardCase', 'IfcFooting', 'IfcPile', 'IfcBuildingElementProxy', 'IfcChimney', 'IfcShadingDevice', 'IfcReinforcingBar',
  'IfcReinforcingMesh', 'IfcTendon', 'IfcFurnishingElement', 'IfcFurniture', 'IfcSpace', 'IfcEarthworksFill', 'IfcEarthworksCut', 'IfcFlowSegment',
  'IfcFlowFitting', 'IfcFlowTerminal', 'IfcFlowController', 'IfcFlowMovingDevice', 'IfcFlowStorageDevice', 'IfcEnergyConversionDevice',
  'IfcDistributionControlElement', 'IfcPipeSegment', 'IfcPipeFitting', 'IfcDuctSegment', 'IfcDuctFitting', 'IfcCableSegment',
  'IfcCableCarrierSegment', 'IfcSanitaryTerminal', 'IfcAirTerminal', 'IfcLightFixture', 'IfcOutlet', 'IfcSwitchingDevice', 'IfcValve', 'IfcPump',
  'IfcBoiler', 'IfcSpaceHeater', 'IfcTank', 'IfcDiscreteAccessory', 'IfcMechanicalFastener', 'IfcBuildingElementPart', 'IfcElementAssembly',
  'IfcTransportElement', 'IfcGeographicElement']) KLASSEN_NAMEN.set(n.toUpperCase(), n);

/** Deutsche Bezeichnungen der häufigsten Klassen für die Anzeige */
export const KLASSEN_TEXT: Record<string, string> = {
  IfcWall: 'Wand', IfcWallStandardCase: 'Wand', IfcSlab: 'Decke/Platte', IfcBeam: 'Träger', IfcColumn: 'Stütze', IfcDoor: 'Tür',
  IfcWindow: 'Fenster', IfcRoof: 'Dach', IfcStair: 'Treppe', IfcStairFlight: 'Treppenlauf', IfcRamp: 'Rampe', IfcRailing: 'Geländer',
  IfcCovering: 'Belag/Bekleidung', IfcCurtainWall: 'Vorhangfassade', IfcPlate: 'Platte', IfcMember: 'Stab', IfcFooting: 'Fundament',
  IfcPile: 'Pfahl', IfcBuildingElementProxy: 'Sonstiges Bauteil', IfcChimney: 'Kamin', IfcSpace: 'Raum', IfcFurnishingElement: 'Einrichtung',
  IfcPipeSegment: 'Rohr', IfcDuctSegment: 'Luftkanal', IfcCableSegment: 'Kabel', IfcSanitaryTerminal: 'Sanitärgegenstand',
};

/** Klasse ohne „StandardCase“ für Filter (IfcWallStandardCase → IfcWall) */
export const grundKlasse = (k: string) => k.replace(/(StandardCase|ElementedCase)$/, '');

const MENGEN_TYPEN: Record<string, { art: MengenArt; idx: number }> = {
  IFCQUANTITYLENGTH: { art: 'laenge', idx: 3 },
  IFCQUANTITYAREA: { art: 'flaeche', idx: 3 },
  IFCQUANTITYVOLUME: { art: 'volumen', idx: 3 },
  IFCQUANTITYCOUNT: { art: 'anzahl', idx: 3 },
  IFCQUANTITYWEIGHT: { art: 'gewicht', idx: 3 },
  IFCQUANTITYTIME: { art: 'zeit', idx: 3 },
};

const PRAEFIX: Record<string, number> = { MILLI: 1e-3, CENTI: 1e-2, DECI: 1e-1, KILO: 1e3 };

/** Text eines (ggf. typisierten) Werts */
function wertText(w: StepWert | undefined): string | undefined {
  if (w === null || w === undefined) return undefined;
  if (typeof w === 'string') return w;
  if (typeof w === 'number') return String(w);
  if (typeof w === 'boolean') return w ? 'ja' : 'nein';
  if (istTyp(w)) return wertText(w.wert);
  if (istEnum(w)) return w.enum;
  if (Array.isArray(w)) return w.map(wertText).filter(Boolean).join(', ');
  return undefined;
}

const zahl = (w: StepWert | undefined): number | undefined => {
  if (typeof w === 'number') return w;
  if (istTyp(w)) return zahl(w.wert);
  return undefined;
};

const refs = (w: StepWert | undefined): number[] => (Array.isArray(w) ? w.filter(istRef).map((r) => r.ref) : istRef(w) ? [w.ref] : []);

/** Rundet für die Ablage (mm-genau bei Längen, 4 Stellen sonst) */
const glatt = (x: number) => Math.round(x * 1e4) / 1e4;

export function ifcLesen(text: string, dateiname: string): BimModell {
  return ifcLesenMitNetz(text, dateiname, false).modell;
}

/** Liest das Modell und – auf Wunsch – das Dreiecksnetz für die 3D-Ansicht */
export function ifcLesenMitNetz(text: string, dateiname: string, mitNetz = true): { modell: BimModell; netz?: BimNetz } {
  const d: StepDatei = stepLesen(text);
  if (!/^IFC/.test(d.schema)) throw new Error(`Schema „${d.schema || 'unbekannt'}“ ist kein IFC-Schema.`);
  const e = d.entitaeten;
  const get = (id: number | undefined) => (id === undefined ? undefined : e.get(id));

  // Einheiten (Projektvorgaben) → Faktor auf m, m², m³, kg
  const faktor: Record<MengenArt, number> = { laenge: 1, flaeche: 1, volumen: 1, anzahl: 1, gewicht: 1, zeit: 1 };
  let projekt: string | undefined;
  for (const x of e.values()) {
    if (x.typ !== 'IFCPROJECT') continue;
    projekt = wertText(x.args[5]) || wertText(x.args[2]) || undefined;
    const ua = get(refs(x.args[8])[0]);
    for (const u of refs(ua?.args[0]).map(get)) {
      if (u?.typ !== 'IFCSIUNIT') continue;
      const art = istEnum(u.args[1]) ? u.args[1].enum : '';
      const p = istEnum(u.args[2]) ? PRAEFIX[u.args[2].enum] ?? 1 : 1;
      if (art === 'LENGTHUNIT') faktor.laenge = p;
      if (art === 'AREAUNIT') faktor.flaeche = p * p;
      if (art === 'VOLUMEUNIT') faktor.volumen = p * p * p;
      if (art === 'MASSUNIT') faktor.gewicht = (istEnum(u.args[2]) && u.args[2].enum === 'KILO') ? 1 : p / 1000;
    }
    break;
  }
  // Masseneinheit ohne Präfix ist Gramm
  if (![...e.values()].some((u) => u.typ === 'IFCSIUNIT' && istEnum(u.args[1]) && u.args[1].enum === 'MASSUNIT')) faktor.gewicht = 1;

  const elemente = new Map<number, BimElement>();
  for (const x of e.values()) {
    if (!ELEMENT_KLASSEN.has(x.typ)) continue;
    const gid = wertText(x.args[0]);
    if (!gid) continue;
    elemente.set(x.id, {
      gid,
      klasse: KLASSEN_NAMEN.get(x.typ) ?? x.typ,
      name: wertText(x.args[2]),
      typ: wertText(x.args[4]),
      tag: x.typ === 'IFCSPACE' ? undefined : wertText(x.args[7]),
      mengen: {},
      eigenschaften: {},
    });
  }

  const name = (x: StepEntitaet | undefined) => (x ? wertText(x.args[2]) : undefined);
  /** Geschoß einer räumlichen Struktur (Raum → Geschoß über Aggregation) */
  const eltern = new Map<number, number>();
  for (const x of e.values()) {
    if (x.typ === 'IFCRELAGGREGATES') for (const k of refs(x.args[5])) eltern.set(k, refs(x.args[4])[0]!);
  }
  const geschossVon = (id: number | undefined): string | undefined => {
    for (let i = 0, cur = id; cur !== undefined && i < 10; i++, cur = eltern.get(cur)) {
      const s = get(cur);
      if (s?.typ === 'IFCBUILDINGSTOREY') return name(s) ?? wertText(s.args[3]);
    }
    return undefined;
  };

  const eigenschaftenAus = (def: StepEntitaet | undefined, el: BimElement, ueberschreiben: boolean) => {
    if (!def) return;
    const satz = wertText(def.args[2]) ?? '';
    if (def.typ === 'IFCPROPERTYSET') {
      for (const p of refs(def.args[4]).map(get)) {
        if (!p) continue;
        const n = wertText(p.args[0]);
        if (!n) continue;
        let v: string | undefined;
        if (p.typ === 'IFCPROPERTYSINGLEVALUE') v = wertText(p.args[2]);
        else if (p.typ === 'IFCPROPERTYENUMERATEDVALUE') v = wertText(p.args[2]);
        else if (p.typ === 'IFCPROPERTYLISTVALUE') v = wertText(p.args[2]);
        if (v === undefined || v === '') continue;
        const k = `${satz}.${n}`;
        if (ueberschreiben || !(k in el.eigenschaften)) el.eigenschaften[k] = v;
      }
    } else if (def.typ === 'IFCELEMENTQUANTITY') {
      for (const q of refs(def.args[5]).map(get)) {
        const t = q && MENGEN_TYPEN[q.typ];
        if (!q || !t) continue;
        const n = wertText(q.args[0]);
        const v = zahl(q.args[t.idx]);
        if (!n || v === undefined) continue;
        // Mengen mit eigener Einheit (Arg 2) gelten unverändert, sonst Projekteinheit
        const f = q.args[2] === null ? faktor[t.art] : 1;
        const m: BimMenge = { wert: glatt(v * f), art: t.art };
        const vorhanden = el.mengen[n];
        if (vorhanden && (vorhanden.wert !== m.wert || vorhanden.art !== m.art)) el.mengen[`${satz}.${n}`] = m;
        else if (!vorhanden || ueberschreiben) el.mengen[n] = m;
      }
    }
  };

  const typen = new Map<number, number>();
  for (const x of e.values()) {
    switch (x.typ) {
      case 'IFCRELCONTAINEDINSPATIALSTRUCTURE': {
        const g = geschossVon(refs(x.args[5])[0]);
        for (const id of refs(x.args[4])) { const el = elemente.get(id); if (el && g) el.geschoss = g; }
        break;
      }
      case 'IFCRELDEFINESBYTYPE':
        for (const id of refs(x.args[4])) typen.set(id, refs(x.args[5])[0]!);
        break;
      case 'IFCRELASSOCIATESMATERIAL': {
        const m = materialName(get(refs(x.args[5])[0]), get);
        if (m) for (const id of refs(x.args[4])) { const el = elemente.get(id); if (el) el.material = m; }
        break;
      }
      default:
    }
  }
  // Räume liegen meist über Aggregation im Geschoß
  for (const [id, el] of elemente) if (!el.geschoss) el.geschoss = geschossVon(eltern.get(id));

  // Typen: Name und Eigenschaftssätze des Typs (Exemplarwerte haben Vorrang)
  for (const [id, tid] of typen) {
    const el = elemente.get(id);
    const t = get(tid);
    if (!el || !t) continue;
    const tn = wertText(t.args[2]);
    if (tn) el.typ = tn;
    for (const def of refs(t.args[5]).map(get)) eigenschaftenAus(def, el, false);
  }
  for (const x of e.values()) {
    if (x.typ !== 'IFCRELDEFINESBYPROPERTIES') continue;
    const def = get(refs(x.args[5])[0]);
    for (const id of refs(x.args[4])) { const el = elemente.get(id); if (el) eigenschaftenAus(def, el, true); }
  }
  // Mengen aus der Geometrie (Body-Darstellung), je Bauteil und je Teil (IfcShapeAspect)
  const geo = new IfcGeometrie(get, faktor.laenge);
  const aspekte = new Map<number, { name: string; reps: number[] }[]>();
  for (const x of e.values()) {
    if (x.typ !== 'IFCSHAPEASPECT') continue;
    const pds = refs(x.args[4])[0];
    const n = wertText(x.args[1]);
    if (pds === undefined || !n) continue;
    const l = aspekte.get(pds) ?? [];
    l.push({ name: n, reps: refs(x.args[0]) });
    aspekte.set(pds, l);
  }
  const items = (repIds: number[]) => repIds.map(get)
    .filter((r) => r?.typ === 'IFCSHAPEREPRESENTATION' && /^(body|facetation|)$/i.test(wertText(r.args[1]) ?? ''))
    .flatMap((r) => refs(r!.args[3]).map(get));
  const setzen = (el: BimElement, g: Geometriemengen, zusatz = '') => {
    const m = (k: string, wert: number, art: MengenArt) => { if (wert > 1e-9) el.mengen[`${k}${zusatz}`] = { wert: glatt(wert), art }; };
    m('Volumen', g.volumen, 'volumen');
    if (!zusatz) {
      m('Oberfläche', g.oberflaeche, 'flaeche');
      m('Grundfläche', g.grundflaeche, 'flaeche');
      m('Seitenfläche', g.seitenflaeche, 'flaeche');
      m('Länge', g.laenge, 'laenge');
      m('Breite', g.breite, 'laenge');
      m('Höhe', g.hoehe, 'laenge');
    } else {
      m('Seitenfläche', g.seitenflaeche, 'flaeche');
      m('Grundfläche', g.grundflaeche, 'flaeche');
    }
  };
  const roh: { gid: string; klasse: string; punkte: number[]; dreiecke: number[] }[] = [];
  /** Bauteile, deren Körper nur aus Extrusionen besteht (Öffnungen sind darin nicht ausgeschnitten) */
  const extrudiert = new Map<number, Geometriemengen>();
  const NUR_EXTRUSION = new Set(['IFCEXTRUDEDAREASOLID', 'IFCBOOLEANCLIPPINGRESULT', 'IFCBOOLEANRESULT']);
  for (const [id, el] of elemente) {
    const x = e.get(id)!;
    const pdsId = refs(x.args[6])[0];
    const pds = get(pdsId);
    if (!pds) continue;
    const platz = geo.platzierung(refs(x.args[5])[0]);
    try {
      const body = items(refs(pds.args[2]));
      const g = geo.mengen(body, platz);
      if (g) setzen(el, g);
      if (g && body.length && body.every((b) => b && NUR_EXTRUSION.has(b.typ))) extrudiert.set(id, g);
      if (mitNetz) { const n = geo.dreiecke(body, platz); if (n.dreiecke.length) roh.push({ gid: el.gid, klasse: el.klasse, ...n }); }
      const asp = aspekte.get(pdsId!) ?? [];
      if (asp.length >= 1) {
        const summe = new Map<string, Geometriemengen>();
        for (const a of asp) {
          const ga = geo.mengen(items(a.reps), platz);
          if (!ga) continue;
          const v = summe.get(a.name);
          summe.set(a.name, v ? { ...v, volumen: v.volumen + ga.volumen, seitenflaeche: v.seitenflaeche + ga.seitenflaeche, grundflaeche: v.grundflaeche + ga.grundflaeche } : ga);
        }
        for (const [n, ga] of summe) setzen(el, ga, ` ${n}`);
        if (summe.size > 1) {
          // Mehrschichtige Bauteile: Ansichts- und Grundfläche einer Schicht, nicht die Summe
          const max = (f: (x: Geometriemengen) => number) => Math.max(...[...summe.values()].map(f));
          if (g) setzen(el, { ...g, grundflaeche: max((x) => x.grundflaeche), seitenflaeche: max((x) => x.seitenflaeche) });
        }
      }
    } catch { /* Geometrie nicht auswertbar: Mengen fehlen nur */ }
  }
  for (const el of elemente.values()) el.mengen['Anzahl'] ??= { wert: 1, art: 'anzahl' };

  // Öffnungen (IfcRelVoidsElement) bei Extrusionskörpern abziehen: Fläche = Länge × Höhe der Öffnung,
  // Volumen = Fläche × Bauteildicke, Oberfläche − 2 × Fläche + Leibungen (Umfang × Dicke)
  const oeffnungen = new Map<number, Geometriemengen[]>();
  for (const x of e.values()) {
    if (x.typ !== 'IFCRELVOIDSELEMENT') continue;
    const wand = refs(x.args[4])[0];
    const oe = get(refs(x.args[5])[0]);
    if (wand === undefined || !oe || !extrudiert.has(wand)) continue;
    try {
      const pds = get(refs(oe.args[6])[0]);
      const g = pds && geo.mengen(items(refs(pds.args[2])), geo.platzierung(refs(oe.args[5])[0]));
      if (g) oeffnungen.set(wand, [...(oeffnungen.get(wand) ?? []), g]);
    } catch { /* Öffnung nicht auswertbar */ }
  }
  for (const [id, liste] of oeffnungen) {
    const el = elemente.get(id)!;
    const w = extrudiert.get(id)!;
    const dicke = w.breite;
    let flaeche = 0, volumen = 0, leibung = 0;
    for (const o of liste) {
      const a = o.laenge * o.hoehe;
      flaeche += a;
      volumen += a * Math.min(o.breite || dicke, dicke);
      leibung += 2 * (o.laenge + o.hoehe) * dicke;
    }
    const setz = (k: string, wert: number, art: MengenArt) => { if (wert > 1e-9) el.mengen[k] = { wert: glatt(wert), art }; else delete el.mengen[k]; };
    if (el.mengen['Volumen']) { setz('Volumen brutto', w.volumen, 'volumen'); setz('Volumen', w.volumen - volumen, 'volumen'); }
    if (el.mengen['Seitenfläche']) { setz('Seitenfläche brutto', w.seitenflaeche, 'flaeche'); setz('Seitenfläche', w.seitenflaeche - flaeche, 'flaeche'); }
    if (el.mengen['Oberfläche']) setz('Oberfläche', w.oberflaeche - 2 * flaeche + leibung, 'flaeche');
    setz('Öffnungsfläche', flaeche, 'flaeche');
    el.mengen['Öffnungen'] = { wert: liste.length, art: 'anzahl' };
  }

  for (const el of elemente.values()) if (!el.material) {
    const m = el.eigenschaften['Pset_MaterialCommon.Name'] ?? Object.entries(el.eigenschaften).find(([k]) => /\.(Material|Baustoff)$/i.test(k))?.[1];
    if (m) el.material = m;
  }

  const modell: BimModell = {
    id: newId('bim'),
    dateiname,
    schema: d.schema,
    programm: d.programm,
    projekt,
    importiertAm: new Date().toISOString(),
    elemente: [...elemente.values()],
  };
  return { modell, ...(mitNetz ? { netz: netzPacken(roh) } : {}) };
}

/** Netz kompakt ablegen: ganzzahlige cm relativ zum kleinsten Punkt, gleiche Punkte je Bauteil zusammengefasst */
function netzPacken(roh: { gid: string; klasse: string; punkte: number[]; dreiecke: number[] }[]): BimNetz {
  let mx = Infinity, my = Infinity, mz = Infinity;
  for (const r of roh) for (let i = 0; i < r.punkte.length; i += 3) { mx = Math.min(mx, r.punkte[i]!); my = Math.min(my, r.punkte[i + 1]!); mz = Math.min(mz, r.punkte[i + 2]!); }
  if (!Number.isFinite(mx)) mx = my = mz = 0;
  const netz: BimNetz = { ursprung: [mx, my, mz], punkte: [], dreiecke: [], teile: [] };
  for (const r of roh) {
    const karte = new Map<string, number>();
    const von = netz.dreiecke.length;
    const idx = (i: number) => {
      const x = Math.round((r.punkte[i * 3]! - mx) * 100), y = Math.round((r.punkte[i * 3 + 1]! - my) * 100), z = Math.round((r.punkte[i * 3 + 2]! - mz) * 100);
      const k = `${x},${y},${z}`;
      let n = karte.get(k);
      if (n === undefined) { n = netz.punkte.length / 3; netz.punkte.push(x, y, z); karte.set(k, n); }
      return n;
    };
    for (let t = 0; t < r.dreiecke.length; t += 3) {
      const a = idx(r.dreiecke[t]!), b = idx(r.dreiecke[t + 1]!), c = idx(r.dreiecke[t + 2]!);
      if (a !== b && b !== c && a !== c) netz.dreiecke.push(a, b, c);
    }
    if (netz.dreiecke.length > von) netz.teile.push({ gid: r.gid, klasse: r.klasse, von, anzahl: netz.dreiecke.length - von });
  }
  return netz;
}

function materialName(m: StepEntitaet | undefined, get: (id: number | undefined) => StepEntitaet | undefined, tiefe = 0): string | undefined {
  if (!m || tiefe > 4) return undefined;
  const t = (w: StepWert | undefined) => wertText(w);
  switch (m.typ) {
    case 'IFCMATERIAL': return t(m.args[0]);
    case 'IFCMATERIALLAYERSETUSAGE': return materialName(get(refs(m.args[0])[0]), get, tiefe + 1);
    case 'IFCMATERIALLAYERSET': return t(m.args[1]) ?? refs(m.args[0]).map((id) => materialName(get(id), get, tiefe + 1)).filter(Boolean).join(' / ');
    case 'IFCMATERIALLAYER': return materialName(get(refs(m.args[0])[0]), get, tiefe + 1);
    case 'IFCMATERIALLIST': return refs(m.args[0]).map((id) => materialName(get(id), get, tiefe + 1)).filter(Boolean).join(' / ');
    case 'IFCMATERIALCONSTITUENTSET': return t(m.args[0]) ?? refs(m.args[2]).map((id) => materialName(get(id), get, tiefe + 1)).filter(Boolean).join(' / ');
    case 'IFCMATERIALCONSTITUENT': return materialName(get(refs(m.args[2])[0]), get, tiefe + 1);
    case 'IFCMATERIALPROFILESETUSAGE': return materialName(get(refs(m.args[0])[0]), get, tiefe + 1);
    case 'IFCMATERIALPROFILESET': return t(m.args[0]) ?? refs(m.args[2]).map((id) => materialName(get(id), get, tiefe + 1)).filter(Boolean).join(' / ');
    case 'IFCMATERIALPROFILE': return materialName(get(refs(m.args[2])[0]), get, tiefe + 1);
    default: return undefined;
  }
}

export function bimModellInfo(m: BimModell): BimModellInfo {
  const { elemente, ...rest } = m;
  return { ...rest, anzahlElemente: elemente.length };
}
