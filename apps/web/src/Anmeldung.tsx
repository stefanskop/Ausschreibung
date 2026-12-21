import { useState, type FormEvent } from 'react';
import { api } from './api';
import { PasswortVergessen } from './Passwort';

export function Anmeldung({ einrichtung, mailAktiv, onAngemeldet }: { einrichtung: boolean; mailAktiv?: boolean; onAngemeldet: () => void }) {
  const [vergessen, setVergessen] = useState(false);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [passwort, setPasswort] = useState('');
  const [fehler, setFehler] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setFehler(null);
    try {
      if (einrichtung) await api.einrichten({ email, name, passwort });
      else await api.anmelden(email, passwort);
      onAngemeldet();
    } catch (err) {
      setFehler((err as Error).message);
    }
  };

  if (vergessen) return <div className="login"><PasswortVergessen emailVorgabe={email} onZurueck={() => setVergessen(false)} /></div>;
  return (
    <div className="login">
      <form className="login-box" onSubmit={submit}>
        <h2>Ausschreibung</h2>
        {einrichtung && <p className="muted">Ersteinrichtung: Legen Sie das Administratorkonto an.</p>}
        <label>E-Mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        {einrichtung && <label>Name<input value={name} onChange={(e) => setName(e.target.value)} required /></label>}
        <label>Passwort
          <input type="password" autoComplete={einrichtung ? 'new-password' : 'current-password'} value={passwort} onChange={(e) => setPasswort(e.target.value)} required minLength={einrichtung ? 8 : undefined} />
        </label>
        {fehler && <div className="error">{fehler}</div>}
        <button className="btn primary" type="submit">{einrichtung ? 'Konto anlegen' : 'Anmelden'}</button>
        {!einrichtung && mailAktiv && <button type="button" className="btn link" onClick={() => setVergessen(true)}>Passwort vergessen?</button>}
        {!einrichtung && !mailAktiv && <p className="muted small">Passwort vergessen? Bitte wenden Sie sich an Ihren Administrator.</p>}
      </form>
    </div>
  );
}
