import { useEffect, useState } from 'react';
import { api, type LvSummary } from './api';
import { LvEditor } from './LvEditor';

export function App() {
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(location.search).get('lv'));

  const open = (id: string | null) => {
    setOpenId(id);
    history.replaceState(null, '', id ? `?lv=${id}` : location.pathname);
  };

  return openId ? <LvEditor id={openId} onClose={() => open(null)} /> : <Startseite onOpen={open} />;
}

function Startseite({ onOpen }: { onOpen: (id: string) => void }) {
  const [lvs, setLvs] = useState<LvSummary[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => api.list().then(setLvs).catch((e) => setFehler(e.message));
  useEffect(() => { reload(); }, []);

  const onImport = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setFehler(null);
    try {
      const s = await api.importFile(files[0]!);
      onOpen(s.lv.id);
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
    <div className="start">
      <header className="topbar">
        <strong>Ausschreibung</strong>
        <span className="muted">Leistungsverzeichnisse nach ÖNORM A 2063</span>
      </header>
      <main className="start-main">
        <div className="actions">
          <label className="btn primary">
            {busy ? 'Importiere …' : 'Datei importieren (ONLV)'}
            <input type="file" accept=".onlv,.ONLV,.onlb,.xml" hidden onChange={(e) => onImport(e.target.files)} />
          </label>
          <button className="btn" onClick={onNeu}>Neues LV</button>
        </div>
        {fehler && <div className="error">{fehler}</div>}
        <table className="grid">
          <thead>
            <tr><th>LV</th><th>Vorhaben</th><th>Bezeichnung</th><th>Quelle</th><th>Geändert</th><th /></tr>
          </thead>
          <tbody>
            {lvs?.map((l) => (
              <tr key={l.id} className="clickable" onDoubleClick={() => onOpen(l.id)}>
                <td>{l.lvCode}</td>
                <td>{l.vorhaben}</td>
                <td>{l.lvBezeichnung}</td>
                <td className="muted">{l.quelle}</td>
                <td className="muted">{new Date(l.geaendertAm).toLocaleString('de-AT')}</td>
                <td>
                  <button className="btn small" onClick={() => onOpen(l.id)}>Öffnen</button>{' '}
                  <button className="btn small danger" onClick={async () => { if (confirm('LV löschen?')) { await api.remove(l.id); reload(); } }}>Löschen</button>
                </td>
              </tr>
            ))}
            {lvs?.length === 0 && <tr><td colSpan={6} className="muted">Noch keine Leistungsverzeichnisse. Importieren Sie eine ONLV-Datei oder legen Sie ein neues LV an.</td></tr>}
          </tbody>
        </table>
      </main>
    </div>
  );
}
