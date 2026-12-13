import { useMemo, useState } from 'react';
import {
  formatDecimal,
  leereVergabe,
  newId,
  normalizeDecimal,
  preisspiegel,
  type Bieter,
  type Leistungsverzeichnis,
  type Pruefbericht,
} from '@ausschreibung/core';
import { api } from './api';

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
}

export function Vergabe({ lv, schreibrecht, mutate, sichern, uebernehmen, meldung, onOpen }: Props) {
  const v = lv.vergabe ?? leereVergabe();
  const [neu, setNeu] = useState<Partial<Bieter>>({});
  const [bericht, setBericht] = useState<{ bieter: string; datei: string; b: Pruefbericht } | null>(null);
  const [nurAuffaellig, setNurAuffaellig] = useState(false);
  const [mitGb, setMitGb] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const ps = useMemo(() => preisspiegel(lv), [lv]);
  const angebotVon = (bid: string) => v.angebote.find((a) => a.bieterId === bid);
  const psBieter = (bid: string) => ps.bieter.find((b) => b.bieterId === bid);

  const vergabeAendern = (fn: (x: NonNullable<Leistungsverzeichnis['vergabe']>) => void) =>
    mutate((d) => { d.vergabe ??= leereVergabe(); fn(d.vergabe); });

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

  const zeilen = nurAuffaellig ? ps.zeilen.filter((z) => z.zellen.some((c) => c.auffaellig || (c.ep === undefined && z.zaehlt))) : ps.zeilen;
  const bester = ps.bieter.find((b) => b.rang === 1);
  const vorschlag = v.vorschlagBieterId ?? bester?.bieterId;

  return (
    <main className="pad vergabe">
      <section>
        <h3>Bieter</h3>
        <p className="muted small">
          Unterlagen für die Bieter:{' '}
          <a href={api.exportUrl(lv.id, 'onlv')} target="_blank" rel="noreferrer">ONLV-Datenträger</a> ·{' '}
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
                  <td><strong>{b.name}</strong></td>
                  <td>{b.ort}</td>
                  <td className="small">{[b.email, b.telefon].filter(Boolean).join(' · ')}</td>
                  <td>
                    <input type="date" disabled={!schreibrecht} value={b.versendetAm ?? ''} onChange={(e) => vergabeAendern((x) => { const t = x.bieter.find((y) => y.id === b.id); if (t) t.versendetAm = e.target.value || undefined; })} />
                  </td>
                  <td className="small">
                    {a ? <>{a.quelle ?? 'eingelesen'}<br /><span className="muted">{a.eingelangtAm}</span></> : <span className="muted">fehlt</span>}
                  </td>
                  <td className="num">
                    {a?.lgNachlaesse && <span className="badge" title={Object.entries(a.lgNachlaesse).map(([lg, n]) => `LG ${lg}: ${n.prozent ?? ''}${n.pa1 ? ` Lohn ${n.pa1}` : ''}${n.pa2 ? ` Sonst. ${n.pa2}` : ''} %`).join('\n')}>+ LG-Nachlässe</span>}
                    {a && <input className="num w6" disabled={!schreibrecht} defaultValue={a.nachlassProzent?.replace('.', ',') ?? ''} placeholder="0"
                      onBlur={(e) => vergabeAendern((x) => { const t = x.angebote.find((y) => y.id === a.id); if (t) t.nachlassProzent = normalizeDecimal(e.target.value) || undefined; })} />}
                  </td>
                  <td className="num">{p ? formatDecimal(p.netto) : ''}</td>
                  <td>
                    {p?.rang ? `${p.rang}.` : a ? <span className="badge">{a.ausgeschieden ? 'ausgeschieden' : 'unvollständig'}</span> : ''}
                    {p && p.auffaellig > 0 && <span className="badge warnbadge" title="Auffällige Einheitspreise">{p.auffaellig} auffällig</span>}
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
                <td><input placeholder="Name des Bieters" value={neu.name ?? ''} onChange={(e) => setNeu({ ...neu, name: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && bieterAnlegen()} /></td>
                <td><input placeholder="Ort" value={neu.ort ?? ''} onChange={(e) => setNeu({ ...neu, ort: e.target.value })} /></td>
                <td><input placeholder="E-Mail" value={neu.email ?? ''} onChange={(e) => setNeu({ ...neu, email: e.target.value })} /></td>
                <td colSpan={6}><button className="btn small primary" onClick={bieterAnlegen}>+ Bieter</button></td>
              </tr>
            )}
          </tbody>
        </table>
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
            <label className="inline">Auffällig ab
              <input className="num w4" disabled={!schreibrecht} defaultValue={v.spekulationsgrenzeProzent ?? '30'} onBlur={(e) => vergabeAendern((x) => { x.spekulationsgrenzeProzent = normalizeDecimal(e.target.value) || undefined; })} /> % Abweichung vom Median
            </label>
            <span className="spacer" />
            <a className="btn small" href={api.exportUrl(lv.id, 'preisspiegel-xlsx')} target="_blank" rel="noreferrer">Excel</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'preisspiegel-pdf')} target="_blank" rel="noreferrer">PDF nach Positionen</a>
            <a className="btn small" href={api.exportUrl(lv.id, 'preisspiegel-lg-pdf')} target="_blank" rel="noreferrer">PDF nach LG-Summen</a>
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
                    {z.zellen.map((c, i) => (
                      c.ep === undefined
                        ? <td key={i} className="num muted" colSpan={mitGb ? 2 : 1}>{c.nichtAngeboten ? 'n. a.' : '–'}</td>
                        : [
                          <td key={`${i}e`} className={`num ${c.billigst ? 'billigst' : ''} ${c.auffaellig ? `auff-${c.auffaellig}` : ''}`} title={c.abweichung !== undefined ? `${c.abweichung.replace('.', ',')} % zum Median` : undefined}>{formatDecimal(c.ep)}</td>,
                          mitGb ? <td key={`${i}g`} className="num muted">{formatDecimal(c.gb)}</td> : null,
                        ]
                    ))}
                    <td className="num muted">{formatDecimal(z.median)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                {ps.lgSummen.map((l) => (
                  <tr key={l.nr}><td colSpan={4}>Summe LG {l.nr} {l.ueberschrift}</td>{l.summen.map((s, i) => <td key={i} className="num" colSpan={mitGb ? 2 : 1}>{formatDecimal(s)}</td>)}<td /></tr>
                ))}
                <tr className="sum"><td colSpan={4}>Summe netto</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{formatDecimal(b.summe)}</td>)}<td /></tr>
                <tr><td colSpan={4}>Nachlass</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{b.nachlassProzent === '0' ? '' : `${b.nachlassProzent} = `}{formatDecimal(b.nachlass)}</td>)}<td /></tr>
                <tr className="sum"><td colSpan={4}>Gesamtpreis netto</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{formatDecimal(b.netto)}</td>)}<td /></tr>
                <tr><td colSpan={4}>Differenz zum Billigstbieter</td>{ps.bieter.map((b) => <td key={b.angebotId} className="num" colSpan={mitGb ? 2 : 1}>{b.differenzZumBesten !== undefined ? `${formatDecimal(b.differenzZumBesten)} (${formatDecimal(b.differenzProzent, 1)} %)` : b.ausgeschieden ? 'ausgeschieden' : 'unvollständig'}</td>)}<td /></tr>
              </tfoot>
            </table>
          </div>
          <p className="muted small">Grün = billigster Einheitspreis. Rot = mehr als {formatDecimal(ps.grenzeProzent, 0)} % über dem Median, gelb = darunter oder 0 (Hinweis auf spekulative Preise). Eventual- und Wahlpositionen zählen nicht zur Summe.</p>
        </section>
      )}

      {bester && (
        <section>
          <h3>Vergabevorschlag</h3>
          <div className="row center">
            <label className="inline">Vorgeschlagener Bieter
              <select disabled={!schreibrecht} value={vorschlag} onChange={(e) => vergabeAendern((x) => { x.vorschlagBieterId = e.target.value; })}>
                {ps.bieter.filter((b) => b.rang).map((b) => <option key={b.bieterId} value={b.bieterId}>{b.rang}. {b.name} – {formatDecimal(b.netto)} EUR</option>)}
              </select>
            </label>
            {vorschlag !== bester.bieterId && <span className="warn small">Nicht der Billigstbieter – bitte Begründung im Vergabevermerk festhalten.</span>}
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
    </main>
  );
}
