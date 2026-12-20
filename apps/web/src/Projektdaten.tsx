import { useEffect, useState } from 'react';
import {
  BETEILIGTE, beteiligterLesen, formatDecimal, kennwertAuswertung, leereAbrechnung, normalizeDecimal, projektdatenBereinigen, variantenImLv,
  type ErweiterteProjektdaten, beteiligterSetzen, KOSTENGRUPPEN, preisanteilBezeichnungen, preisanteilBezeichnungenSetzen,
  type Beteiligter, type Kommunikation, type Leistungsverzeichnis, type XmlElement,
} from '@ausschreibung/core';
import type { Projekt } from './api';

/**
 * „Allgemeine Projektdaten A2063“: Dialog mit Baum links (Allgemeines, Leistungsverzeichnis mit Kenndaten und
 * Beteiligten, Aufschläge/Nachlässe, LB-Kenndaten …) und Eingabebereich rechts; Ok übernimmt, Abbrechen verwirft.
 */
export type Knoten = 'allgemein' | 'kenndaten' | 'auftraggeber' | 'vergebendeStelle' | 'lvErsteller' | 'bieter' | 'aufschlaege' | 'lbKenndaten'
  | 'ust' | 'varianten' | 'teilangebote' | 'zusatzangebote' | 'kennwerte' | 'vorbemerkungen' | 'abrKenndaten';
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
  const pd = (fn: (p: ErweiterteProjektdaten) => void) => set((d) => { d.projektdaten ??= {}; fn(d.projektdaten); });
  const ust = (fn: (l: NonNullable<ErweiterteProjektdaten['ustTabelle']>) => void) => pd((x) => { x.ustTabelle = x.ustTabelle?.length ? x.ustTabelle : [{ gruppe: '0', prozent: '20', bezeichnung: 'Normalsteuersatz' }]; fn(x.ustTabelle); });
  const ta = (fn: (l: NonNullable<ErweiterteProjektdaten['teilangebote']>) => void) => pd((x) => { x.teilangebote ??= []; fn(x.teilangebote); });
  const kw = (fn: (l: NonNullable<ErweiterteProjektdaten['kennwerte']>) => void) => pd((x) => { x.kennwerte ??= []; fn(x.kennwerte); });
  const varianten = variantenImLv(lv);
  const kennwerte = kennwertAuswertung({ ...lv, projektdaten: e.projektdaten });

  const ok = () => {
    if (!ro) {
      if ((!istLb && !e.kenndaten.vorhaben?.trim()) || !e.kenndaten.lvBezeichnung?.trim()) { setFehler(istLb ? 'Bitte die LB Bezeichnung ausfüllen.' : 'Bitte die Pflichtfelder Vorhaben und LV Bezeichnung ausfüllen.'); setKnoten('allgemein'); return; }
      const geaendert = mutate((d) => {
        d.kenndaten = e.kenndaten;
        d.nummer = e.nummer; d.gewerk = e.gewerk; d.status = e.status;
        d.projektId = e.projektId; d.kostengruppe = e.kostengruppe; d.nachlassProzent = e.nachlassProzent;
        d.preiserstellungsverfahren = e.preiserstellungsverfahren;
        d.schutz = e.schutz && Object.values(e.schutz).some(Boolean) ? e.schutz : undefined;
        d.projektdaten = projektdatenBereinigen(e.projektdaten);
        if (!istLb) d.art = e.art;
        // Abrechnung / Rechnung › Kenndaten (gehen beim Erstellen des Auftrags-LV mit)
        const ea = e.abrechnung;
        if (ea && (ea.deckungsruecklassProzent || ea.haftruecklassProzent || ea.ustProzent || ea.rechnungsangaben || d.abrechnung)) {
          d.abrechnung ??= leereAbrechnung();
          d.abrechnung.deckungsruecklassProzent = ea.deckungsruecklassProzent;
          d.abrechnung.haftruecklassProzent = ea.haftruecklassProzent;
          d.abrechnung.ustProzent = ea.ustProzent;
          d.abrechnung.rechnungsangaben = ea.rechnungsangaben && Object.values(ea.rechnungsangaben).some((x) => x !== undefined && x !== '') ? ea.rechnungsangaben : undefined;
        }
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
              {eintrag('bieter', 'Bieter / Auftragnehmer', 2, istAngebot)}
              {eintrag('aufschlaege', 'Zugelassene Aufschläge / Nachlässe', 1)}
              {eintrag('ust', 'Umsatzsteuertabelle', 1)}
              {eintrag('varianten', 'Ausschreibungsvarianten', 1)}
              {eintrag('teilangebote', 'Teilangebote', 1)}
              {eintrag('zusatzangebote', 'Zusatzangebote', 1)}
              {eintrag('kennwerte', 'Kennwerte', 1)}
            </>}
            {eintrag('lbKenndaten', 'LB-Kenndaten', 1, lv.leistungsbuecher.length > 0)}
            {eintrag('vorbemerkungen', 'Ständige Vorbemerkungen', 1)}
            {!istLb && <>{eintrag(null, 'Abrechnung / Rechnung', 0)}{eintrag('abrKenndaten', 'Kenndaten', 1)}</>}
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
                  <label className="pd-feld" title="Ergibt sich aus der Datei (LV oder LB) und ist nicht änderbar">Kennzeichnung<input readOnly className="pd-fest" value={istLb ? '2 - Leistungsbuch' : '1 - Leistungsverzeichnis'} /></label>
                  <label className="pd-feld" title="Version der ÖNORM A 2063 des Datenträgers; beim Export wird diese Version geschrieben">Version<input readOnly className="pd-fest" value={`A 2063:${version}`} /></label>
                </div>
                <label className="pd-feld">Art
                  {istLb ? <input readOnly className="pd-fest" value={ARTEN[lv.art]} /> : (
                    <select value={e.art} disabled={ro} aria-label="Art" onChange={(ev) => set((d) => { d.art = ev.target.value as Leistungsverzeichnis['art']; })}>
                      <option value="ausschreibungs-lv">Ausschreibungs LV</option>
                      <option value="angebots-lv">Angebots LV (Auftrag, Abrechnung)</option>
                    </select>
                  )}
                </label>
                {!istLb && e.art !== lv.art && <p className="small hinweis">{e.art === 'angebots-lv'
                  ? 'Das LV wird zum Angebots-/Auftrags-LV: „Abrechnen“ wird freigegeben, Bieter und Preisspiegel bleiben gespeichert, werden aber nicht mehr angezeigt. Für eine getrennte Abrechnung besser „Abrechnen › Auftrags-LV erstellen“ verwenden.'
                  : 'Das LV wird zum Ausschreibungs-LV: Bieter und Preisspiegel werden angezeigt, „Abrechnen“ erfolgt dann im Auftrags-LV.'}</p>}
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
                  <label className="pd-zeile" title="Von der ÖNORM A 2063 vorgegeben">Rundung der Einheitspreise<input readOnly className="pd-fest" value="2 - Nachkommastellen" /></label>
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
                <fieldset className="pd-schutz">
                  <legend>Im Angebot zugelassen</legend>
                  {([['gesamt', 'Nachlass auf die Angebotssumme'], ['leistungsgruppen', 'Aufschläge/Nachlässe auf Leistungsgruppen'], ['positionen', 'Nachlässe auf einzelne Positionen'], ['aufschlaege', 'Aufschläge (nicht nur Nachlässe)']] as const).map(([k, t]) => (
                    <label key={k} className="inline"><input type="checkbox" disabled={ro} checked={!!e.projektdaten?.zugelassen?.[k]} onChange={(ev) => pd((x) => { x.zugelassen = { ...x.zugelassen, [k]: ev.target.checked || undefined }; })} /> {t}</label>
                  ))}
                  <label className="pd-feld">Bemerkung<input disabled={ro} value={e.projektdaten?.zugelassen?.bemerkung ?? ''} maxLength={200} onChange={(ev) => pd((x) => { x.zugelassen = { ...x.zugelassen, bemerkung: leer(ev.target.value) }; })} /></label>
                </fieldset>
                {istAngebot && textFeld('Nachlass auf die Angebotssumme %', e.nachlassProzent?.replace('.', ','), (v) => set((d) => { d.nachlassProzent = v?.replace(',', '.'); }), { max: 8 })}
                <p className="small muted">{istAngebot ? 'Aufschläge und Nachlässe auf einzelne Leistungsgruppen werden unter Abrechnen › Rechnungsangaben erfasst.' : 'Die tatsächlichen Nachlässe erfasst jeder Bieter im Preisvergleich; nicht zugelassene Angaben werden dort als Hinweis angezeigt.'}</p>
              </div>
            )}

            {knoten === 'ust' && (
              <div>
                <table className="grid">
                  <thead><tr><th>Gruppe</th><th className="num">USt %</th><th>Bezeichnung</th><th /></tr></thead>
                  <tbody>{(e.projektdaten?.ustTabelle?.length ? e.projektdaten.ustTabelle : [{ gruppe: '0', prozent: '20', bezeichnung: 'Normalsteuersatz' }]).map((u, i) => (
                    <tr key={i}>
                      <td><select disabled={ro} value={u.gruppe} aria-label={`USt-Gruppe ${i + 1}`} onChange={(ev) => ust((l) => { l[i]!.gruppe = ev.target.value; })}>{'0123456789'.split('').map((g) => <option key={g}>{g}</option>)}</select></td>
                      <td className="num"><input className="num w6" disabled={ro} aria-label={`USt-Satz ${i + 1}`} value={u.prozent.replace('.', ',')} onChange={(ev) => ust((l) => { l[i]!.prozent = ev.target.value.replace(',', '.'); })} /></td>
                      <td><input disabled={ro} value={u.bezeichnung ?? ''} maxLength={40} onChange={(ev) => ust((l) => { l[i]!.bezeichnung = leer(ev.target.value); })} /></td>
                      <td>{!ro && i > 0 && <button className="btn tiny" onClick={() => ust((l) => { l.splice(i, 1); })}>×</button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {!ro && <button className="btn small" onClick={() => ust((l) => { l.push({ gruppe: String(Math.min(9, l.length)), prozent: '10', bezeichnung: 'ermäßigter Steuersatz' }); })}>+ Steuersatz</button>}
                <p className="small muted">Gruppe 0 gilt für alle Positionen ohne eigene Zuordnung. Weitere Gruppen (z.B. 10 % oder 0 % Reverse Charge) werden im Preisvergleich in Spalte U zugeordnet.</p>
              </div>
            )}

            {knoten === 'varianten' && (
              <div>
                <table className="grid">
                  <thead><tr><th>Variante</th><th>Bezeichnung</th><th className="num">Positionen im LV</th></tr></thead>
                  <tbody>{'123456789'.split('').filter((nr) => varianten.some((x) => x.nr === nr) || (e.projektdaten?.varianten ?? []).some((x) => x.nr === nr) || nr === String(Math.max(0, ...varianten.map((x) => Number(x.nr) || 0)) + 1)).map((nr) => (
                    <tr key={nr}>
                      <td className="mono">{nr}</td>
                      <td><input disabled={ro} aria-label={`Variante ${nr}`} maxLength={60} value={e.projektdaten?.varianten?.find((x) => x.nr === nr)?.bezeichnung ?? ''} onChange={(ev) => pd((x) => {
                        const l = (x.varianten ?? []).filter((y) => y.nr !== nr); const b = ev.target.value; if (b.trim()) l.push({ nr, bezeichnung: b }); x.varianten = l.sort((a, c) => a.nr.localeCompare(c.nr));
                      })} /></td>
                      <td className="num">{varianten.find((x) => x.nr === nr)?.positionen ?? 0}</td>
                    </tr>
                  ))}</tbody>
                </table>
                <p className="small muted">Die Variantennummer wird je Position (Spalte V bzw. Positionsdetail) bei Wahlpositionen und Normalpositionen einer Variante eingetragen. Der Preisspiegel wertet jede Variante gesondert aus.</p>
              </div>
            )}

            {knoten === 'teilangebote' && (
              <div>
                <table className="grid">
                  <thead><tr><th>Nr.</th><th>Bezeichnung</th><th>Leistungsgruppen</th><th /></tr></thead>
                  <tbody>{(e.projektdaten?.teilangebote ?? []).map((t, i) => (
                    <tr key={i}>
                      <td><input className="w4" disabled={ro} value={t.nr} maxLength={3} aria-label={`Teilangebot ${i + 1} Nummer`} onChange={(ev) => ta((l) => { l[i]!.nr = ev.target.value; })} /></td>
                      <td><input disabled={ro} value={t.bezeichnung} maxLength={60} aria-label={`Teilangebot ${i + 1} Bezeichnung`} onChange={(ev) => ta((l) => { l[i]!.bezeichnung = ev.target.value; })} /></td>
                      <td className="pd-lgs">{lv.leistungsgruppen.map((g) => {
                        const fremd = (e.projektdaten?.teilangebote ?? []).some((y, j) => j !== i && y.lgs.includes(g.nr));
                        return <label key={g.id} className="inline small" title={fremd ? 'Bereits einem anderen Teilangebot zugeordnet' : g.ueberschrift}><input type="checkbox" disabled={ro || fremd} checked={t.lgs.includes(g.nr)} onChange={(ev) => ta((l) => { const s = new Set(l[i]!.lgs); if (ev.target.checked) s.add(g.nr); else s.delete(g.nr); l[i]!.lgs = [...s].sort(); })} /> {g.nr}</label>;
                      })}</td>
                      <td>{!ro && <button className="btn tiny" onClick={() => ta((l) => { l.splice(i, 1); })}>×</button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {!ro && <button className="btn small" onClick={() => ta((l) => { l.push({ nr: String(l.length + 1), bezeichnung: `Teilangebot ${l.length + 1}`, lgs: [] }); })}>+ Teilangebot</button>}
                <p className="small muted">Teilangebote fassen Leistungsgruppen zusammen, die getrennt angeboten und vergeben werden dürfen. Jede Leistungsgruppe gehört höchstens zu einem Teilangebot.</p>
              </div>
            )}

            {knoten === 'zusatzangebote' && (
              <fieldset className="pd-schutz">
                <legend>Zusatzangebote</legend>
                {([['alternativ', 'Alternativangebote zugelassen'], ['abaenderung', 'Abänderungsangebote zugelassen'], ['nurMitHauptangebot', 'nur zusammen mit einem ausschreibungsgemäßen Hauptangebot']] as const).map(([k, t]) => (
                  <label key={k} className="inline"><input type="checkbox" disabled={ro} checked={!!e.projektdaten?.zusatzangebote?.[k]} onChange={(ev) => pd((x) => { x.zusatzangebote = { ...x.zusatzangebote, [k]: ev.target.checked || undefined }; })} /> {t}</label>
                ))}
                <label className="pd-feld">Bedingungen / Bemerkung<textarea rows={4} disabled={ro} value={e.projektdaten?.zusatzangebote?.bemerkung ?? ''} onChange={(ev) => pd((x) => { x.zusatzangebote = { ...x.zusatzangebote, bemerkung: leer(ev.target.value) }; })} /></label>
              </fieldset>
            )}

            {knoten === 'kennwerte' && (
              <div>
                <table className="grid">
                  <thead><tr><th>Bezeichnung</th><th className="num">Wert</th><th>Einheit</th><th className="num">LV-Summe je Einheit</th><th /></tr></thead>
                  <tbody>{(e.projektdaten?.kennwerte ?? []).map((k, i) => (
                    <tr key={i}>
                      <td><input disabled={ro} value={k.bezeichnung} maxLength={60} aria-label={`Kennwert ${i + 1}`} onChange={(ev) => kw((l) => { l[i]!.bezeichnung = ev.target.value; })} /></td>
                      <td className="num"><input className="num w8" disabled={ro} defaultValue={k.wert.replace('.', ',')} aria-label={`Kennwert ${i + 1} Wert`} onBlur={(ev) => kw((l) => { l[i]!.wert = normalizeDecimal(ev.target.value.replace(/\./g, '').replace(',', '.')) ?? '0'; })} /></td>
                      <td><input className="w6" disabled={ro} value={k.einheit ?? ''} maxLength={10} onChange={(ev) => kw((l) => { l[i]!.einheit = leer(ev.target.value); })} /></td>
                      <td className="num">{kennwerte[i]?.jeEinheit ? `${formatDecimal(kennwerte[i]!.jeEinheit)} €/${k.einheit ?? 'EH'}` : '–'}</td>
                      <td>{!ro && <button className="btn tiny" onClick={() => kw((l) => { l.splice(i, 1); })}>×</button>}</td>
                    </tr>
                  ))}</tbody>
                </table>
                {!ro && <div className="row">
                  {[['Bruttogrundfläche (BGF)', 'm²'], ['Nutzfläche (NF)', 'm²'], ['Bruttorauminhalt (BRI)', 'm³'], ['Wohneinheiten', 'Stk']].map(([b, eh]) => (
                    <button key={b} className="btn small" onClick={() => kw((l) => { l.push({ bezeichnung: b!, wert: '0', einheit: eh }); })}>+ {b}</button>
                  ))}
                  <button className="btn small" onClick={() => kw((l) => { l.push({ bezeichnung: '', wert: '0' }); })}>+ Kennwert</button>
                </div>}
                <p className="small muted">Kennwerte (z.B. m² BGF) ergeben mit der LV-Summe netto die Kosten je Einheit für den Kostenvergleich mit anderen Projekten.</p>
              </div>
            )}

            {knoten === 'vorbemerkungen' && (
              <label className="pd-feld pd-vorbem">Ständige Vorbemerkungen (gelten für das gesamte LV, Ausgabe im LV-Druck vor der ersten Leistungsgruppe)
                <textarea rows={16} disabled={ro} value={e.projektdaten?.staendigeVorbemerkungen ?? ''} onChange={(ev) => pd((x) => { x.staendigeVorbemerkungen = ev.target.value || undefined; })} />
              </label>
            )}

            {knoten === 'abrKenndaten' && (() => {
              const a = e.abrechnung ?? leereAbrechnung();
              const proz = (titel: string, k: 'deckungsruecklassProzent' | 'haftruecklassProzent' | 'ustProzent', ph: string) => (
                <label className="pd-feld">{titel}<input className="num" disabled={ro} placeholder={ph} aria-label={titel} defaultValue={a[k]?.replace('.', ',') ?? ''}
                  onBlur={(ev) => set((d) => { d.abrechnung ??= leereAbrechnung(); d.abrechnung[k] = normalizeDecimal(ev.target.value.replace(',', '.')) || undefined; })} /></label>
              );
              const ang = (titel: string, k: 'auftragsreferenz' | 'auftragsdatum' | 'uidAuftraggeber' | 'uidAuftragnehmer', typ = 'text') => (
                <label className="pd-feld">{titel}<input type={typ} disabled={ro} aria-label={titel} value={a.rechnungsangaben?.[k] ?? ''}
                  onChange={(ev) => set((d) => { d.abrechnung ??= leereAbrechnung(); (d.abrechnung.rechnungsangaben ??= {})[k] = leer(ev.target.value); })} /></label>
              );
              return (
                <div className="pd-raster">
                  {ang('Auftragsnummer / Bestellnummer', 'auftragsreferenz')}
                  {ang('Auftragsdatum', 'auftragsdatum', 'date')}
                  <div className="pd-zwei">{ang('UID Auftraggeber', 'uidAuftraggeber')}{ang('UID Auftragnehmer', 'uidAuftragnehmer')}</div>
                  <div className="pd-zwei">{proz('Deckungsrücklass %', 'deckungsruecklassProzent', '0')}{proz('Haftrücklass %', 'haftruecklassProzent', '0')}</div>
                  {proz('Umsatzsteuer %', 'ustProzent', '20')}
                  <p className="small muted">{istAngebot ? 'Weitere Angaben (Bankverbindung, Skonto, Aufschläge/Nachlässe, Preisgleitung) unter Abrechnen › Rechnungsangaben, Haftbriefe.' : 'Diese Angaben gehen beim Erstellen des Auftrags-LV mit und gelten dort für alle Rechnungen.'}</p>
                </div>
              );
            })()}

            {knoten === 'lbKenndaten' && lv.leistungsbuecher.length === 0 && <p className="small muted">Dieses LV verwendet noch kein Leistungsbuch. Die LB-Kenndaten werden beim Übernehmen von Positionen aus einem Leistungsbuch (Ausschreibung) eingetragen.</p>}
            {knoten === 'lbKenndaten' && lv.leistungsbuecher.length > 0 && (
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
