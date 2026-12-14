import { useMemo, useState } from 'react';
import { formatDecimal, lueckentexte, mengenUmrechnen, normalizeDecimal, schuttmassen, wesentlichePositionen, zusatzpositionen, type Leistungsverzeichnis } from '@ausschreibung/core';
import { api } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  ro: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(',', '.'));
const d3 = (v?: string) => (v === undefined ? '' : formatDecimal(v, 3));
const lgListe = (t: string) => t.split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);

/** Mengen umrechnen und Ausschreibungslisten (wesentliche Positionen, Zusatzpositionen, Lückentexte, Schuttmassen) */
export function Ausschreibungslisten({ lv, ro, mutate, meldung }: Props) {
  const anzahl = useMemo(() => ({
    wesentlich: wesentlichePositionen(lv).length,
    zusatz: zusatzpositionen(lv).length,
    luecken: lueckentexte(lv).length,
    offen: lueckentexte(lv).reduce((s, z) => s + z.luecken.filter((l) => !l.text).length, 0),
  }), [lv]);
  const schutt = useMemo(() => schuttmassen(lv), [lv]);
  const [art, setArt] = useState<'prozent' | 'faktor'>('prozent');
  const [wert, setWert] = useState('');
  const [stellen, setStellen] = useState(3);
  const [aufrunden, setAufrunden] = useState(false);
  const [lgs, setLgs] = useState('');
  const umrechnen = () => {
    const w = zahl(wert);
    if (!w) return;
    let r: ReturnType<typeof mengenUmrechnen> | undefined;
    if (!mutate((d) => { r = mengenUmrechnen(d, { art, wert: w, stellen, aufrunden, lgs: lgListe(lgs) }); })) return;
    meldung(`${r!.zeilen.length} Mengen umgerechnet${r!.mitMengenermittlung.length ? `; ${r!.mitMengenermittlung.length} Positionen mit Mengenermittlung unverändert (${r!.mitMengenermittlung.slice(0, 6).join(', ')}${r!.mitMengenermittlung.length > 6 ? ' …' : ''})` : ''}.`);
  };
  const faktorSetzen = (sg: string, feld: 'faktor' | 'einheit', v: string) => mutate((d) => {
    const alle = (d.stoffgruppen ??= {});
    const e = (alle[sg] ??= {});
    const wert = feld === 'faktor' ? zahl(v) : v.trim() || undefined;
    if (wert) e[feld] = wert; else delete e[feld];
    if (!e.faktor && !e.einheit) delete alle[sg];
    if (!Object.keys(alle).length) d.stoffgruppen = undefined;
  });
  const liste = (a: string, text: string, n?: number) => (
    <a className="btn small" href={api.exportUrl(lv.id, 'liste-pdf', `?art=${a}`)} target="_blank" rel="noreferrer">{text}{n !== undefined ? ` (${n})` : ''}</a>
  );
  return (
    <>
      <section>
        <h3>Mengen umrechnen</h3>
        <div className="row center wrap">
          <select value={art} onChange={(e) => setArt(e.target.value as 'prozent' | 'faktor')} aria-label="Art der Mengenumrechnung">
            <option value="prozent">um Prozent ändern</option>
            <option value="faktor">mit Faktor</option>
          </select>
          <label className="inline">{art === 'prozent' ? 'Prozent' : 'Faktor'}<input className="num w8" value={wert} onChange={(e) => setWert(e.target.value)} placeholder={art === 'prozent' ? 'z.B. 10' : 'z.B. 1,05'} /></label>
          <label className="inline">Nachkommastellen<select value={stellen} onChange={(e) => setStellen(Number(e.target.value))}>{[0, 1, 2, 3].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="inline"><input type="checkbox" checked={aufrunden} onChange={(e) => setAufrunden(e.target.checked)} /> aufrunden</label>
          <label className="inline">nur LG<input className="w8" value={lgs} onChange={(e) => setLgs(e.target.value)} placeholder="alle" /></label>
          {!ro && <button className="btn small primary" disabled={!zahl(wert)} onClick={umrechnen}>Mengen umrechnen</button>}
        </div>
        <p className="muted small">Positionen mit Mengenermittlung bleiben unverändert, ihre Menge ergibt sich aus den Ansätzen.</p>
      </section>

      <section>
        <h3>Ausschreibungslisten</h3>
        <div className="row center wrap">
          {liste('wesentlich', 'Wesentliche Positionen', anzahl.wesentlich)}
          {liste('zusatz', 'Zusatzpositionen (Z)', anzahl.zusatz)}
          {liste('luecken', 'Lückentexte', anzahl.luecken)}
          {liste('schutt', 'Schuttmassenberechnung')}
          {anzahl.offen > 0 && <span className="muted small">{anzahl.offen} Lücken noch ohne Text</span>}
        </div>
        {schutt.length > 0 && (
          <table className="grid kompakt schutt">
            <thead><tr><th>Stoffgruppe</th><th className="num">Positionen</th><th>Mengen</th><th className="num">Faktor je EH</th><th>Einheit</th><th className="num">Masse</th></tr></thead>
            <tbody>
              {schutt.map((g) => (
                <tr key={g.stoffgruppe}>
                  <td>{g.stoffgruppe}</td><td className="num">{g.positionen.length}</td>
                  <td>{Object.entries(g.mengen).map(([e, m]) => `${d3(m)} ${e}`).join(' + ')}</td>
                  <td className="num"><input className="num w6" disabled={ro} key={`${g.stoffgruppe}f${g.faktor ?? ''}`} defaultValue={g.faktor ? formatDecimal(g.faktor, 4) : ''} onBlur={(e) => faktorSetzen(g.stoffgruppe, 'faktor', e.target.value)} aria-label={`Faktor ${g.stoffgruppe}`} /></td>
                  <td><input className="w4" disabled={ro} key={`${g.stoffgruppe}e${g.einheit ?? ''}`} defaultValue={g.einheit ?? ''} placeholder="t" onBlur={(e) => faktorSetzen(g.stoffgruppe, 'einheit', e.target.value)} aria-label={`Einheit ${g.stoffgruppe}`} /></td>
                  <td className="num">{g.masse ? `${d3(g.masse)} ${g.einheit ?? ''}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
