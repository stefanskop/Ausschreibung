import { useEffect, useMemo, useState } from 'react';
import { abrechnungsstand, formatDecimal, inRechnungsverwaltung, preisperiodenAktiv, rechnungSummen, type GestellteRechnung, type Leistungsverzeichnis, type RechnungSummenOptionen } from '@ausschreibung/core';
import { api, type FibuStatus } from './api';

/**
 * „Rechnung drucken“ im Aufbau des Originals: oben Gliederung/Deckblatt/Druckmaske/Rechnungskopf, Kopfdaten,
 * links Summen (Rücklässe, Korrektur, Skonto, Endsummentext), rechts Druckoptionen; Bildschirm, Drucker, E-Rechnung.
 */
interface Einstellung {
  gliederung: 'positionen' | 'lg';
  deckblatt: 'mit' | 'ohne' | 'nur';
  maske: '1' | '2' | '3' | '4' | '5';
  basis: 'original' | 'korrektur' | 'ueberarbeitung';
  briefkopf: 'keiner' | 'auftragnehmer' | 'auftraggeber';
  art: string;
  endsumme: string;
  seite: string;
  zs: boolean;
  zsSeite: boolean;
  ohnePreise: boolean;
  langtexte: boolean;
  fehler: boolean;
  onre: boolean;
  abstand: string;
  ppBuendeln: boolean;
  fibu: boolean;
  abz: 'bisherige' | 'zahlungen' | 'rechnungen' | 'keine';
}
const STANDARD: Einstellung = {
  gliederung: 'positionen', deckblatt: 'mit', maske: '1', basis: 'ueberarbeitung', briefkopf: 'keiner', art: '', endsumme: '', seite: '1',
  zs: true, zsSeite: false, ohnePreise: false, langtexte: false, fehler: false, onre: false, abstand: '0', ppBuendeln: true, fibu: false, abz: 'bisherige',
};
const SCHLUESSEL = 'ausschreibung.rechnungsdruck';
const ARTEN = ['Teilrechnung', 'Teilschlussrechnung', 'Schlussrechnung', 'Abschlagsrechnung'];
const ENDSUMME = ['Rechnungsbetrag brutto', 'FORDERUNGSBETRAG', 'Zahlungsbetrag'];
const VARIABLEN: [string, string][] = [
  ['{Vorhaben}', 'Bauvorhaben'], ['{LV}', 'LV-Code und Bezeichnung'], ['{Rechnung}', 'Rechnungsart und Nummer'],
  ['{Datum}', 'Rechnungsdatum'], ['{LeistungBis}', 'Leistung bis'], ['{RechnungsnummerAN}', 'Rechnungsnummer des Auftragnehmers'],
];

/** Unterstreicht den Buchstaben an Position i (Zugriffstaste wie im Original) */
const T = ({ t, i }: { t: string; i: number }) => (i < 0 ? <>{t}</> : <>{t.slice(0, i)}<u>{t[i]}</u>{t.slice(i + 1)}</>);

export function RechnungDruckDialog({ lv, dirty, onClose, onVerwaltung, onRechnungsverwaltung, onAufschlaege, onGestellt, onERechnung }: {
  lv: Leistungsverzeichnis; dirty: boolean; onClose: () => void; onVerwaltung: () => void;
  /** Bearbeiten → Abrechnung → Rechnungsverwaltung (Zusatzzeilen, gestellte Rechnungen, Zahlungen) */
  onRechnungsverwaltung?: () => void;
  onAufschlaege?: () => void;
  /** Ausdruck mit Rechnungsnummer: Eintrag in „Gestellte Rechnungen“ (wird gespeichert, bevor gedruckt wird) */
  onGestellt?: (e: Omit<GestellteRechnung, 'id'>) => Promise<boolean>;
  /** Übertragungsdialog E-Rechnung (nach der PDF-Erstellung) */
  onERechnung?: (nr: number, art?: string) => void;
}) {
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const [nr, setNr] = useState(rechnungen.at(-1)?.nr ?? 0);
  const [e, setE] = useState<Einstellung>(() => {
    try {
      const g = { ...STANDARD, ...JSON.parse(localStorage.getItem(SCHLUESSEL) ?? '{}') } as Einstellung;
      // ältere Einstellung (einzeilig/zweizeilig) auf Layout-Nummer umstellen
      const m = String(g.maske);
      return { ...g, maske: (m === 'zweizeilig' ? '2' : /^[1-5]$/.test(m) ? m : '1') as Einstellung['maske'] };
    } catch { return STANDARD; }
  });
  const [rnr, setRnr] = useState('');
  const [text, setText] = useState('');
  const [rnu, setRnu] = useState('');
  const [korr, setKorr] = useState<[string, string][]>([['', ''], ['', '']]);
  const rv = lv.abrechnung?.rechnungsverwaltung;
  const [skonto, setSkonto] = useState(rv?.skontoBetrag ? formatDecimal(rv.skontoBetrag, 2) : '');
  const [popup, setPopup] = useState<'rechnungen' | 'variablen' | null>(null);
  const [fibu, setFibu] = useState<FibuStatus | null>(null);
  const [fehler, setFehler] = useState('');
  useEffect(() => { api.fibu().then(setFibu).catch(() => setFibu(null)); }, []);
  const fibuVerwaltet = inRechnungsverwaltung(lv, rnr);
  const set = <K extends keyof Einstellung>(k: K, v: Einstellung[K]) => setE({ ...e, [k]: v });
  const r = rechnungen.find((x) => x.nr === nr);
  const erg = useMemo(() => { try { return abrechnungsstand(lv).rechnungen.find((x) => x.nr === nr); } catch { return undefined; } }, [lv, nr]);
  const mitPg = !!lv.abrechnung?.preisgleitung?.aktiv;
  const ppAktiv = preisperiodenAktiv(lv.abrechnung?.preisgleitung);
  // Layout 5 nur mit Preisgleitung, Layouts 1–4 ohne (wie im Original)
  const maske: Einstellung['maske'] = mitPg ? '5' : e.maske === '5' ? '1' : e.maske;
  const prozent = (v?: string) => (v ? formatDecimal(v, 2) : '');

  const url = (format: 'rechnung-pdf' | 'ebinterface' | 'onre') => {
    localStorage.setItem(SCHLUESSEL, JSON.stringify(e));
    const q = new URLSearchParams({ nr: String(nr) });
    if (format === 'rechnung-pdf') {
      if (e.gliederung === 'lg') q.set('gliederung', 'lg');
      if (e.deckblatt === 'nur') q.set('deckblatt', '1');
      if (e.deckblatt === 'ohne') q.set('kopfdaten', 'ohne');
      if (maske !== '1') q.set('maske', maske);
      q.set('basis', e.basis);
      if (e.briefkopf !== 'keiner') q.set('briefkopf', e.briefkopf);
      if (e.art.trim()) q.set('art', e.art.trim());
      if (rnr.trim()) q.set('rnr', rnr.trim());
      if (text.trim()) q.set('text', text.trim());
      if (e.endsumme.trim()) q.set('endsumme', e.endsumme.trim());
      if (e.seite && e.seite !== '1') q.set('seite', e.seite);
      if (!e.zs) q.set('zs', '0');
      if (e.zsSeite) q.set('zsSeite', '1');
      if (e.ohnePreise && maske === '1') q.set('ohnePreise', '1');
      if (e.langtexte) q.set('langtexte', '1');
      if (e.fehler) q.set('fehler', '1');
      if (e.abstand !== '0') q.set('abstand', e.abstand);
      if (ppAktiv && e.ppBuendeln) q.set('ppb', '1');
      if (rnu.trim()) q.set('rnu', rnu.trim());
      if (skonto.trim()) q.set('skonto', skonto.trim());
      korr.forEach(([b, u], i) => { if (b.trim()) { q.set(`k${i + 1}`, b.trim()); if (u.trim()) q.set(`k${i + 1}u`, u.trim()); } });
      if (e.abz !== 'bisherige') q.set('abz', e.abz);
    }
    return api.exportUrl(lv.id, format, `?${q}`);
  };
  const zusatzExporte = () => { if (e.onre) window.open(url('onre'), '_blank'); };
  const zahl = (v: string) => (v.trim() ? v.trim().replace(/\./g, '').replace(',', '.') : undefined);
  /** Ausdruck mit Nummer erzeugt bzw. aktualisiert den Eintrag in „Gestellte Rechnungen“ (der letzte Ausdruck gilt) */
  const eintragen = async (): Promise<boolean> => {
    const nummer = rnr.trim();
    const opt: RechnungSummenOptionen = {
      abzueglich: e.abz, datenbasis: e.basis, rechnungsnummer: nummer, ruecklassNachUstProzent: zahl(rnu), skonto: zahl(skonto),
      korrekturen: korr.filter(([b]) => b.trim()).map(([b, u]) => ({ brutto: zahl(b)!, ust: zahl(u) })),
    };
    // FIBU-Sammeldatei: nur Rechnungen, die noch nicht in der Rechnungsverwaltung stehen (vor dem Eintrag dort)
    if (e.fibu && fibu?.aktiv && !fibuVerwaltet) {
      if (!nummer) { setFehler('Für den Export in die FIBU-Sammeldatei ist eine Rechnungsnummer nötig.'); return false; }
      try { setFibu(await api.fibuExport(lv.id, { ...opt, nr, rechnungsnummer: nummer })); } catch (x) { setFehler((x as Error).message); return false; }
    }
    if (!nummer || !onGestellt) return true;
    let s;
    try { s = rechnungSummen(lv, nr, opt); } catch { return true; }
    return onGestellt({ nr: nummer, art: e.art.trim() || (r?.art === 'schluss' ? 'Schlussrechnung' : 'Teilrechnung'), datum: r?.datum ?? new Date().toISOString().slice(0, 10), netto: s.netto, brutto: s.brutto, rechnungNr: nr, automatisch: true });
  };
  const bildschirm = async (): Promise<boolean> => {
    const w = window.open('', '_blank');
    if (!(await eintragen())) { w?.close(); return false; }
    if (w) w.location.href = url('rechnung-pdf'); else window.open(url('rechnung-pdf'), '_blank');
    zusatzExporte(); onClose();
    return true;
  };
  const drucker = async () => {
    if (!(await eintragen())) return;
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
    f.src = url('rechnung-pdf');
    f.onload = () => { try { f.contentWindow?.focus(); f.contentWindow?.print(); } catch { window.open(f.src, '_blank'); } setTimeout(() => f.remove(), 60000); };
    document.body.appendChild(f);
    zusatzExporte();
    onClose();
  };
  const befehl = (id: string) => { onClose(); window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: id })); };
  const haken = (k: 'zs' | 'zsSeite' | 'ohnePreise' | 'fehler' | 'onre' | 'langtexte' | 'ppBuendeln' | 'fibu', titel: React.ReactNode, opt: { eingerueckt?: boolean; aus?: boolean } = {}) => (
    <label className={`rd-haken${opt.eingerueckt ? ' rd-ein' : ''}${opt.aus ? ' aus' : ''}`}>
      <span>{titel}</span><input type="checkbox" disabled={opt.aus} checked={!opt.aus && e[k]} onChange={(ev) => set(k, ev.target.checked)} />
    </label>
  );
  const grau = (titel: React.ReactNode, hinweis: string) => (
    <label className="rd-haken aus" title={hinweis}><span>{titel}</span><input type="checkbox" disabled /></label>
  );

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal rd-dialog" role="dialog" aria-label="Rechnung drucken" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>Rechnung drucken</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        {!rechnungen.length ? (
          <div className="pad"><p className="muted">Noch keine Rechnung angelegt. Rechnungen legen Sie in der Rechnungsverwaltung an.</p>
            <div className="row"><button className="btn" onClick={() => { onClose(); onVerwaltung(); }}><T t="Rechnungsverwaltung" i={0} /></button><span className="spacer" /><button className="btn" onClick={onClose}>Abbrechen</button></div></div>
        ) : (
          <div className="rd-inhalt">
            <div className="rd-oben">
              <label>Gliederung<select aria-label="Gliederung" value={e.gliederung} onChange={(ev) => set('gliederung', ev.target.value as Einstellung['gliederung'])}>
                <option value="positionen">LV-Positionen</option><option value="lg">LV-Gruppen ohne Preisgleitung</option>
              </select></label>
              <label>Druckmaske<select aria-label="Druckmaske" value={maske} disabled={mitPg} title={mitPg ? 'Mit Preisgleitung steht nur Layout 5 zur Verfügung' : undefined} onChange={(ev) => set('maske', ev.target.value as Einstellung['maske'])}>
                {!mitPg && <><option value="1">Layout 1 - einzeilig</option><option value="2">Layout 2 - zweizeilig</option><option value="3">Layout 3 - mehrzeilig</option><option value="4">Layout 4 - mit EP Anteilen</option></>}
                {mitPg && <option value="5">Layout 5 - mit Preisgleitung</option>}
              </select></label>
              <label>Deckblatt<select aria-label="Deckblatt" value={e.deckblatt} onChange={(ev) => set('deckblatt', ev.target.value as Einstellung['deckblatt'])}>
                <option value="mit">A2063 Deckblatt mit Kopfdaten</option><option value="ohne">Deckblatt ohne Kopfdaten</option><option value="nur">nur Deckblatt</option>
              </select></label>
              <label>Rechnungskopf<select aria-label="Rechnungskopf" value={e.briefkopf} onChange={(ev) => set('briefkopf', ev.target.value as Einstellung['briefkopf'])}>
                <option value="keiner">keiner</option><option value="auftragnehmer">Auftragnehmer</option><option value="auftraggeber">Auftraggeber</option>
              </select></label>
            </div>

            <fieldset className="rd-gruppe rd-kopf">
              <legend>Kopfdaten</legend>
              <label>Rechnungsart<select aria-label="Rechnungsart" value={e.art} onChange={(ev) => set('art', ev.target.value)}>
                <option value="">{r?.art === 'schluss' ? 'Schlussrechnung' : 'Teilrechnung'} (aus Rechnung)</option>
                {ARTEN.map((a) => <option key={a} value={a}>{a}</option>)}
              </select></label>
              <label>Rechnungsnummer<span className="rd-rnr">
                <input aria-label="Rechnungsnummer" value={rnr} placeholder={r?.rechnungsNrAn ?? ''} onChange={(ev) => setRnr(ev.target.value)} />
                <button className="btn" title="Rechnung auswählen" onClick={() => setPopup(popup === 'rechnungen' ? null : 'rechnungen')}>…</button>
                {fibu?.aktiv && fibu.naechste && <button className="btn" title={`Neue Rechnungsnummer (${fibu.naechste})`} aria-label="Neue Rechnungsnummer" onClick={() => setRnr(fibu.naechste)}>+</button>}
              </span></label>
              <label className="rd-text">Textzeile<input aria-label="Textzeile" value={text} onChange={(ev) => setText(ev.target.value)} /></label>
              {popup === 'rechnungen' && <div className="rd-popup" role="listbox" aria-label="Rechnungen">
                {rechnungen.map((x) => (
                  <div key={x.id} role="option" aria-selected={x.nr === nr} className={x.nr === nr ? 'sel' : ''} onClick={() => { setNr(x.nr); setPopup(null); }}>
                    {x.art === 'schluss' ? 'Schlussrechnung' : `${x.nr}. Teilrechnung`}{x.rechnungsNrAn ? ` – Nr. ${x.rechnungsNrAn}` : ''}{x.status === 'geprueft' ? ' (geprüft)' : ''}
                  </div>
                ))}
              </div>}
            </fieldset>
            <div className="rd-aktuell small muted">Gewählt: {r?.art === 'schluss' ? 'Schlussrechnung' : `${nr}. Teilrechnung`}{erg ? ` · Rechnungsbetrag brutto ${formatDecimal(erg.brutto, 2)}` : ''}</div>

            <div className="rd-unten">
              <fieldset className="rd-gruppe rd-summen">
                <legend>Summen</legend>
                <button className="btn rd-breit" onClick={() => befehl('massen-rechnen')}><T t="Abrechnungsmassen rechnen" i={16} /></button>
                <label className="rd-pz">Deckungsrücklass vor UST<input disabled value={erg?.ruecklassArt === 'Deckungsrücklass' ? prozent(erg.ruecklassProzent) : ''} title="Aus der Rechnung (Rechnungsverwaltung)" /><span>%</span></label>
                <label className="rd-pz">Deckungsrücklass nach UST<input aria-label="Deckungsrücklass nach UST" disabled={!!erg && Number(erg.ruecklassProzent) !== 0} title={erg && Number(erg.ruecklassProzent) !== 0 ? 'Neben Deckungsrücklass vor UST bzw. Haftrücklass nicht zulässig' : undefined} value={rnu} onChange={(ev) => setRnu(ev.target.value)} /><span>%</span></label>
                <label className="rd-pz">Haftrücklass<input disabled value={erg?.ruecklassArt === 'Haftrücklass' ? prozent(erg.ruecklassProzent) : ''} title="Aus der Rechnung (Rechnungsverwaltung)" /><span>%</span></label>
                <label className="rd-abz">abzüglich<select aria-label="abzüglich" value={e.abz} onChange={(ev) => set('abz', ev.target.value as Einstellung['abz'])}>
                  <option value="bisherige">bisherige Rechnungen (netto)</option>
                  <option value="zahlungen">erhaltene Zahlungen{rv?.zahlungen.length ? ` (${rv.zahlungen.length})` : ''}</option>
                  <option value="rechnungen">gestellte Rechnungen{rv?.gestellt.length ? ` (${rv.gestellt.length})` : ''}</option>
                  <option value="keine">keine</option>
                </select></label>
                <div className="rd-korr">
                  <span /><span className="rd-kopfzeile">Bruttobetrag</span><span className="rd-kopfzeile">davon UST</span>
                  {korr.map(([b, u], i) => (
                    <div key={i} className="rd-korr-zeile">
                      <span>{i === 0 ? 'Korrektur' : ''}</span>
                      <input aria-label={`Korrektur ${i + 1} brutto`} value={b} onChange={(ev) => setKorr(korr.map((k, j) => (j === i ? [ev.target.value, k[1]] : k)))} />
                      <input aria-label={`Korrektur ${i + 1} USt`} value={u} onChange={(ev) => setKorr(korr.map((k, j) => (j === i ? [k[0], ev.target.value] : k)))} />
                    </div>
                  ))}
                  <div className="rd-korr-zeile"><span>Skonto</span><input aria-label="Skonto" value={skonto} onChange={(ev) => setSkonto(ev.target.value)} /><span /></div>
                </div>
                <label className="rd-endsumme"><span>Text für die Endsumme</span>
                  <input list="rd-endsummen" aria-label="Text für die Endsumme" value={e.endsumme} placeholder="Rechnungsbetrag brutto" onChange={(ev) => set('endsumme', ev.target.value)} />
                </label>
                <datalist id="rd-endsummen">{ENDSUMME.map((a) => <option key={a} value={a} />)}</datalist>
                <div className="rd-zwei">
                  <button className="btn" onClick={() => { onClose(); (onAufschlaege ?? onVerwaltung)(); }}><T t="Aufschläge / Nachlässe" i={13} /></button>
                  <button className="btn" onClick={() => { onClose(); (onRechnungsverwaltung ?? onVerwaltung)(); }}><T t="Rechnungsverwaltung" i={0} /></button>
                </div>
                <button className="btn rd-breit" onClick={() => setPopup(popup === 'variablen' ? null : 'variablen')}><T t="Projektinfovariablen" i={0} /></button>
                {popup === 'variablen' && <div className="rd-popup rd-variablen" role="group" aria-label="Projektinfovariablen">
                  <strong>In Textzeile und Endsummentext verwendbar</strong>
                  {VARIABLEN.map(([v, t]) => <button key={v} className="link" onClick={() => { setText(`${text}${text && !text.endsWith(' ') ? ' ' : ''}${v}`); setPopup(null); }}><code>{v}</code> {t}</button>)}
                </div>}
              </fieldset>

              <fieldset className="rd-gruppe rd-optionen">
                <legend>Druckoptionen</legend>
                <label className="rd-haken"><span>Nummer der ersten Seite</span><input type="number" min={1} aria-label="Nummer der ersten Seite" className="rd-seite" value={e.seite} onChange={(ev) => set('seite', ev.target.value)} /></label>
                {grau('Grundpositionen drucken', 'Nur bei Positionen mit Grundtext-Gliederung im Original-Datenträger')}
                <div className="rd-luecke" />
                {haken('langtexte', <T t="Langtexte mitdrucken" i={0} />, { aus: e.gliederung === 'lg' })}
                {haken('zs', <T t="Zusammenstellung drucken" i={0} />)}
                {haken('zsSeite', 'Zusammenstellung auf neue Seite', { eingerueckt: true, aus: !e.zs })}
                {ppAktiv ? haken('ppBuendeln', <T t="frühere PP's zusammenfassen" i={0} />) : grau(<T t="frühere PP's zusammenfassen" i={0} />, 'Nur bei Preisgleitung nach Preisperioden')}
                {grau('Doppelte Preisauszeichnung', 'Nur bei LV mit Zweitwährung')}
                {haken('ohnePreise', 'Preise unterdrücken', { aus: maske !== '1' })}
                <div className="rd-luecke" />
                {haken('fehler', 'Fehlerprotokoll')}
                {fibu?.aktiv
                  ? <span title={fibuVerwaltet ? 'Rechnungen, die bereits in der Rechnungsverwaltung stehen, werden nicht exportiert' : 'Rechnung in die FIBU-Sammeldatei übernehmen'}>{haken('fibu', 'Export der Rechnung in FIBU-Sammeldatei', { aus: fibuVerwaltet })}</span>
                  : grau('Export der Rechnung in FIBU-Sammeldatei', 'Keine FIBU-Sammeldatei eingerichtet')}
                {haken('onre', 'Export der Rechnung in ÖNORM A2063 Datenträger')}
                {grau('Garantierte Mengen berücksichtigen', 'Keine garantierten Mengen im LV')}
                <div className="rd-luecke" />
                <label className="rd-haken"><span>Datenbasis</span><select aria-label="Datenbasis" value={e.basis} onChange={(ev) => set('basis', ev.target.value as Einstellung['basis'])}>
                  <option value="original">Original</option><option value="korrektur">Korrektur</option><option value="ueberarbeitung">Überarbeitung</option>
                </select></label>
                <label className="rd-haken"><span>zus. Abstand vor Mengenposition</span><select aria-label="zus. Abstand vor Mengenposition" value={e.abstand} onChange={(ev) => set('abstand', ev.target.value)}>
                  {['0', '1', '2', '3', '5'].map((m) => <option key={m} value={m}>{m} mm</option>)}
                </select></label>
              </fieldset>
            </div>
            {dirty && <p className="warn small rd-warn">Gedruckt wird der zuletzt gespeicherte Stand.</p>}
            {fehler && <p className="warn small rd-warn" role="alert">{fehler}</p>}
            <footer className="rd-knoepfe">
              <button className="btn primary" onClick={() => void bildschirm()}><T t="Bildschirm" i={0} /></button>
              <button className="btn" onClick={() => void drucker()}>Drucker</button>
              <button className="btn" title="Rechnung als PDF erstellen und E-Rechnung (ebInterface) übertragen" onClick={() => { if (!onERechnung) { window.open(url('ebinterface'), '_blank'); return; } void bildschirm().then((ok) => { if (ok) onERechnung(nr, e.art); }); }}>E-Rechnung</button>
              <button className="btn" onClick={onClose}><T t="Abbrechen" i={0} /></button>
            </footer>
          </div>
        )}
      </div>
    </div>
  );
}
