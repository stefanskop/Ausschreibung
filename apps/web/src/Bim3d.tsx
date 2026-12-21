import { useEffect, useRef, useState } from 'react';
import type { BimNetz } from '@ausschreibung/core';

interface Props {
  lvId: string;
  modellId: string;
  /** Bauteile im aktuellen Filter (GlobalIds); leer = kein Filter */
  hervorgehoben: Set<string>;
  filterAktiv: boolean;
  /** Bauteile mit Zuordnung zu einer Position */
  zugeordnet: Set<string>;
  ausgewaehlt: ReadonlySet<string>;
  /** Klick auf ein Bauteil; mehrfach = mit Strg, Umschalt oder Befehlstaste */
  onWahl: (gid: string | undefined, mehrfach: boolean) => void;
  /** Abgerechneter Anteil je Bauteil in Prozent (nur im Auftrags-LV) */
  abgerechnet?: ReadonlyMap<string, number>;
}

type Farbmodus = 'filter' | 'zuordnung' | 'abrechnung';
type Three = typeof import('three');
interface Szene {
  three: Three;
  renderer: import('three').WebGLRenderer;
  kamera: import('three').PerspectiveCamera;
  steuerung: import('three/examples/jsm/controls/OrbitControls.js').OrbitControls;
  szene: import('three').Scene;
  mesh: import('three').Mesh;
  farben: Float32Array;
  netz: BimNetz;
  /** Punkt → Bauteil (Index in netz.teile) */
  punktTeil: Int32Array;
  zuruecksetzen: () => void;
  zeichnen: () => void;
}

const KLASSEN_FARBE: Record<string, [number, number, number]> = {
  IfcWall: [0.86, 0.85, 0.82], IfcSlab: [0.72, 0.72, 0.74], IfcRoof: [0.66, 0.42, 0.36], IfcWindow: [0.62, 0.78, 0.9], IfcDoor: [0.7, 0.55, 0.4],
  IfcColumn: [0.78, 0.78, 0.8], IfcBeam: [0.78, 0.78, 0.8], IfcStair: [0.8, 0.76, 0.68], IfcCovering: [0.9, 0.88, 0.8], IfcSpace: [0.8, 0.9, 0.8],
};
const GRUND: [number, number, number] = [0.8, 0.8, 0.8];
const FILTER: [number, number, number] = [0.96, 0.55, 0.15];
const ZUGEORDNET: [number, number, number] = [0.35, 0.7, 0.45];
const ABGERECHNET: [number, number, number] = [0.2, 0.55, 0.85];
const TEILWEISE: [number, number, number] = [0.98, 0.8, 0.25];
const WAHL: [number, number, number] = [0.85, 0.12, 0.12];
const BLASS: [number, number, number] = [0.93, 0.93, 0.94];

/** 3D-Ansicht des IFC-Modells (Dreiecksnetz vom Server); Klick wählt ein Bauteil */
export function Bim3d({ lvId, modellId, hervorgehoben, filterAktiv, zugeordnet, ausgewaehlt, onWahl, abgerechnet }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const szeneRef = useRef<Szene | null>(null);
  const [status, setStatus] = useState<string | null>('Lade 3D-Modell …');
  const [farbmodus, setFarbmodus] = useState<Farbmodus>(abgerechnet ? 'abrechnung' : 'filter');
  const wahlRef = useRef(onWahl);
  wahlRef.current = onWahl;

  // Szene aufbauen
  useEffect(() => {
    let abbruch = false;
    let aufraeumen: (() => void) | undefined;
    setStatus('Lade 3D-Modell …');
    (async () => {
      const [three, { OrbitControls }, antwort] = await Promise.all([
        import('three'), import('three/examples/jsm/controls/OrbitControls.js'), fetch(`/api/lvs/${lvId}/bim/${modellId}/netz`),
      ]);
      const daten = await antwort.json();
      if (abbruch) return;
      if (!antwort.ok) { setStatus(daten.fehler ?? `Fehler ${antwort.status}`); return; }
      const netz = daten as BimNetz;
      const el = ref.current!;
      const renderer = new three.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.setSize(el.clientWidth, el.clientHeight);
      renderer.setClearColor(0xf8fafc);
      el.appendChild(renderer.domElement);
      const szene = new three.Scene();
      const kamera = new three.PerspectiveCamera(45, el.clientWidth / el.clientHeight, 0.05, 20000);
      kamera.up.set(0, 0, 1);
      szene.add(new three.AmbientLight(0xffffff, 1.6));
      const licht = new three.DirectionalLight(0xffffff, 1.6);
      licht.position.set(0.6, -0.8, 1.2);
      szene.add(licht);
      const licht2 = new three.DirectionalLight(0xffffff, 0.5);
      licht2.position.set(-0.7, 0.6, -0.4);
      szene.add(licht2);

      const pos = new Float32Array(netz.punkte.length);
      for (let i = 0; i < netz.punkte.length; i++) pos[i] = netz.punkte[i]! / 100;
      const geo = new three.BufferGeometry();
      geo.setAttribute('position', new three.BufferAttribute(pos, 3));
      const farben = new Float32Array(netz.punkte.length);
      geo.setAttribute('color', new three.BufferAttribute(farben, 3));
      geo.setIndex(netz.punkte.length / 3 > 65535 ? new three.Uint32BufferAttribute(netz.dreiecke, 1) : new three.Uint16BufferAttribute(netz.dreiecke, 1));
      const punktTeil = new Int32Array(netz.punkte.length / 3).fill(-1);
      netz.teile.forEach((t, ti) => { for (let i = t.von; i < t.von + t.anzahl; i++) punktTeil[netz.dreiecke[i]!] = ti; });
      const mesh = new three.Mesh(geo, new three.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: three.DoubleSide }));
      szene.add(mesh);
      const kanten = new three.LineSegments(new three.EdgesGeometry(geo, 30), new three.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.35 }));
      szene.add(kanten);

      const steuerung = new OrbitControls(kamera, renderer.domElement);
      steuerung.enableDamping = false;
      geo.computeBoundingSphere();
      const kugel = geo.boundingSphere!;
      const zuruecksetzen = () => {
        const r = Math.max(kugel.radius, 1);
        steuerung.target.copy(kugel.center);
        kamera.position.set(kugel.center.x + r * 1.3, kugel.center.y - r * 1.6, kugel.center.z + r * 1.1);
        kamera.near = r / 500; kamera.far = r * 50; kamera.updateProjectionMatrix();
        steuerung.update();
      };
      const zeichnen = () => renderer.render(szene, kamera);
      steuerung.addEventListener('change', zeichnen);
      zuruecksetzen();

      // Auswahl per Klick (ohne Ziehen)
      const ray = new three.Raycaster();
      let start: [number, number] | null = null;
      const unten = (e: PointerEvent) => { start = [e.clientX, e.clientY]; };
      const oben = (e: PointerEvent) => {
        if (!start || Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 4) return;
        const b = renderer.domElement.getBoundingClientRect();
        ray.setFromCamera(new three.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1), kamera);
        const treffer = ray.intersectObject(mesh)[0];
        const ti = treffer?.face ? punktTeil[treffer.face.a] : -1;
        wahlRef.current(ti !== undefined && ti >= 0 ? netz.teile[ti]!.gid : undefined, e.ctrlKey || e.shiftKey || e.metaKey);
      };
      renderer.domElement.addEventListener('pointerdown', unten);
      renderer.domElement.addEventListener('pointerup', oben);
      const groesse = new ResizeObserver(() => {
        if (!el.clientWidth || !el.clientHeight) return;
        renderer.setSize(el.clientWidth, el.clientHeight);
        kamera.aspect = el.clientWidth / el.clientHeight; kamera.updateProjectionMatrix();
        zeichnen();
      });
      groesse.observe(el);
      szeneRef.current = { three, renderer, kamera, steuerung, szene, mesh, farben, netz, punktTeil, zuruecksetzen, zeichnen };
      setStatus(null);
      aufraeumen = () => {
        groesse.disconnect();
        steuerung.dispose();
        geo.dispose(); kanten.geometry.dispose();
        renderer.dispose();
        renderer.domElement.remove();
        szeneRef.current = null;
      };
    })().catch((e) => { if (!abbruch) setStatus(`3D-Ansicht nicht verfügbar: ${(e as Error).message}`); });
    return () => { abbruch = true; aufraeumen?.(); };
  }, [lvId, modellId]);

  // Einfärben nach Filter, Zuordnung und Auswahl
  useEffect(() => {
    const s = szeneRef.current;
    if (!s) return;
    const { netz, farben } = s;
    netz.teile.forEach((t) => {
      let f = KLASSEN_FARBE[t.klasse.replace(/(StandardCase|ElementedCase)$/, '')] ?? GRUND;
      if (farbmodus === 'zuordnung') f = zugeordnet.has(t.gid) ? ZUGEORDNET : BLASS;
      else if (farbmodus === 'abrechnung') { const a = abgerechnet?.get(t.gid) ?? 0; f = a >= 100 ? ABGERECHNET : a > 0 ? TEILWEISE : BLASS; }
      else if (filterAktiv) f = hervorgehoben.has(t.gid) ? FILTER : BLASS;
      if (ausgewaehlt.has(t.gid)) f = WAHL;
      for (let i = t.von; i < t.von + t.anzahl; i++) { const p = netz.dreiecke[i]! * 3; farben[p] = f[0]; farben[p + 1] = f[1]; farben[p + 2] = f[2]; }
    });
    (s.mesh.geometry.getAttribute('color') as import('three').BufferAttribute).needsUpdate = true;
    s.zeichnen();
  }, [status, hervorgehoben, filterAktiv, zugeordnet, ausgewaehlt, farbmodus, abgerechnet]);

  return (
    <div className="bim3d">
      <div className="bim3d-leiste">
        <label className="inline small">Färben nach
          <select value={farbmodus} onChange={(e) => setFarbmodus(e.target.value as Farbmodus)}>
            <option value="filter">Filter (orange)</option>
            <option value="zuordnung">Zuordnung zu Positionen (grün)</option>
            {abgerechnet && <option value="abrechnung">Abrechnung (blau fertig, gelb teilweise)</option>}
          </select>
        </label>
        <span className="spacer" />
        <span className="muted small">Ziehen: drehen · rechte Maustaste: verschieben · Rad: zoomen · Klick: Bauteil wählen · Strg+Klick: mehrere</span>
        <button className="btn small" onClick={() => szeneRef.current?.zuruecksetzen()}>Gesamtansicht</button>
      </div>
      <div ref={ref} className="bim3d-flaeche">{status && <p className="muted bim3d-status">{status}</p>}</div>
    </div>
  );
}
