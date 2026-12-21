import { useEffect, useState, type FormEvent } from 'react';
import { api, type Benutzer, type Mandant, type PasswortEinladung, type Rolle } from './api';
import { ROLLEN_TEXT, useBenutzer } from './App';

export function Benutzerverwaltung() {
  const ich = useBenutzer();
  const [liste, setListe] = useState<Benutzer[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neu, setNeu] = useState({ email: '', name: '', rolle: 'bearbeiter' as Rolle, passwort: '', mandantId: '' });
  const [mandanten, setMandanten] = useState<Mandant[]>([]);
  const [neuerMandant, setNeuerMandant] = useState('');
  // Zuletzt erzeugter Link zum Festlegen des Passworts (zum Weitergeben, falls keine Mail ging)
  const [einladung, setEinladung] = useState<(PasswortEinladung & { name: string }) | null>(null);
  // Systemadministratoren (ohne Mandant) verwalten Mandanten und ordnen Benutzer zu
  const system = ich?.mandantId === null;
  const mandantName = (id: string | null) => (id ? mandanten.find((m) => m.id === id)?.name ?? '?' : 'alle (System)');

  const reload = () => Promise.all([
    api.benutzer().then(setListe),
    api.mandanten().then(setMandanten),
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
        <thead><tr><th>Name</th><th>E-Mail</th><th>Rolle</th>{(system && mandanten.length > 0) && <th>Mandant</th>}<th>Status</th><th /></tr></thead>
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
      <p className="muted small">Leser: ansehen und exportieren · Bearbeiter: LVs anlegen, importieren und ändern · Administrator: zusätzlich Benutzerverwaltung</p>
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
