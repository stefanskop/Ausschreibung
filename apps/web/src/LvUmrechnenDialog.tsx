import { useMemo, useState } from 'react';
import { formatDecimal, normalizeDecimal, preiseUmrechnen, pruefsummenLvMengen, type Leistungsverzeichnis, type UmrechnenOptionen } from '@ausschreibung/core';

/**
 * „Leistungsverzeichnis umrechnen“: Prozent-/Pauschalumrechnung (gesamt oder getrennt nach Lohn/Sonstiges,
 * Betrag umlegen) und Währungsumrechnung, jeweils mit Bereich, Rundung, Vorschau der neuen LV-Summe und Protokoll.
 */
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const d2 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 2));

type Props = {
  lv: Leistungsverzeichnis;
  art: 'prozent' | 'waehrung';
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  onClose: () => void;
};

export function LvUmrechnenDialog({ lv, art, schreibrecht, mutate, meldung, onClose }: Props) {
  const [verfahren, setVerfahren] = useState<'prozent' | 'getrennt' | 'zielsumme'>('prozent');
  const [prozent, setProzent] = useState('');
  const [lohn, setLohn] = useState('');
  const [sonstiges, setSonstiges] = useState('');
  const [ziel, setZiel] = useState('');
  const [faktor, setFaktor] = useState('');
  const [waehrung, setWaehrung] = useState('');
  const [stellen, setStellen] = useState(2);
  const [bereich, setBereich] = useState<'lv' | 'lg' | 'pos'>('lv');
  const [lgs, setLgs] = useState<string[]>([]);
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  const waehrungAlt = lv.kenndaten.waehrung ?? 'EUR';

  const optionen = (): UmrechnenOptionen | null => {
    const b: Partial<UmrechnenOptionen> = { stellen, ...(bereich === 'lg' ? { lgs } : {}), ...(bereich === 'pos' ? { von: von.trim() || undefined, bis: bis.trim() || undefined } : {}) };
    if (art === 'waehrung') { const f = zahl(faktor); return f ? { ...b, art: 'faktor', wert: f, waehrung: waehrung.trim().toUpperCase() || undefined } : null; }
    if (verfahren === 'zielsumme') { const z = zahl(ziel); return z ? { ...b, art: 'zielsumme', wert: z } : null; }
    if (verfahren === 'getrennt') {
      const l = zahl(lohn || '0'), s = zahl(sonstiges || '0'), p = zahl(prozent || '0');
      return l !== undefined && s !== undefined && p !== undefined ? { ...b, art: 'prozent', wert: p, lohnProzent: l, sonstigesProzent: s } : null;
    }
    const p = zahl(prozent);
    return p ? { ...b, art: 'prozent', wert: p } : null;
  };
  const o = optionen();
  const vorschau = useMemo(() => {
    if (!o) return null;
    try { return preiseUmrechnen(structuredClone(lv), { ...o, protokollieren: false }); } catch (e) { return (e as Error).message; }
  }, [JSON.stringify(o), lv]); // eslint-disable-line react-hooks/exhaustive-deps

  const uebernehmen = () => {
    if (!o) return;
    let p: ReturnType<typeof preiseUmrechnen> | undefined;
    try {
      if (mutate((d) => { p = preiseUmrechnen(d, o); })) {
        meldung(`${p!.zeilen.length} Einheitspreise umgerechnet, LV-Summe ${d2(p!.summeAlt)} → ${d2(p!.summeNeu)}. Rückgängig mit Strg+Z; Details unter Anzeigen › LV Umrechnungsprotokoll.`);
        onClose();
      }
    } catch (e) { meldung((e as Error).message, true); }
  };

  const titel = art === 'waehrung' ? 'Währungsumrechnung' : 'Prozent-/Pauschalumrechnung';
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog umrechnen-dialog" role="dialog" aria-label={titel}>
        <header><strong>Leistungsverzeichnis umrechnen – {titel}</strong></header>
        <div className="pad">
          <div className="druck-spalten">
            {art === 'prozent' ? (
              <fieldset>
                <legend>Umrechnung</legend>
                <label className="inline"><input type="radio" name="umv" checked={verfahren === 'prozent'} onChange={() => setVerfahren('prozent')} /> Prozentumrechnung gesamt</label>
                <label className="inline"><input type="radio" name="umv" checked={verfahren === 'getrennt'} onChange={() => setVerfahren('getrennt')} /> Prozentumrechnung je Preisanteil</label>
                <label className="inline"><input type="radio" name="umv" checked={verfahren === 'zielsumme'} onChange={() => setVerfahren('zielsumme')} /> Pauschalumrechnung (Betrag umlegen)</label>
                {verfahren === 'prozent' && <label>Prozentsatz (+/−)<input className="num" value={prozent} onChange={(e) => setProzent(e.target.value)} placeholder="z.B. -3" /></label>}
                {verfahren === 'getrennt' && <>
                  <label>Lohn %<input className="num" value={lohn} onChange={(e) => setLohn(e.target.value)} placeholder="0" /></label>
                  <label>Sonstiges %<input className="num" value={sonstiges} onChange={(e) => setSonstiges(e.target.value)} placeholder="0" /></label>
                  <label>Positionen ohne Preisanteile %<input className="num" value={prozent} onChange={(e) => setProzent(e.target.value)} placeholder="0" /></label>
                </>}
                {verfahren === 'zielsumme' && <label>Neue Summe netto ({waehrungAlt})<input className="num" value={ziel} onChange={(e) => setZiel(e.target.value)} /></label>}
              </fieldset>
            ) : (
              <fieldset>
                <legend>Währung</legend>
                <label>Bisherige Währung<input value={waehrungAlt} disabled /></label>
                <label>Neue Währung<input value={waehrung} onChange={(e) => setWaehrung(e.target.value)} placeholder="z.B. CHF" maxLength={3} /></label>
                <label>Umrechnungsfaktor (1 {waehrungAlt} = …)<input className="num" value={faktor} onChange={(e) => setFaktor(e.target.value)} placeholder="z.B. 0,94" /></label>
              </fieldset>
            )}
            <fieldset>
              <legend>Bereich</legend>
              <label className="inline"><input type="radio" name="umb" checked={bereich === 'lv'} onChange={() => setBereich('lv')} /> Gesamtes Leistungsverzeichnis</label>
              <label className="inline"><input type="radio" name="umb" checked={bereich === 'lg'} onChange={() => setBereich('lg')} /> Ausgewählte Leistungsgruppen</label>
              {bereich === 'lg' && (
                <div className="lg-auswahl">
                  {lv.leistungsgruppen.map((l) => (
                    <label key={l.id} className="inline"><input type="checkbox" checked={lgs.includes(l.nr)} onChange={(e) => setLgs(e.target.checked ? [...lgs, l.nr] : lgs.filter((x) => x !== l.nr))} /> {l.nr} {l.ueberschrift}</label>
                  ))}
                </div>
              )}
              <label className="inline"><input type="radio" name="umb" checked={bereich === 'pos'} onChange={() => setBereich('pos')} /> Positionsbereich</label>
              {bereich === 'pos' && <div className="row center">
                <label className="inline">von<input className="w8 mono" value={von} onChange={(e) => setVon(e.target.value)} placeholder="011202A" /></label>
                <label className="inline">bis<input className="w8 mono" value={bis} onChange={(e) => setBis(e.target.value)} placeholder="0333" /></label>
              </div>}
              <label>Rundung Einheitspreise<select value={stellen} onChange={(e) => setStellen(Number(e.target.value))}>
                {[0, 1, 2, 3].map((x) => <option key={x} value={x}>{x} Nachkommastellen</option>)}
              </select></label>
            </fieldset>
          </div>
          <div className="umrechnen-vorschau" aria-live="polite">
            {typeof vorschau === 'string' ? <span className="fehler">{vorschau}</span>
              : vorschau ? <>
                <span>{vorschau.zeilen.length} Positionen</span>
                <span>Summe alt <strong>{d2(vorschau.summeAlt)} {waehrungAlt}</strong></span>
                <span>Summe neu <strong>{d2(vorschau.summeNeu)} {art === 'waehrung' && waehrung.trim() ? waehrung.trim().toUpperCase() : waehrungAlt}</strong></span>
                {(art === 'waehrung' || verfahren !== 'getrennt') && <span>Faktor {formatDecimal(vorschau.faktor, 6)}</span>}
                {vorschau.rundungsdifferenz !== undefined && <span>Rundungsdifferenz {d2(vorschau.rundungsdifferenz)}</span>}
              </> : <span className="muted">Bitte Werte eingeben.</span>}
          </div>
        </div>
        <footer className="row end">
          <button className="btn" onClick={onClose}>Abbrechen</button>
          {schreibrecht && <button className="btn primary" disabled={!vorschau || typeof vorschau === 'string' || !vorschau.zeilen.length} onClick={uebernehmen}>Übernehmen</button>}
        </footer>
      </div>
    </div>
  );
}

/** „LV Umrechnungsprotokoll“: alle bisherigen Umrechnungen des LV */
export function UmrechnungsprotokollDialog({ lv, schreibrecht, mutate, onClose }: Omit<Props, 'art' | 'meldung'>) {
  const liste = lv.umrechnungen ?? [];
  const csv = () => {
    const zeilen = [['Datum', 'Art', 'Beschreibung', 'Faktor', 'Positionen', 'Summe alt', 'Summe neu'], ...liste.map((u) => [new Date(u.datum).toLocaleString('de-AT'), u.art, u.beschreibung, u.faktor, String(u.anzahl), d2(u.summeAlt), d2(u.summeNeu)])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + zeilen.map((z) => z.map((c) => `"${c.replace(/"/g, '""')}"`).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = 'Umrechnungsprotokoll.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const artText = { prozent: 'Prozent', zielsumme: 'Pauschale', faktor: 'Währung/Faktor' } as const;
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog" role="dialog" aria-label="LV Umrechnungsprotokoll">
        <header><strong>LV Umrechnungsprotokoll</strong></header>
        <div className="pad">
          {liste.length ? (
            <div className="table-wrap kurz">
              <table className="grid">
                <thead><tr><th>Datum</th><th>Art</th><th>Beschreibung</th><th className="num">Faktor</th><th className="num">Pos.</th><th className="num">Summe alt</th><th className="num">Summe neu</th>{schreibrecht && <th />}</tr></thead>
                <tbody>{liste.map((u) => (
                  <tr key={u.id}>
                    <td>{new Date(u.datum).toLocaleString('de-AT', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td>{artText[u.art]}</td><td>{u.beschreibung}</td>
                    <td className="num">{formatDecimal(u.faktor, 6)}</td><td className="num">{u.anzahl}</td>
                    <td className="num">{d2(u.summeAlt)}{u.waehrungAlt ? ` ${u.waehrungAlt}` : ''}</td><td className="num">{d2(u.summeNeu)}{u.waehrungNeu ? ` ${u.waehrungNeu}` : ''}</td>
                    {schreibrecht && <td><button className="btn tiny" title="Protokollzeile löschen (Preise bleiben)" onClick={() => mutate((d) => { d.umrechnungen = d.umrechnungen?.filter((x) => x.id !== u.id); })}>✕</button></td>}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          ) : <p className="muted">Dieses LV wurde noch nicht umgerechnet.</p>}
        </div>
        <footer className="row end">
          {liste.length > 0 && <button className="btn" onClick={csv}>Als CSV speichern</button>}
          <button className="btn primary" onClick={onClose}>Schließen</button>
        </footer>
      </div>
    </div>
  );
}

/** Anzeigen › LV Prüfsummen: Kontrollsummen der Positionsmengen je Leistungsgruppe (zum Abgleich mit dem Ausschreibungs-LV) */
export function PruefsummenDialog({ lv, onClose }: { lv: Leistungsverzeichnis; onClose: () => void }) {
  const r = useMemo(() => pruefsummenLvMengen(lv), [lv]);
  const m = (v: string) => formatDecimal(v, 3);
  const drucken = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const esc = (t: string) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
    w.document.write(`<!doctype html><meta charset="utf-8"><title>Prüfsummen LV-Mengen</title><style>body{font:12px Arial}table{border-collapse:collapse;width:100%}td,th{border:1px solid #999;padding:3px 6px}.n{text-align:right}</style>
<h3>Prüfsummen LV-Mengen – ${esc(lv.kenndaten.lvCode ?? '')} ${esc(lv.kenndaten.lvBezeichnung ?? '')}</h3>
<table><tr><th>LG</th><th>Bezeichnung</th><th class="n">Positionen</th><th class="n">Summe LG-Mengen</th><th class="n">nicht auszuwerfen</th></tr>
${r.zeilen.map((z) => `<tr><td>${z.lg}</td><td>${esc(z.ueberschrift)}</td><td class="n">${z.positionen}</td><td class="n">${m(z.summe)}</td><td class="n">${m(z.nichtAuszuwerfen)}</td></tr>`).join('')}
<tr><th></th><th>Summe</th><th></th><th class="n">${m(r.summe)}</th><th class="n">${m(r.nichtAuszuwerfen)}</th></tr></table>`);
    w.document.close();
    w.print();
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog" role="dialog" aria-label="Prüfsummen LV-Mengen">
        <header><strong>Prüfsummen LV-Mengen</strong></header>
        <div className="pad">
          <div className="table-wrap kurz">
            <table className="grid">
              <thead><tr><th>LG</th><th>Bezeichnung</th><th className="num">Positionen</th><th className="num">Summe LG-Mengen</th><th className="num">nicht auszuwerfen</th></tr></thead>
              <tbody>
                {r.zeilen.map((z) => <tr key={z.lg}><td>{z.lg}</td><td>{z.ueberschrift}</td><td className="num">{z.positionen}</td><td className="num">{m(z.summe)}</td><td className="num">{m(z.nichtAuszuwerfen)}</td></tr>)}
                <tr className="sum"><td /><td>Summe</td><td /><td className="num">{m(r.summe)}</td><td className="num">{m(r.nichtAuszuwerfen)}</td></tr>
              </tbody>
            </table>
          </div>
          <p className="muted small">„nicht auszuwerfen“: Mengen der Positionen, die nicht in die LV-Summe eingehen (Eventual- und Wahlpositionen).</p>
        </div>
        <footer><span className="spacer" /><button className="btn" onClick={drucken}>Drucken</button><button className="btn primary" onClick={onClose}>Schließen</button></footer>
      </div>
    </div>
  );
}
