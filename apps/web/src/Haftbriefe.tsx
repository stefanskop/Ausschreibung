import { useEffect, useMemo, useState } from 'react';
import { HAFTBRIEF_ARTEN, formatDecimal, type HaftbriefEintrag, type HaftbriefStatus } from '@ausschreibung/core';
import { haftbriefe } from './api';

const datum = (d?: string) => (d ? d.split('-').reverse().join('.') : '');
const STATUS: Record<HaftbriefStatus, string> = { aktiv: 'aktiv', laeuftAb: 'läuft bald ab', abgelaufen: 'abgelaufen', zurueckgegeben: 'zurückgegeben' };

/** Haftbriefverwaltung über alle Projekte: Ablauf überwachen, Termine in den Kalender übernehmen */
export function Haftbriefe({ onOpen }: { onOpen: (id: string) => void }) {
  const [liste, setListe] = useState<HaftbriefEintrag[] | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [status, setStatus] = useState<HaftbriefStatus | ''>('');
  const [erinnerung, setErinnerung] = useState('30');
  useEffect(() => { haftbriefe().then(setListe).catch((e) => setFehler(e.message)); }, []);
  const summen = useMemo(() => {
    const s = { aktiv: 0, laeuftAb: 0, abgelaufen: 0, zurueckgegeben: 0 } as Record<HaftbriefStatus, number>;
    for (const e of liste ?? []) s[e.status]++;
    return s;
  }, [liste]);
  if (fehler) return <main className="start-main"><div className="error">{fehler}</div></main>;
  if (!liste) return <main className="start-main muted">Lade …</main>;
  const sichtbar = status ? liste.filter((e) => e.status === status) : liste;
  const offen = liste.filter((e) => !e.haftbrief.zurueckgegeben).reduce((a, e) => a + Number(e.haftbrief.betrag || 0), 0);
  return (
    <main className="start-main haftbriefe">
      <div className="kennzahlen">
        {(Object.keys(STATUS) as HaftbriefStatus[]).map((k) => (
          <button key={k} className={`kennzahl${status === k ? ' active' : ''}`} onClick={() => setStatus(status === k ? '' : k)}>
            <span className="muted small">{STATUS[k]}</span><strong>{summen[k]}</strong>
          </button>
        ))}
        <div><span className="muted small">offene Haftungssumme</span><strong>{formatDecimal(offen.toFixed(2))} €</strong></div>
        <span className="spacer" />
        <label className="inline small">Erinnerung <input className="num w4" value={erinnerung} onChange={(e) => setErinnerung(e.target.value.replace(/\D/g, ''))} /> Tage vorher</label>
        <a className="btn small" href={`/api/haftbriefe/ics?erinnerung=${erinnerung || '0'}`}>Kalender (.ics)</a>
      </div>
      {!liste.length && <p className="muted">Keine Haftbriefe erfasst. Haftbriefe werden im LV unter „Abrechnung → Einstellungen“ angelegt.</p>}
      {sichtbar.length > 0 && (
        <table className="grid">
          <thead><tr><th>Art</th><th>Bank / Versicherung</th><th>Nr.</th><th className="num">Betrag</th><th>ausgestellt</th><th>gültig bis</th><th>Status</th><th>LV</th></tr></thead>
          <tbody>
            {sichtbar.map((e) => (
              <tr key={e.haftbrief.id} className={`klickbar hb-${e.status}`} onClick={() => onOpen(e.lvId)}>
                <td>{HAFTBRIEF_ARTEN[e.haftbrief.art]}</td><td>{e.haftbrief.bank}</td><td>{e.haftbrief.nummer}</td>
                <td className="num">{formatDecimal(e.haftbrief.betrag)}</td><td>{datum(e.haftbrief.ausgestellt)}</td><td>{datum(e.haftbrief.gueltigBis)}</td>
                <td>{STATUS[e.status]}{e.status === 'laeuftAb' && e.tage !== undefined ? ` (${e.tage} Tage)` : e.status === 'zurueckgegeben' ? ` am ${datum(e.haftbrief.zurueckgegeben)}` : ''}</td>
                <td>{[e.vorhaben, [e.lvCode, e.bezeichnung].filter(Boolean).join(' ')].filter(Boolean).join(' – ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
