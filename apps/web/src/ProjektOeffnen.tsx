import { useEffect, useMemo, useState } from 'react';
import { api, type LvSummary, type Projekt } from './api';

export const LV_ART_TEXT: Record<LvSummary['art'], string> = {
  'ausschreibungs-lv': 'Ausschreibung',
  'angebots-lv': 'Angebot / Abrechnung',
  leistungsbuch: 'Leistungsbuch',
};

/**
 * „Bestehendes Projekt öffnen“: Auswahlfenster mit allen Projekten (LVs), nach Bauvorhaben gruppiert.
 * Doppelklick oder Öffnen übernimmt die Auswahl.
 */
export function ProjektOeffnenDialog({ onOeffnen, onClose, ausser }: { onOeffnen: (id: string) => void; onClose: () => void; ausser?: string }) {
  const [lvs, setLvs] = useState<LvSummary[] | null>(null);
  const [projekte, setProjekte] = useState<Projekt[]>([]);
  const [wahl, setWahl] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  useEffect(() => {
    api.list().then((l) => setLvs(l.filter((x) => x.art !== 'leistungsbuch' && x.id !== ausser))).catch(() => setLvs([]));
    api.projekte().then(setProjekte).catch(() => {});
  }, [ausser]);
  const projektName = (id?: string) => {
    const p = id ? projekte.find((x) => x.id === id) : undefined;
    return p ? `${p.nummer ? `${p.nummer} ` : ''}${p.name}` : '';
  };
  const zeilen = useMemo(() => {
    const s = suche.trim().toLowerCase();
    return (lvs ?? [])
      .filter((l) => !s || [l.lvCode, l.vorhaben, l.lvBezeichnung, projektName(l.projektId)].some((t) => t?.toLowerCase().includes(s)))
      .sort((a, b) => projektName(a.projektId).localeCompare(projektName(b.projektId)) || b.geaendertAm.localeCompare(a.geaendertAm));
  }, [lvs, projekte, suche]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="modal oeffnen-dialog" role="dialog" aria-label="Projekt öffnen">
        <header><strong>Projekt öffnen</strong></header>
        <div className="pad">
          <input className="search" autoFocus placeholder="Suchen: Projekt, Vorhaben, Bezeichnung" value={suche} onChange={(e) => setSuche(e.target.value)} />
          <div className="oeffnen-liste">
            <table className="grid">
              <thead><tr><th>Bauvorhaben</th><th>LV</th><th>Vorhaben</th><th>Bezeichnung</th><th>Stadium</th><th>Geändert</th></tr></thead>
              <tbody>
                {zeilen.map((l) => (
                  <tr key={l.id} className={`clickable${wahl === l.id ? ' sel' : ''}`} onClick={() => setWahl(l.id)} onDoubleClick={() => onOeffnen(l.id)}>
                    <td className="muted">{projektName(l.projektId)}</td>
                    <td>{l.lvCode}</td><td>{l.vorhaben}</td><td>{l.lvBezeichnung}</td>
                    <td>{LV_ART_TEXT[l.art] ?? l.art}</td>
                    <td className="muted">{new Date(l.geaendertAm).toLocaleString('de-AT')}</td>
                  </tr>
                ))}
                {lvs && zeilen.length === 0 && <tr><td colSpan={6} className="muted">Keine Projekte gefunden.</td></tr>}
                {!lvs && <tr><td colSpan={6} className="muted">Lade …</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <footer>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Abbrechen</button>
          <button className="btn primary" disabled={!wahl} onClick={() => wahl && onOeffnen(wahl)}>Öffnen</button>
        </footer>
      </div>
    </div>
  );
}

/** Startfenster „Projekte bearbeiten“ (dunkle Fläche mit drei Befehlen) */
export function Willkommen({ onNeu, onOeffnen, onVerwaltung, darf }: { onNeu: () => void; onOeffnen: () => void; onVerwaltung: () => void; darf: boolean }) {
  return (
    <main className="willkommen">
      <section className="willkommen-block">
        <h2>Projekte bearbeiten</h2>
        {darf && <button onClick={onNeu}><span className="w-symbol neu" aria-hidden>✱</span>Neues Projekt anlegen</button>}
        <button onClick={onOeffnen}><span className="w-symbol oeffnen" aria-hidden>⬆</span>Bestehendes Projekt öffnen</button>
        <button onClick={onVerwaltung}><span className="w-symbol verwaltung" aria-hidden>▥</span>Projektverwaltung aufrufen</button>
      </section>
    </main>
  );
}
