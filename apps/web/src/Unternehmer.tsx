import { useEffect, useMemo, useState } from 'react';
import { versionsParameter } from './a2063Ausgabe';
import {
  allePositionen, ANGEBOTS_STATUS, controllingAuswerten, formatDecimal, KOSTEN_ARTEN, neueBuchung, normalizeDecimal, NU_STATUS, nuAnfrageAnlegen,
  nuPreisspiegel, nuPreiseAusLv, nuPreiseUebernehmen, positionsSchluessel, stundenvorgabe, stundenvorgabeBlaetter, deckungsbeitraege, leistungsbewertung, newId, zusammenstellung,
  type Angebotsdaten, type AngebotsStatus, type Controlling, type IstBuchung, type Leistungsbewertungsdaten, type KostenArt, type Leistungsverzeichnis, type Lieferant, type NuAnfrage, type NuAnfrageStatus,
} from '@ausschreibung/core';
import { api, stammdaten } from './api';
import { Stundenkontrolle } from './Stundenkontrolle';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

export type UnternehmerTeil = 'angebot' | 'nu' | 'stunden' | 'controlling' | 'bas';
type Teil = UnternehmerTeil;
const TEILE: Record<Teil, string> = { angebot: 'Angebot', nu: 'Nachunternehmer', stunden: 'Stundenvorgabe', controlling: 'Soll-Ist', bas: 'Stundenkontrolle (BAS)' };
const dez = (v: string | undefined, d = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, d));
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const heute = () => new Date().toISOString().slice(0, 10);

/** Unternehmerseite eines LV: Angebotsdaten, Nachunternehmer-Anfragen, Stundenvorgabe, Soll-Ist-Vergleich */
export function Unternehmer({ teil: teilAussen, onTeil, ...p }: Props & { teil?: Teil; onTeil?: (t: Teil) => void }) {
  const [teilInnen, setTeilInnen] = useState<Teil>('angebot');
  const teil = teilAussen ?? teilInnen;
  const setTeil = (t: Teil) => { setTeilInnen(t); onTeil?.(t); };
  return (
    <main className="pad unternehmer">
      <nav className="projekt-tabs">
        {(Object.keys(TEILE) as Teil[]).map((t) => <button key={t} className={teil === t ? 'active' : ''} onClick={() => setTeil(t)}>{TEILE[t]}</button>)}
      </nav>
      {teil === 'angebot' && <Angebot {...p} />}
      {teil === 'nu' && <Nachunternehmer {...p} />}
      {teil === 'stunden' && <Stunden {...p} />}
      {teil === 'controlling' && <SollIst {...p} />}
      {teil === 'bas' && <Stundenkontrolle {...p} />}
    </main>
  );
}

function Angebot({ lv, schreibrecht, mutate }: Props) {
  const a = lv.angebot;
  const summe = useMemo(() => zusammenstellung(lv).gesamtpreisNetto, [lv]);
  const ro = !schreibrecht;
  const setz = (fn: (x: Angebotsdaten) => void) => mutate((d) => { d.angebot ??= { status: 'in-bearbeitung' }; fn(d.angebot); });
  const feld = (k: 'nr' | 'auftraggeber' | 'bearbeiter' | 'rang' | 'anmerkung', titel: string, cls = '') => (
    <label className="inline">{titel}<input key={`${k}${a?.[k] ?? ''}`} className={cls} disabled={ro} defaultValue={a?.[k] ?? ''} onBlur={(e) => { const v = e.target.value.trim() || undefined; if (v !== a?.[k]) setz((x) => { x[k] = v; }); }} /></label>
  );
  if (!a) {
    return (
      <section>
        <p className="muted">Dieses LV steht noch nicht im Angebotsbuch. Das Angebotsbuch führt alle Angebote mit Status, Abgabetermin, Summe und Ergebnis (Rang, Abstand zum Bestbieter).</p>
        {schreibrecht && <button className="btn primary" onClick={() => setz(() => undefined)}>Ins Angebotsbuch aufnehmen</button>}
      </section>
    );
  }
  return (
    <section>
      <div className="row center wrap">
        {feld('nr', 'Angebots-Nr.', 'w8')}
        <label className="inline">Status<select disabled={ro} value={a.status} onChange={(e) => setz((x) => { x.status = e.target.value as AngebotsStatus; })}>{Object.entries(ANGEBOTS_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {feld('auftraggeber', 'Auftraggeber', 'w16')}
        {feld('bearbeiter', 'Bearbeiter')}
      </div>
      <div className="row center wrap">
        <label className="inline">Abgabe<input type="date" disabled={ro} value={a.abgabeAm ?? ''} onChange={(e) => setz((x) => { x.abgabeAm = e.target.value || undefined; })} /></label>
        <label className="inline">Bindefrist<input type="date" disabled={ro} value={a.bindefrist ?? ''} onChange={(e) => setz((x) => { x.bindefrist = e.target.value || undefined; })} /></label>
        <label className="inline" title="Leer = aktuelle Angebotssumme des LV">Summe netto<input key={`s${a.summe ?? ''}`} className="num w8" disabled={ro} placeholder={dez(summe)} defaultValue={dez(a.summe)} onBlur={(e) => { const v = zahl(e.target.value); if (v !== a.summe) setz((x) => { x.summe = v; }); }} /></label>
        {schreibrecht && <button className="btn small" title="Aktuelle Angebotssumme als abgegebene Summe festhalten" onClick={() => setz((x) => { x.summe = summe; })}>Summe festhalten</button>}
      </div>
      <div className="row center wrap">
        <label className="inline">Bestbieter netto<input key={`b${a.bestbieterSumme ?? ''}`} className="num w8" disabled={ro} defaultValue={dez(a.bestbieterSumme)} onBlur={(e) => { const v = zahl(e.target.value); if (v !== a.bestbieterSumme) setz((x) => { x.bestbieterSumme = v; }); }} /></label>
        {feld('rang', 'Rang', 'w4')}
        {feld('anmerkung', 'Anmerkung', 'w24')}
      </div>
      {schreibrecht && <button className="btn small danger" onClick={() => { if (confirm('Eintrag aus dem Angebotsbuch entfernen?')) mutate((d) => { delete d.angebot; }); }}>Aus dem Angebotsbuch entfernen</button>}
    </section>
  );
}

function Nachunternehmer({ lv, schreibrecht, mutate, meldung }: Props) {
  const ro = !schreibrecht;
  const spiegel = useMemo(() => nuPreisspiegel(lv), [lv]);
  const anfragen = lv.nuAnfragen ?? [];
  const [lieferanten, setLieferanten] = useState<Lieferant[]>([]);
  const [firma, setFirma] = useState('');
  const [umfang, setUmfang] = useState('');
  const [zuschlag, setZuschlag] = useState('');
  useEffect(() => { stammdaten.liste('lieferant').then((l) => setLieferanten(l.filter((x) => x.art !== 'lieferant' && !x.gesperrt))).catch(() => setLieferanten([])); }, []);
  const ids = useMemo(() => new Map([...allePositionen(lv)].map((k) => [positionsSchluessel(k.nr, k.pos.mfv), k.pos.id])), [lv]);
  const praefixe = umfang.replace(/\./g, '').split(/[,;\s]+/).filter(Boolean);
  const umfangKeys = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined && (!praefixe.length || praefixe.some((p) => positionsSchluessel(k.nr, k.pos.mfv).startsWith(p)))).map((k) => positionsSchluessel(k.nr, k.pos.mfv));
  const aAendern = (id: string, fn: (a: NuAnfrage) => void) => mutate((d) => { const a = d.nuAnfragen?.find((x) => x.id === id); if (a) fn(a); });
  const anlegen = () => {
    const name = firma.trim();
    if (!name || !umfangKeys.length) return;
    const lf = lieferanten.find((l) => l.name === name);
    mutate((d) => { nuAnfrageAnlegen(d, { firma: name, lieferantId: lf?.id, positionen: umfangKeys }); });
    setFirma('');
  };
  const einlesen = async (a: NuAnfrage, datei: File | undefined) => {
    if (!datei) return;
    try {
      const r = await fetch(`/api/werkzeuge/lesen?dateiname=${encodeURIComponent(datei.name)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: datei });
      const j = await r.json();
      if (!r.ok) throw new Error(j.fehler ?? `Fehler ${r.status}`);
      let e = { uebernommen: 0, fehlend: [] as string[] };
      mutate((d) => { const t = d.nuAnfragen?.find((x) => x.id === a.id); if (t) e = nuPreiseAusLv(t, j.lv); });
      meldung(`${a.firma}: ${e.uebernommen} Preise übernommen${e.fehlend.length ? `, ${e.fehlend.length} fehlen` : ''}.`, !!e.fehlend.length);
    } catch (err) { meldung((err as Error).message, true); }
  };
  const uebernehmen = (a: NuAnfrage) => {
    let n = 0;
    mutate((d) => { n = nuPreiseUebernehmen(d, a.id, { zuschlagProzent: zahl(zuschlag) }).positionen; });
    meldung(`${n} Positionen als Fremdleistung „NU ${a.firma}“ in die Kalkulation übernommen.`);
  };
  const teilLvUrl = (a: NuAnfrage) => api.exportUrl(lv.id, 'teil-onlv', `?${versionsParameter()}&pos=${a.positionen.map((k) => ids.get(k)).filter(Boolean).join(',')}`);

  return (
    <>
      <section>
        <h3>Anfragen</h3>
        {!anfragen.length && <p className="muted">Noch keine Anfragen. Legen Sie je Nachunternehmer eine Anfrage mit dem Leistungsumfang an, senden Sie das Teil-LV und lesen Sie das ausgepreiste LV wieder ein.</p>}
        {anfragen.length > 0 && (
          <table className="grid">
            <thead><tr><th>Firma</th><th>Status</th><th>Angefragt</th><th>Frist</th><th className="num">Pos.</th><th className="num">Nachlass %</th><th className="num">Summe</th><th className="num">Rang</th><th /></tr></thead>
            <tbody>
              {anfragen.map((a) => {
                const k = spiegel.anfragen.find((x) => x.id === a.id);
                return (
                  <tr key={a.id}>
                    <td>{a.firma}</td>
                    <td><select disabled={ro} value={a.status} onChange={(e) => aAendern(a.id, (t) => { t.status = e.target.value as NuAnfrageStatus; })}>{Object.entries(NU_STATUS).map(([s, v]) => <option key={s} value={s}>{v}</option>)}</select></td>
                    <td><input type="date" disabled={ro} value={a.angefragtAm ?? ''} onChange={(e) => aAendern(a.id, (t) => { t.angefragtAm = e.target.value || undefined; })} /></td>
                    <td><input type="date" disabled={ro} value={a.frist ?? ''} onChange={(e) => aAendern(a.id, (t) => { t.frist = e.target.value || undefined; })} /></td>
                    <td className="num">{a.positionen.length}</td>
                    <td><input key={`${a.id}n${a.nachlassProzent ?? ''}`} className="num w4" disabled={ro} defaultValue={dez(a.nachlassProzent)} onBlur={(e) => { const v = zahl(e.target.value); if (v !== a.nachlassProzent) aAendern(a.id, (t) => { t.nachlassProzent = v; }); }} /></td>
                    <td className="num">{dez(k?.summe)}{k && k.fehlend > 0 && <span className="muted small"> ({k.fehlend} fehlen)</span>}</td>
                    <td className="num">{k?.rang ?? ''}</td>
                    <td className="aktionen">
                      <a className="btn small" href={teilLvUrl(a)} title="Teil-LV dieser Anfrage zum Auspreisen (ONLV, gespeicherter Stand)">Teil-LV</a>
                      {!ro && <label className="btn small" title="Ausgepreistes LV des Nachunternehmers einlesen (ONLV, GAEB, Excel)">Angebot einlesen<input type="file" hidden accept=".onlv,.xml,.x84,.d84,.p84,.xlsx,.csv" onChange={(e) => { void einlesen(a, e.target.files?.[0]); e.target.value = ''; }} /></label>}
                      {!ro && <button className="btn small" disabled={!Object.keys(a.preise).length} onClick={() => uebernehmen(a)} title="Preise als Fremdleistung in die Kalkulation übernehmen">→ Kalkulation</button>}
                      {!ro && <button className="btn small danger" onClick={() => { if (confirm(`Anfrage an ${a.firma} löschen?`)) mutate((d) => { d.nuAnfragen = d.nuAnfragen!.filter((x) => x.id !== a.id); }); }}>×</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        {!ro && (
          <div className="row center wrap">
            <label className="inline">Firma<input list="nu-firmen" value={firma} onChange={(e) => setFirma(e.target.value)} placeholder="Name oder aus Stammdaten" /></label>
            <datalist id="nu-firmen">{lieferanten.map((l) => <option key={l.id} value={l.name}>{l.gewerke?.join(', ')}</option>)}</datalist>
            <label className="inline" title="Positionsnummern oder deren Anfang, z.B. „02 03“ für LG 02 und 03; leer = ganzes LV">Umfang<input className="w16" value={umfang} onChange={(e) => setUmfang(e.target.value)} placeholder="z.B. 02 0321" /></label>
            <span className="muted small">{umfangKeys.length} Positionen</span>
            <button className="btn small" disabled={!firma.trim() || !umfangKeys.length} onClick={anlegen}>+ Anfrage</button>
            <span className="spacer" />
            <label className="inline" title="Zuschlag auf die NU-Preise bei der Übernahme in die Kalkulation (leer = Gesamtzuschlag Sonstiges)">NU-Zuschlag %<input className="w4" value={zuschlag} onChange={(e) => setZuschlag(e.target.value)} /></label>
          </div>
        )}
      </section>
      {spiegel.zeilen.length > 0 && (
        <section>
          <div className="row center"><h3>Preisspiegel</h3><span className="spacer" /><a className="btn small" href={api.exportUrl(lv.id, 'nu-preisspiegel-xlsx')}>Excel</a></div>
          <div className="table-wrap">
            <table className="grid">
              <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">Menge</th><th className="num">EP eigen</th>{anfragen.map((a) => <th key={a.id} className="num">{a.firma}</th>)}</tr></thead>
              <tbody>
                {spiegel.zeilen.map((z) => (
                  <tr key={z.key}>
                    <td>{z.key}</td><td>{z.stichwort}</td><td>{z.einheit}</td><td className="num">{dez(z.menge, 3)}</td><td className="num">{dez(z.eigen)}</td>
                    {anfragen.map((a) => (
                      <td key={a.id} className={`num${z.bester === a.id ? ' bester' : ''}`}>
                        {a.positionen.includes(z.key) ? (
                          ro ? dez(a.preise[z.key]) : <input key={`${a.id}${z.key}${a.preise[z.key] ?? ''}`} className="num w8" defaultValue={dez(a.preise[z.key])} onBlur={(e) => { const v = zahl(e.target.value); if (v !== a.preise[z.key]) aAendern(a.id, (t) => { if (v === undefined) delete t.preise[z.key]; else t.preise[z.key] = v; if (v && (t.status === 'angefragt' || t.status === 'vorbereitet')) t.status = 'erhalten'; }); }} />
                        ) : <span className="muted">–</span>}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="summe"><td colSpan={5}>Summe (Menge × EP nach Nachlass)</td>{spiegel.anfragen.map((k) => <td key={k.id} className="num">{dez(k.summe)}</td>)}</tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">Grün = günstigster Preis der Position (nach Nachlass). Der Rang gilt für vollständig ausgepreiste Anfragen.</p>
        </section>
      )}
    </>
  );
}

function Stunden({ lv }: Props) {
  const [basis, setBasis] = useState<'lv' | 'leistung'>('lv');
  const [spt, setSpt] = useState('8');
  const sv = useMemo(() => stundenvorgabe(lv, { basis, stundenProTag: zahl(spt) ?? '8' }), [lv, basis, spt]);
  const vb = useMemo(() => stundenvorgabeBlaetter(lv), [lv]);
  return (
    <section>
      <div className="row center wrap">
        <label className="inline">Mengen<select value={basis} onChange={(e) => setBasis(e.target.value as 'lv' | 'leistung')}><option value="lv">LV-Mengen</option><option value="leistung">Leistungsstand (letzte Rechnung bzw. Soll-Ist)</option></select></label>
        <label className="inline">Stunden je Tag<input className="w4" value={spt} onChange={(e) => setSpt(e.target.value)} /></label>
        <span className="spacer" />
        <a className="btn small" href={api.exportUrl(lv.id, 'vorgabe-lv-pdf', basis === 'leistung' ? '?basis=leistung' : '')} target="_blank" rel="noreferrer" title="LV ohne Preise mit Aufwandswerten und Vorgabestunden als Arbeitsunterlage für die Baustelle">Vorgabe-LV (PDF)</a>
        <a className="btn small" href={api.exportUrl(lv.id, 'stundenvorgabe-xlsx', basis === 'leistung' ? '?basis=leistung' : '')}>Excel</a>
      </div>
      {!sv.zeilen.length ? <p className="muted">Keine Positionen mit Aufwandswert. Die Aufwandswerte (Std/EH) tragen Sie in der Kalkulation ein.</p> : (
        <>
          <div className="kennzahlen">
            <div><span className="muted small">Vorgabestunden</span><strong>{dez(sv.stunden)} h</strong></div>
            <div><span className="muted small">Partie</span><strong>{dez(sv.partie)} AK</strong></div>
            {sv.arbeitstage && <div><span className="muted small">Arbeitstage</span><strong>{dez(sv.arbeitstage)}</strong></div>}
          </div>
          <table className="grid">
            <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">Menge</th><th className="num">Std/EH</th><th className="num">Stunden</th></tr></thead>
            <tbody>
              {sv.jeLg.flatMap((g) => [
                ...sv.zeilen.filter((z) => z.lg === g.lg).map((z) => <tr key={z.key}><td>{z.key}</td><td>{z.stichwort}</td><td>{z.einheit}</td><td className="num">{dez(z.menge, 3)}</td><td className="num">{dez(z.aufwandswert, 4)}</td><td className="num">{dez(z.stunden)}</td></tr>),
                <tr key={`s${g.lg}`} className="summe"><td colSpan={5}>LG {g.lg} {g.titel ?? ''}</td><td className="num">{dez(g.stunden)}</td></tr>,
              ])}
            </tbody>
          </table>
        </>
      )}
      {vb.blaetter.length > 0 && (
        <>
          <div className="row center">
            <h3>Nach Aufmaßblättern</h3>
            <span className="spacer" />
            <a className="btn small" href={api.exportUrl(lv.id, 'vorgabescheine-pdf')} target="_blank" rel="noreferrer">Vorgabescheine (PDF)</a>
          </div>
          <table className="grid vorgabe-blaetter">
            <thead><tr><th>Blatt</th><th>Bezeichnung / Bauteil</th><th className="num">Positionen</th><th>ohne Aufwandswert</th><th className="num">Vorgabestunden</th></tr></thead>
            <tbody>
              {vb.blaetter.map((b) => (
                <tr key={b.blattId}><td>{b.nr}</td><td>{[b.bezeichnung, b.bauteil].filter(Boolean).join(' · ')}</td><td className="num">{b.zeilen.length}</td><td className="muted small">{b.ohneAufwandswert.join(', ')}</td><td className="num">{dez(b.stunden)}</td></tr>
              ))}
              <tr className="summe"><td colSpan={4}>Summe aller Blätter</td><td className="num">{dez(vb.stunden)}</td></tr>
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function SollIst({ lv, schreibrecht, mutate }: Props) {
  const ro = !schreibrecht;
  const c = useMemo(() => controllingAuswerten(lv), [lv]);
  const buchungen = lv.controlling?.buchungen ?? [];
  const arten = Object.keys(KOSTEN_ARTEN) as KostenArt[];
  const cAendern = (fn: (x: Controlling) => void) => mutate((d) => { d.controlling ??= { buchungen: [] }; fn(d.controlling); });
  const bAendern = (id: string, fn: (b: IstBuchung) => void) => cAendern((x) => { const b = x.buchungen.find((y) => y.id === id); if (b) fn(b); });
  const hatRechnung = !!lv.abrechnung?.rechnungen.length;
  return (
    <>
      <section>
        <div className="row center wrap">
          <h3>Soll-Ist-Vergleich</h3>
          <label className="inline">Stichtag<input type="date" disabled={ro} value={lv.controlling?.stichtag ?? ''} onChange={(e) => cAendern((x) => { x.stichtag = e.target.value || undefined; })} /></label>
          <span className="spacer" />
          <a className="btn small" href={api.exportUrl(lv.id, 'controlling-xlsx')}>Excel</a>
        </div>
        <p className="muted small">Leistung = Leistungsstand je Position (unten; sonst Menge der letzten Rechnung) × EP. Soll = Kosten der Kalkulation ohne Zuschläge × Leistungsmenge. {c.ohneKalkulation > 0 && `${c.ohneKalkulation} Positionen mit Leistung haben keine Kalkulation.`}</p>
        <div className="table-wrap">
          <table className="grid controlling">
            <thead>
              <tr><th rowSpan={2}>LG</th><th rowSpan={2}>Bezeichnung</th><th rowSpan={2} className="num">Leistung</th><th colSpan={2} className="mitte">Stunden</th>{arten.map((a) => <th key={a} colSpan={2} className="mitte">{KOSTEN_ARTEN[a]}</th>)}<th colSpan={2} className="mitte">Kosten</th><th rowSpan={2} className="num">Abweichung</th><th rowSpan={2} className="num">Ergebnis</th><th colSpan={3} className="mitte" title="Restaufwand = Soll-Kosten der noch offenen Menge (LV-Menge − Leistung)">Prognose</th></tr>
              <tr><th className="num">Soll</th><th className="num">Ist</th>{arten.flatMap((a) => [<th key={`${a}s`} className="num">Soll</th>, <th key={`${a}i`} className="num">Ist</th>])}<th className="num">Soll</th><th className="num">Ist</th><th className="num">Restaufwand</th><th className="num">Endkosten</th><th className="num">Ergebnis</th></tr>
            </thead>
            <tbody>
              {[...c.zeilen, c.summe].map((z, i) => (
                <tr key={`${z.lg}${i}`} className={i === c.zeilen.length ? 'summe' : ''}>
                  <td>{z.lg}</td><td>{z.titel}</td><td className="num">{dez(z.leistung)}</td><td className="num">{dez(z.sollStunden)}</td><td className="num">{dez(z.istStunden)}</td>
                  {arten.flatMap((a) => [<td key={`${a}s`} className="num">{dez(z.soll[a])}</td>, <td key={`${a}i`} className="num">{dez(z.ist[a])}</td>])}
                  <td className="num">{dez(z.soll.gesamt)}</td><td className="num">{dez(z.ist.gesamt)}</td>
                  <td className={`num${z.abweichung.startsWith('-') ? ' gut' : z.abweichung !== '0.00' ? ' schlecht' : ''}`}>{dez(z.abweichung)}</td>
                  <td className={`num${z.ergebnis.startsWith('-') ? ' schlecht' : ''}`}>{dez(z.ergebnis)}</td>
                  <td className="num">{dez(z.restaufwand)}</td><td className="num">{dez(z.prognoseKosten)}</td>
                  <td className={`num${z.prognoseErgebnis.startsWith('-') ? ' schlecht' : ''}`}>{dez(z.prognoseErgebnis)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <Leistungsstand lv={lv} ro={ro} cAendern={cAendern} hatRechnung={hatRechnung} />
      <section>
        <div className="row center"><h3>Ist-Kosten</h3><span className="spacer" />{!ro && <button className="btn small" onClick={() => cAendern((x) => { x.buchungen.push(neueBuchung({ datum: heute(), lg: lv.leistungsgruppen[0]?.nr })); })}>+ Buchung</button>}</div>
        {!buchungen.length && <p className="muted">Noch keine Ist-Kosten. Erfassen Sie Lohnstunden, Material-, Geräte- und Nachunternehmerrechnungen je Leistungsgruppe.</p>}
        {buchungen.length > 0 && (
          <table className="grid">
            <thead><tr><th>Datum</th><th>Art</th><th>LG</th><th className="num">Betrag €</th><th className="num">Stunden</th><th>Text</th><th>Beleg</th><th /></tr></thead>
            <tbody>
              {buchungen.map((b) => (
                <tr key={b.id}>
                  <td><input type="date" disabled={ro} value={b.datum ?? ''} onChange={(e) => bAendern(b.id, (t) => { t.datum = e.target.value || undefined; })} /></td>
                  <td><select disabled={ro} value={b.art} onChange={(e) => bAendern(b.id, (t) => { t.art = e.target.value as KostenArt; })}>{arten.map((a) => <option key={a} value={a}>{KOSTEN_ARTEN[a]}</option>)}</select></td>
                  <td><select disabled={ro} value={b.lg ?? ''} onChange={(e) => bAendern(b.id, (t) => { t.lg = e.target.value || undefined; })}><option value="">–</option>{lv.leistungsgruppen.map((g) => <option key={g.id} value={g.nr}>{g.nr} {g.ueberschrift ?? ''}</option>)}</select></td>
                  <td><input key={`${b.id}b${b.betrag}`} className="num w8" disabled={ro} defaultValue={dez(b.betrag)} onBlur={(e) => { const v = zahl(e.target.value) ?? '0'; if (v !== b.betrag) bAendern(b.id, (t) => { t.betrag = v; }); }} /></td>
                  <td><input key={`${b.id}h${b.stunden ?? ''}`} className="num w4" disabled={ro || b.art !== 'lohn'} defaultValue={dez(b.stunden)} onBlur={(e) => { const v = zahl(e.target.value); if (v !== b.stunden) bAendern(b.id, (t) => { t.stunden = v; }); }} /></td>
                  <td><input key={`${b.id}t${b.text ?? ''}`} className="w16" disabled={ro} defaultValue={b.text ?? ''} onBlur={(e) => { const v = e.target.value.trim() || undefined; if (v !== b.text) bAendern(b.id, (t) => { t.text = v; }); }} /></td>
                  <td><input key={`${b.id}r${b.beleg ?? ''}`} className="w8" disabled={ro} defaultValue={b.beleg ?? ''} onBlur={(e) => { const v = e.target.value.trim() || undefined; if (v !== b.beleg) bAendern(b.id, (t) => { t.beleg = v; }); }} /></td>
                  <td>{!ro && <button className="btn small danger" onClick={() => cAendern((x) => { x.buchungen = x.buchungen.filter((y) => y.id !== b.id); })}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <Leistungsbewertung lv={lv} ro={ro} cAendern={cAendern} />
      <Deckungsbeitraege lv={lv} />
    </>
  );
}

/** Deckungsbeitragsliste mit Umlageverfolgung und Rückstellungsbetrag */
function Deckungsbeitraege({ lv }: { lv: Leistungsverzeichnis }) {
  const d = useMemo(() => deckungsbeitraege(lv), [lv]);
  const [nurUmlage, setNurUmlage] = useState(false);
  if (!d.zeilen.length) return null;
  const zeilen = nurUmlage ? d.zeilen.filter((z) => Number(z.umlage) !== 0) : d.zeilen;
  const hatUmlagen = d.zeilen.some((z) => Number(z.umlage) !== 0);
  return (
    <section>
      <div className="row center wrap">
        <h3>Deckungsbeiträge und Umlageverfolgung</h3>
        {hatUmlagen && <label className="inline"><input type="checkbox" checked={nurUmlage} onChange={(e) => setNurUmlage(e.target.checked)} /> nur Positionen mit Umlage</label>}
        <span className="spacer" />
        <a className="btn small" href={api.exportUrl(lv.id, 'deckungsbeitrag-xlsx')}>Excel</a>
      </div>
      <div className="kennzahlen">
        <div><span className="muted small">Deckungsbeitrag Auftrag</span><strong>{dez(d.db)} €</strong>{d.dbProzent && <span className="small">{dez(d.dbProzent)} % vom Auftrag</span>}</div>
        <div><span className="muted small">Leistung zum Stichtag</span><strong>{dez(d.leistung)} €</strong></div>
        {hatUmlagen && <div title="Umlage je Einheit × Leistungsmenge: so viel Erlös ist durch die Umlagen vorgezogen (+) bzw. zurückgehalten (−)"><span className="muted small">Rückstellungsbetrag</span><strong>{dez(d.rueckstellung)} €</strong></div>}
        {hatUmlagen && <div><span className="muted small">bereinigte Leistung</span><strong>{dez(d.leistungBereinigt)} €</strong></div>}
      </div>
      <table className="grid deckungsbeitraege">
        <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">Menge</th><th className="num">Leistung</th><th className="num">EP</th><th className="num">Einzelkosten</th><th className="num">DB je EH</th><th className="num">DB %</th><th className="num">DB Auftrag</th>{hatUmlagen && <><th className="num">Umlage je EH</th><th className="num">Umlage × Leistung</th></>}</tr></thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.key} className={Number(z.db) < 0 ? 'negativ' : ''}>
              <td>{z.key}</td><td>{z.stichwort}</td><td>{z.einheit}</td><td className="num">{dez(z.menge, 3)}</td><td className="num">{dez(z.leistung, 3)}</td>
              <td className="num">{dez(z.ep)}</td><td className="num">{dez(z.kosten)}</td><td className="num">{dez(z.db)}</td><td className="num">{z.dbProzent ? dez(z.dbProzent) : ''}</td><td className="num">{dez(z.dbAuftrag)}</td>
              {hatUmlagen && <><td className="num">{Number(z.umlage) ? dez(z.umlage) : ''}</td><td className="num">{Number(z.umlageLeistung) ? dez(z.umlageLeistung) : ''}</td></>}
            </tr>
          ))}
          <tr className="summe"><td colSpan={5}>Summe</td><td className="num">{dez(d.auftrag)}</td><td className="num">{dez(d.kosten)}</td><td /><td className="num">{d.dbProzent ? dez(d.dbProzent) : ''}</td><td className="num">{dez(d.db)}</td>{hatUmlagen && <><td /><td className="num">{dez(d.rueckstellung)}</td></>}</tr>
        </tbody>
      </table>
    </section>
  );
}

/** Leistungsstand je Position (überschreibt die Menge der letzten Rechnung) */
function Leistungsstand({ lv, ro, cAendern, hatRechnung }: { lv: Leistungsverzeichnis; ro: boolean; cAendern: (fn: (x: Controlling) => void) => boolean; hatRechnung: boolean }) {
  const letzte = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => b.nr - a.nr)[0];
  const l = lv.controlling?.leistung ?? {};
  const zeilen = [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined);
  const erfasst = Object.keys(l).length;
  return (
    <details className="leistungsstand">
      <summary>Leistungsstand je Position{erfasst ? ` (${erfasst} erfasst)` : ''}{hatRechnung ? ' · leer = Menge der letzten Rechnung' : ''}</summary>
      <table className="grid">
        <thead><tr><th>Pos.-Nr.</th><th>Kurztext</th><th>EH</th><th className="num">LV-Menge</th><th className="num">Leistung</th></tr></thead>
        <tbody>
          {zeilen.map((k) => {
            const key = positionsSchluessel(k.nr, k.pos.mfv);
            const re = letzte?.mengen[key]?.geprueft ?? letzte?.mengen[key]?.eingereicht;
            return (
              <tr key={k.pos.id}>
                <td>{key}</td><td>{k.pos.stichwort ?? k.pos.stichwortKurz}</td><td>{k.pos.einheit}</td><td className="num">{dez(k.pos.menge, 3)}</td>
                <td><input key={`${key}${l[key] ?? ''}`} className="num w8" disabled={ro} placeholder={dez(re, 3)} defaultValue={dez(l[key], 3)} onBlur={(e) => { const v = zahl(e.target.value); if (v !== l[key]) cAendern((x) => { x.leistung ??= {}; if (v === undefined) delete x.leistung[key]; else x.leistung[key] = v; }); }} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </details>
  );
}

type BetragsListe = 'abgrenzung' | 'vorraete';

/** Leistungsbewertung zum Stichtag (Abgrenzung, Vorräte) und Auftragsentwicklung bis Bauende */
function Leistungsbewertung({ lv, ro, cAendern }: { lv: Leistungsverzeichnis; ro: boolean; cAendern: (fn: (x: Controlling) => void) => void }) {
  const r = useMemo(() => leistungsbewertung(lv), [lv]);
  const b = lv.controlling?.bewertung ?? {};
  const bAendern = (fn: (x: Leistungsbewertungsdaten) => void) => cAendern((c) => { c.bewertung ??= {}; fn(c.bewertung); });
  const liste = (feld: BetragsListe, titel: string, ph: string) => (
    <div>
      <strong className="small">{titel}</strong>
      <table className="grid kompakt">
        <tbody>
          {(b[feld] ?? []).map((x) => (
            <tr key={x.id}>
              <td><input key={`${x.id}t`} disabled={ro} defaultValue={x.text} placeholder={ph} aria-label={`${titel} Text`} onBlur={(e) => bAendern((d) => { const t = d[feld]?.find((y) => y.id === x.id); if (t) t.text = e.target.value.trim(); })} /></td>
              <td className="num"><input key={`${x.id}b${x.betrag}`} className="num w8" disabled={ro} defaultValue={x.betrag ? formatDecimal(x.betrag) : ''} aria-label={`${titel} Betrag`} onBlur={(e) => bAendern((d) => { const t = d[feld]?.find((y) => y.id === x.id); if (t) t.betrag = zahl(e.target.value) ?? '0'; })} /></td>
              <td>{!ro && <button className="btn tiny" onClick={() => bAendern((d) => { d[feld] = d[feld]?.filter((y) => y.id !== x.id); })}>×</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!ro && <button className="btn small" onClick={() => bAendern((d) => { (d[feld] ??= []).push({ id: newId('lb'), text: '', betrag: '0' }); })}>+ {feld === 'vorraete' ? 'Vorrat' : 'Abgrenzung'}</button>}
    </div>
  );
  return (
    <section>
      <h3>Leistungsbewertung{r.stichtag ? ` zum ${r.stichtag.split('-').reverse().join('.')}` : ''}</h3>
      <div className="kennzahlen">
        <div><span className="muted small">abgerechnete Leistung</span><strong>{dez(r.abgerechnet)} €</strong></div>
        <div><span className="muted small">Abgrenzung (Blätter + sonstige)</span><strong>{dez(fromSumme(r.abgrenzungBlaetter, r.abgrenzungSonstige))} €</strong></div>
        <div><span className="muted small">Vorräte</span><strong>{dez(r.vorraete)} €</strong></div>
        <div><span className="muted small">bewertete Leistung{Number(r.rueckstellung) ? ' (nach Umlage-Rückstellung)' : ''}</span><strong>{dez(r.bereinigt)} €</strong>{r.leistungsgradProzent && <span className="small">{dez(r.leistungsgradProzent)} % vom Auftrag</span>}</div>
        <div><span className="muted small">erwarteter Endumsatz</span><strong>{dez(r.endumsatz)} €</strong><span className={`small ${Number(r.abweichung) < 0 ? 'negativ' : ''}`}>{Number(r.abweichung) >= 0 ? '+' : ''}{dez(r.abweichung)} € zum Auftrag</span></div>
      </div>
      <div className="drei-spalten">
        {liste('abgrenzung', 'Weitere Abgrenzungen', 'z.B. Regie Dezember')}
        {liste('vorraete', 'Vorräte auf der Baustelle', 'z.B. Bewehrungsstahl')}
        <div>
          <strong className="small">Auftragsentwicklung bis Bauende</strong>
          <table className="grid kompakt">
            <tbody>
              {(b.auftragsentwicklung ?? []).map((m, i) => (
                <tr key={`${m.monat}-${i}`}>
                  <td><input type="month" disabled={ro} value={m.monat} aria-label="Monat" onChange={(e) => bAendern((d) => { const t = d.auftragsentwicklung?.[i]; if (t) t.monat = e.target.value; })} /></td>
                  <td className="num"><input key={`ae${i}${m.betrag}`} className="num w8" disabled={ro} defaultValue={m.betrag ? formatDecimal(m.betrag) : ''} aria-label="Umsatz" onBlur={(e) => bAendern((d) => { const t = d.auftragsentwicklung?.[i]; if (t) t.betrag = zahl(e.target.value) ?? '0'; })} /></td>
                  <td className="num muted small">{dez(r.monate.find((x) => x.monat === m.monat)?.kumuliert)}</td>
                  <td>{!ro && <button className="btn tiny" onClick={() => bAendern((d) => { d.auftragsentwicklung = d.auftragsentwicklung?.filter((_, j) => j !== i); })}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!ro && <button className="btn small" onClick={() => bAendern((d) => { const l = (d.auftragsentwicklung ??= []); const letzter = l.at(-1)?.monat ?? (lv.controlling?.stichtag ?? new Date().toISOString()).slice(0, 7); const [y, mo] = letzter.split('-').map(Number); const n = new Date(Date.UTC(y!, mo!, 1)).toISOString().slice(0, 7); l.push({ monat: n, betrag: '0' }); })}>+ Monat</button>}
        </div>
      </div>
    </section>
  );
}

const fromSumme = (a: string, b: string) => (Number(a) + Number(b)).toFixed(2);
