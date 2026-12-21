import { useEffect, useMemo, useState } from 'react';
import {
  formatDecimal,
  leereVergabe,
  newId,
  normalizeDecimal,
  lgNachlaesseLesen,
  lgNachlaesseText,
  preisspiegel,
  bestbieter as bestbieterErmitteln,
  VERFAHRENSARTEN,
  type Bieter,
  type Vergabevermerk,
  type Leistungsverzeichnis,
  type Pruefbericht, MENGENBASEN, mengenbasisAus } from '@ausschreibung/core';
import { versionsParameter } from './a2063Ausgabe';
import { api } from './api';
import { AbcAnalyse, Bestbieter, Preispruefung, Preisuebernahme } from './VergabeWertung';
import { Bieterstamm } from './Bieterstamm';
import { Teilvergabe } from './Teilvergabe';
import { VertieftePruefung } from './VertieftePruefung';

const PZ: Record<string, string> = { eventualposition: 'E', wahlposition: 'W' };

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  /** Speichert ungespeicherte Änderungen; liefert die aktuelle Version oder null */
  sichern: () => Promise<number | null>;
  /** Übernimmt einen neuen Serverstand (nach Angebotsimport) */
  uebernehmen: (lv: Leistungsverzeichnis, version: number) => void;
  meldung: (text: string, fehler?: boolean) => void;
  onOpen?: (id: string) => void;
  /** Zähler: bei Änderung (> 0) die Bieterdaten öffnen */
  stammAuf?: number;
}

export function Vergabe({ lv, schreibrecht, mutate, sichern, uebernehmen, meldung, onOpen, stammAuf }: Props) {
  const v = lv.vergabe ?? leereVergabe();
  const [neu, setNeu] = useState<Partial<Bieter>>({});
  const [stamm, setStamm] = useState<string | null>(stammAuf ? '' : null);
  useEffect(() => { if (stammAuf) setStamm(''); }, [stammAuf]);
  const [bericht, setBericht] = useState<{ bieter: string; datei: string; b: Pruefbericht } | null>(null);
  const [nurAuffaellig, setNurAuffaellig] = useState(false);
  const [mitGb, setMitGb] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [adressbuch, setAdressbuch] = useState<{ firma?: string; ort?: string; email?: string; telefon?: string }[]>([]);
  useEffect(() => { api.adressbuchMitPm().then((l) => setAdressbuch(l.filter((a, i) => a.firma && l.findIndex((b) => b.firma === a.firma) === i))).catch(() => setAdressbuch([])); }, []);
  const ps = useMemo(() => preisspiegel(lv), [lv]);
  const angebotVon = (bid: string) => v.angebote.find((a) => a.bieterId === bid);
  const psBieter = (bid: string) => ps.bieter.find((b) => b.bieterId === bid);

  const vergabeAendern = (fn: (x: NonNullable<Leistungsverzeichnis['vergabe']>) => void) =>
    mutate((d) => { d.vergabe ??= leereVergabe(); fn(d.vergabe); });

  const vermerk = v.vermerk ?? {};
  const vermerkSetzen = <K extends keyof Vergabevermerk>(feld: K, wert: Vergabevermerk[K] | '') =>
    vergabeAendern((x) => { x.vermerk ??= {}; if (wert === '' || wert === undefined) delete x.vermerk[feld]; else x.vermerk[feld] = wert as Vergabevermerk[K]; });
  const lgNummern = lv.leistungsgruppen.map((l) => l.nr);
  const teilangebotSetzen = (angebotId: string, text: string) => {
    const lgs = text.split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean).map((t) => lgNummern.find((n) => n === t || n === t.padStart(2, '0')) ?? t);
    const unbekannt = lgs.filter((t) => !lgNummern.includes(t));
    if (unbekannt.length) meldung(`Leistungsgruppe ${unbekannt.join(', ')} gibt es in diesem LV nicht.`, true);
    vergabeAendern((x) => { const t = x.angebote.find((y) => y.id === angebotId); if (t) t.teilangebotLgs = lgs.filter((l) => lgNummern.includes(l)).length ? lgs.filter((l) => lgNummern.includes(l)) : undefined; });
  };

  const bieterAnlegen = () => {
    if (!neu.name?.trim()) return meldung('Bitte einen Namen für den Bieter angeben.', true);
    vergabeAendern((x) => { x.bieter.push({ id: newId('bieter'), name: neu.name!.trim(), ort: neu.ort?.trim() || undefined, email: neu.email?.trim() || undefined, telefon: neu.telefon?.trim() || undefined }); });
    setNeu({});
  };

  const angebotEinlesen = async (bieter: Bieter, file: File) => {
    setBusy(bieter.id);
    try {
      const version = await sichern();
      if (version === null) return;
      const r = await api.angebotImport(lv.id, bieter.id, file, version);
      uebernehmen(r.lv, r.version);
      setBericht({ bieter: bieter.name, datei: file.name, b: r.bericht });
      meldung(`Angebot von ${bieter.name} eingelesen (${r.bericht.anzahlPreise} Preise).`);
    } catch (e) {
      meldung((e as Error).message, true);
    } finally {
      setBusy(null);
    }
  };

  const zeigeLgRang = ps.bieter.some((b) => b.teilangebot);
  const zeilen = nurAuffaellig ? ps.zeilen.filter((z) => z.zellen.some((c) => c.auffaellig || (c.ep === undefined && z.zaehlt))) : ps.zeilen;
  const bester = ps.bieter.find((b) => b.rang === 1);
  const bestbieterId = useMemo(() => (v.zuschlagskriterien?.length ? bestbieterErmitteln(lv).bieter.find((b) => b.rang === 1)?.bieterId : undefined), [lv]);
  const vorschlag = v.vorschlagBieterId ?? bestbieterId ?? bester?.bieterId;

  return (
    <main className="pad vergabe">
      <section>
        <h3>Bieter <button className="btn small" onClick={() => setStamm('')}>Bieterdaten …</button></h3>
        {stamm !== null && <Bieterstamm lv={lv} schreibrecht={schreibrecht} mutate={mutate} startId={stamm || undefined} onClose={() => setStamm(null)} onVergabe={() => document.querySelector('.vergabe .vermerk')?.scrollIntoView({ behavior: 'smooth' })} />}
        <p className="muted small">
          Unterlagen für die Bieter:{' '}
          <a href={api.exportUrl(lv.id, 'onlv', `?${versionsParameter()}`)} target="_blank" rel="noreferrer">ONLV-Datenträger</a> ·{' '}
          <a href={api.exportUrl(lv.id, 'xlsx')} target="_blank" rel="noreferrer">Excel zum Ausfüllen</a> ·{' '}
          <a href={api.exportUrl(lv.id, 'pdf')} target="_blank" rel="noreferrer">PDF Langtext</a>.
          Angebote lesen Sie als Angebots-ONLV, GAEB X84 oder ausgefüllte Excel-Datei ein.
        </p>
        <table className="grid">
          <thead>
            <tr><th>Bieter</th><th>Ort</th><th>E-Mail / Telefon</th><th>Versendet</th><th>Angebot</th><th className="num">Nachlass %</th><th className="num">Netto</th><th>Rang</th><th /></tr>
          </thead>
          <tbody>
            {v.bieter.map((b) => {
              const a = angebotVon(b.id);
              const p = psBieter(b.id);
              return (
                <tr key={b.id} className={a?.ausgeschieden ? 'muted' : ''}>
                  <td><button className="link" title="Bieterdaten bearbeiten" onClick={() => setStamm(b.id)}><strong>{b.name}</strong></button></td>
                  <td>{b.ort}</td>
                  <td className="small">{[b.email, b.telefon].filter(Boolean).join(' · ')}</td>
                  <td>
                    <input type="date" disabled={!schreibrecht} value={b.versendetAm ?? ''} onChange={(e) => vergabeAendern((x) => { const t = x.bieter.find((y) => y.id === b.id); if (t) t.versendetAm = e.target.value || undefined; })} />
                  </td>
                  <td className="small">
                    {a ? <>{a.quelle ?? 'eingelesen'}<br /><span className="muted">{a.eingelangtAm}</span><br />
                      <label className="inline muted" title="Nur diese Leistungsgruppen angeboten (z.B. 01, 03). Leer = vollständiges Angebot.">Teilangebot LG
                        <input key={a.teilangebotLgs?.join(',') ?? ''} className="w6" disabled={!schreibrecht} defaultValue={a.teilangebotLgs?.join(', ') ?? ''} placeholder="alle" onBlur={(e) => teilangebotSetzen(a.id, e.target.value)} />
                      </label></> : <span className="muted">fehlt</span>}
                  </td>
                  <td className="num">
                    {a && <input className="num w6" disabled={!schreibrecht} defaultValue={a.nachlassProzent?.replace('.', ',') ?? ''} placeholder="0" aria-label={`Nachlass ${b.name}`}
                      onBlur={(e) => vergabeAendern((x) => { const t = x.angebote.find((y) => y.id === a.id); if (t) t.nachlassProzent = normalizeDecimal(e.target.value) || undefined; })} />}
                    {a && <input key={lgNachlaesseText(a.lgNachlaesse)} className="w8 small lg-nachlaesse" disabled={!schreibrecht} defaultValue={lgNachlaesseText(a.lgNachlaesse)} placeholder="je LG"
                      aria-label={`LG-Nachlässe ${b.name}`} title="Nachlässe (positiv) bzw. Aufschläge (negativ) je Leistungsgruppe in %, z.B. „01: 3; 03: -1,5“"
                      onBlur={(e) => vergabeAendern((x) => { const t = x.angebote.find((y) => y.id === a.id); if (t) t.lgNachlaesse = lgNachlaesseLesen(e.target.value); })} />}
                  </td>
                  <td className="num">{p ? formatDecimal(p.netto) : ''}</td>
                  <td>
                    {p?.rang ? `${p.rang}.` : a ? <span className="badge">{a.ausgeschieden ? 'ausgeschieden' : p?.teilangebot ? 'Teilangebot' : 'unvollständig'}</span> : ''}
                    {p && p.auffaellig > 0 && <span className="badge warnbadge" title="Auffällige Einheitspreise">{p.auffaellig} auffällig</span>}
                    {a && (a.ausgeschieden || a.anmerkung) && <input className="w12" disabled={!schreibrecht} defaultValue={a.anmerkung ?? ''} placeholder={a.ausgeschieden ? 'Grund des Ausscheidens' : 'Anmerkung'}
                      onBlur={(e) => vergabeAendern((x) => { const t = x.angebote.find((y) => y.id === a.id); if (t) t.anmerkung = e.target.value.trim() || undefined; })} />}
                  </td>
                  <td className="nowrap">
                    {schreibrecht && <>
                      <label className="btn small">
                        {busy === b.id ? 'Lese …' : a ? 'Neu einlesen' : 'Angebot einlesen'}
                        <input type="file" hidden accept=".onlv,.xml,.xlsx,.zip,.x84,.x85,.x86,.d84,.p84" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) angebotEinlesen(b, f); }} />
                      </label>{' '}
                      {a && <button className="btn small" onClick={() => vergabeAendern((x) => { const t = x.angebote.find((y) => y.id === a.id); if (t) t.ausgeschieden = !t.ausgeschieden || undefined; })}>{a.ausgeschieden ? 'Wieder aufnehmen' : 'Ausscheiden'}</button>}{' '}
                      <button className="btn small danger" onClick={() => { if (confirm(`Bieter „${b.name}“${a ? ' samt Angebot' : ''} entfernen?`)) vergabeAendern((x) => { x.bieter = x.bieter.filter((y) => y.id !== b.id); x.angebote = x.angebote.filter((y) => y.bieterId !== b.id); }); }}>Entfernen</button>
                    </>}
                  </td>
                </tr>
              );
            })}
            {schreibrecht && (
              <tr className="neu">
                <td><input placeholder="Name des Bieters" list="vergabe-adressbuch" value={neu.name ?? ''} onChange={(e) => {
                  const a = adressbuch.find((x) => x.firma === e.target.value);
                  setNeu(a ? { ...neu, name: a.firma, ort: a.ort, email: a.email, telefon: a.telefon } : { ...neu, name: e.target.value });
                }} onKeyDown={(e) => e.key === 'Enter' && bieterAnlegen()} /></td>
                <td><input placeholder="Ort" value={neu.ort ?? ''} onChange={(e) => setNeu({ ...neu, ort: e.target.value })} /></td>
                <td><input placeholder="E-Mail" value={neu.email ?? ''} onChange={(e) => setNeu({ ...neu, email: e.target.value })} /></td>
                <td colSpan={6}><button className="btn small primary" onClick={bieterAnlegen}>+ Bieter</button></td>
              </tr>
            )}
          </tbody>
        </table>
        <datalist id="vergabe-adressbuch">{adressbuch.map((a, i) => <option key={i} value={a.firma}>{a.ort}</option>)}</datalist>
      </section>

      {bericht && (
        <section className="bericht">
          <h3>Prüfbericht: {bericht.bieter} <span className="muted small">({bericht.datei})</span> <button className="btn small" onClick={() => setBericht(null)}>Schließen</button></h3>
          <ul>
            <li>{bericht.b.anzahlPreise} Positionen bepreist.</li>
            {bericht.b.nachlaesse.length > 0 && <li>Nachlässe laut Angebot: {bericht.b.nachlaesse.join('; ')}</li>}
            {bericht.b.summeBieter !== undefined && (
              bericht.b.summeGeprueft === bericht.b.summeBieter
                ? <li className="gut">Angebotssumme laut Bieter {formatDecimal(bericht.b.summeBieter)} € stimmt mit der Nachrechnung überein.</li>
                : <li className="zero">Angebotssumme laut Bieter {formatDecimal(bericht.b.summeBieter)} €, nachgerechnet {formatDecimal(bericht.b.summeGeprueft)} €.</li>
            )}
            {bericht.b.ohnePreis.length > 0 && <li className="zero">Ohne Preis: {bericht.b.ohnePreis.join(', ')}</li>}
            {bericht.b.nichtAngeboten.length > 0 && <li>Nicht angeboten: {bericht.b.nichtAngeboten.join(', ')}</li>}
            {bericht.b.mengenAbweichungen.length > 0 && <li className="zero">Mengen geändert: {bericht.b.mengenAbweichungen.map((m) => `${m.pos} (LV ${formatDecimal(m.lv, 3)}, Bieter ${formatDecimal(m.bieter, 3)})`).join(', ')} – gerechnet wird mit der LV-Menge.</li>}
            {bericht.b.rechenfehler.length > 0 && <li className="zero">Rechenfehler: {bericht.b.rechenfehler.map((r) => `${r.pos} (Bieter ${formatDecimal(r.bieter)}, richtig ${formatDecimal(r.richtig)})`).join(', ')} – gerechnet wird mit Menge × EP.</li>}
            {bericht.b.unbekannt.length > 0 && <li>Positionen, die es im LV nicht gibt: {bericht.b.unbekannt.slice(0, 20).join(', ')}{bericht.b.unbekannt.length > 20 ? ' …' : ''}</li>}
            {!bericht.b.ohnePreis.length && !bericht.b.mengenAbweichungen.length && !bericht.b.rechenfehler.length && !bericht.b.unbekannt.length && <li className="gut">Vollständig, keine Rechenfehler.</li>}
          </ul>
        </section>
      )}

      {ps.bieter.length > 0 && (
        <section>
          <h3>Preisspiegel</h3>
          <div className="row center">
            <label className="inline"><input type="checkbox" checked={mitGb} onChange={(e) => setMitGb(e.target.checked)} /> Gesamtbeträge zeigen</label>
            <label className="inline"><input type="checkbox" checked={nurAuffaellig} onChange={(e) => setNurAuffaellig(e.target.checked)} /> nur auffällige / fehlende Preise</label>
            <label className="inline" title="Prognosemengen tragen Sie in den Positionsdetails ein; ohne Prognosemenge gilt die LV-Menge">Mengen
              <select disabled={!schreibrecht} value={v.mengenbasis ?? 'lv'} onChange={(e) => vergabeAendern((x) => { x.mengenbasis = e.target.value === 'lv' ? undefined : mengenbasisAus(e.target.value); })}>
                {MENGENBASEN.map((m) => <option key={m.wert} value={m.wert}>{m.text}</option>)}
              </select>
            </label>
            <label className="inline">Auffällig ab
              <input className="num w4" disabled={!schreibrecht} defaultValue={v.spekulationsgrenzeProzent ?? '30'} onBlur={(e) => vergabeAendern((x) => { x.spekulationsgrenzeProzent = normalizeDecimal(e.target.value) || undefined; })} /> % Abweichung vom Median
            </label>
            <span className="spacer" />
            <a className="btn small" href={api.exportUrl(lv.id, 'preisspiegel-xlsx')} target="_blank" rel="noreferrer">Excel</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'preisspiegel-pdf')} target="_blank" rel="noreferrer">PDF nach Positionen</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'preisspiegel-lg-pdf')} target="_blank" rel="noreferrer">PDF nach LG-Summen</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'liste-pdf', '?art=anmerkungen')} target="_blank" rel="noreferrer" title="Anmerkungen zu Angeboten und Einheitspreisen, z.B. für das Aufklärungsgespräch">Anmerkungen (PDF)</a>
          </div>
          <div className="ps-wrap">
            <table className="grid preisspiegel">
              <thead>
                <tr>
                  <th>Pos.-Nr.</th><th>Kurztext</th><th className="num">Menge</th><th>EH</th>
                  {ps.bieter.map((b) => <th key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{b.rang ? `${b.rang}. ` : ''}{b.name}</th>)}
                  <th className="num">Median</th>
                </tr>
              </thead>
              <tbody>
                {zeilen.map((z) => (
                  <tr key={z.schluessel} className={z.zaehlt ? '' : 'textpos'}>
                    <td className="mono">{z.schluessel}{PZ[z.positionsart ?? ''] && <span className="badge">{PZ[z.positionsart ?? '']}</span>}</td>
                    <td>{z.stichwort}</td>
                    <td className="num">{formatDecimal(z.menge)}</td>
                    <td>{z.einheit}</td>
                    {z.zellen.map((c, i) => {
                      const ang = v.angebote.find((a) => a.id === ps.bieter[i]!.angebotId);
                      const notiz = ang?.preise[z.schluessel]?.anmerkung;
                      const notizAendern = () => {
                        if (!schreibrecht || !ang) return;
                        const t = prompt(`Anmerkung zu ${z.schluessel} (${ps.bieter[i]!.name})`, notiz ?? '');
                        if (t === null) return;
                        vergabeAendern((x) => { const a = x.angebote.find((y) => y.id === ang.id); if (!a) return; const p = (a.preise[z.schluessel] ??= {}); p.anmerkung = t.trim() || undefined; });
                      };
                      const titel = [c.abweichung !== undefined ? `${c.abweichung.replace('.', ',')} % zum Median` : '', notiz ? `Anmerkung: ${notiz}` : '', schreibrecht ? 'Doppelklick: Anmerkung' : ''].filter(Boolean).join('\n');
                      return c.ep === undefined
                        ? <td key={i} className="num muted" colSpan={mitGb ? 2 : 1} title={titel} onDoubleClick={notizAendern}>{c.nichtAngeboten ? 'n. a.' : '–'}{notiz && <sup className="notiz">*</sup>}</td>
                        : [
                          <td key={`${i}e`} className={`num ${c.billigst ? 'billigst' : ''} ${c.auffaellig ? `auff-${c.auffaellig}` : ''}`} title={titel} onDoubleClick={notizAendern}>{formatDecimal(c.ep)}{notiz && <sup className="notiz">*</sup>}</td>,
                          mitGb ? <td key={`${i}g`} className="num muted">{formatDecimal(c.gb)}</td> : null,
                        ];
                    })}
                    <td className="num muted">{formatDecimal(z.median)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {ps.lgSummen.map((l) => (
                  <tr key={l.nr}><td colSpan={4}>Summe LG {l.nr} {l.ueberschrift}</td>{l.summen.map((s, i) => <td key={i} className={`num ${l.rang[i] === 1 && zeigeLgRang ? 'billigst' : ''}`} colSpan={mitGb ? 2 : 1}>{l.vollstaendig[i] ? formatDecimal(s) : <span className="muted" title="nicht vollständig angeboten">{formatDecimal(s)} *</span>}{zeigeLgRang && l.rang[i] ? <span className="muted small"> ({l.rang[i]}.)</span> : null}</td>)}<td /></tr>
                ))}
                <tr className="sum"><td colSpan={4}>Summe netto</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{formatDecimal(b.summe)}</td>)}<td /></tr>
                <tr><td colSpan={4}>Nachlass</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{b.nachlassProzent === '0' ? '' : `${b.nachlassProzent} = `}{formatDecimal(b.nachlass)}</td>)}<td /></tr>
                <tr className="sum"><td colSpan={4}>Gesamtpreis netto</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{formatDecimal(b.netto)}</td>)}<td /></tr>
                <tr><td colSpan={4}>Differenz zum Billigstbieter</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{b.differenzZumBesten !== undefined ? `${formatDecimal(b.differenzZumBesten)} (${formatDecimal(b.differenzProzent, 1)} %)` : b.ausgeschieden ? 'ausgeschieden' : b.teilangebot ? `Teilangebot LG ${b.teilangebot.join(', ')}` : 'unvollständig'}</td>)}<td /></tr>
              </tfoot>
            </table>
          </div>
          <p className="muted small">Grün = billigster Einheitspreis. Rot = mehr als {formatDecimal(ps.grenzeProzent, 0)} % über dem Median, gelb = darunter oder 0 (Hinweis auf spekulative Preise). Eventual- und Wahlpositionen zählen nicht zur Summe. * = Anmerkung (Doppelklick auf einen Preis zum Bearbeiten).{zeigeLgRang && ' Bei Teilangeboten steht hinter der LG-Summe der Rang je Leistungsgruppe (nur vollständig angebotene LG, * = unvollständig).'}</p>
        </section>
      )}

      {ps.varianten.length > 0 && (
        <section>
          <h3>Variantenwertung</h3>
          <p className="muted small">Gesamtpreis netto, wenn statt der Normalpositionen einer Zuordnungszahl (ZZ) die Wahlpositionen der jeweiligen Variante ausgeführt werden. Der Nachlass wird anteilig berücksichtigt.</p>
          <table className="grid">
            <thead>
              <tr><th>Variante</th><th>Wahlpositionen</th>{ps.bieter.map((b) => <th key={b.angebotId} className="num">{b.name}</th>)}</tr>
            </thead>
            <tbody>
              <tr className="muted"><td>Normalausführung</td><td />{ps.bieter.map((b) => <td key={b.angebotId} className="num">{b.rang ? `${formatDecimal(b.netto)} (${b.rang}.)` : '–'}</td>)}</tr>
              {ps.varianten.map((x) => (
                <tr key={`${x.zz}|${x.variantennummer}`}>
                  <td>ZZ {x.zz}{x.variantennummer ? ` / Variante ${x.variantennummer}` : ''}</td>
                  <td className="mono small">{x.positionen.join(', ')}</td>
                  {x.netto.map((n, i) => (
                    <td key={i} className={`num ${x.rang[i] === 1 ? 'billigst' : ''}`}>
                      {n === undefined ? <span className="muted">–</span> : <>{formatDecimal(n)} ({x.rang[i]}.)<br /><span className="muted small">{x.differenz[i]!.startsWith('-') ? '' : '+'}{formatDecimal(x.differenz[i])}</span></>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {ps.bieter.length > 0 && <Bestbieter lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} />}

      {bester && (
        <section>
          <h3>Vergabevorschlag</h3>
          <div className="row center">
            <label className="inline">Vorgeschlagener Bieter
              <select disabled={!schreibrecht} value={vorschlag} onChange={(e) => vergabeAendern((x) => { x.vorschlagBieterId = e.target.value; })}>
                {ps.bieter.filter((b) => b.rang).sort((a, b) => a.rang! - b.rang!).map((b) => <option key={b.bieterId} value={b.bieterId}>{b.rang}. {b.name} – {formatDecimal(b.netto)} EUR</option>)}
              </select>
            </label>
            {vorschlag !== bester.bieterId && vorschlag !== bestbieterId && <span className="warn small">Nicht der Billigstbieter – bitte Begründung im Vergabevermerk festhalten.</span>}
            {bestbieterId && vorschlag === bestbieterId && <span className="muted small">Bestbieter nach den Zuschlagskriterien.</span>}
            {schreibrecht && (
              <button className="btn primary" onClick={async () => {
                try {
                  if ((await sichern()) === null) return;
                  const s = await api.auftrag(lv.id, vorschlag!);
                  meldung(`Auftrags-LV „${s.lv.kenndaten.lvBezeichnung}“ erstellt.`);
                  if (onOpen && confirm('Auftrags-LV jetzt öffnen?')) onOpen(s.lv.id);
                } catch (e) { meldung((e as Error).message, true); }
              }}>Auftrags-LV erstellen</button>
            )}
          </div>
          <p className="muted small">Das Auftrags-LV ist eine Kopie dieses LV mit den Einheitspreisen und dem Nachlass des gewählten Bieters (Angebots-LV, als ONLV exportierbar).</p>
        </section>
      )}

      {v.angebote.length > 0 && lv.leistungsgruppen.length > 1 && <Teilvergabe lv={lv} schreibrecht={schreibrecht} mutate={mutate} sichern={sichern} meldung={meldung} onOpen={onOpen} />}

      {v.angebote.length > 0 && <Preisuebernahme lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={meldung} />}
      <Preispruefung lv={lv} />
      <VertieftePruefung lv={lv} schreibrecht={schreibrecht} mutate={mutate} sichern={sichern} />
      <AbcAnalyse lv={lv} />

      {v.bieter.length > 0 && (
        <section className="vermerk">
          <h3>Vergabevermerk</h3>
          <div className="formgrid">
            <label>Verfahrensart
              <select disabled={!schreibrecht} value={vermerk.verfahren ?? ''} onChange={(e) => vermerkSetzen('verfahren', e.target.value)}>
                <option value="">– bitte wählen –</option>
                {VERFAHRENSARTEN.map((x) => <option key={x}>{x}</option>)}
                {vermerk.verfahren && !(VERFAHRENSARTEN as readonly string[]).includes(vermerk.verfahren) && <option>{vermerk.verfahren}</option>}
              </select>
            </label>
            <label>Geschätzter Auftragswert netto (EUR)
              <input className="num" disabled={!schreibrecht} defaultValue={vermerk.geschaetzterWert?.replace('.', ',') ?? ''} onBlur={(e) => vermerkSetzen('geschaetzterWert', normalizeDecimal(e.target.value) ?? '')} />
            </label>
            <label className="breit">Begründung der Verfahrenswahl
              <textarea rows={2} disabled={!schreibrecht} defaultValue={vermerk.verfahrensbegruendung ?? ''} onBlur={(e) => vermerkSetzen('verfahrensbegruendung', e.target.value.trim())} />
            </label>
            <label>Bekanntmachung / Einladung am
              <input type="date" disabled={!schreibrecht} value={vermerk.bekanntmachungAm ?? ''} onChange={(e) => vermerkSetzen('bekanntmachungAm', e.target.value)} />
            </label>
            <label>Ende der Angebotsfrist
              <input type="datetime-local" disabled={!schreibrecht} value={vermerk.angebotsfristBis ?? ''} onChange={(e) => vermerkSetzen('angebotsfristBis', e.target.value)} />
            </label>
            <label>Angebotsöffnung am
              <input type="datetime-local" disabled={!schreibrecht} value={vermerk.oeffnungAm ?? ''} onChange={(e) => vermerkSetzen('oeffnungAm', e.target.value)} />
            </label>
            <label>Teilnehmer der Öffnung
              <input disabled={!schreibrecht} defaultValue={vermerk.oeffnungTeilnehmer ?? ''} onBlur={(e) => vermerkSetzen('oeffnungTeilnehmer', e.target.value.trim())} />
            </label>
            <label>Zuschlagsprinzip
              <select disabled={!schreibrecht} value={vermerk.zuschlagsprinzip ?? ''} onChange={(e) => vermerkSetzen('zuschlagsprinzip', e.target.value as Vergabevermerk['zuschlagsprinzip'] & string)}>
                <option value="">–</option>
                <option value="billigst">Billigstbieterprinzip</option>
                <option value="bestbieter">Bestbieterprinzip</option>
              </select>
            </label>
            {vermerk.zuschlagsprinzip === 'bestbieter' && !v.zuschlagskriterien?.length && (
              <label>Zuschlagskriterien und Gewichtung
                <input disabled={!schreibrecht} defaultValue={vermerk.kriterien ?? ''} placeholder="z.B. Preis 90 %, Gewährleistung 10 %" onBlur={(e) => vermerkSetzen('kriterien', e.target.value.trim())} />
              </label>
            )}
            <label className="breit">Begründung der Zuschlagsentscheidung
              <textarea rows={2} disabled={!schreibrecht} defaultValue={vermerk.begruendung ?? ''} placeholder={vorschlag === bester?.bieterId ? 'Leer = „Billigstes Angebot nach Prüfung.“' : 'Bitte begründen, warum nicht der Billigstbieter.'} onBlur={(e) => vermerkSetzen('begruendung', e.target.value.trim())} />
            </label>
            <label>Zuschlagsentscheidung am
              <input type="date" disabled={!schreibrecht} value={vermerk.zuschlagsentscheidungAm ?? ''} onChange={(e) => vermerkSetzen('zuschlagsentscheidungAm', e.target.value)} />
            </label>
            <label>Zuschlag erteilt am
              <input type="date" disabled={!schreibrecht} value={vermerk.zuschlagAm ?? ''} onChange={(e) => vermerkSetzen('zuschlagAm', e.target.value)} />
            </label>
            <label>Verfasser
              <input disabled={!schreibrecht} defaultValue={vermerk.verfasser ?? ''} onBlur={(e) => vermerkSetzen('verfasser', e.target.value.trim())} />
            </label>
            <label>Ort
              <input disabled={!schreibrecht} defaultValue={vermerk.ort ?? ''} onBlur={(e) => vermerkSetzen('ort', e.target.value.trim())} />
            </label>
          </div>
          <div className="row center">
            <span className="muted small">Bieter, Angebotsöffnung, Prüfung, Reihung und Varianten werden aus den Angeboten übernommen. Gründe für ausgeschiedene Angebote tragen Sie in der Bieterliste ein.</span>
            <span className="spacer" />
            <a className="btn small" href={api.exportUrl(lv.id, 'oeffnungsprotokoll-pdf')} target="_blank" rel="noreferrer">Öffnungsniederschrift PDF</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'oeffnungsprotokoll-docx')} target="_blank" rel="noreferrer">Word</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'vergabevermerk-pdf')} target="_blank" rel="noreferrer">Vergabevermerk PDF</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'vergabevermerk-docx')} target="_blank" rel="noreferrer">Vergabevermerk Word</a>
          </div>
        </section>
      )}
    </main>
  );
}
