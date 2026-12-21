import { useState } from 'react';
import { leereVergabe, newId, type Bieter, type ErforderlicheEingaben, type Leistungsverzeichnis } from '@ausschreibung/core';
import { versionsParameter } from './a2063Ausgabe';
import { api } from './api';

/**
 * „Allgemeine Projektdaten“ – Seite Preisvergleich (Bieterdaten) wie im Original: Baum links, Bieterliste mit
 * Neuer/Lösche Bieter, Erforderliche Eingaben und Unterlagen/Vergabe in der Mitte, Bieterdaten rechts mit
 * Notizen, Prüfung Sachlich/Technisch/Wirtschaftlich, Umsatzsteuertabelle und Teilangeboten.
 */
type Seite = 'preisvergleich' | 'telefonliste' | 'info';
type Notizfeld = 'notiz' | 'pruefungSachlich' | 'pruefungTechnisch' | 'pruefungWirtschaftlich';
const NOTIZ_TITEL: Record<Notizfeld, string> = { notiz: 'Notizen', pruefungSachlich: 'Sachliche Prüfung', pruefungTechnisch: 'Technische Prüfung', pruefungWirtschaftlich: 'Wirtschaftliche Prüfung' };

/** Unterstreicht den Buchstaben an Position i (Zugriffstaste wie im Original) */
const T = ({ t, i }: { t: string; i: number }) => <>{t.slice(0, i)}<u>{t[i]}</u>{t.slice(i + 1)}</>;

export function Bieterstamm({ lv, schreibrecht, mutate, startId, onClose, onVergabe }: {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  startId?: string;
  onClose: () => void;
  /** „Vergabe“: zum Vergabevorschlag/Vergabevermerk wechseln */
  onVergabe?: () => void;
}) {
  const bieter = lv.vergabe?.bieter ?? [];
  const [id, setId] = useState<string | undefined>(startId ?? bieter[0]?.id);
  const [seite, setSeite] = useState<Seite>('preisvergleich');
  const [diversesOffen, setDiversesOffen] = useState(true);
  const [popup, setPopup] = useState<Notizfeld | 'ust' | 'teil' | 'unterlagen' | null>(null);
  const b = bieter.find((x) => x.id === id);
  const angebot = b ? lv.vergabe?.angebote.find((a) => a.bieterId === b.id) : undefined;
  const ro = !schreibrecht;
  const eingaben: ErforderlicheEingaben = lv.vergabe?.eingaben ?? { preisanteile: false, ep: true };
  const aendern = (fn: (x: Bieter) => void) => mutate((d) => { const t = d.vergabe?.bieter.find((x) => x.id === id); if (t) fn(t); });
  const text = (k: keyof Bieter, wert: string) => aendern((x) => {
    if (k === 'name') { if (wert) x.name = wert; return; }
    (x as unknown as Record<string, string | undefined>)[k] = wert || undefined;
  });
  const feld = (k: keyof Bieter, titel: React.ReactNode, opt: { typ?: string; cls?: string; label?: string } = {}) => (
    <label key={`${id}-${k}`} className="bs-feld"><span>{titel}</span>
      <input type={opt.typ ?? 'text'} className={opt.cls} disabled={ro} aria-label={opt.label ?? (typeof titel === 'string' ? titel : k)} defaultValue={(b?.[k] as string | undefined) ?? ''}
        onBlur={(e) => { const v = e.target.value.trim(); if (v !== ((b?.[k] as string | undefined) ?? '')) text(k, v); }} />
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
  const eingabeSetzen = (k: keyof ErforderlicheEingaben, v: boolean) => mutate((d) => { d.vergabe ??= leereVergabe(); d.vergabe.eingaben = { ...eingaben, [k]: v }; });
  // PLZ/Ort in einem Feld wie im Original: „1234 Ort“
  const plzOrt = [b?.plz, b?.ort].filter(Boolean).join(' ');
  const plzOrtSetzen = (v: string) => {
    const m = /^(\d{4,5})\s+(.*)$/.exec(v.trim());
    aendern((x) => { x.plz = m ? m[1] : undefined; x.ort = (m ? m[2] : v.trim()) || undefined; });
  };
  const teilLgs = angebot?.teilangebotLgs ?? [];
  const teilSetzen = (nr: string, an: boolean) => mutate((d) => {
    const a = d.vergabe?.angebote.find((x) => x.bieterId === id);
    if (!a) return;
    const neu = an ? [...(a.teilangebotLgs ?? []), nr] : (a.teilangebotLgs ?? []).filter((x) => x !== nr);
    a.teilangebotLgs = neu.length ? neu : undefined;
  });

  const baum = (
    <div className="pd-baum bs-baum" role="tree" aria-label="Projektdaten">
      <div role="treeitem" aria-selected={seite === 'preisvergleich'} className={seite === 'preisvergleich' ? 'sel' : ''} onClick={() => setSeite('preisvergleich')}>Preisvergleich</div>
      <div role="treeitem" className="aus" title="Adressen werden im Projektmanagement verwaltet">Adressen</div>
      <div role="treeitem" aria-selected={seite === 'telefonliste'} className={seite === 'telefonliste' ? 'sel' : ''} onClick={() => setSeite('telefonliste')}>Telefonliste</div>
      <div role="treeitem" aria-expanded={diversesOffen} onClick={() => setDiversesOffen(!diversesOffen)}><span className="bs-pm">{diversesOffen ? '⊟' : '⊞'}</span>Diverses</div>
      {diversesOffen && <>
        <div role="treeitem" className="ebene2 aus" title="Dokumente werden im Projektmanagement verwaltet">Dokumentverwaltung</div>
        <div role="treeitem" className="ebene2 aus" title="Kostenmanagement im Projektmanagement">Kostenmanagement</div>
        <div role="treeitem" aria-selected={seite === 'info'} className={`ebene2${seite === 'info' ? ' sel' : ''}`} onClick={() => setSeite('info')}>Info's</div>
      </>}
    </div>
  );

  const preisvergleich = (
    <div className="bs-seite">
      <div className="bs-mitte">
        <div className="bs-liste" role="listbox" aria-label="Bieter">
          {bieter.map((x, i) => (
            <div key={x.id} role="option" aria-selected={x.id === id} className={x.id === id ? 'sel' : ''} onClick={() => { setId(x.id); setPopup(null); }}>
              {String(i + 1).padStart(2, '0')} - {x.name}
            </div>
          ))}
        </div>
        <div className="bs-zwei">
          <button className="btn" disabled={ro} onClick={neu}><T t="Neuer Bieter" i={0} /></button>
          <button className="btn" disabled={ro || !b} onClick={loeschen}><T t="Lösche Bieter" i={0} /></button>
        </div>
        <fieldset className="bs-gruppe">
          <legend>Erforderliche Eingaben</legend>
          {([['preisanteile', 'Einheitspreisanteile', 2], ['ep', 'Einheitspreis', 0], ['pp', 'Positionspreis', 0], ['summen', 'LG- OG- HG-Summen', 1]] as const).map(([k, t, i]) => (
            <label key={k}><input type="checkbox" disabled={ro} checked={!!eingaben[k]} onChange={(e) => eingabeSetzen(k, e.target.checked)} /><span><T t={t} i={i} /></span></label>
          ))}
        </fieldset>
        <div className="bs-zwei">
          <button className="btn" onClick={() => setPopup(popup === 'unterlagen' ? null : 'unterlagen')}><T t="Unterlagen" i={0} /></button>
          <button className="btn" onClick={() => { onClose(); onVergabe?.(); }}><T t="Vergabe" i={0} /></button>
        </div>
        {popup === 'unterlagen' && <div className="bs-popup" role="group" aria-label="Unterlagen für die Bieter">
          <strong>Unterlagen für die Bieter</strong>
          <a href={api.exportUrl(lv.id, 'onlv', `?${versionsParameter()}`)} target="_blank" rel="noreferrer">ONLV-Datenträger</a>
          <a href={api.exportUrl(lv.id, 'xlsx')} target="_blank" rel="noreferrer">Excel zum Ausfüllen</a>
          <a href={api.exportUrl(lv.id, 'pdf')} target="_blank" rel="noreferrer">PDF Langtext</a>
          <button className="btn" onClick={() => setPopup(null)}>Schließen</button>
        </div>}
      </div>
      <fieldset className="bs-daten" disabled={!b}>
        <legend>Bieterdaten</legend>
        {feld('name', 'Name')}
        {feld('name2', '', { label: 'Name Zeile 2' })}
        <div className="bs-abstand" />
        {feld('strasse', 'Straße')}
        {feld('postfach', 'Postfach')}
        <label key={`${id}-plzort`} className="bs-feld"><span>PLZ/Ort</span>
          <input disabled={ro} aria-label="PLZ/Ort" defaultValue={plzOrt} onBlur={(e) => { if (e.target.value.trim() !== plzOrt) plzOrtSetzen(e.target.value); }} />
        </label>
        <div className="bs-abstand" />
        {feld('telefon', 'Telefon')}
        {feld('telefax', 'Telefax')}
        {feld('kontaktperson', <>Ansprech-<br />personen</>, { label: 'Ansprechpersonen' })}
        {feld('kontaktperson2', '', { label: 'Ansprechpersonen Zeile 2' })}
        {feld('angebotsdatum', 'Angebotsdatum', { typ: 'date' })}
        {feld('angebotsort', 'Angebotsort')}
        {feld('abgabeform', 'Form der Abgabe')}
        <div className="bs-feld bs-skonto">
          <span>Skonto in %</span>
          <input key={`${id}-sk`} disabled={ro} className="num" defaultValue={b?.skontoProzent?.replace('.', ',') ?? ''} aria-label="Skonto in %" onBlur={(e) => aendern((x) => { x.skontoProzent = e.target.value.trim().replace(',', '.') || undefined; })} />
          <span className="bs-zz">Zahlungsziel in Tagen</span>
          <input key={`${id}-zz`} disabled={ro} className="num" defaultValue={b?.zahlungszielTage ?? ''} aria-label="Zahlungsziel in Tagen" onBlur={(e) => aendern((x) => { x.zahlungszielTage = e.target.value.trim() || undefined; })} />
        </div>
        <div className="bs-vier">
          {(['notiz', 'pruefungSachlich', 'pruefungTechnisch', 'pruefungWirtschaftlich'] as const).map((k, n) => (
            <button key={k} type="button" className={`btn${b?.[k] ? ' bs-gefuellt' : ''}`} onClick={() => setPopup(popup === k ? null : k)}>
              <T t={['Notizen', 'Sachlich', 'Technisch', 'Wirtschaftl.'][n]!} i={[3, 0, 0, 0][n]!} />
            </button>
          ))}
        </div>
        <button type="button" className="btn bs-breit" onClick={() => setPopup(popup === 'ust' ? null : 'ust')}>Umsatzsteuertabelle</button>
        <button type="button" className="btn bs-breit" disabled={!angebot} title={angebot ? undefined : 'Erst nach Erfassen oder Einlesen eines Angebots'} onClick={() => setPopup(popup === 'teil' ? null : 'teil')}>Teilangebote</button>
        {b && popup && popup in NOTIZ_TITEL && (
          <div className="bs-popup" role="group" aria-label={NOTIZ_TITEL[popup as Notizfeld]}>
            <strong>{NOTIZ_TITEL[popup as Notizfeld]} – {b.name}</strong>
            <textarea key={`${id}-${popup}`} rows={7} disabled={ro} defaultValue={b[popup as Notizfeld] ?? ''} aria-label={NOTIZ_TITEL[popup as Notizfeld]}
              onBlur={(e) => text(popup as Notizfeld, e.target.value.trim())} />
            <button type="button" className="btn" onClick={() => setPopup(null)}>OK</button>
          </div>
        )}
        {b && popup === 'ust' && (
          <div className="bs-popup" role="group" aria-label="Umsatzsteuertabelle">
            <strong>Umsatzsteuertabelle – {b.name}</strong>
            <label className="bs-feld"><span>Steuersatz in %</span>
              <input key={`${id}-ust`} className="num" disabled={ro} defaultValue={(b.ustProzent ?? '20').replace('.', ',')} aria-label="Steuersatz in %" onBlur={(e) => aendern((x) => { const v = e.target.value.trim().replace(',', '.'); x.ustProzent = v && v !== '20' ? v : undefined; })} />
            </label>
            <span className="muted small">Steuersatz laut Angebot (Standard 20 %).</span>
            <button type="button" className="btn" onClick={() => setPopup(null)}>OK</button>
          </div>
        )}
        {b && popup === 'teil' && angebot && (
          <div className="bs-popup" role="group" aria-label="Teilangebote">
            <strong>Teilangebote – {b.name}</strong>
            <span className="muted small">Angebotene Leistungsgruppen (keine Auswahl = vollständiges Angebot)</span>
            {lv.leistungsgruppen.map((lg) => <label key={lg.id}><input type="checkbox" disabled={ro} checked={teilLgs.includes(lg.nr)} onChange={(e) => teilSetzen(lg.nr, e.target.checked)} /> {lg.nr} {lg.ueberschrift}</label>)}
            <button type="button" className="btn" onClick={() => setPopup(null)}>OK</button>
          </div>
        )}
      </fieldset>
    </div>
  );

  const telefonliste = (
    <table className="grid bs-telefon">
      <thead><tr><th>Nr.</th><th>Bieter</th><th>Telefon</th><th>Telefax</th><th>Ansprechpersonen</th><th>E-Mail</th></tr></thead>
      <tbody>{bieter.map((x, i) => <tr key={x.id}><td>{String(i + 1).padStart(2, '0')}</td><td>{x.name}</td><td>{x.telefon}</td><td>{x.telefax}</td><td>{[x.kontaktperson, x.kontaktperson2].filter(Boolean).join(', ')}</td><td>{x.email}</td></tr>)}</tbody>
    </table>
  );
  const info = (
    <div className="bs-info small">
      <p><strong>{lv.kenndaten.vorhaben}</strong><br />{[lv.kenndaten.lvCode, lv.kenndaten.lvBezeichnung].filter(Boolean).join(' ')}</p>
      <p>{bieter.length} Bieter, {lv.vergabe?.angebote.length ?? 0} Angebote erfasst.</p>
    </div>
  );

  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal bieterstamm" role="dialog" aria-label="Allgemeine Projektdaten" onKeyDown={(e) => e.key === 'Escape' && onClose()}>
        <header><strong>Allgemeine Projektdaten</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="bs-werkzeuge">
          <a className="bs-wz" title="Preisvergleich drucken" onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: 'preisspiegel' })); }}>🖶</a>
          <a className="bs-wz" title="LV drucken" onClick={() => { onClose(); window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: 'drucken' })); }}>📖</a>
          <span className="bs-wz-trenner" />
          <span className="bs-wz" title="Bieter anlegen und Bieterdaten erfassen. Erforderliche Eingaben legen fest, welche Werte beim Erfassen der Bieterpreise abgefragt werden.">?</span>
        </div>
        <div className="bs-grid">
          {baum}
          {seite === 'preisvergleich' ? preisvergleich : seite === 'telefonliste' ? telefonliste : info}
        </div>
        <footer className="row"><span className="spacer" /><button className="btn" onClick={onClose}><T t="Ok" i={0} /></button><button className="btn" onClick={onClose}><T t="Abbrechen" i={0} /></button></footer>
      </div>
    </div>
  );
}
