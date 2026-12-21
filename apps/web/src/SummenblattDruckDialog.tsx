import { useState } from 'react';
import type { Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

/** „Summenblatt drucken“: 1-Auswahlkriterien (Grenzen von/bis) und 2-Druckoptionen */
const KRITERIEN = [
  ['lz', 'LZ'], ['az', 'AZ'], ['bauteil', 'Bauteilcode'],
] as const;
const KRITERIEN2 = [['firma', 'Firma'], ['partie', 'Partie'], ['vorgang', 'Vorgang'], ['takt', 'Takt']] as const;
type Grenzen = Record<string, string>;
const OPT = 'ausschreibung.summenblattdruck';

/** art „ambl“: derselbe Dialog für „AMBL drucken“ (Blattauswahl, Prüfstatus, mit Preisen) */
export function SummenblattDruckDialog({ lv, dirty, onClose, art = 'summenblatt' }: { lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void; art?: 'summenblatt' | 'ambl' }) {
  const ambl = art === 'ambl';
  const [pruef, setPruef] = useState<'alle' | 'geprueft' | 'ungeprueft'>('alle');
  const [amblPreise, setAmblPreise] = useState(false);
  const [register, setRegister] = useState<1 | 2>(1);
  const [g, setG] = useState<Grenzen>({});
  const [umfang, setUmfang] = useState<'alle' | 'ohne-abgrenzung' | 'nur-abgrenzung'>(art === 'ambl' ? 'alle' : 'ohne-abgrenzung');
  type Opt = { nachweis: boolean; preise: boolean; korrekturen: boolean; details?: boolean; zeilennr?: boolean; variablen?: boolean; seite?: boolean };
  const [o, setO] = useState<Opt>(() => { try { return { nachweis: true, preise: false, korrekturen: false, ...JSON.parse(localStorage.getItem(OPT) ?? '{}') }; } catch { return { nachweis: true, preise: false, korrekturen: false }; } });
  const feld = (k: string, label: string, breit = false) => (
    <label className="sb-feld"><span>{label}</span>
      <input className={`${breit ? 'breit' : 'kurz'}${k === 'lzVon' ? ' gelb' : ''}`} value={g[k] ?? ''} aria-label={label} onChange={(e) => setG({ ...g, [k]: e.target.value })} autoFocus={k === 'lzVon'} />
    </label>
  );
  const paar = (k: string, label: string, breit = false) => <>{feld(`${k}Von`, `von ${label}`, breit)}{feld(`${k}Bis`, `bis ${label}`, breit)}</>;
  const ausgeben = (format: 'summenblatt-pdf' | 'summenblatt-xlsx' | 'aufmassblaetter-pdf', drucken = false) => {
    localStorage.setItem(OPT, JSON.stringify(o));
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(g)) if (v.trim()) q.set(k, v.trim());
    q.set('umfang', umfang);
    if (!o.nachweis) q.set('nachweis', '0');
    if (o.preise) q.set('preise', '1');
    if (o.korrekturen) q.set('korrekturen', '1');
    if (ambl) { if (pruef !== 'alle') q.set('pruef', pruef); if (amblPreise) q.set('preise', '1'); else q.delete('preise'); }
    if (o.details) q.set('details', '1');
    if (o.details && o.zeilennr) q.set('zeilennr', '1');
    if (o.details && o.variablen) q.set('variablen', '1');
    if (o.seite) q.set('seite', '1');
    const w = window.open(api.exportUrl(lv.id, format, `?${q}`), '_blank');
    if (drucken && w) w.addEventListener('load', () => { try { w.print(); } catch { /* PDF-Betrachter druckt selbst */ } });
    onClose();
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog summenblatt-dialog" role="dialog" aria-label="Summenblatt drucken">
        <header><strong>{ambl ? 'Aufmaßblätter drucken' : 'Summenblatt drucken'}</strong></header>
        <div className="pad">
          <p className="sb-hinweis">Soll lediglich eine gezielte Teilmenge aus den abgerechneten Massen errechnet werden, so sind die jeweiligen Grenzen anzugeben.</p>
          {dirty && <p className="small warn">Gedruckt wird der gespeicherte Stand. Bitte vorher speichern.</p>}
          <div className="ausschr-register">
            <button className={register === 1 ? 'aktiv' : ''} onClick={() => setRegister(1)}><u>1</u>-Auswahlkriterien</button>
            <button className={register === 2 ? 'aktiv' : ''} onClick={() => setRegister(2)}><u>2</u>-Druckoptionen</button>
          </div>
          {register === 1 ? (
            <div className="sb-raster">
              {KRITERIEN.map(([k, t]) => <div className="sb-paar" key={k}>{paar(k, t)}</div>)}
              <label className="sb-feld sb-voll"><span>Positionsbereich</span><select disabled value="lv"><option value="lv">Gesamtes- oder Teile aus LV</option></select></label>
              <div className="sb-paar">{paar('pos', 'Position', true)}</div>
              <div className="sb-paar">{paar('blatt', 'Aufmaßblatt', true)}</div>
              {KRITERIEN2.map(([k, t]) => <div className="sb-paar" key={k}>{paar(k, t)}</div>)}
              <label className="sb-feld sb-voll"><span>Umfang</span>
                <select value={umfang} onChange={(e) => setUmfang(e.target.value as typeof umfang)} aria-label="Umfang">
                  <option value="ohne-abgrenzung">Alle Aufmaßblätter ohne Abgrenzungsblätter</option>
                  <option value="alle">Alle Aufmaßblätter einschließlich Abgrenzung</option>
                  <option value="nur-abgrenzung">Nur Abgrenzungsblätter</option>
                </select>
              </label>
              <div className="row end"><button className="btn small" onClick={() => setG({})}>alle Kriterien löschen</button></div>
            </div>
          ) : ambl ? (
            <div className="sb-optionen">
              <label className="inline">Prüfstatus
                <select value={pruef} aria-label="Prüfstatus" onChange={(e) => setPruef(e.target.value as typeof pruef)}>
                  <option value="alle">alle Blätter</option><option value="geprueft">nur geprüfte</option><option value="ungeprueft">nur ungeprüfte</option>
                </select>
              </label>
              <label className="inline"><input type="checkbox" checked={amblPreise} onChange={(e) => setAmblPreise(e.target.checked)} /> Mit Preisen (EP, Positionsbetrag, Blattbetrag)</label>
            </div>
          ) : (
            <div className="sb-optionen">
              <label className="inline"><input type="checkbox" checked={o.nachweis} onChange={(e) => setO({ ...o, nachweis: e.target.checked })} /> Blattnachweis je Position drucken</label>
              <label className="inline"><input type="checkbox" checked={o.preise} onChange={(e) => setO({ ...o, preise: e.target.checked })} /> Drucken mit Preisen (Einheitspreis, Betrag, Summe)</label>
              <label className="inline"><input type="checkbox" checked={o.korrekturen} onChange={(e) => setO({ ...o, korrekturen: e.target.checked })} /> Nur Positionen mit Korrekturen</label>
              <label className="inline"><input type="checkbox" checked={!!o.seite} onChange={(e) => setO({ ...o, seite: e.target.checked })} /> Neue Seite je Position</label>
              <label className="inline"><input type="checkbox" checked={!!o.details} onChange={(e) => setO({ ...o, details: e.target.checked })} /> Detailberechnungen (Ansätze je Blatt)</label>
              <label className="inline sb-einzug"><input type="checkbox" disabled={!o.details} checked={!!o.zeilennr} onChange={(e) => setO({ ...o, zeilennr: e.target.checked })} /> Zeilennummer des Aufmaßblattes</label>
              <label className="inline sb-einzug"><input type="checkbox" disabled={!o.details} checked={!!o.variablen} onChange={(e) => setO({ ...o, variablen: e.target.checked })} /> Variablen als Kommentar</label>
            </div>
          )}
        </div>
        <footer className="row end">
          {!ambl && <button className="btn" onClick={() => ausgeben('summenblatt-xlsx')}>Excel</button>}
          <button className="btn" onClick={() => ausgeben(ambl ? 'aufmassblaetter-pdf' : 'summenblatt-pdf', true)}><u>D</u>rucker</button>
          <button className="btn primary" onClick={() => ausgeben(ambl ? 'aufmassblaetter-pdf' : 'summenblatt-pdf')}><u>B</u>ildschirm</button>
          <button className="btn" onClick={onClose}><u>A</u>bbrechen</button>
        </footer>
      </div>
    </div>
  );
}
