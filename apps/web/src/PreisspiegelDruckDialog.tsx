import { useState } from 'react';
import type { Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

/** „Preisvergleich ausdrucken“: Umfang, Vergleichsmenge, Bieter, Druckvariante, Positionsauswahl und Optionen. */
interface Einstellung {
  mengen: '' | 'lv' | 'prognose';
  variante: '' | 'hoch4' | 'quer6';
  mittel: boolean; billigst: boolean; eigen: boolean; anmerkungen: boolean; bieterdaten: boolean;
}
const STANDARD: Einstellung = { mengen: '', variante: '', mittel: false, billigst: false, eigen: false, anmerkungen: false, bieterdaten: false };
const SCHLUESSEL = 'ausschreibung.preisspiegeldruck';

export function PreisspiegelDruckDialog({ lv, dirty, onClose }: { lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void }) {
  const [e, setE] = useState<Einstellung>(() => { try { return { ...STANDARD, ...JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}') }; } catch { return STANDARD; } });
  const [lgs, setLgs] = useState<string[]>([]);
  const [bieterAuswahl, setBieterAuswahl] = useState<string[] | null>(null);
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const [markierung, setMarkierung] = useState('');
  const set = <K extends keyof Einstellung>(k: K, v: Einstellung[K]) => setE({ ...e, [k]: v });
  const bieter = lv.vergabe?.bieter ?? [];
  const haken = (k: 'mittel' | 'billigst' | 'eigen' | 'anmerkungen' | 'bieterdaten', text: string) => (
    <label className="inline"><input type="checkbox" checked={e[k]} onChange={(ev) => set(k, ev.target.checked)} /> {text}</label>
  );
  const drucken = () => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
    const q = new URLSearchParams();
    if (e.mengen) q.set('mengen', e.mengen);
    if (e.variante) q.set('variante', e.variante);
    if (lgs.length) q.set('lgs', lgs.join(','));
    if (bieterAuswahl) q.set('bieter', bieterAuswahl.join(','));
    if (von.trim()) q.set('von', von.trim());
    if (bis.trim()) q.set('bis', bis.trim());
    if (markierung.trim()) q.set('markierung', markierung.trim().toUpperCase());
    for (const k of ['mittel', 'billigst', 'eigen', 'anmerkungen', 'bieterdaten'] as const) if (e[k]) q.set(k, '1');
    window.open(api.exportUrl(lv.id, 'preisspiegel-pdf', `?${q}`), '_blank');
    onClose();
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog" role="dialog" aria-label="Preisvergleich ausdrucken">
        <header><strong>Preisvergleich ausdrucken</strong></header>
        <div className="pad">
          <div className="druck-kopf">
            <label>Umfang des Ausdruckes<select value={lgs.length ? 'lg' : 'lv'} onChange={(ev) => setLgs(ev.target.value === 'lg' ? lv.leistungsgruppen.slice(0, 1).map((l) => l.nr) : [])}>
              <option value="lv">Gesamtes Leistungsverzeichnis</option><option value="lg">Ausgewählte Leistungsgruppen</option>
            </select></label>
            <label>Vergleichsmenge<select value={e.mengen} onChange={(ev) => set('mengen', ev.target.value as Einstellung['mengen'])}>
              <option value="">wie im Preisvergleich eingestellt</option><option value="lv">LV-Menge</option><option value="prognose">Prognosemenge</option>
            </select></label>
            <label>Bieter<select value={bieterAuswahl ? 'auswahl' : 'alle'} onChange={(ev) => setBieterAuswahl(ev.target.value === 'auswahl' ? bieter.map((b) => b.id) : null)}>
              <option value="alle">Alle Bieter</option><option value="auswahl">Auswahl</option>
            </select></label>
            <label>Druckvariante<select value={e.variante} onChange={(ev) => set('variante', ev.target.value as Einstellung['variante'])}>
              <option value="">Alle Bieter Querformat</option><option value="hoch4">4 Bieter Hochformat</option><option value="quer6">6 Bieter Querformat</option>
            </select></label>
          </div>
          <div className="druck-spalten">
            <fieldset>
              <legend>Positionsauswahl</legend>
              <label>von Position<input value={von} onChange={(ev) => setVon(ev.target.value)} placeholder="z.B. 0112" /></label>
              <label>bis<input value={bis} onChange={(ev) => setBis(ev.target.value)} placeholder="z.B. 0333" /></label>
              <label>Ausdruck der mit<span className="bs-plz"><input className="num" maxLength={1} value={markierung} onChange={(ev) => setMarkierung(ev.target.value)} aria-label="Markierung" /> <span className="muted small">markierten Positionen</span></span></label>
              {lgs.length > 0 && <div className="druck-lgs">
                {lv.leistungsgruppen.map((lg) => <label key={lg.id} className="inline small"><input type="checkbox" checked={lgs.includes(lg.nr)} onChange={(ev) => setLgs(ev.target.checked ? [...lgs, lg.nr] : lgs.filter((x) => x !== lg.nr))} /> {lg.nr} {lg.ueberschrift}</label>)}
              </div>}
              {bieterAuswahl && <div className="druck-lgs">
                {bieter.map((b) => <label key={b.id} className="inline small"><input type="checkbox" checked={bieterAuswahl.includes(b.id)} onChange={(ev) => setBieterAuswahl(ev.target.checked ? [...bieterAuswahl, b.id] : bieterAuswahl.filter((x) => x !== b.id))} /> {b.name}</label>)}
              </div>}
            </fieldset>
            <fieldset>
              <legend>Optionen</legend>
              {haken('mittel', 'Ausdruck mit Mittelwert')}
              {haken('billigst', 'Ausdruck mit theoretisch Billigstbieter')}
              {haken('eigen', 'Ausdruck mit eigenem Preis')}
              {haken('anmerkungen', 'Ausdruck mit Anmerkungen')}
              {haken('bieterdaten', 'Bieterdaten (Name, Telefon …)')}
            </fieldset>
          </div>
          {dirty && <p className="warn small">Gedruckt wird der zuletzt gespeicherte Stand.</p>}
        </div>
        <footer className="pad row">
          <span className="spacer" />
          <button className="btn primary" disabled={!!bieterAuswahl && !bieterAuswahl.length} onClick={drucken}>Bildschirm (PDF)</button>
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
