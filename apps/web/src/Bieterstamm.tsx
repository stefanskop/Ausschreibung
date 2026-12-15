import { useState } from 'react';
import { leereVergabe, newId, type Bieter, type Leistungsverzeichnis } from '@ausschreibung/core';

/** Bieterdaten: Liste der Bieter links, Stammdaten des gewählten Bieters rechts (Adresse, Ansprechpersonen, Angebotsangaben). */
export function Bieterstamm({ lv, schreibrecht, mutate, startId, onClose }: {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  startId?: string;
  onClose: () => void;
}) {
  const bieter = lv.vergabe?.bieter ?? [];
  const [id, setId] = useState<string | undefined>(startId ?? bieter[0]?.id);
  const b = bieter.find((x) => x.id === id);
  const ro = !schreibrecht;
  const aendern = (fn: (x: Bieter) => void) => mutate((d) => { const t = d.vergabe?.bieter.find((x) => x.id === id); if (t) fn(t); });
  const feld = (k: keyof Bieter, titel: string, opt: { typ?: string; cls?: string; platzhalter?: string } = {}) => (
    <label key={`${id}-${k}`}><span>{titel}</span>
      <input type={opt.typ ?? 'text'} className={opt.cls} disabled={ro} placeholder={opt.platzhalter} defaultValue={(b?.[k] as string | undefined) ?? ''}
        onBlur={(e) => { const v = e.target.value.trim(); if (v === ((b?.[k] as string | undefined) ?? '')) return; aendern((x) => { if (k === 'name') { if (v) x.name = v; return; } (x as unknown as Record<string, string | undefined>)[k] = v || undefined; }); }} />
    </label>
  );
  const neu = () => {
    const nid = newId('bieter');
    mutate((d) => { d.vergabe ??= leereVergabe(); d.vergabe.bieter.push({ id: nid, name: `Bieter ${bieter.length + 1}` }); });
    setId(nid);
  };
  const loeschen = () => {
    if (!b) return;
    const mitAngebot = lv.vergabe?.angebote.some((a) => a.bieterId === b.id);
    if (!confirm(`Bieter „${b.name}“${mitAngebot ? ' samt Angebot' : ''} löschen?`)) return;
    const rest = bieter.filter((x) => x.id !== b.id);
    mutate((d) => { if (!d.vergabe) return; d.vergabe.bieter = d.vergabe.bieter.filter((x) => x.id !== b.id); d.vergabe.angebote = d.vergabe.angebote.filter((x) => x.bieterId !== b.id); });
    setId(rest[0]?.id);
  };
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal bieterstamm" role="dialog" aria-label="Bieterdaten">
        <header><strong>Bieterdaten</strong></header>
        <div className="pad bs-grid">
          <div className="bs-links">
            <div className="bs-liste" role="listbox" aria-label="Bieter">
              {bieter.map((x, i) => (
                <div key={x.id} role="option" aria-selected={x.id === id} className={x.id === id ? 'sel' : ''} onClick={() => setId(x.id)}>
                  {String(i + 1).padStart(2, '0')} – {x.name}
                </div>
              ))}
              {!bieter.length && <div className="muted small">Noch keine Bieter.</div>}
            </div>
            {!ro && <div className="row"><button className="btn" onClick={neu}>Neuer Bieter</button><button className="btn danger" disabled={!b} onClick={loeschen}>Lösche Bieter</button></div>}
          </div>
          {b ? (
            <fieldset className="bs-daten">
              <legend>Bieterdaten</legend>
              {feld('name', 'Name')}
              {feld('name2', '', { platzhalter: 'Kurzname / Zusatz' })}
              {feld('strasse', 'Straße')}
              {feld('postfach', 'Postfach')}
              <label>PLZ/Ort
                <span className="bs-plz">
                  <input key={`${id}-plz`} disabled={ro} defaultValue={b.plz ?? ''} aria-label="PLZ" onBlur={(e) => aendern((x) => { x.plz = e.target.value.trim() || undefined; })} />
                  <input key={`${id}-ort`} disabled={ro} defaultValue={b.ort ?? ''} aria-label="Ort" onBlur={(e) => aendern((x) => { x.ort = e.target.value.trim() || undefined; })} />
                </span>
              </label>
              {feld('telefon', 'Telefon')}
              {feld('telefax', 'Telefax')}
              {feld('email', 'E-Mail')}
              {feld('kontaktperson', 'Ansprechpersonen')}
              {feld('kontaktperson2', '')}
              {feld('angebotsdatum', 'Angebotsdatum', { typ: 'date' })}
              {feld('angebotsort', 'Angebotsort')}
              {feld('abgabeform', 'Form der Abgabe', { platzhalter: 'Post, persönlich, elektronisch' })}
              <label>Skonto in %
                <span className="bs-plz">
                  <input key={`${id}-sk`} disabled={ro} className="num" defaultValue={b.skontoProzent?.replace('.', ',') ?? ''} aria-label="Skonto in %" onBlur={(e) => aendern((x) => { x.skontoProzent = e.target.value.trim().replace(',', '.') || undefined; })} />
                  <span className="muted small">Zahlungsziel in Tagen</span>
                  <input key={`${id}-zz`} disabled={ro} className="num" defaultValue={b.zahlungszielTage ?? ''} aria-label="Zahlungsziel in Tagen" onBlur={(e) => aendern((x) => { x.zahlungszielTage = e.target.value.trim() || undefined; })} />
                </span>
              </label>
              {feld('versendetAm', 'Unterlagen versendet', { typ: 'date' })}
              <label>Notizen<textarea key={`${id}-notiz`} disabled={ro} rows={3} defaultValue={b.notiz ?? ''} onBlur={(e) => aendern((x) => { x.notiz = e.target.value.trim() || undefined; })} /></label>
            </fieldset>
          ) : <div />}
        </div>
        <footer className="pad row"><span className="spacer" /><button className="btn primary" onClick={onClose}>OK</button></footer>
      </div>
    </div>
  );
}
