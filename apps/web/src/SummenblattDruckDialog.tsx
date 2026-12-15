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

export function SummenblattDruckDialog({ lv, dirty, onClose }: { lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void }) {
  const [register, setRegister] = useState<1 | 2>(1);
  const [g, setG] = useState<Grenzen>({});
  const [umfang, setUmfang] = useState<'alle' | 'ohne-abgrenzung' | 'nur-abgrenzung'>('ohne-abgrenzung');
  const [o, setO] = useState(() => { try { return { nachweis: true, preise: false, korrekturen: false, ...JSON.parse(localStorage.getItem(OPT) ?? '{}') }; } catch { return { nachweis: true, preise: false, korrekturen: false }; } });
  const feld = (k: string, label: string, breit = false) => (
    <label className="sb-feld"><span>{label}</span>
      <input className={`${breit ? 'breit' : 'kurz'}${k === 'lzVon' ? ' gelb' : ''}`} value={g[k] ?? ''} aria-label={label} onChange={(e) => setG({ ...g, [k]: e.target.value })} autoFocus={k === 'lzVon'} />
    </label>
  );
  const paar = (k: string, label: string, breit = false) => <>{feld(`${k}Von`, `von ${label}`, breit)}{feld(`${k}Bis`, `bis ${label}`, breit)}</>;
  const ausgeben = (format: 'summenblatt-pdf' | 'summenblatt-xlsx', drucken = false) => {
    localStorage.setItem(OPT, JSON.stringify(o));
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(g)) if (v.trim()) q.set(k, v.trim());
    q.set('umfang', umfang);
    if (!o.nachweis) q.set('nachweis', '0');
    if (o.preise) q.set('preise', '1');
    if (o.korrekturen) q.set('korrekturen', '1');
    const w = window.open(api.exportUrl(lv.id, format, `?${q}`), '_blank');
    if (drucken && w) w.addEventListener('load', () => { try { w.print(); } catch { /* PDF-Betrachter druckt selbst */ } });
    onClose();
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog summenblatt-dialog" role="dialog" aria-label="Summenblatt drucken">
        <header><strong>Summenblatt drucken</strong></header>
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
          ) : (
            <div className="sb-optionen">
              <label className="inline"><input type="checkbox" checked={o.nachweis} onChange={(e) => setO({ ...o, nachweis: e.target.checked })} /> Blattnachweis je Position drucken</label>
              <label className="inline"><input type="checkbox" checked={o.preise} onChange={(e) => setO({ ...o, preise: e.target.checked })} /> Drucken mit Preisen (Einheitspreis, Betrag, Summe)</label>
              <label className="inline"><input type="checkbox" checked={o.korrekturen} onChange={(e) => setO({ ...o, korrekturen: e.target.checked })} /> Nur Positionen mit Korrekturen</label>
            </div>
          )}
        </div>
        <footer className="row end">
          <button className="btn" onClick={() => ausgeben('summenblatt-xlsx')}>Excel</button>
          <button className="btn" onClick={() => ausgeben('summenblatt-pdf', true)}><u>D</u>rucker</button>
          <button className="btn primary" onClick={() => ausgeben('summenblatt-pdf')}><u>B</u>ildschirm</button>
          <button className="btn" onClick={onClose}><u>A</u>bbrechen</button>
        </footer>
      </div>
    </div>
  );
}
