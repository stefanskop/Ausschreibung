import { useMemo, useState } from 'react';
import { preisspiegel, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

/**
 * „Preisvergleich ausdrucken“ wie im Original: sieben Auswahlfelder untereinander (Umfang, Vergleichsmenge, Bieter mit
 * Auswahl, Druckvariante, fehlende Preise, Vergleichsbieter, Ausführungsvariante), darunter Positionsauswahl und Optionen,
 * rechts unten Drucken / Bildschirm / Abbrechen.
 */
type Umfang = 'lv' | 'positionen' | 'markiert' | 'teil';
type OptionKey = 'mittel' | 'billigst' | 'eigen' | 'kosten' | 'anmerkungen' | 'bieterdaten' | 'nachlaesse';
interface Einstellung extends Record<OptionKey, boolean> {
  mengen: 'lv' | 'prognose';
  variante: 'hoch4' | 'quer6' | '';
  fehlend: '' | 'mittel' | 'billigst' | 'hoechst';
}
const STANDARD: Einstellung = { mengen: 'lv', variante: 'hoch4', fehlend: '', mittel: false, billigst: false, eigen: false, kosten: false, anmerkungen: false, bieterdaten: false, nachlaesse: false };
const SCHLUESSEL = 'ausschreibung.preisspiegeldruck';
const OPTIONEN: [OptionKey, string, number][] = [
  ['mittel', 'Ausdruck mit Mittelwert', 13],
  ['billigst', 'Ausdruck mit theoretisch Billigstbieter', 13],
  ['eigen', 'Ausdruck mit eigenem Preis', 13],
  ['kosten', 'Ausdruck mit eigenen Kosten', -1],
  ['anmerkungen', 'Ausdruck mit Anmerkungen', 15],
  ['bieterdaten', 'Bieterdaten (Name,Telefon...)', -1],
  ['nachlaesse', 'Aufschläge Nachlässe in die Einheitspreise einrechnen', -1],
];

/** Unterstreicht den Buchstaben an Position i (Zugriffstaste wie im Original) */
function Taste({ text, i }: { text: string; i: number }) {
  if (i < 0) return <>{text}</>;
  return <>{text.slice(0, i)}<u>{text[i]}</u>{text.slice(i + 1)}</>;
}

export function PreisspiegelDruckDialog({ lv, dirty, onClose }: { lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void }) {
  const [e, setE] = useState<Einstellung>(() => {
    try { return { ...STANDARD, mengen: lv.vergabe?.mengenbasis === 'prognose' ? 'prognose' : 'lv', ...JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}') }; } catch { return STANDARD; }
  });
  const [umfang, setUmfang] = useState<Umfang>('lv');
  const [lgs, setLgs] = useState<string[]>([]);
  const [bieterModus, setBieterModus] = useState<'alle' | 'auswahl'>('alle');
  const [bieterAuswahl, setBieterAuswahl] = useState<string[]>([]);
  const [popup, setPopup] = useState<'bieter' | 'teil' | null>(null);
  const [vergleich, setVergleich] = useState('');
  const [ausfuehrung, setAusfuehrung] = useState('');
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const [markierung, setMarkierung] = useState('');
  const set = <K extends keyof Einstellung>(k: K, v: Einstellung[K]) => setE({ ...e, [k]: v });
  const bieter = lv.vergabe?.bieter ?? [];
  const varianten = useMemo(() => { try { return preisspiegel(lv).varianten; } catch { return []; } }, [lv]);

  const url = () => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
    const q = new URLSearchParams();
    q.set('mengen', e.mengen);
    if (e.variante) q.set('variante', e.variante);
    if (umfang === 'teil' && lgs.length) q.set('lgs', lgs.join(','));
    if (bieterModus === 'auswahl') q.set('bieter', bieterAuswahl.join(','));
    if (umfang === 'positionen') { if (von.trim()) q.set('von', von.trim()); if (bis.trim()) q.set('bis', bis.trim()); }
    if (umfang === 'markiert' && markierung.trim()) q.set('markierung', markierung.trim().toUpperCase());
    if (e.fehlend) q.set('fehlend', e.fehlend);
    if (vergleich) q.set('vergleich', vergleich);
    if (ausfuehrung) q.set('ausfuehrung', ausfuehrung);
    for (const [k] of OPTIONEN) if (e[k]) q.set(k, '1');
    return api.exportUrl(lv.id, 'preisspiegel-pdf', `?${q}`);
  };
  const bildschirm = () => { window.open(url(), '_blank'); onClose(); };
  const drucken = () => {
    // Drucken: PDF unsichtbar laden und den Druckdialog des Browsers öffnen
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    f.src = url();
    f.onload = () => { try { f.contentWindow?.focus(); f.contentWindow?.print(); } catch { window.open(f.src, '_blank'); } setTimeout(() => f.remove(), 60000); };
    document.body.appendChild(f);
    onClose();
  };
  const ungueltig = (bieterModus === 'auswahl' && !bieterAuswahl.length) || (umfang === 'teil' && !lgs.length) || (umfang === 'markiert' && !markierung.trim());

  const zeile = (titel: string, feld: React.ReactNode, knopf?: React.ReactNode) => (
    <div className="psd-zeile"><span className="psd-titel">{titel}</span>{feld}<span className="psd-knopf">{knopf}</span></div>
  );
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal psd-dialog" role="dialog" aria-label="Preisvergleich ausdrucken" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>Preisvergleich ausdrucken</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="pad psd-inhalt">
          {zeile('Umfang des Ausdruckes', <select aria-label="Umfang des Ausdruckes" value={umfang} onChange={(ev) => { const u = ev.target.value as Umfang; setUmfang(u); if (u === 'teil' && !lgs.length) setPopup('teil'); }}>
            <option value="lv">Gesamtes Leistungsverzeichnis</option>
            <option value="positionen">Positionsauswahl von/bis</option>
            <option value="markiert">Markierte Positionen</option>
            <option value="teil">Teilangebote (Leistungsgruppen)</option>
          </select>)}
          {zeile('Vergleichsmenge', <select aria-label="Vergleichsmenge" value={e.mengen} onChange={(ev) => set('mengen', ev.target.value as Einstellung['mengen'])}>
            <option value="lv">LV-Menge</option><option value="prognose">Prognosemenge</option>
          </select>)}
          {zeile('Bieter', <select aria-label="Bieter" value={bieterModus} onChange={(ev) => { const m = ev.target.value as 'alle' | 'auswahl'; setBieterModus(m); if (m === 'auswahl') { if (!bieterAuswahl.length) setBieterAuswahl(bieter.map((b) => b.id)); setPopup('bieter'); } }}>
            <option value="alle">Alle Bieter</option><option value="auswahl">Ausgewählte Bieter</option>
          </select>, <button className="btn" disabled={bieterModus !== 'auswahl'} onClick={() => setPopup(popup === 'bieter' ? null : 'bieter')}><Taste text="Auswahl" i={3} /></button>)}
          {zeile('Druckvariante', <select aria-label="Druckvariante" value={e.variante} onChange={(ev) => set('variante', ev.target.value as Einstellung['variante'])}>
            <option value="hoch4">4 Bieter Hochformat</option><option value="quer6">6 Bieter Querformat</option><option value="">Alle Bieter Querformat</option>
          </select>)}
          {zeile('Fehlende Preise ersetzen durch', <select aria-label="Fehlende Preise ersetzen durch" value={e.fehlend} onChange={(ev) => set('fehlend', ev.target.value as Einstellung['fehlend'])}>
            <option value="">Keine</option><option value="mittel">Mittelwert</option><option value="billigst">Billigstpreis</option><option value="hoechst">Höchstpreis</option>
          </select>)}
          {zeile('Vergleichsbieter', <select aria-label="Vergleichsbieter" value={vergleich} onChange={(ev) => setVergleich(ev.target.value)}>
            <option value="">Billigstbieter</option>
            {bieter.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>)}
          {zeile('Ausführungsvariante', <select aria-label="Ausführungsvariante" value={ausfuehrung} onChange={(ev) => setAusfuehrung(ev.target.value)}>
            <option value="">0 - Normalausführung</option>
            {varianten.map((v) => <option key={`${v.zz}|${v.variantennummer}`} value={`${v.zz}|${v.variantennummer}`}>{v.variantennummer} - ZZ {v.zz} ({v.positionen.length} Pos.)</option>)}
          </select>)}

          {popup === 'bieter' && <div className="psd-popup" role="group" aria-label="Bieterauswahl">
            {bieter.length ? bieter.map((b) => <label key={b.id}><input type="checkbox" checked={bieterAuswahl.includes(b.id)} onChange={(ev) => setBieterAuswahl(ev.target.checked ? [...bieterAuswahl, b.id] : bieterAuswahl.filter((x) => x !== b.id))} /> {b.name}</label>) : <span className="muted">Keine Bieter erfasst.</span>}
            <button className="btn" onClick={() => setPopup(null)}>OK</button>
          </div>}
          {popup === 'teil' && <div className="psd-popup" role="group" aria-label="Auswahl Teilangebote">
            {lv.leistungsgruppen.map((lg) => <label key={lg.id}><input type="checkbox" checked={lgs.includes(lg.nr)} onChange={(ev) => setLgs(ev.target.checked ? [...lgs, lg.nr] : lgs.filter((x) => x !== lg.nr))} /> {lg.nr} {lg.ueberschrift}</label>)}
            <button className="btn" onClick={() => setPopup(null)}>OK</button>
          </div>}

          <fieldset className="psd-gruppe">
            <legend>Positionsauswahl</legend>
            <div className="psd-pos">
              <label className={umfang !== 'positionen' ? 'aus' : ''}>von Position<input disabled={umfang !== 'positionen'} value={von} onChange={(ev) => setVon(ev.target.value)} /></label>
              <label className={umfang !== 'positionen' ? 'aus' : ''}>bis<input disabled={umfang !== 'positionen'} value={bis} onChange={(ev) => setBis(ev.target.value)} /></label>
              <label className={umfang !== 'markiert' ? 'aus' : ''}>Ausdruck der mit<input disabled={umfang !== 'markiert'} maxLength={1} value={markierung} onChange={(ev) => setMarkierung(ev.target.value)} aria-label="Markierung" /><span>markierten Positionen</span></label>
            </div>
            <button className="btn psd-teil" disabled={umfang !== 'teil'} onClick={() => setPopup(popup === 'teil' ? null : 'teil')}><Taste text="Auswahl Teilangebote" i={3} /></button>
          </fieldset>

          <div className="psd-unten">
            <fieldset className="psd-gruppe psd-optionen">
              <legend>Optionen</legend>
              {OPTIONEN.map(([k, text, taste]) => (
                <label key={k}><span><Taste text={text} i={taste} /></span><input type="checkbox" checked={e[k]} onChange={(ev) => set(k, ev.target.checked)} /></label>
              ))}
            </fieldset>
            <div className="psd-knoepfe">
              <button className="btn" disabled={ungueltig} onClick={drucken}><Taste text="Drucken" i={0} /></button>
              <button className="btn primary" disabled={ungueltig} onClick={bildschirm}><Taste text="Bildschirm" i={0} /></button>
              <button className="btn" onClick={onClose}><Taste text="Abbrechen" i={0} /></button>
            </div>
          </div>
          {dirty && <p className="warn small">Gedruckt wird der zuletzt gespeicherte Stand.</p>}
        </div>
      </div>
    </div>
  );
}
