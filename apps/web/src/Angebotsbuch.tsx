import { useEffect, useState } from 'react';
import { ANGEBOTS_STATUS, angebotsStatistik, formatDecimal, type AngebotsbuchEintrag, type AngebotsStatus } from '@ausschreibung/core';
import { angebotsbuch } from './api';

const dez = (v?: string) => (v ? formatDecimal(v, 2) : '');
const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');

/** Angebotsbuch: alle Angebote mit Status, Summe und Ergebnis */
export function Angebotsbuch({ onOpen }: { onOpen: (id: string) => void }) {
  const [liste, setListe] = useState<AngebotsbuchEintrag[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [status, setStatus] = useState<AngebotsStatus | ''>('');
  useEffect(() => { angebotsbuch().then(setListe).catch((e) => setFehler(e.message)); }, []);
  if (fehler) return <main className="start-main"><div className="error">{fehler}</div></main>;
  if (!liste) return <main className="start-main muted">Lade …</main>;
  const st = angebotsStatistik(liste);
  const sichtbar = status ? liste.filter((e) => e.status === status) : liste;
  return (
    <main className="start-main angebotsbuch">
      <div className="kennzahlen">
        {(Object.keys(ANGEBOTS_STATUS) as AngebotsStatus[]).map((k) => (
          <button key={k} className={`kennzahl${status === k ? ' active' : ''}`} onClick={() => setStatus(status === k ? '' : k)}>
            <span className="muted small">{ANGEBOTS_STATUS[k]}</span><strong>{st.jeStatus[k].anzahl}</strong><span className="small">{dez(st.jeStatus[k].summe)} €</span>
          </button>
        ))}
        {st.trefferquote && <div><span className="muted small">Trefferquote</span><strong>{st.trefferquote.replace('.', ',')} %</strong></div>}
        <span className="spacer" />
        <a className="btn small" href="/api/angebotsbuch/ics" title="Abgabetermine und Ende der Bindefristen für Outlook &amp; Co.">Kalender (.ics)</a>
        <a className="btn small" href="/api/angebotsbuch/xlsx">Excel</a>
      </div>
      {!liste.length && <p className="muted">Das Angebotsbuch ist leer. Nehmen Sie ein LV über „Unternehmer → Angebot“ auf.</p>}
      {sichtbar.length > 0 && (
        <table className="grid">
          <thead><tr><th>Nr.</th><th>Vorhaben</th><th>LV</th><th>Auftraggeber</th><th>Abgabe</th><th>Bindefrist</th><th>Status</th><th className="num">Summe netto</th><th className="num">Abstand</th><th>Rang</th></tr></thead>
          <tbody>
            {sichtbar.map((e) => (
              <tr key={e.lvId} className="klickbar" onClick={() => onOpen(e.lvId)}>
                <td>{e.nr}</td><td>{e.vorhaben}</td><td>{[e.lvCode, e.bezeichnung].filter(Boolean).join(' ')}</td><td>{e.auftraggeber}</td>
                <td>{datum(e.abgabeAm)}</td><td>{datum(e.bindefrist)}</td><td>{ANGEBOTS_STATUS[e.status]}</td><td className="num">{dez(e.summe)}</td>
                <td className="num">{e.abstandProzent ? `${formatDecimal(e.abstandProzent, 2)} %` : ''}</td><td>{e.rang}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
