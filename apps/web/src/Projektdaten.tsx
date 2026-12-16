import { useEffect, useState } from 'react';
import {
  BETEILIGTE, beteiligterLesen, beteiligterSetzen, KOSTENGRUPPEN, preisanteilBezeichnungen, preisanteilBezeichnungenSetzen,
  type Beteiligter, type Kommunikation, type Leistungsverzeichnis, type XmlElement,
} from '@ausschreibung/core';
import type { Projekt } from './api';

/**
 * „Allgemeine Projektdaten A2063“: Dialog mit Baum links (Allgemeines, Leistungsverzeichnis mit Kenndaten und
 * Beteiligten, Aufschläge/Nachlässe, LB-Kenndaten …) und Eingabebereich rechts; Ok übernimmt, Abbrechen verwirft.
 */
export type Knoten = 'allgemein' | 'kenndaten' | 'auftraggeber' | 'vergebendeStelle' | 'lvErsteller' | 'bieter' | 'aufschlaege' | 'lbKenndaten';
type Props = {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  projekte: Projekt[];
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  onClose: () => void;
  /** Seite, mit der der Dialog öffnet (Bearbeiten › Allgemeine Projektdaten › …) */
  start?: Knoten;
};

const WAEHRUNGEN = ['EUR', 'CHF', 'USD', 'GBP', 'CZK', 'HUF', 'PLN', 'HRK', 'RON'];
const ARTEN: Record<Leistungsverzeichnis['art'], string> = { 'ausschreibungs-lv': 'Ausschreibungs LV', 'angebots-lv': 'Angebots LV', leistungsbuch: 'Leistungsbuch' };
const leer = (v: string) => (v.trim() === '' ? undefined : v);

export function Projektdaten({ lv, schreibrecht, projekte, mutate, onClose, start }: Props) {
  const [e, setE] = useState<Leistungsverzeichnis>(() => structuredClone({ ...lv, leistungsgruppen: [] }));
  const [knoten, setKnoten] = useState<Knoten>(start ?? 'allgemein');
  const [fehler, setFehler] = useState('');
  const set = (fn: (d: Leistungsverzeichnis) => void) => setE((alt) => { const n = structuredClone(alt); fn(n); return n; });
  const istLb = lv.art === 'leistungsbuch', istAngebot = lv.art === 'angebots-lv';
  const anteile = preisanteilBezeichnungen(e);
  const version = /A2063\/(\d{4})/.exec(lv.quelle?.namespace ?? '')?.[1] ?? '2015';
  const ro = !schreibrecht;

  const ok = () => {
    if (!ro) {
      if ((!istLb && !e.kenndaten.vorhaben?.trim()) || !e.kenndaten.lvBezeichnung?.trim()) { setFehler(istLb ? 'Bitte die LB Bezeichnung ausfüllen.' : 'Bitte die Pflichtfelder Vorhaben und LV Bezeichnung ausfüllen.'); setKnoten('allgemein'); return; }
      const geaendert = mutate((d) => {
        d.kenndaten = e.kenndaten;
        d.nummer = e.nummer; d.gewerk = e.gewerk; d.status = e.status;
        d.projektId = e.projektId; d.kostengruppe = e.kostengruppe; d.nachlassProzent = e.nachlassProzent;
        d.preiserstellungsverfahren = e.preiserstellungsverfahren;
        d.schutz = e.schutz && Object.values(e.schutz).some(Boolean) ? e.schutz : undefined;
      });
      if (!geaendert) return;
    }
    onClose();
  };

  const eintrag = (k: Knoten | null, text: string, ebene: number, pflicht = false, aktiv = true) => (
    <li style={{ paddingLeft: ebene * 16 }}>
      {k && aktiv
        ? <button className={knoten === k ? 'aktiv' : ''} onClick={() => setKnoten(k)}>{text}{pflicht ? ' *' : ''}</button>
        : <span className={k ? 'grau' : 'gruppe'}>{text}{pflicht ? ' *' : ''}</span>}
    </li>
  );
  const textFeld = (label: string, wert: string | undefined, onChange: (v: string | undefined) => void, o: { pflicht?: boolean; gelb?: boolean; typ?: string; max?: number } = {}) => (
    <label className="pd-feld">{label}{o.pflicht ? ' *' : ''}
      <input type={o.typ ?? 'text'} className={o.gelb ? 'gelb' : ''} value={wert ?? ''} maxLength={o.max} disabled={ro} onChange={(ev) => onChange(leer(ev.target.value))} />
    </label>
  );

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog projektdaten" role="dialog" aria-label="Allgemeine Projektdaten">
        <header><strong>Allgemeine Projektdaten A2063 - {ARTEN[lv.art]}</strong></header>
        <div className="pd-inhalt">
          <ul className="pd-baum" aria-label="Bereiche">
            {eintrag(null, 'Allgemeines', 0)}
            {eintrag('allgemein', 'Allgemein', 1)}
            {eintrag(null, istLb ? 'Leistungsbuch (LB)' : 'Leistungsverzeichnis (LV)', 0)}
            {eintrag('kenndaten', 'Kenndaten', 1, true)}
            {!istLb && <>
              {eintrag('auftraggeber', 'Auftraggeber', 2, true)}
              {eintrag('vergebendeStelle', 'Vergebende Stelle', 2)}
              {eintrag('lvErsteller', 'LV Ersteller', 2)}
              {eintrag('bieter', 'Bieter / Auftragnehmer', 2, true, istAngebot)}
              {eintrag('aufschlaege', 'Zugelassene Aufschläge / Nachlässe', 1, false, istAngebot)}
              {eintrag('allgemein', 'Umsatzsteuertabelle', 1, false, false)}
              {eintrag('allgemein', 'Ausschreibungsvarianten', 1, false, false)}
              {eintrag('allgemein', 'Teilangebote', 1, false, false)}
              {eintrag('allgemein', 'Zusatzangebote', 1, false, false)}
              {eintrag('allgemein', 'Kennwerte', 1, false, false)}
            </>}
            {eintrag('lbKenndaten', 'LB-Kenndaten', 1, true, lv.leistungsbuecher.length > 0)}
            {eintrag('allgemein', 'Ständige Vorbemerkungen', 1, false, false)}
            {!istLb && <>{eintrag(null, 'Abrechnung / Rechnung', 0)}{eintrag('allgemein', 'Kenndaten', 1, true, false)}</>}
          </ul>
          <div className="pd-panel">
            {knoten === 'allgemein' && <>
              <div className="pd-raster">
                {textFeld('Nummer', e.nummer, (v) => set((d) => { d.nummer = v; }), { gelb: true, max: 20 })}
                <span className="pd-zwischen">Bezeichnungen</span>
                {textFeld(istLb ? 'Version' : 'Vorhaben', e.kenndaten.vorhaben, (v) => set((d) => { d.kenndaten.vorhaben = v; }), { pflicht: !istLb })}
                {textFeld(istLb ? 'LB Bezeichnung' : 'LV Bezeichnung', e.kenndaten.lvBezeichnung, (v) => set((d) => { d.kenndaten.lvBezeichnung = v; }), { pflicht: true })}
                <div className="pd-zwei">
                  {textFeld('Gewerk', e.gewerk, (v) => set((d) => { d.gewerk = v; }), { max: 30 })}
                  {textFeld('Status', e.status, (v) => set((d) => { d.status = v; }), { max: 30 })}
                </div>
                <div className="pd-zwei">
                  <label className="pd-feld">Kennzeichnung<select disabled value="lv"><option value="lv">{istLb ? '2 - Leistungsbuch' : '1 - Leistungsverzeichnis'}</option></select></label>
                  <label className="pd-feld">Version<select disabled value={version}><option>{version}</option></select></label>
                </div>
                <label className="pd-feld">Art<select disabled value={lv.art}><option value={lv.art}>{ARTEN[lv.art]}</option></select></label>
                {!istLb && <div className="pd-zwei">
                  <label className="pd-feld">Projekt
                    <select value={e.projektId ?? ''} disabled={ro} onChange={(ev) => set((d) => { d.projektId = ev.target.value || undefined; })}>
                      <option value="">– ohne Projekt –</option>
                      {projekte.map((p) => <option key={p.id} value={p.id}>{p.nummer ? `${p.nummer} · ` : ''}{p.name}</option>)}
                    </select>
                  </label>
                  <label className="pd-feld" title="Kostengruppe nach ÖNORM B 1801-1 für die Kostenverfolgung im Projekt">Kostengruppe
                    <select value={e.kostengruppe ?? ''} disabled={ro} onChange={(ev) => set((d) => { d.kostengruppe = ev.target.value || undefined; })}>
                      <option value="">– keine –</option>
                      {KOSTENGRUPPEN.map((g) => <option key={g.kg} value={g.kg}>{g.kg} {g.titel}</option>)}
                    </select>
                  </label>
                </div>}
              </div>
              {!istLb && <div className="pd-boxen">
                <fieldset>
                  <legend>Bezeichnung der Preisanteile</legend>
                  <label className="inline"><input type="checkbox" checked={!!anteile} disabled={ro} onChange={(ev) => set((d) => preisanteilBezeichnungenSetzen(d, ev.target.checked ? ['Lohn', 'Sonstiges'] : undefined))} /> mit Preisanteilen</label>
                  {[0, 1].map((i) => (
                    <label key={i} className="pd-anteil">{i + 1}
                      <input value={anteile?.[i] ?? ''} disabled={ro || !anteile} aria-label={`Preisanteil ${i + 1}`} maxLength={20}
                        onChange={(ev) => set((d) => { const b = [...(preisanteilBezeichnungen(d) ?? ['Lohn', 'Sonstiges'])] as [string, string]; b[i] = ev.target.value; preisanteilBezeichnungenSetzen(d, b); })} />
                    </label>
                  ))}
                </fieldset>
                <fieldset>
                  <legend>Währungseinstellungen</legend>
                  <label className="pd-zeile">Währung
                    <select value={e.kenndaten.waehrung ?? 'EUR'} disabled={ro} onChange={(ev) => set((d) => { d.kenndaten.waehrung = ev.target.value; })}>
                      {[...new Set([e.kenndaten.waehrung ?? 'EUR', ...WAEHRUNGEN])].map((w) => <option key={w}>{w}</option>)}
                    </select>
                  </label>
                  <label className="pd-zeile">Rundung der Einheitspreise<select disabled value="2"><option value="2">2 - Nachkommastellen</option></select></label>
                  <p className="small muted">Die ÖNORM A 2063 sieht Einheitspreise und Preisanteile mit 2 Nachkommastellen vor; zum Umrechnen siehe Rechnen › Leistungsverzeichnis umrechnen.</p>
                </fieldset>
              </div>}
              {!istLb && <fieldset className="pd-schutz">
                <legend>Änderungsschutz</legend>
                {([['preise', 'Alle Einheitspreise vor Änderungen schützen'], ['texte', 'Alle Nummern, Texte und Einheiten vor Änderungen schützen'], ['mengen', 'Alle LV-Mengen vor Änderungen schützen'], ['k7', 'Alle K7-Blätter vor Änderungen schützen']] as const).map(([k, t]) => (
                  <label key={k} className="inline"><input type="checkbox" disabled={ro} checked={!!e.schutz?.[k]} onChange={(ev) => set((d) => { d.schutz = { ...d.schutz, [k]: ev.target.checked || undefined }; })} /> {t}</label>
                ))}
              </fieldset>}
            </>}

            {knoten === 'kenndaten' && (
              <div className="pd-raster">
                {textFeld(istLb ? 'LB-Kennung' : 'LV-Code (Gewerk)', e.kenndaten.lvCode, (v) => set((d) => { d.kenndaten.lvCode = v; }), { pflicht: true, max: 20 })}
                {!istLb && <>
                  {textFeld('Bearbeitungsstand', e.kenndaten.bearbeitungsstand, (v) => set((d) => { d.kenndaten.bearbeitungsstand = v; }), { typ: 'date' })}
                  {textFeld('Preisbasis', e.kenndaten.preisbasis, (v) => set((d) => { d.kenndaten.preisbasis = v; }), { typ: 'date' })}
                  <label className="pd-feld">Preiserstellungsverfahren
                    <select value={e.preiserstellungsverfahren ?? 'Preisangebotsverfahren'} disabled={ro} onChange={(ev) => set((d) => { d.preiserstellungsverfahren = ev.target.value; })}>
                      {['Preisangebotsverfahren', 'Preisaufschlags- und Preisnachlassverfahren', ...(e.preiserstellungsverfahren && !['Preisangebotsverfahren', 'Preisaufschlags- und Preisnachlassverfahren'].includes(e.preiserstellungsverfahren) ? [e.preiserstellungsverfahren] : [])].map((v) => <option key={v}>{v}</option>)}
                    </select>
                  </label>
                </>}
                <p className="small muted">Quelle: {lv.quelle?.format} {lv.quelle?.dateiname} {lv.quelle?.programmsystem && `(${lv.quelle.programmsystem})`}</p>
              </div>
            )}

            {(knoten === 'auftraggeber' || knoten === 'vergebendeStelle' || knoten === 'lvErsteller' || knoten === 'bieter') && (() => {
              const b = BETEILIGTE.find((x) => x.rolle === knoten)!;
              return <fieldset className="plain" disabled={ro}><BeteiligterForm key={knoten} titel={b.titel} wert={beteiligterLesen(e.kenndaten[b.rolle])} onChange={(n) => set((d) => beteiligterSetzen(d.kenndaten, b.rolle, n))} /></fieldset>;
            })()}

            {knoten === 'aufschlaege' && (
              <div className="pd-raster">
                {textFeld('Nachlass auf die Angebotssumme %', e.nachlassProzent?.replace('.', ','), (v) => set((d) => { d.nachlassProzent = v?.replace(',', '.'); }), { max: 8 })}
                <p className="small muted">Aufschläge und Nachlässe auf einzelne Leistungsgruppen werden im Angebot je Bieter erfasst.</p>
              </div>
            )}

            {knoten === 'lbKenndaten' && (
              <table className="grid">
                <thead><tr><th>LB-Kennung</th><th>Bezeichnung</th><th>Version</th><th>Herausgeber</th></tr></thead>
                <tbody>{lv.leistungsbuecher.map((x, i) => (
                  <tr key={i}><td>{text(x, 'lbkennung')}</td><td>{text(x, 'bezeichnung')}</td><td>{text(x, 'versionsnummer') ?? text(x, 'versionsdatum')}</td><td>{text(x, 'herausgeberkennung') ?? text(x, 'herausgeber')}</td></tr>
                ))}</tbody>
              </table>
            )}
            {fehler && <p className="fehler small">{fehler}</p>}
          </div>
        </div>
        <footer className="row end">
          <span className="small muted pd-pflicht">* … Pflichtfelder</span>
          <button className="btn primary" onClick={ok}><u>O</u>k</button>
          <button className="btn" onClick={onClose}><u>A</u>bbrechen</button>
        </footer>
      </div>
    </div>
  );
}

/** Text eines (verschachtelten) Unterelements, z.B. lbkennung */
function text(e: XmlElement, name: string): string | undefined {
  for (const c of e.children) {
    if (typeof c === 'string') continue;
    if (c.name.replace(/^.*:/, '') === name) return c.children.filter((x): x is string => typeof x === 'string').join('').trim() || undefined;
    const t = text(c, name);
    if (t) return t;
  }
  return undefined;
}

/** Formular für einen Beteiligten; Änderungen werden beim Verlassen eines Feldes übernommen. */
export function BeteiligterForm({ titel, wert, onChange }: { titel: string; wert: Beteiligter; onChange: (b: Beteiligter) => void }) {
  const [b, setB] = useState<Beteiligter>(wert);
  const wertKey = JSON.stringify(wert);
  useEffect(() => { setB(JSON.parse(wertKey)); }, [wertKey]);
  const commit = (n: Beteiligter) => { if (JSON.stringify(n) !== wertKey) onChange(n); };
  const feld = (label: string, key: keyof Kommunikation | 'name' | 'nachname' | 'vorname', opts: { breite?: number; ph?: string; max?: number } = {}) => (
    <label style={opts.breite ? { flex: opts.breite } : undefined}>{label}
      <input value={(b[key] as string | undefined) ?? ''} placeholder={opts.ph} maxLength={opts.max ?? 80}
        onChange={(ev) => setB({ ...b, [key]: leer(ev.target.value) })} onBlur={() => commit(b)} />
    </label>
  );
  const kfeld = (label: string, key: keyof Kommunikation) => (
    <label>{label}
      <input value={b.kontakt?.[key] ?? ''} maxLength={80}
        onChange={(ev) => setB({ ...b, kontakt: { ...b.kontakt, [key]: leer(ev.target.value) } })} onBlur={() => commit(b)} />
    </label>
  );
  return (
    <fieldset className="beteiligter">
      <legend>{titel}</legend>
      <div className="row">
        <label style={{ flex: '0 0 130px' }}>Art
          <select value={b.art} onChange={(ev) => { const n = { ...b, art: ev.target.value as Beteiligter['art'] }; setB(n); commit(n); }}>
            <option value="firma">Firma / Stelle</option>
            <option value="person">Person</option>
          </select>
        </label>
        {b.art === 'firma' ? feld('Name', 'name', { breite: 3, max: 60 }) : <>{feld('Nachname', 'nachname', { breite: 2, max: 60 })}{feld('Vorname', 'vorname', { breite: 2, max: 60 })}</>}
      </div>
      <div className="row">
        {feld('Straße', 'strasse', { breite: 3, max: 60 })}
        {feld('PLZ', 'plz', { breite: 1, max: 10 })}
        {feld('Ort', 'ort', { breite: 2, max: 60 })}
        {feld('Land', 'land', { breite: 1, ph: 'AUT', max: 3 })}
      </div>
      <div className="row">{feld('Telefon', 'telefon', { max: 30 })}{feld('Fax', 'fax', { max: 30 })}{feld('E-Mail', 'email')}{feld('Internet', 'www')}</div>
      {b.art === 'firma' && (
        <div className="row">
          {feld('Kontaktperson Nachname', 'nachname', { max: 60 })}{feld('Vorname', 'vorname', { max: 60 })}{kfeld('Telefon', 'telefon')}{kfeld('E-Mail', 'email')}
        </div>
      )}
    </fieldset>
  );
}
