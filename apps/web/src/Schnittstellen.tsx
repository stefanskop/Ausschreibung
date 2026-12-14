import { useEffect, useState, type FormEvent } from 'react';
import { api, type ApiSchluessel, type Rolle, type Webhook } from './api';
import { ROLLEN_TEXT, useBenutzer } from './App';

/** Einstellungen für verbundene Programme: API-Schlüssel, Webhooks, API-Dokumentation. */
export function Schnittstellen({ anmeldungAktiv }: { anmeldungAktiv: boolean }) {
  const ich = useBenutzer();
  const admin = !anmeldungAktiv || ich?.rolle === 'admin';
  return (
    <main className="start-main">
      <p className="muted">
        Über die Programmierschnittstelle können andere Programme, z.B. Ihr Projektmanagement, Projekte und Leistungsverzeichnisse lesen und anlegen.
        Die vollständige Beschreibung aller Funktionen finden Sie in der <a href="/api/docs" target="_blank" rel="noreferrer">API-Dokumentation</a>.
      </p>
      {anmeldungAktiv && <SchluesselListe />}
      {admin && <WebhookListe />}
    </main>
  );
}

function SchluesselListe() {
  const ich = useBenutzer();
  const [liste, setListe] = useState<ApiSchluessel[]>([]);
  const [neu, setNeu] = useState({ name: '', rolle: 'leser' as Rolle });
  const [token, setToken] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const reload = () => api.schluessel().then(setListe).catch((e) => setFehler(e.message));
  useEffect(() => { reload(); }, []);
  const rollen = (['leser', 'bearbeiter', 'admin'] as Rolle[]).filter((r) => r !== 'admin' || ich?.rolle === 'admin').filter((r) => r !== 'bearbeiter' || ich?.rolle !== 'leser');

  const anlegen = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    try {
      const s = await api.schluesselAnlegen(neu.name, neu.rolle);
      setToken(s.token ?? null);
      setNeu({ name: '', rolle: neu.rolle });
      reload();
    } catch (err) { setFehler((err as Error).message); }
  };

  return (
    <section>
      <h3>API-Schlüssel</h3>
      <p className="muted">Ein Schlüssel wird im Kopf jeder Anfrage mitgeschickt (<code>Authorization: Bearer asp_…</code>). Er hat höchstens die Rechte seines Benutzers.</p>
      {fehler && <div className="error">{fehler}</div>}
      {token && (
        <div className="hinweis">
          <strong>Neuer Schlüssel – bitte jetzt kopieren, er wird nicht noch einmal angezeigt:</strong>
          <div className="row"><code className="token">{token}</code><button className="btn small" onClick={(e) => kopieren(token, e.currentTarget)}>Kopieren</button><button className="btn small" onClick={() => setToken(null)}>Fertig</button></div>
        </div>
      )}
      <table className="grid">
        <thead><tr><th>Name</th><th>Schlüssel</th><th>Rechte</th><th>Benutzer</th><th>Angelegt</th><th>Zuletzt genutzt</th><th /></tr></thead>
        <tbody>
          {liste.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td><code>{s.praefix}…</code></td>
              <td>{ROLLEN_TEXT[s.rolle]}</td>
              <td className="muted">{s.benutzerName ?? ''}</td>
              <td className="muted">{new Date(s.erstelltAm).toLocaleDateString('de-AT')}</td>
              <td className="muted">{s.zuletztGenutzt ? new Date(s.zuletztGenutzt).toLocaleString('de-AT') : 'nie'}</td>
              <td><button className="btn small danger" onClick={async () => { if (confirm(`Schlüssel „${s.name}“ widerrufen? Programme, die ihn nutzen, verlieren sofort den Zugriff.`)) { await api.schluesselLoeschen(s.id); reload(); } }}>Widerrufen</button></td>
            </tr>
          ))}
          {liste.length === 0 && <tr><td colSpan={7} className="muted">Noch keine API-Schlüssel.</td></tr>}
        </tbody>
      </table>
      <form className="inline-form" onSubmit={anlegen}>
        <input placeholder="Name, z.B. Projektmanagement" value={neu.name} onChange={(e) => setNeu({ ...neu, name: e.target.value })} required />
        <select value={neu.rolle} onChange={(e) => setNeu({ ...neu, rolle: e.target.value as Rolle })}>
          {rollen.map((r) => <option key={r} value={r}>{ROLLEN_TEXT[r]}</option>)}
        </select>
        <button className="btn primary">Schlüssel anlegen</button>
      </form>
    </section>
  );
}

function WebhookListe() {
  const [liste, setListe] = useState<Webhook[]>([]);
  const [ereignisse, setEreignisse] = useState<Record<string, string>>({});
  const [neu, setNeu] = useState({ url: '', beschreibung: '', ereignisse: [] as string[] });
  const [geheimnis, setGeheimnis] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<string | null>(null);
  const reload = () => api.webhooks().then(setListe).catch((e) => setFehler(e.message));
  useEffect(() => { reload(); api.webhookEreignisse().then(setEreignisse).catch(() => {}); }, []);

  const run = async (fn: () => Promise<unknown>) => {
    setFehler(null);
    setMeldung(null);
    try { await fn(); await reload(); } catch (e) { setFehler((e as Error).message); }
  };
  const anlegen = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const w = await api.webhookAnlegen({ url: neu.url.trim(), beschreibung: neu.beschreibung, ereignisse: neu.ereignisse.length ? neu.ereignisse : ['*'] });
      setGeheimnis(w.geheimnis ?? null);
      setNeu({ url: '', beschreibung: '', ereignisse: [] });
    });
  };
  const text = (e: string[]) => (e.includes('*') ? 'alle' : e.map((x) => ereignisse[x] ?? x).join(', '));

  return (
    <section>
      <h3>Webhooks</h3>
      <p className="muted">
        Bei jedem gewählten Ereignis schickt die Ausschreibung eine Nachricht (JSON, POST) an die Adresse, z.B. damit Ihr Projektmanagement einen erteilten Auftrag übernimmt.
        Jede Nachricht trägt im Kopf <code>X-Ausschreibung-Signatur</code> (HMAC-SHA256 mit dem Geheimnis), damit der Empfänger die Herkunft prüfen kann.
      </p>
      {fehler && <div className="error">{fehler}</div>}
      {meldung && <div className="hinweis">{meldung}</div>}
      {geheimnis && (
        <div className="hinweis">
          <strong>Geheimnis für die Signatur – bitte jetzt im Empfänger hinterlegen, es wird nicht noch einmal angezeigt:</strong>
          <div className="row"><code className="token">{geheimnis}</code><button className="btn small" onClick={(e) => kopieren(geheimnis, e.currentTarget)}>Kopieren</button><button className="btn small" onClick={() => setGeheimnis(null)}>Fertig</button></div>
        </div>
      )}
      <table className="grid">
        <thead><tr><th>Adresse</th><th>Ereignisse</th><th>Beschreibung</th><th>Letzte Zustellung</th><th>Aktiv</th><th /></tr></thead>
        <tbody>
          {liste.map((w) => (
            <tr key={w.id}>
              <td><code>{w.url}</code></td>
              <td>{text(w.ereignisse)}</td>
              <td className="muted">{w.beschreibung ?? ''}</td>
              <td className="muted">{w.letzterVersand ? `${new Date(w.letzterVersand).toLocaleString('de-AT')} · ${w.letzterStatus ?? ''}` : '–'}</td>
              <td><input type="checkbox" checked={w.aktiv} onChange={(e) => run(() => api.webhookAendern(w.id, { aktiv: e.target.checked }))} /></td>
              <td className="nowrap">
                <button className="btn small" onClick={() => run(async () => { const r = await api.webhookTesten(w.id); setMeldung(r.ok ? `Testnachricht zugestellt (${r.status}).` : `Testnachricht nicht zugestellt: ${r.status}`); })}>Testen</button>{' '}
                <button className="btn small danger" onClick={() => { if (confirm('Webhook löschen?')) run(() => api.webhookLoeschen(w.id)); }}>Löschen</button>
              </td>
            </tr>
          ))}
          {liste.length === 0 && <tr><td colSpan={6} className="muted">Noch keine Webhooks.</td></tr>}
        </tbody>
      </table>
      <form className="form breit pad-s" onSubmit={anlegen}>
        <div className="row">
          <label>Adresse *<input type="url" placeholder="https://projektmanagement.firma.at/api/hooks/ausschreibung" value={neu.url} onChange={(e) => setNeu({ ...neu, url: e.target.value })} required /></label>
          <label>Beschreibung<input value={neu.beschreibung} onChange={(e) => setNeu({ ...neu, beschreibung: e.target.value })} /></label>
        </div>
        <div className="row wrap">
          <span className="muted">Ereignisse (keine Auswahl = alle):</span>
          {Object.entries(ereignisse).map(([k, t]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={neu.ereignisse.includes(k)} onChange={(e) => setNeu({ ...neu, ereignisse: e.target.checked ? [...neu.ereignisse, k] : neu.ereignisse.filter((x) => x !== k) })} /> {t}
            </label>
          ))}
        </div>
        <div><button className="btn primary">Webhook anlegen</button></div>
      </form>
    </section>
  );
}

/** In die Zwischenablage; ohne HTTPS gibt es die Zwischenablage-Schnittstelle nicht, dann den Text markieren */
function kopieren(text: string, knopf: HTMLElement) {
  if (navigator.clipboard) { navigator.clipboard.writeText(text).catch(() => markieren(knopf)); return; }
  markieren(knopf);
  try { document.execCommand('copy'); } catch { /* Benutzer kopiert selbst mit Strg+C */ }
}
function markieren(knopf: HTMLElement) {
  const code = knopf.parentElement?.querySelector('code');
  if (!code) return;
  const r = document.createRange();
  r.selectNodeContents(code);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}
