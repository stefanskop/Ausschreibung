import { useState } from 'react';
import type { Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

/** „Rechnung drucken“: Gliederung, Kopfdaten, Endsummentext und Druckoptionen; Ausgabe als PDF, E-Rechnung oder ÖNORM-Datenträger. */
interface Einstellung {
  gliederung: 'positionen' | 'lg';
  nurDeckblatt: boolean;
  art: string;
  rnr: string;
  text: string;
  endsumme: string;
  seite: string;
  zs: boolean;
  zsSeite: boolean;
  ohnePreise: boolean;
}
const STANDARD: Einstellung = { gliederung: 'positionen', nurDeckblatt: false, art: '', rnr: '', text: '', endsumme: '', seite: '1', zs: true, zsSeite: false, ohnePreise: false };
const SCHLUESSEL = 'ausschreibung.rechnungsdruck';
const ARTEN = ['Teilrechnung', 'Teilschlussrechnung', 'Schlussrechnung', 'Abschlagsrechnung'];
const ENDSUMME = ['Rechnungsbetrag brutto', 'FORDERUNGSBETRAG', 'Zahlungsbetrag'];

export function RechnungDruckDialog({ lv, dirty, onClose, onVerwaltung }: { lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void; onVerwaltung: () => void }) {
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const [nr, setNr] = useState(rechnungen.at(-1)?.nr ?? 0);
  const [e, setE] = useState<Einstellung>(() => {
    try { return { ...STANDARD, ...JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}'), rnr: '', text: '' }; } catch { return STANDARD; }
  });
  const set = <K extends keyof Einstellung>(k: K, v: Einstellung[K]) => setE({ ...e, [k]: v });
  const oeffnen = (format: 'rechnung-pdf' | 'ebinterface' | 'onre') => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify({ ...e, rnr: '', text: '' }));
    const q = new URLSearchParams({ nr: String(nr) });
    if (format === 'rechnung-pdf') {
      if (e.gliederung === 'lg') q.set('gliederung', 'lg');
      if (e.nurDeckblatt) q.set('deckblatt', '1');
      for (const k of ['art', 'rnr', 'text', 'endsumme'] as const) if (e[k].trim()) q.set(k, e[k].trim());
      if (e.seite && e.seite !== '1') q.set('seite', e.seite);
      if (!e.zs) q.set('zs', '0');
      if (e.zsSeite) q.set('zsSeite', '1');
      if (e.ohnePreise) q.set('ohnePreise', '1');
    }
    window.open(api.exportUrl(lv.id, format, `?${q}`), '_blank');
    if (format === 'rechnung-pdf') onClose();
  };
  const r = rechnungen.find((x) => x.nr === nr);
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog" role="dialog" aria-label="Rechnung drucken">
        <header><strong>Rechnung drucken</strong></header>
        <div className="pad">
          {!rechnungen.length ? <p className="muted">Noch keine Rechnung angelegt. Rechnungen legen Sie in der Rechnungsverwaltung an.</p> : <>
            <div className="druck-kopf">
              <label>Rechnung<select value={nr} onChange={(ev) => setNr(Number(ev.target.value))}>
                {rechnungen.map((x) => <option key={x.id} value={x.nr}>{x.art === 'schluss' ? 'Schlussrechnung' : `${x.nr}. Teilrechnung`}{x.status === 'geprueft' ? ' (geprüft)' : ''}</option>)}
              </select></label>
              <label>Gliederung<select value={e.gliederung} onChange={(ev) => set('gliederung', ev.target.value as Einstellung['gliederung'])}>
                <option value="positionen">LV-Positionen</option><option value="lg">LV-Gruppen (Summen je LG)</option>
              </select></label>
              <label>Umfang<select value={e.nurDeckblatt ? '1' : '0'} onChange={(ev) => set('nurDeckblatt', ev.target.value === '1')}>
                <option value="0">Deckblatt und Aufstellung</option><option value="1">nur Deckblatt</option>
              </select></label>
            </div>
            <div className="druck-spalten">
              <fieldset>
                <legend>Kopfdaten</legend>
                <label>Rechnungsart<input list="rechnungsarten" value={e.art} placeholder={r?.art === 'schluss' ? 'Schlussrechnung' : 'Teilrechnung'} onChange={(ev) => set('art', ev.target.value)} /></label>
                <datalist id="rechnungsarten">{ARTEN.map((a) => <option key={a} value={a} />)}</datalist>
                <label>Rechnungsnummer<input value={e.rnr} placeholder={r?.rechnungsNrAn ?? ''} onChange={(ev) => set('rnr', ev.target.value)} /></label>
                <label>Textzeile<input value={e.text} onChange={(ev) => set('text', ev.target.value)} /></label>
                <label>Text für die Endsumme<input list="endsummen" value={e.endsumme} placeholder="Rechnungsbetrag brutto" onChange={(ev) => set('endsumme', ev.target.value)} /></label>
                <datalist id="endsummen">{ENDSUMME.map((a) => <option key={a} value={a} />)}</datalist>
              </fieldset>
              <fieldset>
                <legend>Druckoptionen</legend>
                <label className="inline">Nummer der ersten Seite <input type="number" min={1} className="w5" value={e.seite} onChange={(ev) => set('seite', ev.target.value)} /></label>
                <label className="inline"><input type="checkbox" checked={e.zs} onChange={(ev) => set('zs', ev.target.checked)} /> Zusammenstellung drucken</label>
                <label className="inline eingerueckt"><input type="checkbox" disabled={!e.zs} checked={e.zsSeite} onChange={(ev) => set('zsSeite', ev.target.checked)} /> Zusammenstellung auf neue Seite</label>
                <label className="inline"><input type="checkbox" checked={e.ohnePreise} onChange={(ev) => set('ohnePreise', ev.target.checked)} /> Preise unterdrücken</label>
              </fieldset>
            </div>
            {dirty && <p className="warn small">Gedruckt wird der zuletzt gespeicherte Stand.</p>}
          </>}
        </div>
        <footer className="pad row">
          <button className="btn" onClick={() => { onClose(); onVerwaltung(); }}>Rechnungsverwaltung</button>
          <span className="spacer" />
          {rechnungen.length > 0 && <>
            <button className="btn" onClick={() => oeffnen('onre')} title="ÖNORM A 2063 Abrechnungsdatenträger (ONRE)">ÖNORM A2063</button>
            <button className="btn" onClick={() => oeffnen('ebinterface')} title="E-Rechnung (ebInterface)">E-Rechnung</button>
            <button className="btn primary" onClick={() => oeffnen('rechnung-pdf')}>Bildschirm (PDF)</button>
          </>}
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
