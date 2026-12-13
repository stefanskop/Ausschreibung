import { useState } from 'react';
import { ausmassSumme, berechne, formatDecimal, FormelFehler, neueAusmassZeile, type AusmassZeile } from '@ausschreibung/core';

interface Props {
  zeilen: AusmassZeile[];
  einheit?: string;
  readOnly?: boolean;
  onChange: (zeilen: AusmassZeile[]) => void;
}

function pruefen(formel: string): { wert?: string; fehler?: string } {
  try { return { wert: berechne(formel) }; } catch (e) { return { fehler: e instanceof FormelFehler ? e.message : 'Ungültiger Ansatz' }; }
}

/** Tabelle mit Rechenansätzen (Ausmaßzeilen); Summe = Menge */
export function AusmassEditor({ zeilen, einheit, readOnly, onChange }: Props) {
  const [neu, setNeu] = useState('');
  const setze = (id: string, feld: 'text' | 'formel', wert: string) =>
    onChange(zeilen.map((z) => (z.id === id ? { ...z, [feld]: feld === 'text' ? wert || undefined : wert } : z)));
  const hinzu = () => {
    if (!neu.trim()) return;
    onChange([...zeilen, neueAusmassZeile(neu.trim())]);
    setNeu('');
  };
  const neuPruefung = neu.trim() ? pruefen(neu) : {};

  return (
    <div className="ausmass">
      <table className="grid">
        <thead><tr><th>Beschreibung</th><th>Rechenansatz</th><th className="num">Ergebnis</th><th /></tr></thead>
        <tbody>
          {zeilen.map((z) => {
            const p = pruefen(z.formel);
            return (
              <tr key={z.id}>
                <td><input className="breit" disabled={readOnly} defaultValue={z.text ?? ''} placeholder="z.B. Achse A–B" onBlur={(e) => setze(z.id, 'text', e.target.value)} /></td>
                <td><input className={`breit mono ${p.fehler ? 'fehlerhaft' : ''}`} disabled={readOnly} defaultValue={z.formel} title={p.fehler} onBlur={(e) => setze(z.id, 'formel', e.target.value)} /></td>
                <td className="num">{p.fehler ? <span className="fehlertext" title={p.fehler}>Fehler</span> : formatDecimal(p.wert!, 3)}</td>
                <td>{!readOnly && <button className="btn tiny danger" title="Zeile löschen" onClick={() => onChange(zeilen.filter((y) => y.id !== z.id))}>×</button>}</td>
              </tr>
            );
          })}
          {!readOnly && (
            <tr>
              <td className="muted small">neue Zeile</td>
              <td>
                <input className={`breit mono ${neuPruefung.fehler ? 'fehlerhaft' : ''}`} value={neu} placeholder="z.B. 2*3,50*(0,25+0,1)" aria-label="Neuer Rechenansatz"
                  onChange={(e) => setNeu(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} />
              </td>
              <td className="num muted">{neuPruefung.fehler ? <span className="fehlertext">{neuPruefung.fehler}</span> : neuPruefung.wert ? formatDecimal(neuPruefung.wert, 3) : ''}</td>
              <td><button className="btn tiny" onClick={hinzu} disabled={!neu.trim()}>+</button></td>
            </tr>
          )}
          <tr className="sum"><td colSpan={2}>Summe</td><td className="num">{formatDecimal(ausmassSumme(zeilen), 3)} {einheit}</td><td /></tr>
        </tbody>
      </table>
      <p className="muted small">Erlaubt: Zahlen mit Komma, + − * / ^, Klammern, pi, wurzel(x), rund(x;n). Abzüge als negative Zeile, z.B. „-1,01*2,10“.</p>
    </div>
  );
}
