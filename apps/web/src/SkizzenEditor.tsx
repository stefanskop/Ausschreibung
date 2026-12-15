import { useRef, useState } from 'react';
import { leereZeichnung, maszText, newId, zeichenFlaeche, zeichenLaenge, zeichnungSvg, type ZeichenObjekt, type ZeichenTyp, type Zeichnung } from '@ausschreibung/core';

type Werkzeug = ZeichenTyp | 'auswahl';
const WERKZEUGE: [Werkzeug, string][] = [
  ['auswahl', 'Auswahl'], ['linie', 'Linie'], ['polylinie', 'Polygon'], ['rechteck', 'Rechteck'], ['kreis', 'Kreis/Ellipse'], ['masz', 'Bemaßung'], ['text', 'Text'],
];
const FARBEN = ['#111827', '#dc2626', '#1d4ed8', '#15803d', '#ea580c'];
const RASTER = 10;
const n2 = (v: number) => v.toFixed(2).replace('.', ',');

/** Zeichnung als PNG-Data-URL (für PDF und Vorschau) */
export async function zeichnungPng(z: Zeichnung): Promise<string> {
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(zeichnungSvg(z))}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = z.breite * 2;
  c.height = z.hoehe * 2;
  const ctx = c.getContext('2d')!;
  ctx.scale(2, 2);
  ctx.drawImage(img, 0, 0);
  return c.toDataURL('image/png');
}

interface Props {
  titel?: string;
  zeichnung?: Zeichnung;
  onSpeichern: (z: Zeichnung, titel: string) => void;
  onClose: () => void;
}

export function SkizzenEditor({ titel: titelStart, zeichnung, onSpeichern, onClose }: Props) {
  const [z, setZ] = useState<Zeichnung>(() => structuredClone(zeichnung ?? leereZeichnung()));
  const [titel, setTitel] = useState(titelStart ?? 'Skizze');
  const [werkzeug, setWerkzeug] = useState<Werkzeug>('rechteck');
  const [farbe, setFarbe] = useState(FARBEN[0]!);
  const [fuellen, setFuellen] = useState(false);
  const [fang, setFang] = useState(true);
  const [text, setText] = useState('');
  const [entwurf, setEntwurf] = useState<ZeichenObjekt | null>(null);
  const [auswahl, setAuswahl] = useState<string | null>(null);
  const [verlauf, setVerlauf] = useState<Zeichnung[]>([]);
  const svg = useRef<SVGSVGElement>(null);

  const punkt = (e: React.PointerEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * z.breite, y = ((e.clientY - r.top) / r.height) * z.hoehe;
    if (fang) { x = Math.round(x / RASTER) * RASTER; y = Math.round(y / RASTER) * RASTER; }
    return [x, y];
  };
  const aendern = (fn: (d: Zeichnung) => void) => {
    setVerlauf((v) => [...v.slice(-49), z]);
    const d = structuredClone(z);
    fn(d);
    setZ(d);
  };
  const fertig = (o: ZeichenObjekt) => { aendern((d) => { d.objekte.push(o); }); setEntwurf(null); };

  const down = (e: React.PointerEvent) => {
    if (werkzeug === 'auswahl') return;
    const p = punkt(e);
    const basis = { id: newId('zo'), farbe, staerke: 2, fuellung: fuellen && ['rechteck', 'kreis', 'polylinie'].includes(werkzeug) ? `${farbe}33` : undefined };
    if (werkzeug === 'text') {
      if (text.trim()) fertig({ ...basis, typ: 'text', punkte: [p], text: text.trim() });
      return;
    }
    if (werkzeug === 'polylinie') {
      if (entwurf) setEntwurf({ ...entwurf, punkte: [...entwurf.punkte.slice(0, -1), p, p] });
      else setEntwurf({ ...basis, typ: 'polylinie', punkte: [p, p] });
      return;
    }
    (e.target as Element).setPointerCapture?.(e.pointerId);
    setEntwurf({ ...basis, typ: werkzeug, punkte: [p, p] });
  };
  const move = (e: React.PointerEvent) => {
    if (!entwurf) return;
    const p = punkt(e);
    setEntwurf({ ...entwurf, punkte: [...entwurf.punkte.slice(0, -1), p] });
  };
  const up = () => {
    if (!entwurf || entwurf.typ === 'polylinie') return;
    const [a, b] = entwurf.punkte;
    if (a && b && (a[0] !== b[0] || a[1] !== b[1])) fertig(entwurf);
    else setEntwurf(null);
  };
  /** offenes Polygon abschließen; liefert die Zeichnung inkl. Polygon */
  const polygonSchliessen = (): Zeichnung => {
    if (entwurf?.typ !== 'polylinie') return z;
    const punkte = entwurf.punkte.filter((p, i, a) => i === 0 || p[0] !== a[i - 1]![0] || p[1] !== a[i - 1]![1]);
    setEntwurf(null);
    if (punkte.length < 2) return z;
    const neu = { ...z, objekte: [...z.objekte, { ...entwurf, punkte }] };
    setVerlauf((v) => [...v.slice(-49), z]);
    setZ(neu);
    return neu;
  };

  const gewaehlt = z.objekte.find((o) => o.id === auswahl);
  const info = (o: ZeichenObjekt) => {
    const f = zeichenFlaeche(z, o);
    if (f) return `Fläche ${n2(f.flaeche)} m², Umfang ${n2(f.umfang)} m`;
    if ((o.typ === 'linie' || o.typ === 'masz') && o.punkte.length === 2) return `Länge ${o.typ === 'masz' ? maszText(z, o) : n2(zeichenLaenge(z, o.punkte[0]!, o.punkte[1]!))} m`;
    return '';
  };
  const anzeige = entwurf ? { ...z, objekte: [...z.objekte, entwurf] } : z;

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal skizzen-editor">
        <header>
          <strong>Skizze zeichnen</strong>
          <input value={titel} onChange={(e) => setTitel(e.target.value)} placeholder="Titel" aria-label="Titel der Skizze" />
          <span className="spacer" />
          <label className="small">Maßstab: 100 Raster =<input className="narrow" type="number" min="0.01" step="0.01" value={z.massstab ?? 1} onChange={(e) => { const v = Number(e.target.value); if (v > 0) setZ({ ...z, massstab: v }); }} /> m</label>
        </header>
        <div className="werkzeugleiste">
          {WERKZEUGE.map(([w, t]) => (
            <button key={w} className={`btn small${werkzeug === w ? ' primary' : ''}`} onClick={() => { polygonSchliessen(); setWerkzeug(w); setAuswahl(null); }}>{t}</button>
          ))}
          {werkzeug === 'text' && <input className="narrow-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Text, dann klicken" aria-label="Text" />}
          <span className="trenner" />
          {FARBEN.map((f) => <button key={f} className={`farbe${farbe === f ? ' aktiv' : ''}`} style={{ background: f }} aria-label={`Farbe ${f}`} onClick={() => setFarbe(f)} />)}
          <label className="small"><input type="checkbox" checked={fuellen} onChange={(e) => setFuellen(e.target.checked)} /> füllen</label>
          <label className="small"><input type="checkbox" checked={fang} onChange={(e) => setFang(e.target.checked)} /> Raster fangen</label>
          <span className="trenner" />
          <button className="btn small" disabled={!verlauf.length} onClick={() => { setZ(verlauf.at(-1)!); setVerlauf((v) => v.slice(0, -1)); }}>Rückgängig</button>
          <button className="btn small danger" disabled={!gewaehlt} onClick={() => { aendern((d) => { d.objekte = d.objekte.filter((o) => o.id !== auswahl); }); setAuswahl(null); }}>Löschen</button>
        </div>
        <div className="zeichenflaeche">
          <svg
            ref={svg}
            viewBox={`0 0 ${z.breite} ${z.hoehe}`}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onDoubleClick={() => polygonSchliessen()}
            style={{ cursor: werkzeug === 'auswahl' ? 'default' : 'crosshair' }}
          >
            <defs>
              <pattern id="raster" width={RASTER} height={RASTER} patternUnits="userSpaceOnUse"><path d={`M ${RASTER} 0 L 0 0 0 ${RASTER}`} fill="none" stroke="#e5e7eb" strokeWidth="0.5" /></pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#raster)" />
            <g dangerouslySetInnerHTML={{ __html: zeichnungSvg(anzeige).replace(/^<svg[^>]*><rect[^>]*\/>/, '').replace(/<\/svg>$/, '') }} />
            {werkzeug === 'auswahl' && z.objekte.map((o) => {
              const xs = o.punkte.map((p) => p[0]), ys = o.punkte.map((p) => p[1]);
              const x = Math.min(...xs) - 6, y = Math.min(...ys) - (o.typ === 'text' ? 20 : 6);
              return (
                <rect key={o.id} data-objekt={o.id} x={x} y={y} width={Math.max(...xs) - x + 6 + (o.typ === 'text' ? 80 : 0)} height={Math.max(...ys) - y + 6}
                  fill="transparent" stroke={o.id === auswahl ? '#f59e0b' : 'none'} strokeDasharray="4 3" style={{ cursor: 'pointer' }}
                  onPointerDown={(e) => { e.stopPropagation(); setAuswahl(o.id); }} />
              );
            })}
          </svg>
        </div>
        <footer>
          <span className="muted small">
            {gewaehlt ? info(gewaehlt) : entwurf ? info(entwurf) : werkzeug === 'polylinie' ? 'Punkte anklicken, Doppelklick schließt das Polygon.' : 'Ziehen zum Zeichnen. Maße und Flächen nach Maßstab.'}
          </span>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Abbrechen</button>
          <button className="btn primary" onClick={() => onSpeichern(polygonSchliessen(), titel.trim() || 'Skizze')}>Übernehmen</button>
        </footer>
      </div>
    </div>
  );
}
