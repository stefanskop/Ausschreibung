import { useEffect, useState, type FormEvent } from 'react';
import { api, type Benutzer, type Mandant, type PasswortEinladung, type Projekt, type ProjektRolle, type Rolle } from './api';
import { ROLLEN_TEXT, useBenutzer } from './App';

export function Benutzerverwaltung() {
  const ich = useBenutzer();
  const [liste, setListe] = useState<Benutzer[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neu, setNeu] = useState({ email: '', name: '', rolle: 'bearbeiter' as Rolle, passwort: '', mandantId: '' });
  const [mandanten, setMandanten] = useState<Mandant[]>([]);
  const [projekte, setProjekte] = useState<Projekt[]>([]);
  // Benutzer, dessen Projektrechte gerade bearbeitet werden
  const [rechteVon, setRechteVon] = useState<string | null>(null);
  const [mailAktiv, setMailAktiv] = useState<boolean | undefined>(undefined);
  const [mailMeldung, setMailMeldung] = useState<string | null>(null);
  const [neuerMandant, setNeuerMandant] = useState('');
  // Zuletzt erzeugter Link zum Festlegen des Passworts (zum Weitergeben, falls keine Mail ging)
  const [einladung, setEinladung] = useState<(PasswortEinladung & { name: string }) | null>(null);
  // Systemadministratoren (ohne Mandant) verwalten Mandanten und ordnen Benutzer zu
  const system = ich?.mandantId === null;
  const mandantName = (id: string | null) => (id ? mandanten.find((m) => m.id === id)?.name ?? '?' : 'alle (System)');

  const reload = () => Promise.all([
    api.benutzer().then(setListe),
    api.mandanten().then(setMandanten),
    api.projekte().then(setProjekte),
    api.status().then((st) => setMailAktiv(!!st.mailAktiv)),
  ]).catch((e) => setFehler(e.message));
  useEffect(() => { reload(); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setFehler(null);
    try { await fn(); await reload(); } catch (e) { setFehler((e as Error).message); }
  };

  const anlegen = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const b = await api.benutzerAnlegen({ ...neu, passwort: neu.passwort || undefined, mandantId: neu.mandantId || null });
      setEinladung(b.einladung ? { ...b.einladung, name: b.name } : null);
      setNeu({ email: '', name: '', rolle: 'bearbeiter', passwort: '', mandantId: neu.mandantId });
    });
  };

  return (
    <main className="start-main">
      {fehler && <div className="error">{fehler}</div>}
      <table className="grid">
        <thead><tr><th>Name</th><th>E-Mail</th><th>Rolle</th>{(system && mandanten.length > 0) && <th>Mandant</th>}<th>Projekte</th><th>Status</th><th /></tr></thead>
        <tbody>
          {liste.map((b) => (
            <tr key={b.id}>
              <td>{b.name}</td>
              <td>{b.email}</td>
              <td>
                <select value={b.rolle} disabled={b.id === ich?.id} onChange={(e) => run(() => api.benutzerAendern(b.id, { rolle: e.target.value as Rolle }))}>
                  {(['leser', 'bearbeiter', 'admin'] as Rolle[]).map((r) => <option key={r} value={r}>{ROLLEN_TEXT[r]}</option>)}
                </select>
              </td>
              {(system && mandanten.length > 0) && (
                <td>
                  <select value={b.mandantId ?? ''} disabled={b.id === ich?.id} onChange={(e) => run(() => api.benutzerAendern(b.id, { mandantId: e.target.value || null }))}>
                    <option value="">{mandantName(null)}</option>
                    {mandanten.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select>
                </td>
              )}
              <td>
                {b.rolle === 'admin' ? <span className="muted">alle</span> : (
                  <button className="btn small link" title="Festlegen, welche Projekte der Benutzer sieht und bearbeiten darf" onClick={() => setRechteVon(rechteVon === b.id ? null : b.id)}>
                    {b.projekteBeschraenkt ? `${Object.keys(b.projektRechte ?? {}).length} freigegeben` : 'alle'}
                  </button>
                )}
              </td>
              <td>{b.aktiv ? 'aktiv' : <span className="muted">gesperrt</span>}</td>
              <td>
                {b.id !== ich?.id && (
                  <button className="btn small" onClick={() => run(() => api.benutzerAendern(b.id, { aktiv: !b.aktiv }))}>{b.aktiv ? 'Sperren' : 'Entsperren'}</button>
                )}{' '}
                {b.aktiv && b.id !== ich?.id && (
                  <button className="btn small" title="Link, über den der Benutzer sein Passwort selbst festlegt (7 Tage gültig); wird per E-Mail gesendet, wenn der Versand eingerichtet ist"
                    onClick={() => run(async () => setEinladung({ ...(await api.benutzerPasswortLink(b.id)), name: b.name }))}>Passwort-Link</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rechteVon && liste.find((b) => b.id === rechteVon) && (
        <ProjektRechte
          key={rechteVon}
          benutzer={liste.find((b) => b.id === rechteVon)!}
          projekte={projekte.filter((p) => { const b = liste.find((x) => x.id === rechteVon)!; return !b.mandantId || p.mandantId === b.mandantId; })}
          speichern={(beschraenkt, rechte) => run(async () => { await api.benutzerProjekte(rechteVon, beschraenkt, rechte); setRechteVon(null); })}
          schliessen={() => setRechteVon(null)}
        />
      )}
      {einladung && (
        <div className="hinweis-box">
          <p>{einladung.gesendet ? `Der Link zum Festlegen des Passworts wurde an ${einladung.name} gesendet.` : `Bitte geben Sie ${einladung.name} diesen Link weiter (7 Tage gültig, E-Mail-Versand ist nicht eingerichtet):`}</p>
          <div className="row">
            <input className="mono" readOnly value={einladung.link} onFocus={(e) => e.target.select()} aria-label="Link zum Festlegen des Passworts" style={{ flex: 1 }} />
            <button className="btn small" onClick={() => void navigator.clipboard?.writeText(einladung.link)}>Kopieren</button>
            <button className="btn small" onClick={() => setEinladung(null)}>Schließen</button>
          </div>
        </div>
      )}
      <h3>Neuer Benutzer</h3>
      <form className="inline-form" onSubmit={anlegen}>
        <input placeholder="Name" value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} required />
        <input placeholder="E-Mail" type="email" value={neu.email} onChange={(e) => setNeu({ ...neu, email: e.target.value })} required />
        <select value={neu.rolle} onChange={(e) => setNeu({ ...neu, rolle: e.target.value as Rolle })}>
          {(['leser', 'bearbeiter', 'admin'] as Rolle[]).map((r) => <option key={r} value={r}>{ROLLEN_TEXT[r]}</option>)}
        </select>
        {system && mandanten.length > 0 && (
          <select value={neu.mandantId} onChange={(e) => setNeu({ ...neu, mandantId: e.target.value })} title="Mandant">
            <option value="">Mandant: {mandantName(null)}</option>
            {mandanten.map((m) => <option key={m.id} value={m.id}>Mandant: {m.name}</option>)}
          </select>
        )}
        <input placeholder="Startpasswort (leer = legt der Benutzer selbst fest)" title="Leer lassen: der Benutzer erhält einen Link und legt sein Passwort selbst fest" type="password" autoComplete="new-password" minLength={8} value={neu.passwort} onChange={(e) => setNeu({ ...neu, passwort: e.target.value })} />
        <button className="btn primary" type="submit">Anlegen</button>
      </form>
      <p className="muted small">Leser: ansehen und exportieren · Bearbeiter: LVs anlegen, importieren und ändern · Administrator: zusätzlich Benutzerverwaltung.
        Unter „Projekte“ lässt sich ein Benutzer auf einzelne Projekte beschränken, je Projekt nur lesend oder bearbeitend (höchstens mit seiner Rolle).</p>
      <h3>E-Mail-Versand</h3>
      {mailAktiv === false && <p className="muted small">Nicht eingerichtet. Einladungs- und Passwort-Links müssen Sie selbst weitergeben. Eingerichtet wird der Versand mit den SMTP-Angaben in der Compose-Datei (siehe docs/WEBADRESSE.md).</p>}
      {mailAktiv && (
        <div className="row">
          <span className="small">Eingerichtet. Einladungen und „Passwort vergessen“ gehen per E-Mail hinaus.</span>
          <button className="btn small" onClick={() => { setMailMeldung(null); setFehler(null); api.mailTest().then((r) => setMailMeldung(`Testmail an ${r.an} gesendet.`), (e) => setFehler((e as Error).message)); }}>Testmail an mich</button>
          {mailMeldung && <span className="small">{mailMeldung}</span>}
        </div>
      )}
      {!system && ich?.mandantId && <p className="muted small">Mandant: {mandantName(ich.mandantId)}. Sie sehen nur Benutzer, Projekte und LVs dieses Mandanten.</p>}

      {system && (
        <>
          <h3>Mandanten</h3>
          <p className="muted small">
            Mandanten trennen die Daten mehrerer Büros oder Abteilungen auf einem Server. Benutzer mit Mandant sehen nur Projekte und LVs ihres Mandanten
            sowie Leistungsbücher ohne Mandant (gemeinsam genutzt, nur lesend). Benutzer ohne Mandant sehen alles. Projekte ordnen Sie im Projektdialog einem Mandanten zu; die LVs wandern mit.
          </p>
          {mandanten.length > 0 && (
            <table className="grid">
              <thead><tr><th>Name</th><th>Benutzer</th><th /></tr></thead>
              <tbody>
                {mandanten.map((m) => (
                  <tr key={m.id}>
                    <td>{m.name}</td>
                    <td className="num">{liste.filter((b) => b.mandantId === m.id).length}</td>
                    <td>
                      <button className="btn small" onClick={() => { const n = prompt('Neuer Name des Mandanten', m.name); if (n) run(() => api.mandantAendern(m.id, n)); }}>Umbenennen</button>{' '}
                      <button className="btn small danger" onClick={() => { if (confirm(`Mandant „${m.name}“ löschen?`)) run(() => api.mandantEntfernen(m.id)); }}>Löschen</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.mandantAnlegen(neuerMandant); setNeuerMandant(''); }); }}>
            <input placeholder="Name des Mandanten, z.B. Büro Graz" value={neuerMandant} onChange={(e) => setNeuerMandant(e.target.value)} required />
            <button className="btn" type="submit">+ Mandant</button>
          </form>
        </>
      )}
    </main>
  );
}

const PROJEKT_ROLLE_TEXT: Record<ProjektRolle | '', string> = { '': 'kein Zugriff', leser: 'Lesen', bearbeiter: 'Bearbeiten' };

/** Rechte je Projekt eines Benutzers: alle Projekte oder nur freigegebene, je Projekt Lesen oder Bearbeiten */
function ProjektRechte({ benutzer, projekte, speichern, schliessen }: {
  benutzer: Benutzer;
  projekte: Projekt[];
  speichern: (beschraenkt: boolean, rechte: Record<string, ProjektRolle>) => void;
  schliessen: () => void;
}) {
  const [beschraenkt, setBeschraenkt] = useState(!!benutzer.projekteBeschraenkt);
  const [rechte, setRechte] = useState<Record<string, ProjektRolle>>(benutzer.projektRechte ?? {});
  const [filter, setFilter] = useState('');
  const setzen = (id: string, r: ProjektRolle | '') => setRechte((alt) => {
    const neu = { ...alt };
    if (r) neu[id] = r; else delete neu[id];
    return neu;
  });
  const alle = (r: ProjektRolle | '') => setRechte(r ? Object.fromEntries(projekte.map((p) => [p.id, r])) : {});
  const sichtbar = projekte
    .filter((p) => !filter || `${p.nummer ?? ''} ${p.name}`.toLowerCase().includes(filter.toLowerCase()))
    .sort((a, b) => (a.nummer ?? '').localeCompare(b.nummer ?? '', 'de', { numeric: true }) || a.name.localeCompare(b.name, 'de'));
  const hoechste: ProjektRolle[] = benutzer.rolle === 'leser' ? ['leser'] : ['leser', 'bearbeiter'];
  return (
    <div className="hinweis-box projekt-rechte">
      <h3>Projekte für {benutzer.name}</h3>
      <label className="row">
        <input type="radio" checked={!beschraenkt} onChange={() => setBeschraenkt(false)} /> Alle Projekte (mit der Rolle {ROLLEN_TEXT[benutzer.rolle]})
      </label>
      <label className="row">
        <input type="radio" checked={beschraenkt} onChange={() => setBeschraenkt(true)} /> Nur freigegebene Projekte
      </label>
      {beschraenkt && (
        <>
          <div className="row">
            <input placeholder="Projekte filtern" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label="Projekte filtern" />
            <span className="muted small">Für alle:</span>
            {(['', ...hoechste] as (ProjektRolle | '')[]).map((r) => <button key={r} className="btn small" onClick={() => alle(r)}>{PROJEKT_ROLLE_TEXT[r]}</button>)}
          </div>
          {projekte.length === 0 ? <p className="muted">Noch keine Projekte vorhanden.</p> : (
            <table className="grid">
              <thead><tr><th>Nr.</th><th>Projekt</th><th>Zugriff</th></tr></thead>
              <tbody>
                {sichtbar.map((p) => (
                  <tr key={p.id}>
                    <td>{p.nummer}</td>
                    <td>{p.name}</td>
                    <td>
                      <select value={rechte[p.id] ?? ''} onChange={(e) => setzen(p.id, e.target.value as ProjektRolle | '')} aria-label={`Zugriff auf ${p.name}`}>
                        {(['', ...hoechste] as (ProjektRolle | '')[]).map((r) => <option key={r} value={r}>{PROJEKT_ROLLE_TEXT[r]}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted small">Leistungsbücher bleiben sichtbar. Projekte, die der Benutzer selbst anlegt, werden ihm automatisch zum Bearbeiten freigegeben.</p>
        </>
      )}
      <div className="row">
        <button className="btn primary" onClick={() => speichern(beschraenkt, beschraenkt ? rechte : {})}>Speichern</button>
        <button className="btn" onClick={schliessen}>Abbrechen</button>
      </div>
    </div>
  );
}
