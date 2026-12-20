import { useEffect, useState } from 'react';
import { istStammprojekt } from '@ausschreibung/core';
import { api, type LvSummary } from './api';

/**
 * „Neues Projekt anlegen“: Projektname, LV-Code, Kennzeichnung und „Stamm für neues Projekt“. Mit Stamm übernimmt das
 * neue Projekt dessen Grundeinstellungen (Beteiligte, Leistungsbücher, Vergabe-, Abrechnungs- und Kalkulationseinstellungen).
 * Stammprojekte sind Projekte, deren Code, Vorhaben oder Bezeichnung mit „STAMM“ beginnt.
 */
const LETZTER = 'ausschreibung.stamm';
const name = (x: LvSummary) => [x.lvCode, x.vorhaben, x.lvBezeichnung].filter(Boolean).join(' · ') || x.id;

export function NeuesProjektDialog({ projektId, onClose, onAngelegt }: { projektId?: string; onClose: () => void; onAngelegt: (id: string) => void }) {
  const [vorhaben, setVorhaben] = useState('Neues Bauvorhaben');
  const [lvCode, setLvCode] = useState('01');
  const [lvBezeichnung, setLvBezeichnung] = useState('Neues LV');
  const [art, setArt] = useState<'ausschreibungs-lv' | 'angebots-lv'>('ausschreibungs-lv');
  const [staemme, setStaemme] = useState<LvSummary[]>([]);
  const [stamm, setStamm] = useState('');
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => {
    api.list().then((l) => {
      const s = l.filter(istStammprojekt);
      setStaemme(s);
      const letzter = localStorage.getItem(LETZTER);
      if (letzter && s.some((x) => x.id === letzter)) setStamm(letzter);
    }).catch(() => setStaemme([]));
  }, []);
  const anlegen = async () => {
    setLaeuft(true); setFehler('');
    try {
      if (stamm) localStorage.setItem(LETZTER, stamm); else localStorage.removeItem(LETZTER);
      const s = await api.create({ lvCode, vorhaben, lvBezeichnung, projektId, ...(stamm ? { stammId: stamm } : { art }) });
      onAngelegt(s.lv.id);
    } catch (e) { setFehler((e as Error).message); setLaeuft(false); }
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog klein neues-projekt" role="dialog" aria-label="Neues Projekt anlegen">
        <header><strong>Neues Projekt anlegen</strong></header>
        <div className="pad stack">
          <label>Projektname (Vorhaben)<input autoFocus value={vorhaben} onChange={(e) => setVorhaben(e.target.value)} onFocus={(e) => e.currentTarget.select()} /></label>
          <label>LV-Code<input value={lvCode} onChange={(e) => setLvCode(e.target.value)} /></label>
          <label>LV-Bezeichnung<input value={lvBezeichnung} onChange={(e) => setLvBezeichnung(e.target.value)} /></label>
          <label>Kennzeichnung<select value={stamm ? (staemme.find((x) => x.id === stamm)?.art === 'angebots-lv' ? 'angebots-lv' : 'ausschreibungs-lv') : art} disabled={!!stamm} onChange={(e) => setArt(e.target.value as typeof art)} title={stamm ? 'Die Kennzeichnung kommt aus dem Stammprojekt' : undefined}>
            <option value="ausschreibungs-lv">Ausschreibungs-LV (Auftraggeber)</option>
            <option value="angebots-lv">Angebots-/Auftrags-LV (Auftragnehmer)</option>
          </select></label>
          <label>Stamm für neues Projekt<select aria-label="Stamm für neues Projekt" value={stamm} onChange={(e) => setStamm(e.target.value)}>
            <option value="">– ohne Stamm (Standardeinstellungen) –</option>
            {staemme.map((x) => <option key={x.id} value={x.id}>{name(x)}</option>)}
          </select></label>
          <p className="muted small">{staemme.length
            ? 'Übernommen werden die Grundeinstellungen des Stammprojekts (Beteiligte, Währung, Leistungsbücher, Vergabe-, Abrechnungs- und Kalkulationseinstellungen), keine Positionen, Bieter oder Rechnungen.'
            : 'Kein Stammprojekt vorhanden. Ein Projekt wird zum Stamm, wenn sein LV-Code, Vorhaben oder seine Bezeichnung mit „STAMM“ beginnt.'}</p>
          {fehler && <p className="small warn">{fehler}</p>}
        </div>
        <footer className="row end">
          <button className="btn primary" disabled={laeuft} onClick={() => void anlegen()}>OK</button>
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
