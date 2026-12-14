/**
 * Mengen aus der IFC-Geometrie, wenn das Modell keine Mengensätze enthält:
 * Volumen und Flächen aus Flächenmodellen (Tessellierung, Facetten-BREP) über
 * den Gaußschen Satz, Extrusionskörper über Profilfläche × Tiefe. Länge,
 * Breite und Höhe aus dem kleinsten achsparallelen Rechteck im Grundriss.
 */
import earcut from 'earcut';
import { istRef, type StepEntitaet, type StepWert } from './step.js';

type V3 = [number, number, number];
/** Affine Abbildung: Spalten x, y, z, Ursprung */
type M = [V3, V3, V3, V3];

const I: M = [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => { const n = norm(a) || 1; return mul(a, 1 / n); };
const anwenden = (m: M, p: V3): V3 => add(add(add(mul(m[0], p[0]), mul(m[1], p[1])), mul(m[2], p[2])), m[3]);
const richtung = (m: M, p: V3): V3 => add(add(mul(m[0], p[0]), mul(m[1], p[1])), mul(m[2], p[2]));
const verketten = (a: M, b: M): M => [richtung(a, b[0]), richtung(a, b[1]), richtung(a, b[2]), anwenden(a, b[3])];

/** Ein Flächenstück: äußere Schleife und Löcher (Punkte im Weltsystem) */
interface Flaeche { aussen: V3[]; loecher: V3[][] }

export interface Geometriemengen {
  volumen: number;
  oberflaeche: number;
  grundflaeche: number;
  seitenflaeche: number;
  laenge: number;
  breite: number;
  hoehe: number;
}

export class IfcGeometrie {
  private placementCache = new Map<number, M>();

  constructor(private get: (id: number | undefined) => StepEntitaet | undefined, private laengenFaktor = 1) {}

  private ref(w: StepWert | undefined) { return istRef(w) ? this.get(w.ref) : undefined; }
  private zahlen(w: StepWert | undefined): number[] { return Array.isArray(w) ? w.map((x) => (typeof x === 'number' ? x : 0)) : []; }

  private punkt(e: StepEntitaet | undefined): V3 {
    const c = this.zahlen(e?.args[0]);
    return [(c[0] ?? 0) * this.laengenFaktor, (c[1] ?? 0) * this.laengenFaktor, (c[2] ?? 0) * this.laengenFaktor];
  }
  private richtung(e: StepEntitaet | undefined, std: V3): V3 {
    if (!e) return std;
    const c = this.zahlen(e.args[0]);
    return unit([c[0] ?? 0, c[1] ?? 0, c[2] ?? 0]);
  }

  /** IfcAxis2Placement3D / 2D → Matrix */
  achse(e: StepEntitaet | undefined): M {
    if (!e) return I;
    const o = this.punkt(this.ref(e.args[0]));
    if (e.typ === 'IFCAXIS2PLACEMENT2D') {
      const x = this.richtung(this.ref(e.args[1]), [1, 0, 0]);
      const xx: V3 = unit([x[0], x[1], 0]);
      return [xx, [-xx[1], xx[0], 0], [0, 0, 1], o];
    }
    const z = this.richtung(this.ref(e.args[1]), [0, 0, 1]);
    let x = this.richtung(this.ref(e.args[2]), Math.abs(z[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]);
    x = unit(sub(x, mul(z, dot(x, z))));
    if (norm(x) < 1e-9) x = Math.abs(z[0]) < 0.9 ? unit(cross([0, 1, 0], z)) : unit(cross(z, [0, 0, 1]));
    return [x, cross(z, x), z, o];
  }

  /** IfcLocalPlacement-Kette → Weltmatrix */
  platzierung(id: number | undefined): M {
    if (id === undefined) return I;
    const c = this.placementCache.get(id);
    if (c) return c;
    const e = this.get(id);
    let m = I;
    if (e?.typ === 'IFCLOCALPLACEMENT') {
      const rel = istRef(e.args[0]) ? this.platzierung(e.args[0].ref) : I;
      m = verketten(rel, this.achse(this.ref(e.args[1])));
    }
    this.placementCache.set(id, m);
    return m;
  }

  /** IfcCartesianTransformationOperator3D(nonUniform) → Matrix */
  private operator(e: StepEntitaet | undefined): M {
    if (!e) return I;
    const x = this.richtung(this.ref(e.args[0]), [1, 0, 0]);
    const y0 = this.richtung(this.ref(e.args[1]), [0, 1, 0]);
    const o = this.punkt(this.ref(e.args[2]));
    const s = typeof e.args[3] === 'number' ? e.args[3] : 1;
    const z = this.richtung(this.ref(e.args[4]), unit(cross(x, y0)));
    const s2 = typeof e.args[5] === 'number' ? e.args[5] : s;
    const s3 = typeof e.args[6] === 'number' ? e.args[6] : s;
    return [mul(x, s), mul(y0, s2), mul(z, s3), o];
  }

  /** Flächen eines Darstellungselements im System m */
  flaechen(item: StepEntitaet | undefined, m: M, aus: Flaeche[], volumen: { v: number }, tiefe = 0): void {
    if (!item || tiefe > 6) return;
    const a = item.args;
    switch (item.typ) {
      case 'IFCPOLYGONALFACESET':
      case 'IFCTRIANGULATEDFACESET': {
        const liste = this.ref(a[0]);
        const roh = Array.isArray(liste?.args[0]) ? liste!.args[0] : [];
        const pts: V3[] = roh.map((p) => { const c = this.zahlen(p); return anwenden(m, [(c[0] ?? 0) * this.laengenFaktor, (c[1] ?? 0) * this.laengenFaktor, (c[2] ?? 0) * this.laengenFaktor]); });
        const pn = this.zahlen(item.typ === 'IFCPOLYGONALFACESET' ? a[3] : a[4]);
        const p = (i: number) => pts[(pn.length ? pn[i - 1]! : i) - 1]!;
        if (item.typ === 'IFCTRIANGULATEDFACESET') {
          for (const t of Array.isArray(a[3]) ? a[3] : []) { const ix = this.zahlen(t); if (ix.length === 3) aus.push({ aussen: ix.map(p), loecher: [] }); }
        } else {
          for (const f of (Array.isArray(a[2]) ? a[2] : []).map((r) => this.ref(r))) {
            if (!f) continue;
            const aussen = this.zahlen(f.args[0]).map(p);
            const loecher = f.typ === 'IFCINDEXEDPOLYGONALFACEWITHVOIDS' && Array.isArray(f.args[1]) ? f.args[1].map((l) => this.zahlen(l).map(p)) : [];
            if (aussen.every(Boolean)) aus.push({ aussen, loecher });
          }
        }
        return;
      }
      case 'IFCFACETEDBREP':
      case 'IFCFACETEDBREPWITHVOIDS':
      case 'IFCMANIFOLDSOLIDBREP': {
        const schalen = [this.ref(a[0]), ...(Array.isArray(a[1]) ? a[1].map((r) => this.ref(r)) : [])];
        for (const sh of schalen) this.flaechen(sh, m, aus, volumen, tiefe + 1);
        return;
      }
      case 'IFCCLOSEDSHELL':
      case 'IFCOPENSHELL':
      case 'IFCCONNECTEDFACESET':
      case 'IFCSHELLBASEDSURFACEMODEL':
      case 'IFCFACEBASEDSURFACEMODEL': {
        for (const f of (Array.isArray(a[0]) ? a[0] : []).map((r) => this.ref(r))) this.flaechen(f, m, aus, volumen, tiefe + 1);
        return;
      }
      case 'IFCFACE':
      case 'IFCFACESURFACE':
      case 'IFCADVANCEDFACE': {
        let aussen: V3[] | undefined;
        const loecher: V3[][] = [];
        for (const b of (Array.isArray(a[0]) ? a[0] : []).map((r) => this.ref(r))) {
          const loop = this.ref(b?.args[0]);
          if (loop?.typ !== 'IFCPOLYLOOP') continue;
          let pts = (Array.isArray(loop.args[0]) ? loop.args[0] : []).map((r) => anwenden(m, this.punkt(this.ref(r))));
          if (b!.args[1] === false) pts = pts.reverse();
          if (b!.typ === 'IFCFACEOUTERBOUND' || !aussen) { if (aussen) loecher.push(aussen); aussen = pts; } else loecher.push(pts);
        }
        if (aussen) aus.push({ aussen, loecher });
        return;
      }
      case 'IFCMAPPEDITEM': {
        const map = this.ref(a[0]);
        const ziel = this.operator(this.ref(a[1]));
        const ursprung = this.achse(this.ref(map?.args[0]));
        const rep = this.ref(map?.args[1]);
        const mm = verketten(m, verketten(ziel, ursprung));
        for (const it of (Array.isArray(rep?.args[3]) ? rep!.args[3] : []).map((r) => this.ref(r))) this.flaechen(it, mm, aus, volumen, tiefe + 1);
        return;
      }
      case 'IFCEXTRUDEDAREASOLID': {
        const profil = this.profil(this.ref(a[0]));
        if (!profil) return;
        const pm = verketten(m, this.achse(this.ref(a[1])));
        const d = this.richtung(this.ref(a[2]), [0, 0, 1]);
        const tiefeExtr = (typeof a[3] === 'number' ? a[3] : 0) * this.laengenFaktor;
        const unten = profil.map((q) => anwenden(pm, q));
        const oben = profil.map((q) => anwenden(pm, add(q, mul(d, tiefeExtr))));
        aus.push({ aussen: [...unten].reverse(), loecher: [] });
        aus.push({ aussen: oben, loecher: [] });
        for (let i = 0; i < unten.length; i++) {
          const j = (i + 1) % unten.length;
          aus.push({ aussen: [unten[i]!, unten[j]!, oben[j]!, oben[i]!], loecher: [] });
        }
        return;
      }
      case 'IFCBOOLEANCLIPPINGRESULT':
      case 'IFCBOOLEANRESULT':
        // Näherung: erster Operand (Abzüge durch Schnitte werden nicht gerechnet)
        this.flaechen(this.ref(a[1]), m, aus, volumen, tiefe + 1);
        return;
      default:
    }
  }

  /** Profil als geschlossener Polygonzug (z=0) im Profilsystem */
  private profil(p: StepEntitaet | undefined): V3[] | undefined {
    if (!p) return undefined;
    const a = p.args;
    const lf = this.laengenFaktor;
    const pos = () => this.achse(this.ref(a[2]));
    switch (p.typ) {
      case 'IFCRECTANGLEPROFILEDEF':
      case 'IFCROUNDEDRECTANGLEPROFILEDEF': {
        const x = (typeof a[3] === 'number' ? a[3] : 0) * lf / 2;
        const y = (typeof a[4] === 'number' ? a[4] : 0) * lf / 2;
        const m = pos();
        return ([[-x, -y, 0], [x, -y, 0], [x, y, 0], [-x, y, 0]] as V3[]).map((q) => anwenden(m, q));
      }
      case 'IFCCIRCLEPROFILEDEF': {
        const r = (typeof a[3] === 'number' ? a[3] : 0) * lf;
        const m = pos();
        return Array.from({ length: 48 }, (_, i) => anwenden(m, [r * Math.cos((i / 48) * 2 * Math.PI), r * Math.sin((i / 48) * 2 * Math.PI), 0]));
      }
      case 'IFCARBITRARYCLOSEDPROFILEDEF':
      case 'IFCARBITRARYPROFILEDEFWITHVOIDS':
        return this.kurve(this.ref(a[2]));
      default:
        return undefined;
    }
  }

  private kurve(c: StepEntitaet | undefined): V3[] | undefined {
    if (!c) return undefined;
    if (c.typ === 'IFCPOLYLINE') {
      const pts = (Array.isArray(c.args[0]) ? c.args[0] : []).map((r) => this.punkt(this.ref(r)));
      if (pts.length > 1 && norm(sub(pts[0]!, pts[pts.length - 1]!)) < 1e-9) pts.pop();
      return pts;
    }
    if (c.typ === 'IFCINDEXEDPOLYCURVE') {
      const liste = this.ref(c.args[0]);
      const pts = (Array.isArray(liste?.args[0]) ? liste!.args[0] : []).map((p) => { const z = this.zahlen(p); return [(z[0] ?? 0) * this.laengenFaktor, (z[1] ?? 0) * this.laengenFaktor, (z[2] ?? 0) * this.laengenFaktor] as V3; });
      if (pts.length > 1 && norm(sub(pts[0]!, pts[pts.length - 1]!)) < 1e-9) pts.pop();
      return pts;
    }
    if (c.typ === 'IFCCOMPOSITECURVE') {
      const out: V3[] = [];
      for (const s of (Array.isArray(c.args[0]) ? c.args[0] : []).map((r) => this.ref(r))) {
        const k = this.kurve(this.ref(s?.args[2]));
        if (k) out.push(...k);
      }
      return out.length ? out : undefined;
    }
    return undefined;
  }

  /** Dreiecksnetz für die 3D-Ansicht: Eckpunkte (x, y, z hintereinander) und Dreiecke (Indizes) */
  dreiecke(items: (StepEntitaet | undefined)[], m: M): { punkte: number[]; dreiecke: number[] } {
    const fl: Flaeche[] = [];
    const vol = { v: 0 };
    for (const it of items) this.flaechen(it, m, fl, vol);
    const punkte: number[] = [];
    const dreiecke: number[] = [];
    for (const f of fl) {
      if (f.aussen.length < 3) continue;
      const basis = punkte.length / 3;
      if (f.aussen.length === 3 && !f.loecher.length) {
        for (const p of f.aussen) punkte.push(p[0], p[1], p[2]);
        dreiecke.push(basis, basis + 1, basis + 2);
        continue;
      }
      // In die Ebene projizieren (größte Normalenkomponente weglassen) und triangulieren
      const n = vektorflaeche(f.aussen);
      const ax = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
      const [u, v] = ax === 0 ? [1, 2] : ax === 1 ? [2, 0] : [0, 1];
      const alle = [f.aussen, ...f.loecher];
      const flach: number[] = [];
      const loecher: number[] = [];
      for (const [i, ring] of alle.entries()) {
        if (i > 0) loecher.push(flach.length / 2);
        for (const p of ring) { flach.push(p[u]!, p[v]!); punkte.push(p[0], p[1], p[2]); }
      }
      for (const i of earcut(flach, loecher.length ? loecher : undefined, 2)) dreiecke.push(basis + i);
    }
    return { punkte, dreiecke };
  }

  /** Mengen aus einer Liste von Darstellungselementen (Platzierung m) */
  mengen(items: (StepEntitaet | undefined)[], m: M): Geometriemengen | undefined {
    const fl: Flaeche[] = [];
    const vol = { v: 0 };
    for (const it of items) this.flaechen(it, m, fl, vol);
    if (!fl.length) return undefined;
    return auswerten(fl);
  }
}

/** Flächenvektor (Newell) eines Polygons */
function vektorflaeche(p: V3[]): V3 {
  let n: V3 = [0, 0, 0];
  for (let i = 0; i < p.length; i++) n = add(n, cross(p[i]!, p[(i + 1) % p.length]!));
  return mul(n, 0.5);
}

function auswerten(fl: Flaeche[]): Geometriemengen {
  let volumen = 0;
  let oberflaeche = 0;
  let grund = 0;
  const alle: V3[] = [];
  const kanten: [V3, V3][] = [];
  const vektoren: V3[] = [];
  for (const f of fl) {
    let a = vektorflaeche(f.aussen);
    for (const l of f.loecher) a = sub(a, vektorflaeche(l));
    vektoren.push(a);
    volumen += dot(f.aussen[0]!, a) / 3;
    oberflaeche += norm(a);
    if (a[2] > 0) grund += a[2];
    alle.push(...f.aussen);
    for (let i = 0; i < f.aussen.length; i++) kanten.push([f.aussen[i]!, f.aussen[(i + 1) % f.aussen.length]!]);
  }
  // Ausrichtung im Grundriss: Richtung der längsten waagrechten Kanten prüfen
  const kandidaten = kanten
    .map(([p, q]) => ({ d: sub(q, p) }))
    .filter(({ d }) => Math.abs(d[2]) < 1e-6 && Math.hypot(d[0], d[1]) > 1e-6)
    .sort((x, y) => Math.hypot(y.d[0], y.d[1]) - Math.hypot(x.d[0], x.d[1]))
    .slice(0, 12)
    .map(({ d }) => Math.atan2(d[1], d[0]));
  if (!kandidaten.length) kandidaten.push(0);
  let best = { flaeche: Infinity, l: 0, b: 0, w: 0 };
  for (const w of kandidaten) {
    const c = Math.cos(w), s = Math.sin(w);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of alle) {
      const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c;
      if (u < minU) minU = u; if (u > maxU) maxU = u; if (v < minV) minV = v; if (v > maxV) maxV = v;
    }
    const du = maxU - minU, dv = maxV - minV;
    if (du * dv < best.flaeche - 1e-9) best = { flaeche: du * dv, l: Math.max(du, dv), b: Math.min(du, dv), w: du >= dv ? w + Math.PI / 2 : w };
  }
  let minZ = Infinity, maxZ = -Infinity;
  for (const p of alle) { if (p[2] < minZ) minZ = p[2]; if (p[2] > maxZ) maxZ = p[2]; }
  // Seitenfläche: Projektion auf die Ebene quer zur Breite (eine Seite)
  const quer: V3 = [Math.cos(best.w), Math.sin(best.w), 0];
  let seite = 0;
  for (const a of vektoren) { const x = dot(a, quer); if (x > 0) seite += x; }
  return {
    volumen: Math.abs(volumen), oberflaeche, grundflaeche: grund, seitenflaeche: seite,
    laenge: best.l, breite: best.b, hoehe: maxZ - minZ,
  };
}
