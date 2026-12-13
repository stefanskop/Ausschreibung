import { createContext, useContext, useEffect, useState } from 'react';
import { api, type AuthStatus, type Benutzer, type LvSummary } from './api';
import { LvEditor } from './LvEditor';
import { Anmeldung } from './Anmeldung';
import { Benutzerverwaltung } from './Benutzerverwaltung';

export const BenutzerContext = createContext<Benutzer | null>(null);
export const useBenutzer = () => useContext(BenutzerContext);
export const darfBearbeiten = (b: Benutzer | null) => !b || b.rolle !== 'leser';

type Seite = { typ: 'start'; tab: 'lv' | 'lb' } | { typ: 'lv'; id: string } | { typ: 'benutzer' };

function seiteAusUrl(): Seite {
  const q = new URLSearchParams(location.search);
  if (q.get('lv')) return { typ: 'lv', id: q.get('lv')! };
  if (q.get('seite') === 'benutzer') return { typ: 'benutzer' };
  return { typ: 'start', tab: q.get('seite') === 'lb' ? 'lb' : 'lv' };
}

export function App() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [seite, setSeiteState] = useState<Seite>(seiteAusUrl);

  const laden = () => api.status().then(setStatus).catch(() => setStatus({ anmeldungAktiv: false, einrichtungNoetig: false, benutzer: null }));
  useEffect(() => { laden(); }, []);

  const setSeite = (s: Seite) => {
    setSeiteState(s);
    const q = s.typ === 'lv' ? `?lv=${s.id}` : s.typ === 'benutzer' ? '?seite=benutzer' : s.tab === 'lb' ? '?seite=lb' : location.pathname;
    history.replaceState(null, '', q);
  };

  if (!status) return <div className="start-main">Lade …</div>;
  if (status.anmeldungAktiv && !status.benutzer) return <Anmeldung einrichtung={status.einrichtungNoetig} onAngemeldet={laden} />;
  const benutzer = status.benutzer;

  return (
    <BenutzerContext.Provider value={status.anmeldungAktiv ? benutzer : null}>
      {seite.typ === 'lv' ? (
        <LvEditor id={seite.id} onClose={() => setSeite({ typ: 'start', tab: 'lv' })} onOpen={(id) => setSeite({ typ: 'lv', id })} />
      ) : (
        <div className="start">
          <header className="topbar">
            <strong>Ausschreibung</strong>
            <nav className="tabs">
              <button className={seite.typ === 'start' && seite.tab === 'lv' ? 'active' : ''} onClick={() => setSeite({ typ: 'start', tab: 'lv' })}>Leistungsverzeichnisse</button>
              <button className={seite.typ === 'start' && seite.tab === 'lb' ? 'active' : ''} onClick={() => setSeite({ typ: 'start', tab: 'lb' })}>Leistungsbücher</button>
              {benutzer?.rolle === 'admin' && status.anmeldungAktiv && (
                <button className={seite.typ === 'benutzer' ? 'active' : ''} onClick={() => setSeite({ typ: 'benutzer' })}>Benutzer</button>
              )}
            </nav>
            <span className="spacer" />
            {status.anmeldungAktiv && benutzer && (
              <>
                <span className="muted">{benutzer.name} · {ROLLEN_TEXT[benutzer.rolle]}</span>
                <button className="btn small" onClick={async () => { await api.abmelden(); laden(); }}>Abmelden</button>
              </>
            )}
          </header>
          {seite.typ === 'benutzer' ? (
            <Benutzerverwaltung />
          ) : (
            <Startseite key={seite.tab} tab={seite.tab} onOpen={(id) => setSeite({ typ: 'lv', id })} />
          )}
        </div>
      )}
    </BenutzerContext.Provider>
  );
}

export const ROLLEN_TEXT = { admin: 'Administrator', bearbeiter: 'Bearbeiter', leser: 'Leser' } as const;

function Startseite({ tab, onOpen }: { tab: 'lv' | 'lb'; onOpen: (id: string) => void }) {
  const benutzer = useBenutzer();
  const [lvs, setLvs] = useState<LvSummary[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const lb = tab === 'lb';

  const reload = () => api.list(lb ? 'leistungsbuch' : undefined).then(setLvs).catch((e) => setFehler(e.message));
  useEffect(() => { reload(); }, [tab]);

  const onImport = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setFehler(null);
    try {
      const s = await api.importFile(files[0]!);
      if (s.lv.art === 'leistungsbuch') { if (lb) reload(); else setFehler(null); if (!lb) alert('Leistungsbuch importiert. Sie finden es unter „Leistungsbücher“.'); }
      else onOpen(s.lv.id);
    } catch (e) {
      setFehler((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onNeu = async () => {
    const s = await api.create({ lvCode: '01', vorhaben: 'Neues Bauvorhaben', lvBezeichnung: 'Neues LV' });
    onOpen(s.lv.id);
  };

  return (
    <main className="start-main">
      {darfBearbeiten(benutzer) && (
        <div className="actions">
          <label className="btn primary">
            {busy ? 'Importiere …' : lb ? 'Leistungsbuch importieren (ONLB / ZIP)' : 'Datei importieren (ONLV / ONLB)'}
            <input type="file" accept=".onlv,.onlb,.zip,.xml" hidden onChange={(e) => onImport(e.target.files)} />
          </label>
          {!lb && <button className="btn" onClick={onNeu}>Neues LV</button>}
        </div>
      )}
      {lb && <p className="muted">Standardisierte Leistungsbeschreibungen (z.B. LB-HB) erhalten Sie kostenlos als ONLB beim zuständigen Bundesministerium. Aus einem Leistungsbuch übernehmen Sie Positionen im LV-Editor über „Aus Leistungsbuch“.</p>}
      {fehler && <div className="error">{fehler}</div>}
      <table className="grid">
        <thead>
          <tr><th>{lb ? 'Kennung' : 'LV'}</th><th>{lb ? 'Version' : 'Vorhaben'}</th><th>Bezeichnung</th><th>Quelle</th><th>Geändert</th><th /></tr>
        </thead>
        <tbody>
          {lvs?.map((l) => (
            <tr key={l.id} className="clickable" onDoubleClick={() => onOpen(l.id)}>
              <td>{l.lvCode}</td>
              <td>{l.vorhaben}</td>
              <td>{l.lvBezeichnung}</td>
              <td className="muted">{l.quelle}</td>
              <td className="muted">{new Date(l.geaendertAm).toLocaleString('de-AT')}{l.geaendertVon ? ` · ${l.geaendertVon}` : ''}</td>
              <td>
                <button className="btn small" onClick={() => onOpen(l.id)}>Öffnen</button>{' '}
                {darfBearbeiten(benutzer) && (
                  <button className="btn small danger" onClick={async () => { if (confirm(`${lb ? 'Leistungsbuch' : 'LV'} löschen?`)) { await api.remove(l.id); reload(); } }}>Löschen</button>
                )}
              </td>
            </tr>
          ))}
          {lvs?.length === 0 && (
            <tr><td colSpan={6} className="muted">{lb ? 'Noch keine Leistungsbücher importiert.' : 'Noch keine Leistungsverzeichnisse. Importieren Sie eine ONLV-Datei oder legen Sie ein neues LV an.'}</td></tr>
          )}
        </tbody>
      </table>
    </main>
  );
}
