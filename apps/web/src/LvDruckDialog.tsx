import { MENGENBASEN, type Mengenbasis } from '@ausschreibung/core';
import { useState } from 'react';
import type { Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

/** „Leistungsverzeichnis drucken“: Drucktitel, Mengenbasis, Umfang, Druckmaske, Textauswahl und Druckoptionen. */
interface Einstellung {
  titel: string;
  mengen: Mengenbasis;
  umfang: 'mit-zusammenstellung' | 'ohne-zusammenstellung' | 'nur-zusammenstellung';
  preise: boolean;
  deckblatt: boolean;
  kurz: boolean;
  sprache: '1' | '2';
  seite: string;
  leer: boolean;
  mengenberechnung: boolean;
  varianten: boolean;
  inhalt: boolean;
  umbruchLg: boolean;
  umbruchUlg: boolean;
}
const STANDARD: Einstellung = {
  titel: 'Leistungsverzeichnis', mengen: 'lv', umfang: 'mit-zusammenstellung', preise: false, deckblatt: true, kurz: false, sprache: '1',
  seite: '1', leer: false, mengenberechnung: false, varianten: false, inhalt: true, umbruchLg: false, umbruchUlg: false,
};
const SCHLUESSEL = 'ausschreibung.lvdruck';
const TITEL = ['Leistungsverzeichnis', 'Angebot', 'Auftrags-LV', 'Kurz-LV', 'Leistungsbeschreibung'];

export function LvDruckDialog({ lv, voreinstellung, dirty, onClose }: { lv: Leistungsverzeichnis; voreinstellung?: Partial<Einstellung>; dirty: boolean; onClose: () => void }) {
  const istLb = lv.art === 'leistungsbuch';
  const [e, setE] = useState<Einstellung>(() => {
    let gespeichert: Partial<Einstellung> = {};
    try { gespeichert = JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}'); } catch { /* leer */ }
    return { ...STANDARD, ...gespeichert, ...voreinstellung };
  });
  const [lgs, setLgs] = useState<string[]>([]);
  const set = <K extends keyof Einstellung>(k: K, v: Einstellung[K]) => setE({ ...e, [k]: v });
  const haken = (k: 'leer' | 'mengenberechnung' | 'varianten' | 'inhalt' | 'deckblatt', text: string, aus = false) => (
    <label className="inline"><input type="checkbox" disabled={aus} checked={e[k]} onChange={(ev) => set(k, ev.target.checked)} /> {text}</label>
  );
  const query = () => {
    const q = new URLSearchParams();
    if (e.titel.trim()) q.set('titel', e.titel.trim());
    if (e.mengen !== 'lv') q.set('mengen', e.mengen);
    if (e.umfang !== 'mit-zusammenstellung') q.set('umfang', e.umfang);
    if (lgs.length) q.set('lgs', lgs.join(','));
    if (e.preise && !istLb) q.set('preise', '1');
    if (!e.deckblatt) q.set('deckblatt', '0');
    if (e.kurz) q.set('kurz', '1');
    if (e.sprache === '2') q.set('sprache', '2');
    if (e.seite && e.seite !== '1') q.set('seite', e.seite);
    for (const k of ['leer', 'mengenberechnung', 'varianten', 'umbruchLg', 'umbruchUlg'] as const) if (e[k]) q.set(k, '1');
    if (!e.inhalt) q.set('inhalt', '0');
    return `?${q}`;
  };
  const ausgeben = (format: 'pdf' | 'docx') => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
    window.open(api.exportUrl(lv.id, format, format === 'pdf' ? query() : `?${new URLSearchParams({ ...(e.preise && !istLb ? { preise: '1' } : {}), ...(e.kurz ? { kurz: '1' } : {}) })}`), '_blank');
    onClose();
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog" role="dialog" aria-label="Leistungsverzeichnis drucken">
        <header><strong>{istLb ? 'Leistungsbuch' : 'Leistungsverzeichnis'} drucken</strong></header>
        <div className="pad">
          <div className="druck-kopf">
            <label>Drucktitel<input list="drucktitel" value={e.titel} onChange={(ev) => set('titel', ev.target.value)} /></label>
            <datalist id="drucktitel">{TITEL.map((t) => <option key={t} value={t} />)}</datalist>
            {!istLb && <label>Mengenbasis<select value={e.mengen} onChange={(ev) => set('mengen', ev.target.value as Einstellung['mengen'])}>
              {MENGENBASEN.map((m) => <option key={m.wert} value={m.wert}>{m.text}</option>)}
            </select></label>}
            <label>Druckumfang<select value={e.umfang} onChange={(ev) => set('umfang', ev.target.value as Einstellung['umfang'])}>
              <option value="mit-zusammenstellung">Ganzes LV mit Zusammenstellung</option>
              <option value="ohne-zusammenstellung">Ganzes LV ohne Zusammenstellung</option>
              <option value="nur-zusammenstellung">Nur Zusammenstellung</option>
            </select></label>
            {!istLb && <label>Druckmaske<select value={e.preise ? '1' : '0'} onChange={(ev) => set('preise', ev.target.value === '1')}>
              <option value="0">Menge, EP und PP zum Ausfüllen</option>
              <option value="1">EP × Menge = Positionspreis</option>
            </select></label>}
            <label>Deckblatt<select value={e.deckblatt ? '1' : '0'} onChange={(ev) => set('deckblatt', ev.target.value === '1')}>
              <option value="0">keines</option><option value="1">mit Projektdaten und Angebotssumme</option>
            </select></label>
          </div>
          <div className="druck-spalten">
            <fieldset>
              <legend>Textauswahl</legend>
              <select value={e.kurz ? 'kurz' : 'lang'} onChange={(ev) => set('kurz', ev.target.value === 'kurz')} aria-label="Textauswahl">
                <option value="lang">Langtext-LV</option><option value="kurz">Kurztext-LV</option>
              </select>
              {lv.zweitsprache && <select value={e.sprache} onChange={(ev) => set('sprache', ev.target.value as '1' | '2')} aria-label="Sprache">
                <option value="1">nur Hauptsprache</option><option value="2">Zweitsprache ({lv.zweitsprache})</option>
              </select>}
              <div className="druck-lgs">
                <span className="muted small">Leistungsgruppen {lgs.length ? `(${lgs.length} gewählt)` : '(alle)'}</span>
                {lv.leistungsgruppen.map((lg) => (
                  <label key={lg.id} className="inline small"><input type="checkbox" checked={lgs.includes(lg.nr)} onChange={(ev) => setLgs(ev.target.checked ? [...lgs, lg.nr] : lgs.filter((x) => x !== lg.nr))} /> {lg.nr} {lg.ueberschrift}</label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Druckoptionen</legend>
              <label className="inline">Nr. der ersten Seite <input type="number" min={1} className="w5" value={e.seite} onChange={(ev) => set('seite', ev.target.value)} /></label>
              {!istLb && haken('leer', 'Als Leer-LV drucken (ohne Mengen und Preise)')}
              {haken('mengenberechnung', 'LV-Mengenberechnung')}
              {!istLb && haken('varianten', 'Zusammenstellung der Varianten')}
              {haken('inhalt', 'Inhaltsverzeichnis drucken')}
            </fieldset>
            <fieldset>
              <legend>Kontrolle vom Seitenumbruch</legend>
              <label>Leistungsgruppe<select value={e.umbruchLg ? '1' : '0'} onChange={(ev) => set('umbruchLg', ev.target.value === '1')}><option value="0">Automatisch</option><option value="1">Neue Seite</option></select></label>
              <label>Untergruppe<select value={e.umbruchUlg ? '1' : '0'} onChange={(ev) => set('umbruchUlg', ev.target.value === '1')}><option value="0">Automatisch</option><option value="1">Neue Seite</option></select></label>
            </fieldset>
          </div>
          {dirty && <p className="warn small">Gedruckt wird der zuletzt gespeicherte Stand.</p>}
        </div>
        <footer className="pad row">
          <button className="btn" onClick={() => { setE(STANDARD); setLgs([]); }}>Standard</button>
          <span className="spacer" />
          <button className="btn" onClick={() => ausgeben('docx')} title="Word-Datei (Titel, Umfang und Optionen nur im PDF)">Word</button>
          <button className="btn primary" onClick={() => ausgeben('pdf')}>Bildschirm (PDF)</button>
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
