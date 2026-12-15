/**
 * Änderungsschutz: prüft, ob eine Änderung geschützte Daten des LV verändert
 * (Einheitspreise, Nummern/Texte/Einheiten, LV-Mengen, K7-Blätter).
 */
import { allePositionen } from './lv-ops.js';
import type { Leistungsverzeichnis, Position } from './model.js';
import { positionsSchluessel } from './vergabe.js';

const gleich = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Liefert eine Meldung, wenn `neu` gegenüber `alt` geschützte Daten ändert; sonst undefined */
export function schutzVerletzung(alt: Leistungsverzeichnis, neu: Leistungsverzeichnis): string | undefined {
  const s = alt.schutz;
  if (!s || !(s.preise || s.texte || s.mengen || s.k7)) return undefined;
  const altPos = new Map<string, { pos: Position; key: string }>();
  for (const k of allePositionen(alt)) altPos.set(k.pos.id, { pos: k.pos, key: positionsSchluessel(k.nr, k.pos.mfv) });
  const neuPos = new Map<string, Position>();
  for (const k of allePositionen(neu)) {
    neuPos.set(k.pos.id, k.pos);
    const a = altPos.get(k.pos.id);
    if (!a) { if (s.texte) return 'Nummern, Texte und Einheiten sind vor Änderungen geschützt (Position hinzugefügt).'; continue; }
    const p = k.pos, q = a.pos;
    if (s.preise && !(gleich(p.einheitspreis, q.einheitspreis) && gleich(p.preisanteilLohn, q.preisanteilLohn) && gleich(p.preisanteilSonstiges, q.preisanteilSonstiges)))
      return `Die Einheitspreise sind vor Änderungen geschützt (Position ${a.key}).`;
    if (s.mengen && !(gleich(p.menge, q.menge) && gleich(p.mengenermittlung, q.mengenermittlung)))
      return `Die LV-Mengen sind vor Änderungen geschützt (Position ${a.key}).`;
    if (s.texte && (positionsSchluessel(k.nr, p.mfv) !== a.key || !gleich(p.stichwort, q.stichwort) || !gleich(p.stichwortKurz, q.stichwortKurz)
      || !gleich(p.langtext, q.langtext) || !gleich(p.einheit, q.einheit)))
      return `Nummern, Texte und Einheiten sind vor Änderungen geschützt (Position ${a.key}).`;
  }
  if (s.texte) {
    for (const [id, a] of altPos) if (!neuPos.has(id)) return `Nummern, Texte und Einheiten sind vor Änderungen geschützt (Position ${a.key} gelöscht).`;
    const gruppen = (l: Leistungsverzeichnis) => l.leistungsgruppen.map((g) => [g.id, g.nr, g.ueberschrift, g.ulgs.map((u) => [u.id, u.nr, u.ueberschrift])]);
    if (!gleich(gruppen(alt), gruppen(neu))) return 'Nummern, Texte und Einheiten sind vor Änderungen geschützt (Gliederung).';
  }
  if (s.k7 && !gleich(alt.kalkulation?.positionen, neu.kalkulation?.positionen)) return 'Die K7-Blätter sind vor Änderungen geschützt.';
  return undefined;
}
