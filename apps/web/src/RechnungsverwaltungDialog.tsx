import { useState } from 'react';
import {
  formatDecimal, leereRechnungsverwaltung, MAX_ZUSATZZEILEN, newId, normalizeDecimal, zusatzzeilenAnwenden,
  type Leistungsverzeichnis, type Rechnungsverwaltung, type ZahlungsRundung,
} from '@ausschreibung/core';

/**
 * Bearbeiten → Abrechnung → Rechnungsverwaltung wie im Original: Register „Aufschläge/Nachlässe vor der USt“
 * (bis zu 100 Zusatzzeilen, K = B oder %), „Zahlung“ (Skonto, Zahlungsdatum, Rundung, zusätzlicher Text),
 * „Gestellte Rechnungen“ und „Erhaltene Zahlungen“. In beiden Listen fügt Alt+Einfg eine Zeile ein, Alt+Entf löscht sie.
 */
type Register = 'zusatz' | 'zahlung' | 'gestellt' | 'zahlungen';
const T = ({ t, i }: { t: string; i: number }) => <>{t.slice(0, i)}<u>{t[i]}</u>{t.slice(i + 1)}</>;
const zahl = (v: string) => { const n = normalizeDecimal(v.trim().replace(/\./g, '').replace(',', '.')); return n ?? v.trim(); };
const anz = (v?: string, d = 2) => (v === undefined || v === '' ? '' : /^-?\d+(\.\d+)?$/.test(v) ? formatDecimal(v, d) : v);

export function RechnungsverwaltungDialog({ lv, schreibrecht, mutate, onClose }: {
  lv: Leistungsverzeichnis; schreibrecht: boolean; mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean; onClose: () => void;
}) {
  const [reg, setReg] = useState<Register>('zusatz');
  const [zeile, setZeile] = useState(0);
  const [ver, setVer] = useState(0);
  const rv = lv.abrechnung?.rechnungsverwaltung ?? leereRechnungsverwaltung();
  const ro = !schreibrecht;
  const aendern = (fn: (v: Rechnungsverwaltung) => void) => mutate((d) => {
    if (!d.abrechnung) return;
    const v = d.abrechnung.rechnungsverwaltung ?? (d.abrechnung.rechnungsverwaltung = leereRechnungsverwaltung());
    fn(v);
  });
  const zusatz = rv.zusatzzeilen ?? [];
  const probe = zusatzzeilenAnwenden('10000', zusatz);

  const listenTaste = (ev: React.KeyboardEvent, anzahl: number, einfuegen: () => void, loeschen: (i: number) => void) => {
    if (ro || !ev.altKey) return;
    if (ev.key === 'Insert') { ev.preventDefault(); einfuegen(); setZeile(anzahl); }
    if (ev.key === 'Delete' && anzahl) { ev.preventDefault(); loeschen(Math.min(zeile, anzahl - 1)); setZeile(Math.max(0, Math.min(zeile, anzahl - 2))); }
  };
  const zeileNeuZusatz = () => aendern((v) => { const z = v.zusatzzeilen ?? (v.zusatzzeilen = []); if (z.length < MAX_ZUSATZZEILEN) z.push({ k: '%', wert: '' }); });
  const zeileNeuGestellt = () => aendern((v) => { v.gestellt.push({ id: newId('gr'), nr: '', brutto: '0', datum: new Date().toISOString().slice(0, 10) }); });
  const zeileNeuZahlung = () => aendern((v) => { v.zahlungen.push({ id: newId('ez'), betrag: '0', datum: new Date().toISOString().slice(0, 10) }); });

  const register: [Register, string, number][] = [['zusatz', 'Aufschläge/Nachlässe vor der USt', 0], ['zahlung', 'Zahlung', 0], ['gestellt', 'Gestellte Rechnungen', 0], ['zahlungen', 'Erhaltene Zahlungen', 0]];

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal rv-dialog" role="dialog" aria-label="Rechnungsverwaltung" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>Rechnungsverwaltung</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="rv-register" role="tablist">
          {register.map(([k, t, i]) => <button key={k} role="tab" aria-selected={reg === k} className={reg === k ? 'active' : ''} onClick={() => { setReg(k); setZeile(0); }}><T t={t} i={i} /></button>)}
        </div>
        <div className="rv-inhalt">
          {reg === 'zusatz' && <>
            <p className="small muted">Zeilen werden der Reihe nach vor der Umsatzsteuer gerechnet. K = B: Betrag, K = %: Prozent der laufenden Summe einschließlich aller vorhergehenden Zeilen. Negativ = Abzug. Bis zu {MAX_ZUSATZZEILEN} Zeilen.</p>
            <div className="rv-tabelle" tabIndex={0} aria-label="Zusatzzeilen" onKeyDown={(ev) => listenTaste(ev, zusatz.length, zeileNeuZusatz, (i) => { aendern((v) => { v.zusatzzeilen?.splice(i, 1); }); setVer(ver + 1); })}>
              <table className="grid"><thead><tr><th>Nr</th><th>Text</th><th>Wert</th><th>K</th><th className="num">Probe auf 10.000,00</th></tr></thead>
                <tbody>
                  {zusatz.map((z, i) => {
                    const p = probe.zeilen.find((_, j) => j === zusatz.slice(0, i + 1).filter((x) => x.wert?.trim()).length - 1);
                    return (
                      <tr key={`${ver}-${i}`} className={zeile === i ? 'sel' : ''} onFocus={() => setZeile(i)}>
                        <td>{i + 1}</td>
                        <td><input disabled={ro} aria-label={`Text ${i + 1}`} defaultValue={z.text ?? ''} onBlur={(ev) => aendern((v) => { v.zusatzzeilen![i]!.text = ev.target.value.trim() || undefined; })} /></td>
                        <td><input disabled={ro} className="num" aria-label={`Wert ${i + 1}`} defaultValue={anz(z.wert)} onBlur={(ev) => aendern((v) => { v.zusatzzeilen![i]!.wert = zahl(ev.target.value); })} /></td>
                        <td><select disabled={ro} aria-label={`K ${i + 1}`} value={z.k} onChange={(ev) => aendern((v) => { v.zusatzzeilen![i]!.k = ev.target.value as 'B' | '%'; })}><option value="B">B</option><option value="%">%</option></select></td>
                        <td className="num">{z.wert?.trim() && p ? `${anz(p.betrag)} → ${anz(p.summe)}` : ''}</td>
                      </tr>
                    );
                  })}
                  {!zusatz.length && <tr><td colSpan={5} className="muted">Keine Zusatzzeilen. Alt+Einfg legt eine Zeile an.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="row"><button className="btn" disabled={ro || zusatz.length >= MAX_ZUSATZZEILEN} onClick={zeileNeuZusatz}>Zeile einfügen</button>
              <button className="btn" disabled={ro || !zusatz.length} onClick={() => { aendern((v) => { v.zusatzzeilen?.splice(Math.min(zeile, zusatz.length - 1), 1); }); setVer(ver + 1); }}>Zeile löschen</button></div>
          </>}
          {reg === 'zahlung' && <div className="rv-felder">
            <label>Skontotage<input disabled={ro} type="number" min={0} aria-label="Skontotage" defaultValue={rv.skontoTage ?? lv.abrechnung?.rechnungsangaben?.skontoTage ?? ''} onBlur={(ev) => aendern((v) => { v.skontoTage = ev.target.value ? Number(ev.target.value) : undefined; })} /></label>
            <label>Skontobetrag<input disabled={ro} className="num" aria-label="Skontobetrag" defaultValue={anz(rv.skontoBetrag)} onBlur={(ev) => aendern((v) => { v.skontoBetrag = ev.target.value.trim() ? zahl(ev.target.value) : undefined; })} /></label>
            <label>Skontosatz %<input disabled={ro} className="num" aria-label="Skontosatz" defaultValue={anz(rv.skontoProzent ?? lv.abrechnung?.rechnungsangaben?.skontoProzent)} onBlur={(ev) => aendern((v) => { v.skontoProzent = ev.target.value.trim() ? zahl(ev.target.value) : undefined; })} /></label>
            <label>Zahlungsdatum<input disabled={ro} type="date" aria-label="Zahlungsdatum" defaultValue={rv.zahlungsdatum ?? ''} onBlur={(ev) => aendern((v) => { v.zahlungsdatum = ev.target.value || undefined; })} /></label>
            <label>Rundung Zahlung<select disabled={ro} aria-label="Rundung Zahlung" value={rv.rundung ?? 'keine'} onChange={(ev) => aendern((v) => { v.rundung = ev.target.value as ZahlungsRundung; })}>
              <option value="keine">keine Rundung</option><option value="0.05">auf 0,05</option><option value="0.10">auf 0,10</option><option value="1.00">auf 1,00</option>
            </select></label>
            <label className="rv-text">Zusätzlicher Text<textarea disabled={ro} rows={5} aria-label="Zusätzlicher Text" defaultValue={rv.zusatzText ?? ''} placeholder="z.B. Zahlbar ab Rechnungseingang …" onBlur={(ev) => aendern((v) => { v.zusatzText = ev.target.value.trim() ? ev.target.value : undefined; })} /></label>
          </div>}
          {reg === 'gestellt' && <>
            <p className="small muted">Ein Ausdruck mit Rechnungsnummer legt den Eintrag automatisch an; bei gleicher Nummer gilt der letzte Ausdruck.</p>
            <div className="rv-tabelle" tabIndex={0} aria-label="Gestellte Rechnungen" onKeyDown={(ev) => listenTaste(ev, rv.gestellt.length, zeileNeuGestellt, (i) => aendern((v) => { v.gestellt.splice(i, 1); }))}>
              <table className="grid"><thead><tr><th>Rechnungsnummer</th><th>Rechnungsart</th><th>Datum</th><th className="num">Netto</th><th className="num">Brutto</th></tr></thead>
                <tbody>
                  {rv.gestellt.map((g, i) => (
                    <tr key={g.id} className={zeile === i ? 'sel' : ''} onFocus={() => setZeile(i)}>
                      <td><input disabled={ro} aria-label={`Rechnungsnummer ${i + 1}`} defaultValue={g.nr} onBlur={(ev) => aendern((v) => { v.gestellt[i]!.nr = ev.target.value.trim(); })} /></td>
                      <td><input disabled={ro} aria-label={`Rechnungsart ${i + 1}`} defaultValue={g.art ?? ''} onBlur={(ev) => aendern((v) => { v.gestellt[i]!.art = ev.target.value.trim() || undefined; })} /></td>
                      <td><input disabled={ro} type="date" aria-label={`Datum ${i + 1}`} defaultValue={g.datum ?? ''} onBlur={(ev) => aendern((v) => { v.gestellt[i]!.datum = ev.target.value || undefined; })} /></td>
                      <td><input disabled={ro} className="num" aria-label={`Netto ${i + 1}`} defaultValue={anz(g.netto)} onBlur={(ev) => aendern((v) => { v.gestellt[i]!.netto = ev.target.value.trim() ? zahl(ev.target.value) : undefined; })} /></td>
                      <td><input disabled={ro} className="num" aria-label={`Brutto ${i + 1}`} defaultValue={anz(g.brutto)} onBlur={(ev) => aendern((v) => { v.gestellt[i]!.brutto = zahl(ev.target.value) || '0'; })} /></td>
                    </tr>
                  ))}
                  {!rv.gestellt.length && <tr><td colSpan={5} className="muted">Noch keine Rechnung gestellt.</td></tr>}
                </tbody>
              </table>
            </div>
          </>}
          {reg === 'zahlungen' && <>
            <p className="small muted">Erhaltene Zahlungen (brutto) können im Druckdialog unter „abzüglich“ abgezogen werden.</p>
            <div className="rv-tabelle" tabIndex={0} aria-label="Erhaltene Zahlungen" onKeyDown={(ev) => listenTaste(ev, rv.zahlungen.length, zeileNeuZahlung, (i) => aendern((v) => { v.zahlungen.splice(i, 1); }))}>
              <table className="grid"><thead><tr><th>Datum</th><th className="num">Betrag brutto</th><th>Text</th></tr></thead>
                <tbody>
                  {rv.zahlungen.map((z, i) => (
                    <tr key={z.id} className={zeile === i ? 'sel' : ''} onFocus={() => setZeile(i)}>
                      <td><input disabled={ro} type="date" aria-label={`Zahlungsdatum ${i + 1}`} defaultValue={z.datum ?? ''} onBlur={(ev) => aendern((v) => { v.zahlungen[i]!.datum = ev.target.value || undefined; })} /></td>
                      <td><input disabled={ro} className="num" aria-label={`Betrag ${i + 1}`} defaultValue={anz(z.betrag)} onBlur={(ev) => aendern((v) => { v.zahlungen[i]!.betrag = zahl(ev.target.value) || '0'; })} /></td>
                      <td><input disabled={ro} aria-label={`Text ${i + 1}`} defaultValue={z.text ?? ''} onBlur={(ev) => aendern((v) => { v.zahlungen[i]!.text = ev.target.value.trim() || undefined; })} /></td>
                    </tr>
                  ))}
                  {!rv.zahlungen.length && <tr><td colSpan={3} className="muted">Noch keine Zahlung erfasst.</td></tr>}
                </tbody>
              </table>
            </div>
          </>}
          {(reg === 'gestellt' || reg === 'zahlungen') && <div className="row">
            <button className="btn" disabled={ro} onClick={reg === 'gestellt' ? zeileNeuGestellt : zeileNeuZahlung} title="Alt+Einfg">Zeile einfügen</button>
            <button className="btn" disabled={ro || !(reg === 'gestellt' ? rv.gestellt : rv.zahlungen).length} title="Alt+Entf"
              onClick={() => aendern((v) => { const l = reg === 'gestellt' ? v.gestellt : v.zahlungen; l.splice(Math.min(zeile, l.length - 1), 1); })}>Zeile löschen</button>
          </div>}
        </div>
        <footer><button className="btn primary" onClick={onClose}>OK</button></footer>
      </div>
    </div>
  );
}
