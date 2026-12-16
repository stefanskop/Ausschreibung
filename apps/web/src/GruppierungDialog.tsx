import { useState } from 'react';
import { gruppierungPruefen, newId, type Gruppierung, type Leistungsverzeichnis } from '@ausschreibung/core';

/**
 * HG/OG Nummern ändern: Hauptgruppen (HG) und Obergruppen (OG) anlegen und die Leistungsgruppen zuordnen.
 * Die Ebenen bilden Zwischensummen in Zusammenstellung und Auswertungen (z.B. je Haus oder Bauteil).
 */
export function GruppierungDialog({ lv, schreibrecht, mutate, onClose }: {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  onClose: () => void;
}) {
  const [g, setG] = useState<Gruppierung>(() => structuredClone(lv.gruppierung ?? { hauptgruppen: [], obergruppen: [] }));
  const ro = !schreibrecht;
  const pruef = gruppierungPruefen({ ...lv, gruppierung: g });
  const naechste = (nrs: string[]) => String(Math.max(0, ...nrs.map((n) => Number(n) || 0)) + 1);
  const ogVon = (lgNr: string) => g.obergruppen.find((o) => o.lgs.includes(lgNr))?.nr ?? '';

  const hgNeu = () => setG({ ...g, hauptgruppen: [...g.hauptgruppen, { id: newId('hg'), nr: naechste(g.hauptgruppen.map((h) => h.nr)), ueberschrift: '' }] });
  const ogNeu = () => setG({ ...g, obergruppen: [...g.obergruppen, { id: newId('og'), nr: naechste(g.obergruppen.map((o) => o.nr)), ueberschrift: '', hg: g.hauptgruppen[0]?.nr, lgs: [] }] });
  const hgAendern = (id: string, patch: { nr?: string; ueberschrift?: string }) => setG({
    hauptgruppen: g.hauptgruppen.map((h) => (h.id === id ? { ...h, ...patch } : h)),
    // Nummernänderung an die Obergruppen weitergeben
    obergruppen: patch.nr === undefined ? g.obergruppen : g.obergruppen.map((o) => (o.hg === g.hauptgruppen.find((h) => h.id === id)?.nr ? { ...o, hg: patch.nr } : o)),
  });
  const ogAendern = (id: string, patch: Partial<{ nr: string; ueberschrift: string; hg: string | undefined }>) => setG({ ...g, obergruppen: g.obergruppen.map((o) => (o.id === id ? { ...o, ...patch } : o)) });
  const lgZuordnen = (lgNr: string, ogNr: string) => setG({ ...g, obergruppen: g.obergruppen.map((o) => ({ ...o, lgs: o.nr === ogNr ? [...o.lgs.filter((x) => x !== lgNr), lgNr] : o.lgs.filter((x) => x !== lgNr) })) });
  const speichern = () => {
    const leer = !g.hauptgruppen.length && !g.obergruppen.length;
    mutate((d) => {
      if (leer) delete d.gruppierung;
      else d.gruppierung = {
        hauptgruppen: g.hauptgruppen.map((h) => ({ ...h, nr: h.nr.trim(), ueberschrift: h.ueberschrift?.trim() || undefined })),
        obergruppen: g.obergruppen.map((o) => ({ ...o, nr: o.nr.trim(), ueberschrift: o.ueberschrift?.trim() || undefined, hg: o.hg || undefined, lgs: d.leistungsgruppen.map((l) => l.nr).filter((nr) => o.lgs.includes(nr)) })),
      };
    });
    onClose();
  };

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal gruppierung-dialog" role="dialog" aria-label="HG/OG Nummern ändern" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <header><strong>HG/OG Nummern ändern</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="pad gr-inhalt">
          <div className="gr-spalten">
            <fieldset className="gr-gruppe">
              <legend>Hauptgruppen (HG)</legend>
              <table className="grid">
                <thead><tr><th>Nr.</th><th>Überschrift</th><th /></tr></thead>
                <tbody>
                  {g.hauptgruppen.map((h) => (
                    <tr key={h.id}>
                      <td><input className="gr-nr" aria-label="HG Nummer" disabled={ro} value={h.nr} onChange={(e) => hgAendern(h.id, { nr: e.target.value })} /></td>
                      <td><input aria-label="HG Überschrift" disabled={ro} value={h.ueberschrift ?? ''} onChange={(e) => hgAendern(h.id, { ueberschrift: e.target.value })} /></td>
                      <td><button className="btn tiny" disabled={ro} title="Hauptgruppe löschen" onClick={() => setG({ hauptgruppen: g.hauptgruppen.filter((x) => x.id !== h.id), obergruppen: g.obergruppen.map((o) => (o.hg === h.nr ? { ...o, hg: undefined } : o)) })}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="btn" disabled={ro} onClick={hgNeu}>Neue Hauptgruppe</button>
            </fieldset>
            <fieldset className="gr-gruppe">
              <legend>Obergruppen (OG)</legend>
              <table className="grid">
                <thead><tr><th>Nr.</th><th>Überschrift</th><th>HG</th><th /></tr></thead>
                <tbody>
                  {g.obergruppen.map((o) => (
                    <tr key={o.id}>
                      <td><input className="gr-nr" aria-label="OG Nummer" disabled={ro} value={o.nr} onChange={(e) => ogAendern(o.id, { nr: e.target.value })} /></td>
                      <td><input aria-label="OG Überschrift" disabled={ro} value={o.ueberschrift ?? ''} onChange={(e) => ogAendern(o.id, { ueberschrift: e.target.value })} /></td>
                      <td><select aria-label="OG Hauptgruppe" disabled={ro} value={o.hg ?? ''} onChange={(e) => ogAendern(o.id, { hg: e.target.value || undefined })}>
                        <option value="">–</option>{g.hauptgruppen.map((h) => <option key={h.id} value={h.nr}>{h.nr}</option>)}
                      </select></td>
                      <td><button className="btn tiny" disabled={ro} title="Obergruppe löschen" onClick={() => setG({ ...g, obergruppen: g.obergruppen.filter((x) => x.id !== o.id) })}>✕</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <button className="btn" disabled={ro} onClick={ogNeu}>Neue Obergruppe</button>
            </fieldset>
          </div>
          <fieldset className="gr-gruppe">
            <legend>Zuordnung der Leistungsgruppen</legend>
            <div className="gr-lgs">
              <table className="grid">
                <thead><tr><th>LG</th><th>Überschrift</th><th>OG</th><th>HG</th></tr></thead>
                <tbody>
                  {lv.leistungsgruppen.map((lg) => {
                    const og = ogVon(lg.nr);
                    return (
                      <tr key={lg.id}>
                        <td className="mono">{lg.nr}</td><td>{lg.ueberschrift}</td>
                        <td><select aria-label={`OG für LG ${lg.nr}`} disabled={ro || !g.obergruppen.length} value={og} onChange={(e) => lgZuordnen(lg.nr, e.target.value)}>
                          <option value="">–</option>{g.obergruppen.map((o) => <option key={o.id} value={o.nr}>{o.nr} {o.ueberschrift}</option>)}
                        </select></td>
                        <td className="mono">{g.obergruppen.find((o) => o.nr === og)?.hg ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </fieldset>
          {pruef.length > 0 && <ul className="warn small gr-pruef">{pruef.slice(0, 6).map((p) => <li key={p}>{p}</li>)}</ul>}
        </div>
        <footer className="pad row">
          <span className="muted small">Ober- und Hauptgruppen bilden Zwischensummen in der Zusammenstellung und sind Grundlage für „Idente Positionen in HG/OG“.</span>
          <span className="spacer" />
          <button className="btn primary" disabled={ro} onClick={speichern}>Ok</button>
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
