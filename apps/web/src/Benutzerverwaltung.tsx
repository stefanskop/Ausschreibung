import { useEffect, useState, type FormEvent } from 'react';
import { api, type Benutzer, type Rolle } from './api';
import { ROLLEN_TEXT, useBenutzer } from './App';

export function Benutzerverwaltung() {
  const ich = useBenutzer();
  const [liste, setListe] = useState<Benutzer[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const [neu, setNeu] = useState({ email: '', name: '', rolle: 'bearbeiter' as Rolle, passwort: '' });

  const reload = () => api.benutzer().then(setListe).catch((e) => setFehler(e.message));
  useEffect(() => { reload(); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setFehler(null);
    try { await fn(); await reload(); } catch (e) { setFehler((e as Error).message); }
  };

  const anlegen = (e: FormEvent) => {
    e.preventDefault();
    run(async () => { await api.benutzerAnlegen(neu); setNeu({ email: '', name: '', rolle: 'bearbeiter', passwort: '' }); });
  };

  return (
    <main className="start-main">
      {fehler && <div className="error">{fehler}</div>}
      <table className="grid">
        <thead><tr><th>Name</th><th>E-Mail</th><th>Rolle</th><th>Status</th><th /></tr></thead>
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
              <td>{b.aktiv ? 'aktiv' : <span className="muted">gesperrt</span>}</td>
              <td>
                {b.id !== ich?.id && (
                  <button className="btn small" onClick={() => run(() => api.benutzerAendern(b.id, { aktiv: !b.aktiv }))}>{b.aktiv ? 'Sperren' : 'Entsperren'}</button>
                )}{' '}
                <button className="btn small" onClick={() => {
                  const pw = prompt(`Neues Passwort für ${b.name} (mind. 8 Zeichen)`);
                  if (pw) run(() => api.benutzerAendern(b.id, { passwort: pw }));
                }}>Passwort setzen</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Neuer Benutzer</h3>
      <form className="inline-form" onSubmit={anlegen}>
        <input placeholder="Name" value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} required />
        <input placeholder="E-Mail" type="email" value={neu.email} onChange={(e) => setNeu({ ...neu, email: e.target.value })} required />
        <select value={neu.rolle} onChange={(e) => setNeu({ ...neu, rolle: e.target.value as Rolle })}>
          {(['leser', 'bearbeiter', 'admin'] as Rolle[]).map((r) => <option key={r} value={r}>{ROLLEN_TEXT[r]}</option>)}
        </select>
        <input placeholder="Startpasswort (mind. 8 Zeichen)" type="password" autoComplete="new-password" minLength={8} value={neu.passwort} onChange={(e) => setNeu({ ...neu, passwort: e.target.value })} required />
        <button className="btn primary" type="submit">Anlegen</button>
      </form>
      <p className="muted small">Leser: ansehen und exportieren · Bearbeiter: LVs anlegen, importieren und ändern · Administrator: zusätzlich Benutzerverwaltung</p>
    </main>
  );
}
