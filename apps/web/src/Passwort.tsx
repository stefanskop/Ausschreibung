import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api';

/** Neues Passwort zweimal eingeben; prüft Länge und Übereinstimmung */
function NeuesPasswort({ wert, setWert, wdh, setWdh }: { wert: string; setWert: (v: string) => void; wdh: string; setWdh: (v: string) => void }) {
  return (
    <>
      <label>Neues Passwort<input type="password" autoComplete="new-password" minLength={8} value={wert} onChange={(e) => setWert(e.target.value)} required /></label>
      <label>Neues Passwort wiederholen<input type="password" autoComplete="new-password" minLength={8} value={wdh} onChange={(e) => setWdh(e.target.value)} required /></label>
      <p className="muted small">Mindestens 8 Zeichen.</p>
    </>
  );
}
const pruefen = (a: string, b: string) => (a.length < 8 ? 'Das Passwort muss mindestens 8 Zeichen haben.' : a !== b ? 'Die beiden Passwörter stimmen nicht überein.' : null);

/** Seite für Einladungs- und Zurücksetzen-Links (?passwort=…) */
export function PasswortFestlegen({ token, onFertig }: { token: string; onFertig: () => void }) {
  const [info, setInfo] = useState<{ name: string; email: string; zweck: 'einladung' | 'zuruecksetzen' } | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [pw, setPw] = useState('');
  const [wdh, setWdh] = useState('');
  useEffect(() => { api.passwortLink(token).then(setInfo, (e) => setFehler((e as Error).message)); }, [token]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f = pruefen(pw, wdh);
    if (f) { setFehler(f); return; }
    try {
      await api.passwortUeberLink(token, pw);
      history.replaceState(null, '', location.pathname);
      onFertig();
    } catch (err) { setFehler((err as Error).message); }
  };

  return (
    <div className="login">
      <form className="login-box" onSubmit={submit}>
        <h2>{info?.zweck === 'einladung' ? 'Passwort festlegen' : 'Neues Passwort'}</h2>
        {info && <p className="muted">{info.name} · {info.email}</p>}
        {info && <NeuesPasswort wert={pw} setWert={setPw} wdh={wdh} setWdh={setWdh} />}
        {fehler && <div className="error">{fehler}</div>}
        {info && <button className="btn primary" type="submit">Passwort speichern und anmelden</button>}
        {!info && fehler && <button type="button" className="btn" onClick={() => { history.replaceState(null, '', location.pathname); onFertig(); }}>Zur Anmeldung</button>}
      </form>
    </div>
  );
}

/** „Passwort vergessen?“ auf der Anmeldeseite */
export function PasswortVergessen({ emailVorgabe, onZurueck }: { emailVorgabe: string; onZurueck: () => void }) {
  const [email, setEmail] = useState(emailVorgabe);
  const [gesendet, setGesendet] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    try { await api.passwortVergessen(email); setGesendet(true); } catch (err) { setFehler((err as Error).message); }
  };
  return (
    <form className="login-box" onSubmit={submit}>
      <h2>Passwort vergessen</h2>
      {gesendet ? (
        <p>Wenn es zu <strong>{email}</strong> einen Zugang gibt, wurde soeben ein Link zum Festlegen eines neuen Passworts gesendet. Der Link ist 2 Stunden gültig.</p>
      ) : (
        <>
          <p className="muted">Sie erhalten eine E-Mail mit einem Link, über den Sie ein neues Passwort festlegen.</p>
          <label>E-Mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
          {fehler && <div className="error">{fehler}</div>}
          <button className="btn primary" type="submit">Link senden</button>
        </>
      )}
      <button type="button" className="btn link" onClick={onZurueck}>Zurück zur Anmeldung</button>
    </form>
  );
}

/** Eigenes Passwort ändern (Dialog im Programmkopf) */
export function PasswortAendernDialog({ onClose }: { onClose: () => void }) {
  const [alt, setAlt] = useState('');
  const [pw, setPw] = useState('');
  const [wdh, setWdh] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);
  const [fertig, setFertig] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const f = pruefen(pw, wdh);
    if (f) { setFehler(f); return; }
    try { await api.passwortAendern(alt, pw); setFertig(true); setFehler(null); } catch (err) { setFehler((err as Error).message); }
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <form className="modal passwort-dialog" role="dialog" aria-label="Passwort ändern" onSubmit={submit}>
        <header><strong>Passwort ändern</strong></header>
        <div className="pad login-felder">
          {fertig ? <p>Ihr Passwort wurde geändert. Auf anderen Geräten müssen Sie sich neu anmelden.</p> : (
            <>
              <label>Bisheriges Passwort<input type="password" autoComplete="current-password" value={alt} onChange={(e) => setAlt(e.target.value)} required autoFocus /></label>
              <NeuesPasswort wert={pw} setWert={setPw} wdh={wdh} setWdh={setWdh} />
            </>
          )}
          {fehler && <div className="error">{fehler}</div>}
        </div>
        <footer className="row end">
          {!fertig && <button className="btn primary" type="submit">Speichern</button>}
          <button className="btn" type="button" onClick={onClose}>{fertig ? 'Schließen' : 'Abbrechen'}</button>
        </footer>
      </form>
    </div>
  );
}
