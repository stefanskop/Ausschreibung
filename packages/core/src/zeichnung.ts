/** Gezeichnete Skizzen (Aufmaßblatt): Längen, Flächen und Ausgabe als SVG */
import type { ZeichenObjekt, Zeichnung } from './aufmassblatt.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (n: number) => Math.round(n * 10) / 10;

/** Länge einer Strecke in Metern nach Maßstab (m je 100 Einheiten) */
export function zeichenLaenge(z: Pick<Zeichnung, 'massstab'>, a: [number, number], b: [number, number]): number {
  return (Math.hypot(b[0] - a[0], b[1] - a[1]) / 100) * (z.massstab ?? 1);
}

/** Beschriftung einer Bemaßung: eigener Text oder Länge mit zwei Nachkommastellen (z.B. „4,25“) */
export function maszText(z: Pick<Zeichnung, 'massstab'>, o: ZeichenObjekt): string {
  if (o.text) return o.text;
  const [a, b] = o.punkte;
  return a && b ? zeichenLaenge(z, a, b).toFixed(2).replace('.', ',') : '';
}

/** Fläche (m²) und Umfang (m) eines Rechtecks, Kreises bzw. einer geschlossenen Polylinie */
export function zeichenFlaeche(z: Pick<Zeichnung, 'massstab'>, o: ZeichenObjekt): { flaeche: number; umfang: number } | undefined {
  const f = (z.massstab ?? 1) / 100;
  const [a, b] = o.punkte;
  if ((o.typ === 'rechteck' || o.typ === 'kreis') && a && b) {
    const w = Math.abs(b[0] - a[0]) * f, h = Math.abs(b[1] - a[1]) * f;
    if (o.typ === 'rechteck') return { flaeche: w * h, umfang: 2 * (w + h) };
    const rx = w / 2, ry = h / 2;
    return { flaeche: Math.PI * rx * ry, umfang: Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry))) };
  }
  if (o.typ === 'polylinie' && o.punkte.length >= 3) {
    let fl = 0, u = 0;
    for (let i = 0; i < o.punkte.length; i++) {
      const p = o.punkte[i]!, q = o.punkte[(i + 1) % o.punkte.length]!;
      fl += p[0] * q[1] - q[0] * p[1];
      u += Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    return { flaeche: (Math.abs(fl) / 2) * f * f, umfang: u * f };
  }
  return undefined;
}

function objektSvg(z: Zeichnung, o: ZeichenObjekt): string {
  const st = `stroke="${esc(o.farbe ?? '#111827')}" stroke-width="${o.staerke ?? 2}"`;
  const fill = `fill="${esc(o.fuellung ?? 'none')}"`;
  const [a, b] = o.punkte;
  switch (o.typ) {
    case 'linie':
      return a && b ? `<line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}" ${st}/>` : '';
    case 'polylinie':
      return o.punkte.length > 1 ? `<polygon points="${o.punkte.map((p) => `${r1(p[0])},${r1(p[1])}`).join(' ')}" ${st} ${fill}/>` : '';
    case 'rechteck':
      return a && b ? `<rect x="${r1(Math.min(a[0], b[0]))}" y="${r1(Math.min(a[1], b[1]))}" width="${r1(Math.abs(b[0] - a[0]))}" height="${r1(Math.abs(b[1] - a[1]))}" ${st} ${fill}/>` : '';
    case 'kreis':
      return a && b ? `<ellipse cx="${r1((a[0] + b[0]) / 2)}" cy="${r1((a[1] + b[1]) / 2)}" rx="${r1(Math.abs(b[0] - a[0]) / 2)}" ry="${r1(Math.abs(b[1] - a[1]) / 2)}" ${st} ${fill}/>` : '';
    case 'text':
      return a ? `<text x="${r1(a[0])}" y="${r1(a[1])}" font-family="Arial, sans-serif" font-size="${(o.staerke ?? 2) * 7}" fill="${esc(o.farbe ?? '#111827')}">${esc(o.text ?? '')}</text>` : '';
    case 'masz': {
      if (!a || !b) return '';
      const w = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const nx = -Math.sin(w) * 6, ny = Math.cos(w) * 6;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      let grad = (w * 180) / Math.PI;
      if (grad > 90 || grad < -90) grad += 180;
      const farbe = esc(o.farbe ?? '#1d4ed8');
      return `<g stroke="${farbe}" stroke-width="1.2"><line x1="${r1(a[0])}" y1="${r1(a[1])}" x2="${r1(b[0])}" y2="${r1(b[1])}"/>`
        + `<line x1="${r1(a[0] - nx)}" y1="${r1(a[1] - ny)}" x2="${r1(a[0] + nx)}" y2="${r1(a[1] + ny)}"/><line x1="${r1(b[0] - nx)}" y1="${r1(b[1] - ny)}" x2="${r1(b[0] + nx)}" y2="${r1(b[1] + ny)}"/></g>`
        + `<text x="${r1(mx)}" y="${r1(my - 4)}" text-anchor="middle" font-family="Arial, sans-serif" font-size="13" fill="${farbe}" transform="rotate(${r1(grad)} ${r1(mx)} ${r1(my)})">${esc(maszText(z, o))}</text>`;
    }
  }
  return '';
}

/** Zeichnung als eigenständiges SVG (weißer Hintergrund) */
export function zeichnungSvg(z: Zeichnung): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${z.breite}" height="${z.hoehe}" viewBox="0 0 ${z.breite} ${z.hoehe}">`
    + `<rect width="100%" height="100%" fill="#ffffff"/>${z.objekte.map((o) => objektSvg(z, o)).join('')}</svg>`;
}

export const leereZeichnung = (): Zeichnung => ({ breite: 800, hoehe: 500, massstab: 1, objekte: [] });
