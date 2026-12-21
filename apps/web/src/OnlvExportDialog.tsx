import { useState } from 'react';
import { A2063_VERSIONEN, ONLV_ARTEN, onlvArtVon, zusatzangebotNummer, type A2063Version, type Leistungsverzeichnis, type OnlvArt } from '@ausschreibung/core';
import { api } from './api';
import { a2063Ausgabe, a2063AusgabeSetzen } from './a2063Ausgabe';

/** „ÖNORM A2063 Leistungsverzeichnis exportieren“: LV-Art des Datenträgers, Preisanteile und Umfang */
const ARTEN = Object.fromEntries(ONLV_ARTEN.map((a) => [a.art, a.text])) as Record<OnlvArt, string>;
type Art = OnlvArt;
/** LV-Arten mit eigener Nummer (1–999) */
const MIT_NUMMER: Art[] = ['zusatzangebots-lv', 'vertragsanpassungs-lv'];

export function OnlvExportDialog({ lv, dirty, onClose }: { lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void }) {
  const aktuell: Art = onlvArtVon(lv);
  // Ein Ausschreibungs-LV hat noch keine Preise und keinen Auftragnehmer
  const wahl = lv.art === 'angebots-lv' ? ONLV_ARTEN : ONLV_ARTEN.filter((a) => a.art === 'ausschreibungs-lv' || a.art === 'angebots-lv');
  const [art, setArt] = useState<Art>(aktuell);
  const [anteile, setAnteile] = useState(true);
  const [version, setVersion] = useState<A2063Version>(a2063Ausgabe);
  const [umfang, setUmfang] = useState<'alle' | 'bereich' | 'markiert' | 'nachtrag'>('alle');
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const [markierung, setMarkierung] = useState('');
  const nachtraege = lv.abrechnung?.nachtraege ?? [];
  const [nachtrag, setNachtrag] = useState(nachtraege[0]?.nr ?? '');
  const [nummer, setNummer] = useState('');
  const nummerVorschlag = String(nachtrag ? zusatzangebotNummer(lv, nachtrag) : Number(lv.quelle?.onlvArtNr) || 1);
  const datei = `${(lv.kenndaten.lvCode || lv.kenndaten.lvBezeichnung || 'LV').replace(/[^\w\-äöüÄÖÜß ]+/g, '_')}.onlv`;

  const exportieren = () => {
    const q = new URLSearchParams();
    q.set('version', version);
    a2063AusgabeSetzen(version);
    if (art !== aktuell) q.set('art', art);
    if (art !== 'ausschreibungs-lv' && !anteile) q.set('anteile', '0');
    if (MIT_NUMMER.includes(art)) q.set('nummer', nummer.trim() || nummerVorschlag);
    if (umfang === 'bereich') { if (von.trim()) q.set('von', von.trim()); if (bis.trim()) q.set('bis', bis.trim()); }
    if (umfang === 'markiert' && markierung.trim()) q.set('markierung', markierung.trim().toUpperCase());
    if (umfang === 'nachtrag' && nachtrag) q.set('nachtrag', nachtrag);
    const s = q.toString();
    window.open(api.exportUrl(lv.id, 'onlv', s ? `?${s}` : ''), '_blank');
    onClose();
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog onlv-export" role="dialog" aria-label="ÖNORM A2063 Leistungsverzeichnis exportieren">
        <header><strong>ÖNORM A2063 Leistungsverzeichnis exportieren</strong></header>
        <div className="pad onlv-export-inhalt">
          <div className="onlv-zeile"><span>Dateiname des Datenträgers</span><input value={datei} disabled /></div>
          {dirty && <p className="small warn">Exportiert wird der gespeicherte Stand. Bitte vorher speichern.</p>}
          <fieldset>
            <legend>Optionen</legend>
            <div className="onlv-zeile"><span>Ausgabe der Norm</span>
              <select value={version} onChange={(e) => setVersion(e.target.value as A2063Version)} aria-label="Ausgabe der ÖNORM A 2063">
                {A2063_VERSIONEN.map((v) => <option key={v.version} value={v.version}>{v.text}</option>)}
              </select>
            </div>
            <div className="onlv-zeile"><span>Aktuelle LV Art</span><strong>{ARTEN[aktuell]}</strong></div>
            <div className="onlv-zeile"><span>LV Art des Datenträgers</span>
              <select value={art} onChange={(e) => setArt(e.target.value as Art)} aria-label="LV Art des Datenträgers">
                {wahl.map((a) => <option key={a.art} value={a.art}>{a.text}</option>)}
              </select>
            </div>
            {MIT_NUMMER.includes(art) && (
              <div className="onlv-zeile"><span>{art === 'zusatzangebots-lv' ? 'Zusatzangebots-LV Nr' : 'Vertragsanpassungs-LV Nr'}</span>
                <input className="mono w4" inputMode="numeric" value={nummer} placeholder={nummerVorschlag} onChange={(e) => setNummer(e.target.value.replace(/\D/g, '').slice(0, 3))} aria-label="Nummer des LV" />
              </div>
            )}
            <label className="inline"><input type="checkbox" checked={art !== 'ausschreibungs-lv' && anteile} disabled={art === 'ausschreibungs-lv'} onChange={(e) => setAnteile(e.target.checked)} /> Preisanteile bei Positionen und Summen exportieren</label>
            {art === 'ausschreibungs-lv' && aktuell !== 'ausschreibungs-lv' && <p className="small muted">Ein Ausschreibungs-LV enthält keine Preise.</p>}
          </fieldset>
          <fieldset>
            <legend>Umfang</legend>
            <label className="inline"><input type="radio" name="onlvu" checked={umfang === 'alle'} onChange={() => setUmfang('alle')} /> Alle Positionen exportieren</label>
            <div className="onlv-zeile">
              <label className="inline"><input type="radio" name="onlvu" checked={umfang === 'bereich'} onChange={() => setUmfang('bereich')} /> Von Positionen</label>
              <input className="mono" value={von} onChange={(e) => { setVon(e.target.value); setUmfang('bereich'); }} aria-label="Von Position" />
              <span>bis Position</span>
              <input className="mono" value={bis} onChange={(e) => { setBis(e.target.value); setUmfang('bereich'); }} aria-label="Bis Position" />
            </div>
            <div className="onlv-zeile">
              <label className="inline"><input type="radio" name="onlvu" checked={umfang === 'markiert'} onChange={() => setUmfang('markiert')} /> Alle mit</label>
              <input className="mono w4" maxLength={1} value={markierung} onChange={(e) => { setMarkierung(e.target.value); setUmfang('markiert'); }} aria-label="Markierung" />
              <span>markierten Positionen</span>
            </div>
            <div className="onlv-zeile">
              <label className="inline"><input type="radio" name="onlvu" disabled={!nachtraege.length} checked={umfang === 'nachtrag'} onChange={() => setUmfang('nachtrag')} /> Zusatzangebots Nr</label>
              <select value={nachtrag} disabled={!nachtraege.length} onChange={(e) => { setNachtrag(e.target.value); setUmfang('nachtrag'); }} aria-label="Zusatzangebots Nr">
                {nachtraege.map((n) => <option key={n.id} value={n.nr}>{n.nr} {n.bezeichnung ?? ''}</option>)}
              </select>
            </div>
          </fieldset>
        </div>
        <footer className="row end">
          <button className="btn primary" onClick={exportieren}><u>E</u>xportieren</button>
          <button className="btn" onClick={onClose}><u>S</u>chließen</button>
        </footer>
      </div>
    </div>
  );
}
