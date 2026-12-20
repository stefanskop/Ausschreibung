import { useState } from 'react';
import {
  formatDecimal, HAFTBRIEF_ARTEN, haftbriefStatus, indexwerteEinlesen, leereAbrechnung, newId, normalizeDecimal,
  type Abrechnung as AbrechnungDaten, type HaftbriefArt, type Leistungsverzeichnis, type Preisgleitung, type Rechnungsangaben,
} from '@ausschreibung/core';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const zahl = (v: string) => normalizeDecimal(v.replace(/\./g, '').replace(',', '.'));
const komma = (v?: string) => v?.replace('.', ',') ?? '';
const STATUS_TEXT = { aktiv: 'aktiv', laeuftAb: 'läuft bald ab', abgelaufen: 'abgelaufen', zurueckgegeben: 'zurückgegeben' } as const;

export function RechnungsEinstellungen({ lv, schreibrecht, mutate, meldung }: Props) {
  const a = lv.abrechnung ?? leereAbrechnung();
  const ro = !schreibrecht;
  const aendern = (fn: (x: AbrechnungDaten) => void) => mutate((d) => { d.abrechnung ??= leereAbrechnung(); fn(d.abrechnung); });
  const ang = a.rechnungsangaben ?? {};
  const angSetzen = (feld: keyof Rechnungsangaben, wert: string) => aendern((x) => {
    const r = (x.rechnungsangaben ??= {});
    const v = wert.trim();
    if (feld === 'zahlungszielTage' || feld === 'skontoTage') r[feld] = v ? Number(v) : undefined;
    else if (feld === 'skontoProzent') r[feld] = zahl(v);
    else r[feld] = v || undefined;
  });
  const pg: Preisgleitung = a.preisgleitung ?? { aktiv: false, indizes: [], schwelleProzent: '2' };
  const pgAendern = (fn: (p: Preisgleitung) => void) => aendern((x) => { x.preisgleitung ??= { aktiv: false, indizes: [], schwelleProzent: '2' }; fn(x.preisgleitung); });
  const [werteFuer, setWerteFuer] = useState<string | null>(null);
  const [werteText, setWerteText] = useState('');
  const monate = [...new Set(pg.indizes.flatMap((i) => Object.keys(i.werte)))].sort();

  const feld = (titel: string, k: keyof Rechnungsangaben, props: Record<string, unknown> = {}) => (
    <label>{titel}<input disabled={ro} defaultValue={k === 'skontoProzent' ? komma(ang[k] as string | undefined) : (ang[k] as string | number | undefined) ?? ''} onBlur={(e) => angSetzen(k, e.target.value)} {...props} /></label>
  );

  return (
    <div className="rechnungs-einstellungen">
      <section>
        <h3>Rechnungsangaben</h3>
        <p className="muted small">Für Rechnungsdeckblatt und E-Rechnung (ebInterface). Auftraggeber und Auftragnehmer kommen aus den Projektdaten.</p>
        <div className="formular-raster">
          {feld('UID Auftragnehmer', 'uidAuftragnehmer', { placeholder: 'ATU…' })}
          {feld('UID Auftraggeber', 'uidAuftraggeber', { placeholder: 'ATU…' })}
          {feld('Auftragsreferenz / Bestellnummer', 'auftragsreferenz')}
          <label>Auftragsdatum<input type="date" disabled={ro} value={ang.auftragsdatum ?? ''} onChange={(e) => angSetzen('auftragsdatum', e.target.value)} /></label>
          {feld('IBAN', 'iban')}
          {feld('BIC', 'bic')}
          {feld('Kontoinhaber', 'kontoinhaber')}
          {feld('Bank', 'bank')}
          {feld('Zahlungsziel (Tage)', 'zahlungszielTage', { type: 'number', min: 0 })}
          {feld('Skonto %', 'skontoProzent')}
          {feld('Skontofrist (Tage)', 'skontoTage', { type: 'number', min: 0 })}
        </div>
      </section>

      <section>
        <h3>Aufschläge und Nachlässe</h3>
        <p className="muted small">
          Zusätzlich zum Gesamtnachlass, wahlweise nur für bestimmte Leistungsgruppen. Mehrgrenze: über Auftragssumme + x % wird nicht mehr
          auf- bzw. abgeschlagen. Mindergrenze: unterschreitet die Schlussrechnung die Auftragssumme des Bereichs um mehr als x %, entfällt er.
        </p>
        <table className="grid">
          <thead><tr><th>Bezeichnung</th><th>Art</th><th className="num">%</th><th>Leistungsgruppen</th><th className="num">Mehrgrenze %</th><th className="num">Mindergrenze %</th><th /></tr></thead>
          <tbody>
            {(a.zuschlaege ?? []).map((z) => {
              const set = (fn: (t: typeof z) => void) => aendern((x) => { const t = x.zuschlaege?.find((y) => y.id === z.id); if (t) fn(t); });
              return (
                <tr key={z.id}>
                  <td><input className="breit" disabled={ro} defaultValue={z.bezeichnung} onBlur={(e) => set((t) => { t.bezeichnung = e.target.value; })} /></td>
                  <td><select disabled={ro} value={z.art} onChange={(e) => set((t) => { t.art = e.target.value as typeof z.art; })}><option value="nachlass">Nachlass</option><option value="aufschlag">Aufschlag</option></select></td>
                  <td className="num"><input className="num w6" disabled={ro} defaultValue={komma(z.prozent)} onBlur={(e) => set((t) => { t.prozent = zahl(e.target.value) ?? '0'; })} /></td>
                  <td><input disabled={ro} defaultValue={(z.lgs ?? []).join(', ')} placeholder="alle" title="Leistungsgruppen, z.B. 01, 03" onBlur={(e) => set((t) => { const l = e.target.value.split(/[,;\s]+/).filter(Boolean); t.lgs = l.length ? l : undefined; })} /></td>
                  <td className="num"><input className="num w6" disabled={ro} defaultValue={komma(z.grenzeMehrProzent)} placeholder="–" onBlur={(e) => set((t) => { t.grenzeMehrProzent = zahl(e.target.value); })} /></td>
                  <td className="num"><input className="num w6" disabled={ro} defaultValue={komma(z.grenzeMinderProzent)} placeholder="–" onBlur={(e) => set((t) => { t.grenzeMinderProzent = zahl(e.target.value); })} /></td>
                  <td>{!ro && <button className="btn tiny danger" onClick={() => aendern((x) => { x.zuschlaege = x.zuschlaege?.filter((y) => y.id !== z.id); })}>×</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!ro && <button className="btn small" onClick={() => aendern((x) => { (x.zuschlaege ??= []).push({ id: newId('zn'), bezeichnung: 'Nachlass', art: 'nachlass', prozent: '0' }); })}>+ Aufschlag/Nachlass</button>}
      </section>

      <section>
        <h3>Preisgleitung</h3>
        <label className="inline"><input type="checkbox" disabled={ro} checked={pg.aktiv} onChange={(e) => pgAendern((p) => { p.aktiv = e.target.checked; })} /> veränderliche Preise (Preisumrechnung nach Index)</label>
        {pg.aktiv && <>
          <p className="muted small">
            Je Rechnung wird der Leistungszuwachs (nach Nachlass) mit der Indexänderung zwischen Basismonat und Leistungsmonat umgerechnet.
            Der feste Anteil bleibt unverändert; liegt die Änderung nicht über dem Schwellenwert, entfällt die Umrechnung für die Periode.
            Leistungsmonat = „Leistung bis“ der Rechnung, sofern dort nichts anderes eingetragen ist.
          </p>
          {pg.perioden && <p className="small hinweis">Preisperioden sind bestimmt (Bearbeiten › Abrechnung › Preisperioden bestimmen). Umgerechnet wird nach Preisperioden und Indexgruppen, die Indexreihen unten gelten dann nicht.</p>}
          <div className="row center">
            <label className="inline">Basismonat<input type="month" disabled={ro} value={pg.basisMonat ?? ''} onChange={(e) => pgAendern((p) => { p.basisMonat = e.target.value || undefined; })} /></label>
            <label className="inline">Schwellenwert %<input className="num w4" disabled={ro} defaultValue={komma(pg.schwelleProzent)} onBlur={(e) => pgAendern((p) => { p.schwelleProzent = zahl(e.target.value); })} /></label>
            <label className="inline">Standard-Index
              <select disabled={ro} value={pg.standardIndex ?? ''} onChange={(e) => pgAendern((p) => { p.standardIndex = e.target.value || undefined; })}>
                <option value="">–</option>
                {pg.indizes.map((i) => <option key={i.id} value={i.id}>{i.bezeichnung}</option>)}
              </select>
            </label>
          </div>
          <table className="grid">
            <thead><tr><th>Indexreihe</th><th className="num">fester Anteil %</th><th>Werte</th><th /></tr></thead>
            <tbody>
              {pg.indizes.map((i) => (
                <tr key={i.id}>
                  <td><input className="breit" disabled={ro} defaultValue={i.bezeichnung} onBlur={(e) => pgAendern((p) => { const t = p.indizes.find((y) => y.id === i.id); if (t) t.bezeichnung = e.target.value; })} /></td>
                  <td className="num"><input className="num w6" disabled={ro} defaultValue={komma(i.festerAnteilProzent)} placeholder="0" onBlur={(e) => pgAendern((p) => { const t = p.indizes.find((y) => y.id === i.id); if (t) t.festerAnteilProzent = zahl(e.target.value); })} /></td>
                  <td className="small">{Object.keys(i.werte).length} Monate {!ro && <button className="btn tiny" onClick={() => { setWerteFuer(i.id); setWerteText(Object.entries(i.werte).sort().map(([m, w]) => `${m};${komma(w)}`).join('\n')); }}>Werte bearbeiten</button>}</td>
                  <td>{!ro && <button className="btn tiny danger" onClick={() => pgAendern((p) => { p.indizes = p.indizes.filter((y) => y.id !== i.id); })}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ro && <button className="btn small" onClick={() => pgAendern((p) => { const id = newId('ix'); p.indizes.push({ id, bezeichnung: 'Baukostenindex', werte: {} }); p.standardIndex ??= id; })}>+ Indexreihe</button>}
          {werteFuer && (
            <div className="werte-eingabe">
              <p className="small">Eine Zeile je Monat, z.B. <span className="mono">2026-01;118,3</span> oder <span className="mono">01.2026 118,3</span> (aus Excel einfügen geht auch).</p>
              <textarea rows={8} value={werteText} onChange={(e) => setWerteText(e.target.value)} />
              <div className="row">
                <button className="btn small primary" onClick={() => {
                  const w = indexwerteEinlesen(werteText);
                  pgAendern((p) => { const t = p.indizes.find((y) => y.id === werteFuer); if (t) t.werte = w; });
                  meldung(`${Object.keys(w).length} Indexwerte übernommen.`);
                  setWerteFuer(null);
                }}>Übernehmen</button>
                <button className="btn small" onClick={() => setWerteFuer(null)}>Abbrechen</button>
              </div>
            </div>
          )}
          {pg.indizes.length > 1 && (
            <table className="grid">
              <thead><tr><th>LG</th><th>Bezeichnung</th><th>Indexreihe</th></tr></thead>
              <tbody>
                {lv.leistungsgruppen.map((g) => (
                  <tr key={g.id}>
                    <td className="mono">{g.nr}</td><td>{g.ueberschrift}</td>
                    <td>
                      <select disabled={ro} value={pg.zuordnung?.[g.nr] ?? ''} onChange={(e) => pgAendern((p) => { p.zuordnung ??= {}; if (e.target.value) p.zuordnung[g.nr] = e.target.value; else delete p.zuordnung[g.nr]; })}>
                        <option value="">Standard</option>
                        {pg.indizes.map((i) => <option key={i.id} value={i.id}>{i.bezeichnung}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {monate.length > 0 && <p className="muted small">Indexwerte vorhanden von {monate[0]} bis {monate.at(-1)}.</p>}
        </>}
      </section>

      <section>
        <h3>Haftbriefe (Bankgarantien)</h3>
        <p className="muted small">Ein Haftbrief kann in der Rechnung als Ablöse des Rücklasses gewählt werden. Haftbriefe, die in 30 Tagen ablaufen, werden hervorgehoben.</p>
        <table className="grid">
          <thead><tr><th>Art</th><th>Bank</th><th>Nummer</th><th className="num">Betrag</th><th>ausgestellt</th><th>gültig bis</th><th>zurückgegeben</th><th>Status</th><th /></tr></thead>
          <tbody>
            {(a.haftbriefe ?? []).map((h) => {
              const set = (fn: (t: typeof h) => void) => aendern((x) => { const t = x.haftbriefe?.find((y) => y.id === h.id); if (t) fn(t); });
              const st = haftbriefStatus(h);
              return (
                <tr key={h.id} className={st.status === 'laeuftAb' || st.status === 'abgelaufen' ? 'warnung' : ''}>
                  <td><select disabled={ro} value={h.art} onChange={(e) => set((t) => { t.art = e.target.value as HaftbriefArt; })}>{Object.entries(HAFTBRIEF_ARTEN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td>
                  <td><input disabled={ro} defaultValue={h.bank} onBlur={(e) => set((t) => { t.bank = e.target.value; })} /></td>
                  <td><input className="w8" disabled={ro} defaultValue={h.nummer ?? ''} onBlur={(e) => set((t) => { t.nummer = e.target.value || undefined; })} /></td>
                  <td className="num"><input className="num w8" disabled={ro} defaultValue={komma(h.betrag)} onBlur={(e) => set((t) => { t.betrag = zahl(e.target.value) ?? '0'; })} /></td>
                  <td><input type="date" disabled={ro} value={h.ausgestellt ?? ''} onChange={(e) => set((t) => { t.ausgestellt = e.target.value || undefined; })} /></td>
                  <td><input type="date" disabled={ro} value={h.gueltigBis ?? ''} onChange={(e) => set((t) => { t.gueltigBis = e.target.value || undefined; })} /></td>
                  <td><input type="date" disabled={ro} value={h.zurueckgegeben ?? ''} onChange={(e) => set((t) => { t.zurueckgegeben = e.target.value || undefined; })} /></td>
                  <td className="small">{STATUS_TEXT[st.status]}{st.tage !== undefined && st.status !== 'zurueckgegeben' ? ` (${st.tage} Tage)` : ''}</td>
                  <td>{!ro && <button className="btn tiny danger" onClick={() => aendern((x) => { x.haftbriefe = x.haftbriefe?.filter((y) => y.id !== h.id); })}>×</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!ro && <button className="btn small" onClick={() => aendern((x) => { (x.haftbriefe ??= []).push({ id: newId('hb'), art: 'haftruecklass', bank: '', betrag: '0', ausgestellt: new Date().toISOString().slice(0, 10) }); })}>+ Haftbrief</button>}
        {(a.haftbriefe ?? []).length > 0 && <p className="small">Summe offener Haftbriefe: {formatDecimal(String((a.haftbriefe ?? []).filter((h) => !h.zurueckgegeben).reduce((s, h) => s + Number(h.betrag), 0).toFixed(2)), 2)} €</p>}
      </section>
    </div>
  );
}
