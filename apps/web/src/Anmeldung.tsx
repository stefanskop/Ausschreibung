import { useState, type FormEvent } from 'react';
import { api } from './api';

export function Anmeldung({ einrichtung, onAngemeldet }: { einrichtung: boolean; onAngemeldet: () => void }) {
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
      </form>
    </div>
  );
}
