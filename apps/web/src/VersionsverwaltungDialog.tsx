import { useEffect, useState } from 'react';
import { api, type LvVersion } from './api';

/**
 * Projekt → Versionsverwaltung wie im Original: aktuellen Projektstand unter einer freien Bezeichnung aufnehmen,
 * eine Version wiederherstellen (der aktuelle Stand wird vorher automatisch als Version gesichert) oder
 * „Kopieren nach …“ (neues LV aus der Version; aktueller Stand und Versionsliste bleiben unverändert).
 */
const T = ({ t, i }: { t: string; i: number }) => <>{t.slice(0, i)}<u>{t[i]}</u>{t.slice(i + 1)}</>;
const zeit = (iso: string) => new Date(iso).toLocaleString('de-AT', { dateStyle: 'medium', timeStyle: 'short' });

export function VersionsverwaltungDialog({ lvId, dirty, schreibrecht, speichern, onWiederhergestellt, onKopie, onClose }: {
  lvId: string; dirty: boolean; schreibrecht: boolean; speichern: () => Promise<boolean>;
  onWiederhergestellt: () => Promise<void>; onKopie: (id: string) => void; onClose: () => void;
}) {
  const [liste, setListe] = useState<LvVersion[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [bez, setBez] = useState('');
  const [text, setText] = useState<{ t: string; fehler?: boolean } | null>(null);
  const [kopie, setKopie] = useState<string | null>(null);
  const [frage, setFrage] = useState<'wiederherstellen' | 'loeschen' | null>(null);
  const laden = () => api.versionen(lvId).then(setListe).catch((e) => setText({ t: (e as Error).message, fehler: true }));
  useEffect(() => { void laden(); }, [lvId]); // eslint-disable-line react-hooks/exhaustive-deps
  const v = liste?.find((x) => x.id === sel);
  const ro = !schreibrecht;
  const fehler = (e: unknown) => setText({ t: (e as Error).message, fehler: true });

  const aufnehmen = async () => {
    if (!bez.trim()) { setText({ t: 'Bitte eine Bezeichnung eingeben.', fehler: true }); return; }
    if (dirty && !(await speichern())) return;
    try { await api.versionAufnehmen(lvId, bez.trim()); setText({ t: `Aktueller Stand als „${bez.trim()}“ aufgenommen.` }); setBez(''); await laden(); } catch (e) { fehler(e); }
  };
  const wiederherstellen = async () => {
    if (!v) return;
    setFrage(null);
    if (dirty && !(await speichern())) return;
    try {
      const r = await api.versionWiederherstellen(lvId, v.id);
      await onWiederhergestellt();
      setText({ t: `Version „${v.bezeichnung}“ wiederhergestellt. Der bisherige Stand wurde als „${r.gesichertAls}“ gesichert.` });
      await laden();
    } catch (e) { fehler(e); }
  };
  const kopieren = async () => {
    if (!v) return;
    try { const k = await api.versionKopieren(lvId, v.id); setText({ t: `Version „${v.bezeichnung}“ als neues LV „${k.lv.kenndaten.lvBezeichnung}“ angelegt.` }); setKopie(k.lv.id); } catch (e) { fehler(e); }
  };
  const loeschen = async () => {
    if (!v) return;
    setFrage(null);
    try { await api.versionLoeschen(lvId, v.id); setSel(null); await laden(); } catch (e) { fehler(e); }
  };

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal vv-dialog" role="dialog" aria-label="Versionsverwaltung" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>Versionsverwaltung</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="vv-inhalt">
          <fieldset className="rd-gruppe">
            <legend>Aktuellen Projektstand in die Versionsverwaltung aufnehmen</legend>
            <div className="row">
              <label className="vv-bez">Bezeichnung<input aria-label="Bezeichnung" value={bez} maxLength={80} disabled={ro} placeholder="z.B. Vor Abgabe" onChange={(e) => setBez(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void aufnehmen()} /></label>
              <button className="btn primary" disabled={ro} onClick={() => void aufnehmen()}><T t="Aufnehmen" i={0} /></button>
            </div>
          </fieldset>
          <div className="vv-liste" role="listbox" aria-label="Versionen">
            <table className="grid"><thead><tr><th>Version</th><th>Gesichert am</th><th>von</th></tr></thead>
              <tbody>
                {(liste ?? []).map((x) => (
                  <tr key={x.id} role="option" aria-selected={x.id === sel} className={x.id === sel ? 'sel' : ''} onClick={() => setSel(x.id)} onDoubleClick={() => { setSel(x.id); setFrage('wiederherstellen'); }}>
                    <td>{x.bezeichnung}</td><td>{zeit(x.erstellt)}</td><td>{x.von ?? ''}</td>
                  </tr>
                ))}
                {liste && !liste.length && <tr><td colSpan={3} className="muted">Noch keine Version gespeichert.</td></tr>}
                {!liste && <tr><td colSpan={3} className="muted">Lade …</td></tr>}
              </tbody>
            </table>
          </div>
          {frage && v && <div className="vv-frage warn">
            {frage === 'wiederherstellen' ? <>Version „{v.bezeichnung}“ wiederherstellen? Der aktuelle Stand wird vorher automatisch als Version gesichert.</> : <>Version „{v.bezeichnung}“ endgültig löschen?</>}
            <span className="spacer" />
            <button className="btn primary" onClick={() => void (frage === 'wiederherstellen' ? wiederherstellen() : loeschen())}>Ja</button>
            <button className="btn" onClick={() => setFrage(null)}>Nein</button>
          </div>}
          {text && <p className={`small ${text.fehler ? 'warn' : 'muted'}`} role="status">{text.t} {kopie && !text.fehler && <button className="link" onClick={() => onKopie(kopie)}>Kopie öffnen</button>}</p>}
        </div>
        <footer>
          <button className="btn" disabled={ro || !v} onClick={() => setFrage('wiederherstellen')}><T t="Wiederherstellen" i={0} /></button>
          <button className="btn" disabled={ro || !v} onClick={() => void kopieren()}><T t="Kopieren nach …" i={0} /></button>
          <button className="btn" disabled={ro || !v} onClick={() => setFrage('loeschen')}><T t="Löschen" i={0} /></button>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Schließen</button>
        </footer>
      </div>
    </div>
  );
}
