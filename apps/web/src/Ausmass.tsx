import { useMemo, useState } from 'react';
import {
  ausmassAuswerten, formatDecimal, neueAusmassZeile, newAusmassVariable, variablenWerte,
  type AusmassVariable, type AusmassZeile, type RechenUmgebung,
} from '@ausschreibung/core';

interface Props {
  zeilen: AusmassZeile[];
  einheit?: string;
  readOnly?: boolean;
  /** LV-weite Variablen und Mengenverweise */
  umgebung?: RechenUmgebung;
  onChange: (zeilen: AusmassZeile[]) => void;
}

const HILFE = 'Erlaubt: Zahlen mit Komma, + − * / ^, Klammern, pi, wurzel(x), rund(x;n). Variablen über ihren Namen (z.B. „L*H“), '
  + 'Mengen anderer Positionen in eckigen Klammern (z.B. „[01.12.02A]*0,1“). Abzüge als negative Zeile, z.B. „-1,01*2,10“. '
  + 'Hilfsansätze (H) werden gerechnet, zählen aber nicht zur Summe.';

/** Tabelle mit Rechenansätzen (Ausmaßzeilen); Summe = Menge */
export function AusmassEditor({ zeilen, einheit, readOnly, umgebung, onChange }: Props) {
  const [neu, setNeu] = useState('');
  const [neuVar, setNeuVar] = useState('');
  const auswertung = useMemo(() => ausmassAuswerten(zeilen, umgebung), [zeilen, umgebung]);
  const setze = (id: string, patch: Partial<AusmassZeile>) => onChange(zeilen.map((z) => (z.id === id ? { ...z, ...patch } : z)));
  const neueZeile = (): AusmassZeile => ({ ...neueAusmassZeile(neu.trim()), variable: neuVar.trim() || undefined });
  const hinzu = () => {
    if (!neu.trim()) return;
    onChange([...zeilen, neueZeile()]);
    setNeu('');
    setNeuVar('');
  };
  const neuPruefung = useMemo(() => {
    if (!neu.trim()) return {};
    const z = neueZeile();
    return ausmassAuswerten([...zeilen, z], umgebung).zeilen[z.id] ?? {};
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [neu, neuVar, zeilen, umgebung]);

  return (
    <div className="ausmass">
      <table className="grid ausmass-tabelle">
        <colgroup><col style={{ width: '26%' }} /><col style={{ width: 56 }} /><col /><col style={{ width: 76 }} /><col style={{ width: 24 }} /><col style={{ width: 30 }} /></colgroup>
        <thead><tr><th>Beschreibung</th><th title="Variablenname: Ergebnis der Zeile in anderen Ansätzen verwendbar">Variable</th><th>Rechenansatz</th><th className="num">Ergebnis</th><th title="Hilfsansatz (zählt nicht zur Summe)">H</th><th /></tr></thead>
        <tbody>
          {zeilen.map((z) => {
            const p = auswertung.zeilen[z.id] ?? {};
            return (
              <tr key={z.id} className={z.hilfe ? 'hilfsansatz' : ''}>
                <td><input className="breit" disabled={readOnly} defaultValue={z.text ?? ''} placeholder="z.B. Achse A–B" onBlur={(e) => setze(z.id, { text: e.target.value || undefined })} /></td>
                <td><input className="var-name mono" disabled={readOnly} defaultValue={z.variable ?? ''} placeholder="–" aria-label="Variable" onBlur={(e) => setze(z.id, { variable: e.target.value.trim() || undefined })} /></td>
                <td><input className={`breit mono ${p.fehler ? 'fehlerhaft' : ''}`} disabled={readOnly} defaultValue={z.formel} title={p.fehler} onBlur={(e) => setze(z.id, { formel: e.target.value })} /></td>
                <td className="num">{p.fehler ? <span className="fehlertext" title={p.fehler}>Fehler</span> : z.hilfe ? <span className="muted">({formatDecimal(p.wert!, 3)})</span> : formatDecimal(p.wert!, 3)}</td>
                <td><input type="checkbox" disabled={readOnly} checked={!!z.hilfe} aria-label="Hilfsansatz" onChange={(e) => setze(z.id, { hilfe: e.target.checked || undefined })} /></td>
                <td>{!readOnly && <button className="btn tiny danger" title="Zeile löschen" onClick={() => onChange(zeilen.filter((y) => y.id !== z.id))}>×</button>}</td>
              </tr>
            );
          })}
          {!readOnly && (
            <tr>
              <td className="muted small">neue Zeile</td>
              <td><input className="var-name mono" value={neuVar} placeholder="–" aria-label="Neue Variable" onChange={(e) => setNeuVar(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} /></td>
              <td>
                <input className={`breit mono ${neuPruefung.fehler ? 'fehlerhaft' : ''}`} value={neu} placeholder="z.B. 2*3,50*(0,25+0,1)" aria-label="Neuer Rechenansatz"
                  onChange={(e) => setNeu(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') hinzu(); }} />
              </td>
              <td className="num muted">{neuPruefung.fehler ? <span className="fehlertext">{neuPruefung.fehler}</span> : neuPruefung.wert ? formatDecimal(neuPruefung.wert, 3) : ''}</td>
              <td />
              <td><button className="btn tiny" onClick={hinzu} disabled={!neu.trim()}>+</button></td>
            </tr>
          )}
          <tr className="sum"><td colSpan={3}>Summe</td><td className="num">{formatDecimal(auswertung.summe, 3)} {einheit}</td><td colSpan={2} /></tr>
        </tbody>
      </table>
      {auswertung.fehlerhaft && <p className="fehlertext">Fehlerhafte Zeilen zählen nicht zur Summe.</p>}
      <p className="muted small">{HILFE}</p>
    </div>
  );
}

/** LV-weite Variablen (Name, Beschreibung, Ansatz, Wert) */
export function VariablenEditor({ variablen, umgebung, readOnly, onChange }: {
  variablen: AusmassVariable[];
  umgebung: RechenUmgebung;
  readOnly?: boolean;
  onChange: (v: AusmassVariable[]) => void;
}) {
  const werte = useMemo(() => variablenWerte(umgebung), [umgebung]);
  const setze = (id: string, patch: Partial<AusmassVariable>) => onChange(variablen.map((v) => (v.id === id ? { ...v, ...patch } : v)));
  return (
    <div className="ausmass">
      <table className="grid ausmass-tabelle">
        <colgroup><col style={{ width: 56 }} /><col style={{ width: '30%' }} /><col /><col style={{ width: 76 }} /><col style={{ width: 30 }} /></colgroup>
        <thead><tr><th>Name</th><th>Beschreibung</th><th>Ansatz</th><th className="num">Wert</th><th /></tr></thead>
        <tbody>
          {variablen.map((v) => {
            const w = werte[v.id] ?? {};
            return (
              <tr key={v.id}>
                <td><input className="var-name mono" disabled={readOnly} defaultValue={v.name} aria-label="Variablenname" onBlur={(e) => setze(v.id, { name: e.target.value.trim() })} /></td>
                <td><input className="breit" disabled={readOnly} defaultValue={v.text ?? ''} placeholder="z.B. Raumhöhe EG" onBlur={(e) => setze(v.id, { text: e.target.value || undefined })} /></td>
                <td><input className={`breit mono ${w.fehler ? 'fehlerhaft' : ''}`} disabled={readOnly} defaultValue={v.formel} title={w.fehler} aria-label="Ansatz" onBlur={(e) => setze(v.id, { formel: e.target.value })} /></td>
                <td className="num">{w.fehler ? <span className="fehlertext" title={w.fehler}>Fehler</span> : formatDecimal(w.wert!, 3)}</td>
                <td>{!readOnly && <button className="btn tiny danger" title="Variable löschen" onClick={() => onChange(variablen.filter((y) => y.id !== v.id))}>×</button>}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!readOnly && <button className="btn small" onClick={() => onChange([...variablen, newAusmassVariable(`V${variablen.length + 1}`, '0')])}>+ Variable</button>}
      <p className="muted small">Variablen gelten im ganzen LV (Mengenermittlung und Ausmaß der Rechnungen). Ändert sich ein Wert, werden alle betroffenen Mengen neu gerechnet.</p>
    </div>
  );
}
