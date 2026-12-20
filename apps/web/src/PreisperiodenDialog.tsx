import { useMemo, useState } from 'react';
import {
  allePositionen, formatDecimal, indexgruppeFestlegen, indexgruppen, leereAbrechnung, newId, normalizeDecimal, periodenSortiert, ppAenderung, ppBezeichnung,
  type Leistungsverzeichnis, type Preisgleitung,
} from '@ausschreibung/core';

/**
 * Bearbeiten → Abrechnung → Preisperioden bestimmen / Indexgruppen festlegen wie im Original:
 * Preisperioden mit Beginn-LZ, Indexwert je Periode, Indexgruppe und Anteil (Lohn/Sonstiges);
 * Indexgruppe (bis 2 Zeichen) je Position, für einen Positionsbereich oder Leistungsgruppen.
 */
type Register = 'perioden' | 'gruppen';
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\./g, '').replace(',', '.'));
const anz = (v?: string, d = 2) => (v ? formatDecimal(v, d) : '');
const LEER: Preisgleitung = { aktiv: true, indizes: [], schwelleProzent: '0', perioden: [], erstePreisperiode: 0 };

export function PreisperiodenDialog({ lv, schreibrecht, mutate, onClose, start = 'perioden', meldung }: {
  lv: Leistungsverzeichnis; schreibrecht: boolean; mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean; onClose: () => void;
  start?: Register; meldung: (text: string, fehler?: boolean) => void;
}) {
  const [reg, setReg] = useState<Register>(start);
  const [ver, setVer] = useState(0);
  const [neueIgr, setNeueIgr] = useState('');
  const [fest, setFest] = useState({ igr: '', von: '', bis: '', lgs: '', nurLeere: false });
  const ro = !schreibrecht;
  const pg = lv.abrechnung?.preisgleitung ?? LEER;
  const pp = periodenSortiert(pg);
  const erste = pg.erstePreisperiode ?? 0;
  const gruppen = indexgruppen(pg);
  const aendern = (fn: (p: Preisgleitung) => void) => mutate((d) => {
    d.abrechnung ??= leereAbrechnung();
    const p = d.abrechnung.preisgleitung ??= { ...LEER, perioden: [] };
    p.perioden ??= [];
    fn(p);
  });
  const periode = (p: Preisgleitung, id: string) => p.perioden?.find((x) => x.id === id);
  const neuePeriode = () => aendern((p) => {
    const letzte = periodenSortiert(p).at(-1)?.beginnLz;
    let lz = new Date().toISOString().slice(0, 7);
    if (letzte) { const [j, m] = letzte.split('-').map(Number); const d = new Date(Date.UTC(j!, m!, 1)); lz = d.toISOString().slice(0, 7); }
    p.perioden!.push({ id: newId('pp'), beginnLz: lz, werte: {} });
    p.aktiv = true;
  });
  const igrZaehler = useMemo(() => {
    const z = new Map<string, number>();
    for (const k of allePositionen(lv)) if (k.pos.einheit !== undefined) z.set(k.pos.indexgruppe ?? '', (z.get(k.pos.indexgruppe ?? '') ?? 0) + 1);
    return z;
  }, [lv]);

  const wertZelle = (titel: string, wert: string | undefined, setzen: (v: string | undefined) => void) => (
    <td className="num"><input disabled={ro} className="num w6" aria-label={titel} defaultValue={anz(wert)} onBlur={(ev) => setzen(zahl(ev.target.value))} /></td>
  );

  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal rv-dialog pp-dialog" role="dialog" aria-label="Preisperioden" onKeyDown={(ev) => ev.key === 'Escape' && onClose()}>
        <header><strong>{reg === 'perioden' ? 'Preisperioden bestimmen' : 'Indexgruppen festlegen'}</strong><button className="psd-x" aria-label="Schließen" onClick={onClose}>✕</button></header>
        <div className="rv-register" role="tablist">
          <button role="tab" aria-selected={reg === 'perioden'} className={reg === 'perioden' ? 'active' : ''} onClick={() => setReg('perioden')}>Preisperioden</button>
          <button role="tab" aria-selected={reg === 'gruppen'} className={reg === 'gruppen' ? 'active' : ''} onClick={() => setReg('gruppen')}>Indexgruppen</button>
        </div>
        <div className="rv-inhalt" key={ver}>
          {reg === 'perioden' && <>
            <p className="small muted">
              Eine Preisperiode gilt ab ihrem Beginn-LZ (Leistungsmonat), dazwischenliegende Zeiträume gehören zur vorher begonnenen Periode.
              Änderung = Indexwert / Basiswert − 1. Bei „Erste Preisperiode 0“ ist PP 0 die Urpreisbasis.
              Mengen ohne Aufteilung nach Leistungszeitraum zählen zum Monat „Leistung bis“ der Rechnung.
            </p>
            <div className="row center">
              <label className="inline"><input type="checkbox" disabled={ro} checked={pg.aktiv && !!pg.perioden} onChange={(ev) => aendern((p) => { p.aktiv = ev.target.checked; if (!ev.target.checked) delete p.perioden; })} /> Preisgleitung nach Preisperioden</label>
              <label className="inline">Erste Preisperiode
                <select disabled={ro} aria-label="Erste Preisperiode" value={erste} onChange={(ev) => aendern((p) => { p.erstePreisperiode = Number(ev.target.value) as 0 | 1; })}>
                  <option value={0}>0</option><option value={1}>1</option>
                </select>
              </label>
              <label className="inline">Schwellenwert %<input disabled={ro} className="num w4" aria-label="Schwellenwert" defaultValue={anz(pg.schwelleProzent)} onBlur={(ev) => aendern((p) => { p.schwelleProzent = zahl(ev.target.value); })} /></label>
              <label className="inline">Standard-IGr
                <select disabled={ro} aria-label="Standard-Indexgruppe" value={pg.standardIndexgruppe ?? ''} onChange={(ev) => aendern((p) => { p.standardIndexgruppe = ev.target.value || undefined; })}>
                  <option value="">–</option>{gruppen.map((g) => <option key={g} value={g}>{g}</option>)}
                </select>
              </label>
            </div>
            <div className="rv-tabelle">
              <table className="grid pp-tabelle">
                <thead>
                  <tr><th rowSpan={2}>Periode</th><th rowSpan={2}>Bezeichnung</th><th rowSpan={2}>Beginn LZ</th>{gruppen.map((g) => <th key={g} colSpan={2} className="num">IGr {g}</th>)}<th rowSpan={2} /></tr>
                  <tr>{gruppen.flatMap((g) => [<th key={`${g}l`} className="num">Lohn</th>, <th key={`${g}s`} className="num">Sonst.</th>])}</tr>
                </thead>
                <tbody>
                  {erste === 1 && (
                    <tr>
                      <td>Basis</td><td className="muted">Urpreisbasis</td><td />
                      {gruppen.flatMap((g) => (['lohn', 'sonstiges'] as const).map((an) => (
                        <td key={`${g}${an}`} className="num"><input disabled={ro} className="num w6" aria-label={`Basis IGr ${g} ${an}`} defaultValue={anz(pg.urwerte?.[g]?.[an])}
                          onBlur={(ev) => aendern((p) => { const u = (p.urwerte ??= {}); (u[g] ??= {})[an] = zahl(ev.target.value); })} /></td>
                      )))}
                      <td />
                    </tr>
                  )}
                  {pp.map((x, i) => (
                    <tr key={x.id}>
                      <td className="mono">{ppBezeichnung({ ...pg, perioden: pp.map((y) => ({ ...y, bezeichnung: undefined })) }, i)}</td>
                      <td><input disabled={ro} className="w8" aria-label={`Bezeichnung ${i}`} defaultValue={x.bezeichnung ?? ''} onBlur={(ev) => aendern((p) => { const t = periode(p, x.id); if (t) t.bezeichnung = ev.target.value.trim() || undefined; })} /></td>
                      <td><input disabled={ro} type="month" aria-label={`Beginn LZ ${i}`} value={x.beginnLz} onChange={(ev) => ev.target.value && aendern((p) => { const t = periode(p, x.id); if (t) t.beginnLz = ev.target.value; })} /></td>
                      {gruppen.flatMap((g) => (['lohn', 'sonstiges'] as const).map((an) => {
                        const ae = ppAenderung(pg, i, g, an);
                        return (
                          <td key={`${g}${an}`} className="num" title={ae.aenderungProzent !== undefined ? `Änderung ${anz(ae.aenderungProzent, 2)} %, wirksam ${anz(ae.wirksamProzent, 2)} %` : ae.fehler}>
                            <input disabled={ro} className="num w6" aria-label={`${i} IGr ${g} ${an}`} defaultValue={anz(x.werte[g]?.[an])}
                              onBlur={(ev) => aendern((p) => { const t = periode(p, x.id); if (t) (t.werte[g] ??= {})[an] = zahl(ev.target.value); })} />
                          </td>
                        );
                      }))}
                      <td>{!ro && <button className="btn tiny danger" aria-label={`Periode ${i} löschen`} onClick={() => { aendern((p) => { p.perioden = p.perioden!.filter((y) => y.id !== x.id); }); setVer(ver + 1); }}>×</button>}</td>
                    </tr>
                  ))}
                  {!pp.length && <tr><td colSpan={4 + gruppen.length * 2} className="muted">Noch keine Preisperiode bestimmt.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="row">
              <button className="btn" disabled={ro} onClick={neuePeriode}>Periode anfügen</button>
              <input className="w4" maxLength={2} aria-label="Neue Indexgruppe" placeholder="IGr" value={neueIgr} onChange={(ev) => setNeueIgr(ev.target.value.toUpperCase())} />
              <button className="btn" disabled={ro || !neueIgr.trim() || gruppen.includes(neueIgr.trim())} onClick={() => {
                const g = neueIgr.trim();
                aendern((p) => { if (!p.perioden!.length) p.perioden!.push({ id: newId('pp'), beginnLz: new Date().toISOString().slice(0, 7), werte: {} }); periodenSortiert(p)[0]!.werte[g] ??= {}; p.standardIndexgruppe ??= g; });
                setNeueIgr('');
              }}>Indexgruppe anfügen</button>
              <span className="spacer" /><button className="btn" onClick={onClose}>Schließen</button>
            </div>
          </>}
          {reg === 'gruppen' && <>
            <p className="small muted">Ordnet den Positionen eine Indexgruppe (bis 2 Zeichen) zu. Leer lassen entfernt die Zuordnung. Ohne Bereich gilt die Zuordnung für alle Positionen.</p>
            <div className="rv-felder">
              <label>Indexgruppe<input className="w4" maxLength={2} aria-label="Indexgruppe" value={fest.igr} onChange={(ev) => setFest({ ...fest, igr: ev.target.value.toUpperCase() })} list="pp-igr" /></label>
              <datalist id="pp-igr">{gruppen.map((g) => <option key={g} value={g} />)}</datalist>
              <label>Position von<input aria-label="Position von" value={fest.von} onChange={(ev) => setFest({ ...fest, von: ev.target.value.trim() })} /></label>
              <label>Position bis<input aria-label="Position bis" value={fest.bis} onChange={(ev) => setFest({ ...fest, bis: ev.target.value.trim() })} /></label>
              <label>Leistungsgruppen<input aria-label="Leistungsgruppen" placeholder="alle" value={fest.lgs} onChange={(ev) => setFest({ ...fest, lgs: ev.target.value })} /></label>
              <label className="inline"><input type="checkbox" checked={fest.nurLeere} onChange={(ev) => setFest({ ...fest, nurLeere: ev.target.checked })} /> nur Positionen ohne Indexgruppe</label>
            </div>
            <div className="row">
              <button className="btn primary" disabled={ro} onClick={() => {
                let n = 0;
                mutate((d) => { n = indexgruppeFestlegen(d, fest.igr, { von: fest.von || undefined, bis: fest.bis || undefined, lgs: fest.lgs.split(/[,;\s]+/).filter(Boolean), nurLeere: fest.nurLeere }); });
                meldung(fest.igr.trim() ? `Indexgruppe ${fest.igr.trim()} für ${n} Positionen festgelegt.` : `Indexgruppe bei ${n} Positionen entfernt.`);
              }}>Festlegen</button>
              <span className="spacer" /><button className="btn" onClick={onClose}>Schließen</button>
            </div>
            <table className="grid">
              <thead><tr><th>IGr</th><th className="num">Positionen</th></tr></thead>
              <tbody>{[...igrZaehler].sort().map(([g, n]) => <tr key={g}><td>{g || <span className="muted">ohne{pg.standardIndexgruppe ? ` (Standard ${pg.standardIndexgruppe})` : ''}</span>}</td><td className="num">{n}</td></tr>)}</tbody>
            </table>
          </>}
        </div>
      </div>
    </div>
  );
}
