import { useEffect, useMemo, useRef, useState } from 'react';
import { useSpaltenbreiten } from './spaltenbreiten';
import {
  addPosition, findPosition, formatDecimal, lvSortieren, lvTabelle, normalizeDecimal, SAMMEL_SPALTEN, spaltenwerteSetzen, zusammenstellung,
  type Leistungsverzeichnis, type LvTabellenZeile, type Position, type SammelSpalte,
} from '@ausschreibung/core';

/**
 * „LV bearbeiten“ als durchgehende Tabelle: Zeilennummer, Pos.-Nr., Kurztext, GR, P, ZZ, V, w, H, LV-Menge, EH,
 * Preisanteile, EP, Positionsbetrag, Ü, LT, M, ZA. Die aktuelle Zeile wird direkt in der Tabelle bearbeitet;
 * Navigation über Werkzeugleiste und Tastatur, Rechnen automatisch oder auf Knopfdruck.
 */
interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  istLb: boolean;
  preisanteile: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  posId: string | null;
  onAuswahl: (z: LvTabellenZeile, ulgId?: string) => void;
  detail: boolean;
  onDetail: () => void;
  rueckgaengig?: () => void;
  wiederherstellen?: () => void;
  kannRueck: boolean;
  kannVor: boolean;
  kopieren: () => void;
  einfuegen: () => void;
  /** Im Standard-Leistungsbuch vergebene Nummern (für neue Z-Positionen gesperrt) */
  lbNummern?: ReadonlySet<string>;
  loeschen: () => void;
  gesperrt: (id: string) => string | undefined;
  /** Prognosemenge erfassen: zusätzliche, editierbare Spalte; übrige Felder gesperrt */
  prognose?: boolean;
}

export type Spaltengruppe = 'kennzeichen' | 'herkunft' | 'menge' | 'preisanteile' | 'uebertrag' | 'markierung' | 'leistungsteil' | 'mengenberechnung';
/** Tabelle › Spalten ein/aus wie im Original */
export const SPALTENGRUPPEN: Record<Spaltengruppe, string> = { kennzeichen: 'PVZZw', herkunft: 'Herkunftskennzeichen', menge: 'Menge + EH', preisanteile: 'Preisanteile', uebertrag: 'Übertrag', markierung: 'Markierung', leistungsteil: 'Leistungsteil', mengenberechnung: 'Mengenberechnung' };
const SPALTEN_STANDARD: Record<Spaltengruppe, boolean> = { kennzeichen: true, herkunft: true, menge: true, preisanteile: true, uebertrag: true, markierung: true, leistungsteil: true, mengenberechnung: false };
const ZEILE_H = 26;
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const d = (v?: string, n = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, n));

export function spaltenLesen(): Record<Spaltengruppe, boolean> {
  try {
    const g = JSON.parse(localStorage.getItem('ausschreibung.lvtabelle.spalten') ?? '{}') as Partial<Record<Spaltengruppe | 'zusatz', boolean>>;
    // frühere Gruppe „Ü, LT, M, ZA“ übernehmen
    const alt = g.zusatz === false ? { uebertrag: false, markierung: false, leistungsteil: false } : {};
    delete g.zusatz;
    return { ...SPALTEN_STANDARD, ...alt, ...g };
  } catch { return { ...SPALTEN_STANDARD }; }
}

export function LvTabelle(p: Props) {
  const { lv, schreibrecht, istLb, preisanteile, mutate, posId } = p;
  const zeilen = useMemo(() => lvTabelle(lv), [lv]);
  const [aktiv, setAktiv] = useState(0);
  const [scroll, setScroll] = useState(0);
  const [hoehe, setHoehe] = useState(600);
  const [auto, setAuto] = useState(() => localStorage.getItem('ausschreibung.lvtabelle.auto') !== '0');
  const [summen, setSummen] = useState(() => zusammenstellung(lv));
  const [spalten, setSpaltenState] = useState(spaltenLesen);
  const [suche, setSuche] = useState('');
  const [nurPreise, setNurPreise] = useState(false);
  const [nurMengen, setNurMengen] = useState(false);
  const [sammel, setSammel] = useState(false);
  const [hinweis, setHinweis] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useSpaltenbreiten(box, 'lvtabelle');
  const sucheRef = useRef<HTMLInputElement>(null);
  const ro = !schreibrecht;
  const pa = preisanteile && !istLb;

  useEffect(() => { if (auto) setSummen(zusammenstellung(lv)); }, [lv, auto]);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro2 = new ResizeObserver(() => setHoehe(el.clientHeight));
    ro2.observe(el);
    return () => ro2.disconnect();
  }, []);
  // Auswahl von außen (z.B. Sprung aus Prüfprotokoll) übernehmen
  useEffect(() => {
    if (!posId) return;
    const i = zeilen.findIndex((z) => z.id === posId);
    if (i >= 0 && i !== aktiv) gehe(i, false);
  }, [posId]);

  const setSpalten = (s: Record<Spaltengruppe, boolean>) => { setSpaltenState(s); localStorage.setItem('ausschreibung.lvtabelle.spalten', JSON.stringify(s)); };
  const lgVon = (i: number) => { for (let j = i; j >= 0; j--) if (zeilen[j]?.art === 'lg') return zeilen[j]!.id; return undefined; };
  const ulgVon = (i: number) => { for (let j = i; j >= 0; j--) if (zeilen[j]?.art === 'ulg') return zeilen[j]!.id; return undefined; };
  const gehe = (i: number, melden = true) => {
    const n = Math.max(0, Math.min(zeilen.length - 1, i));
    setAktiv(n);
    const el = box.current;
    if (el) {
      const top = n * ZEILE_H;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + ZEILE_H * 2 > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight + ZEILE_H * 2;
    }
    if (melden && zeilen[n]) p.onAuswahl(zeilen[n]!, ulgVon(n));
  };
  const z = zeilen[aktiv];
  const seite = Math.max(1, Math.floor(hoehe / ZEILE_H) - 2);

  const posAendern = (id: string, fn: (x: Position) => void) => mutate((dd) => { const k = findPosition(dd, id); if (k) fn(k.pos); });
  const gruppeAendern = (zz: LvTabellenZeile, text: string) => mutate((dd) => {
    for (const lg of dd.leistungsgruppen) {
      if (lg.id === zz.id) { lg.ueberschrift = text; return; }
      for (const u of lg.ulgs) if (u.id === zz.id) { u.ueberschrift = text; return; }
    }
  });
  const neuePosition = () => {
    const ulg = ulgVon(aktiv);
    if (!ulg) return;
    let neu = '';
    mutate((dd) => { for (const lg of dd.leistungsgruppen) for (const u of lg.ulgs) if (u.id === ulg) neu = addPosition(u, istLb ? { menge: undefined, positionsart: undefined } : {}, { lgNr: lg.nr, nummern: p.lbNummern }).pos.id; });
    if (neu) setTimeout(() => { const t = document.querySelector<HTMLElement>(`[data-zeile-id="${neu}"]`); t?.click(); }, 50);
  };
  const suchen = (text: string, abIndex: number) => {
    const t = text.trim().toLowerCase();
    if (!t) return;
    const nachNr = /^[0-9]/.test(t);
    const treffer = (x: LvTabellenZeile) => (nachNr ? x.posNr.toLowerCase().startsWith(t) : x.kurztext.toLowerCase().includes(t));
    const i = zeilen.findIndex((x, j) => j > abIndex && treffer(x));
    const j = i >= 0 ? i : zeilen.findIndex(treffer);
    if (j >= 0) gehe(j);
  };

  // Befehle aus der Menüzeile (Bearbeiten, Tabelle) des LV-Fensters
  const befehlRef = useRef<(b: string) => void>(() => {});
  befehlRef.current = (b: string) => {
    const fokus = document.activeElement as HTMLInputElement | null;
    if (b === 'suchen') sucheRef.current?.focus();
    else if (b === 'zelle-oben') { if (fokus?.tagName === 'INPUT' && fokus.dataset.spalte) wertVonOben(fokus); else setHinweis('Zuerst in die Zelle klicken, in die der Wert der darüberliegenden Zelle kopiert werden soll (F4).'); }
    else if (b === 'kopieren') p.kopieren();
    else if (b === 'einfuegen' && !ro) p.einfuegen();
    else if (b === 'loeschen' && !ro) p.loeschen();
    else if (b === 'pos-einfuegen' && !ro) neuePosition();
    else if (b === 'sammel' && !ro) setSammel(true);
    else if (b === 'nur-preise') { setNurPreise(!nurPreise); setNurMengen(false); }
    else if (b === 'nur-mengen') { setNurMengen(!nurMengen); setNurPreise(false); }
    else if (b === 'sortieren' && !ro) { let n = 0; mutate((dd) => { n = lvSortieren(dd); }); setHinweis(n ? 'LV nach Nummern sortiert.' : 'Das LV war bereits sortiert.'); }
    else if (b.startsWith('spalte:')) { const k = b.slice(7) as Spaltengruppe; setSpalten({ ...spalten, [k]: !spalten[k] }); }
    else if (b === 'optimale-breite') { window.dispatchEvent(new CustomEvent('spaltenbreiten:zuruecksetzen', { detail: 'lvtabelle' })); box.current?.querySelector('table')?.style.removeProperty('width'); setHinweis('Spaltenbreiten an den Inhalt angepasst.'); }
  };
  useEffect(() => {
    const h = (e: Event) => befehlRef.current((e as CustomEvent<string>).detail);
    window.addEventListener('lvtabelle:befehl', h);
    return () => window.removeEventListener('lvtabelle:befehl', h);
  }, []);

  const tasten = (e: React.KeyboardEvent) => {
    const ziel = e.target as HTMLElement;
    const inSelect = ziel.tagName === 'SELECT';
    if (e.key === 'ArrowDown' && !inSelect) { e.preventDefault(); (ziel as HTMLInputElement).blur?.(); gehe(aktiv + 1); fokusGleicheSpalte(ziel); }
    else if (e.key === 'ArrowUp' && !inSelect) { e.preventDefault(); (ziel as HTMLInputElement).blur?.(); gehe(aktiv - 1); fokusGleicheSpalte(ziel); }
    else if (e.key === 'Enter' && ziel.tagName === 'INPUT') { e.preventDefault(); (ziel as HTMLInputElement).blur(); gehe(aktiv + 1); fokusGleicheSpalte(ziel); }
    else if (e.key === 'PageDown') { e.preventDefault(); gehe(aktiv + seite); }
    else if (e.key === 'PageUp') { e.preventDefault(); gehe(aktiv - seite); }
    else if (e.key === 'Home' && e.ctrlKey) { e.preventDefault(); gehe(0); }
    else if (e.key === 'End' && e.ctrlKey) { e.preventDefault(); gehe(zeilen.length - 1); }
    else if (e.key === 'F9') { e.preventDefault(); p.onDetail(); }
    else if (e.key === 'F4' && ziel.tagName === 'INPUT' && (ziel as HTMLInputElement).type !== 'checkbox' && ziel.dataset.spalte) { e.preventDefault(); wertVonOben(ziel as HTMLInputElement); }
    else if (e.key === 'F5' && !ro) { e.preventDefault(); setSammel(true); }
    else if (e.key === 'F2' || e.key === 'F3') { e.preventDefault(); sucheRef.current?.focus(); }
    else if (e.key === 'Insert' && e.altKey && !ro) { e.preventDefault(); neuePosition(); }
    else if (e.key === 'Delete' && e.altKey && !ro) { e.preventDefault(); p.loeschen(); }
    else if (e.key === 'F6') { e.preventDefault(); p.kopieren(); }
    else if (e.key === 'F7' && !ro) { e.preventDefault(); p.einfuegen(); }
  };
  /** F4: Wert der gleichen Spalte aus der Zeile darüber übernehmen */
  const wertVonOben = (input: HTMLInputElement) => {
    const sp = input.dataset.spalte!;
    for (let j = aktiv - 1; j >= 0; j--) {
      const o = zeilen[j]!;
      if (o.art !== 'pos') continue;
      const w: Record<string, string | undefined> = {
        kurztext: o.kurztext, zz: o.zz, v: o.v, menge: d(o.menge, 3), eh: o.einheit, lohn: d(o.lohn), sonstiges: d(o.sonstiges), ep: d(o.ep), lt: o.lt, m: o.m, prognose: d(o.pos?.prognoseMenge, 3),
      };
      input.value = w[sp] ?? '';
      input.blur();
      setTimeout(() => box.current?.querySelector<HTMLInputElement>(`tr.aktiv [data-spalte="${sp}"]`)?.focus(), 0);
      return;
    }
  };
  const fokusGleicheSpalte = (ziel: HTMLElement) => {
    const sp = ziel.dataset.spalte;
    if (sp) setTimeout(() => box.current?.querySelector<HTMLInputElement>(`tr.aktiv [data-spalte="${sp}"]`)?.focus(), 0);
  };

  const von = Math.max(0, Math.floor(scroll / ZEILE_H) - 10);
  const bis = Math.min(zeilen.length, von + Math.ceil(hoehe / ZEILE_H) + 20);
  const sichtbar = zeilen.slice(von, bis);
  const pos = z?.art === 'pos' ? z.pos : undefined;
  const sperre = z ? p.gesperrt(z.id) : undefined;
  const kannPos = !ro && !!pos && !sperre;
  const darfText = kannPos && !nurPreise && !nurMengen && !p.prognose;

  const zelle = (x: LvTabellenZeile, sp: string, wert: string | undefined, setzen: (v: string) => void, opt: { cls?: string; anzeige?: string; num?: boolean; aktivbar?: boolean; breit?: boolean } = {}) => {
    const editierbar = x === z && (opt.aktivbar ?? false);
    if (!editierbar) return <td className={`${opt.cls ?? ''}${opt.num ? ' num' : ''}`}>{opt.anzeige ?? wert ?? ''}</td>;
    return (
      <td className={`${opt.cls ?? ''} edit`}>
        <input key={`${x.id}${sp}${wert ?? ''}`} data-spalte={sp} className={opt.num ? 'num' : ''} defaultValue={opt.num ? d(wert, sp === 'menge' || sp === 'prognose' ? 3 : 2) : wert ?? ''}
          aria-label={`${sp} ${x.posNr}`}
          onBlur={(e) => { const v = e.target.value; const alt = opt.num ? d(wert, sp === 'menge' || sp === 'prognose' ? 3 : 2) : wert ?? ''; if (v !== alt) setzen(v); }} />
      </td>
    );
  };

  return (
    <section className="lv-tabelle" onKeyDown={tasten}>
      <div className="werkzeugleiste-lv" role="toolbar" aria-label="Werkzeugleiste">
        {!ro && <button className="wz" title="Position einfügen (Alt+Einfg)" onClick={neuePosition} disabled={!ulgVon(aktiv)}>＋</button>}
        {!ro && <button className="wz" title="Position löschen (Alt+Entf)" onClick={p.loeschen} disabled={!pos}>✕</button>}
        <button className="wz" title="Position in Zwischenablage kopieren (F6)" onClick={p.kopieren} disabled={!pos}>⧉</button>
        {!ro && <button className="wz" title="Position aus Zwischenablage einfügen (F7)" onClick={p.einfuegen}>⎘</button>}
        <span className="wz-trenner" />
        <input ref={sucheRef} className="wz-suche" placeholder="Suchen: Nummer oder Text (F2/F3)" value={suche} onChange={(e) => setSuche(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); suchen(suche, aktiv); } }} aria-label="Position suchen" />
        <span className="wz-trenner" />
        <button className="wz" title="Erster Datensatz (Strg+Pos1)" onClick={() => gehe(0)}>⏮</button>
        <button className="wz" title="Vorheriger Datensatz" onClick={() => gehe(aktiv - 1)}>◀</button>
        <span className="wz-zaehler" aria-label="Datensatz">{zeilen.length ? aktiv + 1 : 0}/{zeilen.length}</span>
        <button className="wz" title="Nächster Datensatz" onClick={() => gehe(aktiv + 1)}>▶</button>
        <button className="wz" title="Letzter Datensatz (Strg+Ende)" onClick={() => gehe(zeilen.length - 1)}>⏭</button>
        <span className="wz-trenner" />
        {!ro && <button className="wz" title="Rückgängig (Strg+Z)" disabled={!p.kannRueck} onClick={p.rueckgaengig}>↶</button>}
        {!ro && <button className="wz" title="Wiederherstellen (Strg+Y)" disabled={!p.kannVor} onClick={p.wiederherstellen}>↷</button>}
        <span className="wz-trenner" />
        <button className={`wz${p.detail ? ' an' : ''}`} title="Positionsdetail (F9)" onClick={p.onDetail}>▤</button>
        {!ro && !istLb && <button className={`wz${nurPreise ? ' an' : ''}`} title="Nur Preise bearbeiten" onClick={() => { setNurPreise(!nurPreise); setNurMengen(false); }}>€</button>}
        {!ro && !istLb && <button className={`wz${nurMengen ? ' an' : ''}`} title="Nur Mengen bearbeiten" onClick={() => { setNurMengen(!nurMengen); setNurPreise(false); }}>Σ</button>}
        <details className="wz-spalten">
          <summary title="Spalten ein-/ausschalten">Spalten</summary>
          <div>
            {(Object.keys(SPALTENGRUPPEN) as Spaltengruppe[]).filter((k) => !istLb || k === 'herkunft' || k === 'menge').map((k) => (
              <label key={k}><input type="checkbox" checked={spalten[k]} onChange={(e) => setSpalten({ ...spalten, [k]: e.target.checked })} /> {SPALTENGRUPPEN[k]}</label>
            ))}
          </div>
        </details>
        {!ro && !istLb && (
          <details className="wz-spalten">
            <summary title="Weitere Befehle">Extras</summary>
            <div>
              <button className="link" onClick={(e) => { (e.target as HTMLElement).closest('details')!.open = false; setSammel(true); }}>Spaltenwerte eintragen / löschen … (F5)</button>
              <button className="link" onClick={(e) => { (e.target as HTMLElement).closest('details')!.open = false; let n = 0; mutate((dd) => { n = lvSortieren(dd); }); setHinweis(n ? 'LV nach Nummern sortiert.' : 'Das LV war bereits sortiert.'); }}>LV sortieren</button>
            </div>
          </details>
        )}
        {hinweis && <span className="muted small" role="status">{hinweis}</span>}
        {sperre && <span className="muted small">Wird von {sperre} bearbeitet</span>}
      </div>

      <div className="lvt-box" ref={box} tabIndex={0} aria-label="LV-Tabelle" onScroll={(e) => setScroll((e.target as HTMLDivElement).scrollTop)}>
        <table className="lvt">
          <thead>
            <tr>
              <th className="lvt-nr" /><th>Pos.Nr.</th><th className="lvt-kurz">Kurztext</th><th title="Gliederung: LG, UG, GP; -- = Text ohne Menge">GR</th>
              {spalten.kennzeichen && !istLb && <><th title="Positionsart: W = Wahl, E = Eventual">P</th><th title="Zuordnungskennzeichen">ZZ</th><th title="Variante">V</th><th title="wesentliche Position">w</th></>}
              {spalten.herkunft && <th title="Herkunftskennzeichen (Z = frei formuliert)">H</th>}
              {spalten.menge && <>{!istLb && <th className="num">LV-Menge</th>}{p.prognose && <th className="num prognose">Prognosemenge</th>}<th>EH</th></>}
              {!istLb && <>{spalten.preisanteile && pa && <><th className="num">Lohn</th><th className="num">Sonstiges</th></>}<th className="num">Einheitspreis</th><th className="num">Pos. Betrag</th></>}
              {!istLb && <>{spalten.uebertrag && <th title="Übertrag nach dieser Position beim Druck">Ü</th>}{spalten.leistungsteil && <th title="Leistungsteil (Preisgleitung)">LT</th>}{spalten.markierung && <><th title="Markierung A–Z, 0–9">M</th><th title="Zusatzangebot / Nachtrag">ZA</th></>}{spalten.mengenberechnung && <th>Mengenberechnung</th>}</>}
            </tr>
          </thead>
          <tbody>
            {von > 0 && <tr style={{ height: von * ZEILE_H }} aria-hidden />}
            {sichtbar.map((x) => {
              const i = x.zeile - 1;
              const istPos = x.art === 'pos';
              const ed = x === z;
              const textAktiv = ed && !ro && !nurPreise && !nurMengen && (istPos ? !sperre && (x.h === 'Z' || !x.kurztext) : x.art !== 'gp');
              return (
                <tr key={x.id} data-zeile-id={x.id} className={`lvt-${x.art}${ed ? ' aktiv' : ''}${x.ausser ? ' ausser' : ''}`} style={{ height: ZEILE_H }}
                  onClick={(e) => { if (i !== aktiv) gehe(i); if (!(e.target as HTMLElement).closest('input,select')) box.current?.focus({ preventScroll: true }); }} onDoubleClick={() => { if (istPos && !p.detail) p.onDetail(); }}>
                  <td className="lvt-nr">{x.zeile}</td>
                  <td className="mono lvt-posnr">{x.posNr}</td>
                  {zelle(x, 'kurztext', x.kurztext, (v) => { if (istPos) posAendern(x.id, (q) => { q.stichwort = v.trim() || undefined; q.herkunftskennzeichen = 'Z'; }); else gruppeAendern(x, v.trim()); },
                    { cls: `lvt-kurz${x.langtext ? ' mit-lt' : ''}`, aktivbar: textAktiv })}
                  <td className="lvt-gr">{x.gr}</td>
                  {spalten.kennzeichen && !istLb && <>
                    <td className="mitte">{ed && darfText ? (
                      <select data-spalte="p" aria-label={`Positionsart ${x.posNr}`} value={x.p} onChange={(e) => posAendern(x.id, (q) => { q.positionsart = e.target.value === 'W' ? 'wahlposition' : e.target.value === 'E' ? 'eventualposition' : 'normalposition'; })}>
                        <option value="" /><option value="W">W</option><option value="E">E</option>
                      </select>) : x.p}</td>
                    {zelle(x, 'zz', x.zz, (v) => posAendern(x.id, (q) => { q.zz = v.trim().toUpperCase().slice(0, 2) || undefined; }), { cls: 'mitte', aktivbar: darfText })}
                    {zelle(x, 'v', x.v, (v) => posAendern(x.id, (q) => { q.variantennummer = v.trim().slice(0, 1) || undefined; }), { cls: 'mitte', aktivbar: darfText })}
                    <td className="mitte">{ed && darfText
                      ? <input type="checkbox" data-spalte="w" aria-label={`wesentlich ${x.posNr}`} checked={x.w} onChange={(e) => posAendern(x.id, (q) => { q.positionsart = e.target.checked ? 'wesentlicheposition' : 'normalposition'; })} />
                      : x.w ? 'X' : ''}</td>
                  </>}
                  {spalten.herkunft && <td className="mitte">{x.h}</td>}
                  {spalten.menge && <>
                    {!istLb && zelle(x, 'menge', x.menge, (v) => { const n = zahl(v); posAendern(x.id, (q) => { q.menge = n; }); },
                      { num: true, anzeige: x.mengenberechnung ? `${d(x.menge, 3)} ʙ` : d(x.menge, 3), aktivbar: kannPos && !p.prognose && !nurPreise && !x.mengenberechnung && x.einheit !== undefined })}
                    {p.prognose && zelle(x, 'prognose', x.pos?.prognoseMenge, (v) => { const n = v.trim() ? zahl(v) : undefined; posAendern(x.id, (q) => { q.prognoseMenge = n; }); },
                      { num: true, cls: 'prognose', anzeige: d(x.pos?.prognoseMenge, 3), aktivbar: kannPos && x.einheit !== undefined })}
                    {zelle(x, 'eh', x.einheit, (v) => posAendern(x.id, (q) => { q.einheit = v.trim() || undefined; }), { aktivbar: darfText && x.einheit !== undefined })}
                  </>}
                  {!istLb && <>
                    {spalten.preisanteile && pa && <>
                      {zelle(x, 'lohn', x.lohn, (v) => posAendern(x.id, (q) => { q.preisanteilLohn = zahl(v); q.einheitspreis = summe2(q.preisanteilLohn, q.preisanteilSonstiges); }), { num: true, anzeige: d(x.lohn), aktivbar: kannPos && !p.prognose && !nurMengen && x.einheit !== undefined })}
                      {zelle(x, 'sonstiges', x.sonstiges, (v) => posAendern(x.id, (q) => { q.preisanteilSonstiges = zahl(v); q.einheitspreis = summe2(q.preisanteilLohn, q.preisanteilSonstiges); }), { num: true, anzeige: d(x.sonstiges), aktivbar: kannPos && !p.prognose && !nurMengen && x.einheit !== undefined })}
                    </>}
                    {zelle(x, 'ep', x.ep, (v) => posAendern(x.id, (q) => { q.einheitspreis = zahl(v); }), { num: true, anzeige: d(x.ep), aktivbar: kannPos && !p.prognose && !pa && !nurMengen && x.einheit !== undefined })}
                    <td className={`num${x.ausser ? ' muted' : ''}`}>{d(x.betrag)}</td>
                  </>}
                  {!istLb && <>
                    {spalten.uebertrag && <td className="mitte">{ed && darfText ? <input type="checkbox" data-spalte="ue" aria-label={`Übertrag ${x.posNr}`} checked={x.ue} onChange={(e) => posAendern(x.id, (q) => { q.uebertrag = e.target.checked || undefined; })} /> : x.ue ? 'X' : ''}</td>}
                    {spalten.leistungsteil && zelle(x, 'lt', x.lt, (v) => posAendern(x.id, (q) => { q.leistungsteil = v.trim() || undefined; }), { cls: 'mitte', aktivbar: darfText })}
                    {spalten.markierung && <>
                      {zelle(x, 'm', x.m, (v) => posAendern(x.id, (q) => { const m = v.trim().toUpperCase().slice(0, 1); q.markierung = /^[A-Z0-9]$/.test(m) ? m : undefined; }), { cls: 'mitte', aktivbar: darfText })}
                      <td className="mitte small">{x.za}</td>
                    </>}
                    {spalten.mengenberechnung && <td className="lvt-mb" title={x.pos?.mengenermittlung?.map((a) => `${a.text ? `${a.text}: ` : ''}${a.formel}`).join('\n')}>
                      {x.pos?.mengenermittlung?.length ? `${x.pos.mengenermittlung[0]!.formel}${x.pos.mengenermittlung.length > 1 ? ` (+${x.pos.mengenermittlung.length - 1})` : ''}` : ''}
                    </td>}
                  </>}
                </tr>
              );
            })}
            {bis < zeilen.length && <tr style={{ height: (zeilen.length - bis) * ZEILE_H }} aria-hidden />}
          </tbody>
        </table>
      </div>

      <footer className="lvt-fuss">
        <label className="inline"><input type="checkbox" checked={auto} onChange={(e) => { setAuto(e.target.checked); localStorage.setItem('ausschreibung.lvtabelle.auto', e.target.checked ? '1' : '0'); }} /> automatisch rechnen</label>
        <button className="btn" disabled={auto} onClick={() => setSummen(zusammenstellung(lv))}>Rechnen</button>
        <span className="spacer" />
        {!istLb && <span>LV-Summe netto <strong>{formatDecimal(summen.leistungssumme)} EUR</strong>{summen.nachlassBetrag && Number(summen.nachlassBetrag) ? <> · Nachlass {formatDecimal(summen.nachlassBetrag)} · nach Nachlass <strong>{formatDecimal(summen.gesamtpreisNetto)}</strong></> : null}</span>}
      </footer>
      {sammel && <SpaltenwerteDialog lgId={lgVon(aktiv)} ulgId={ulgVon(aktiv)} onClose={() => setSammel(false)}
        anwenden={(sp, wert, bereich) => { let n = 0; mutate((dd) => { n = spaltenwerteSetzen(dd, sp, wert, bereich); }); setHinweis(`${n} Position(en) geändert.`); setSammel(false); }} />}
    </section>
  );
}

function SpaltenwerteDialog({ lgId, ulgId, onClose, anwenden }: {
  lgId?: string; ulgId?: string; onClose: () => void;
  anwenden: (sp: SammelSpalte, wert: string | undefined, bereich: { lgId?: string; ulgId?: string; markierung?: string }) => void;
}) {
  const [spalte, setSpalte] = useState<SammelSpalte>('zz');
  const [wert, setWert] = useState('');
  const [bereich, setBereich] = useState<'alle' | 'lg' | 'ulg' | 'markierung'>('alle');
  const [markierung, setMarkierung] = useState('');
  const zahlSpalte = spalte === 'prognose' || spalte === 'ep';
  const b = () => (bereich === 'lg' ? { lgId } : bereich === 'ulg' ? { ulgId } : bereich === 'markierung' ? { markierung: markierung.trim().toUpperCase() } : {});
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Spaltenwerte">
        <header><strong>Spaltenwerte eintragen / löschen</strong></header>
        <div className="pad formgrid">
          <label>Spalte<select value={spalte} onChange={(e) => setSpalte(e.target.value as SammelSpalte)}>
            {(Object.keys(SAMMEL_SPALTEN) as SammelSpalte[]).map((k) => <option key={k} value={k}>{SAMMEL_SPALTEN[k]}</option>)}
          </select></label>
          <label>Wert{spalte === 'ue' ? <select value={wert} onChange={(e) => setWert(e.target.value)}><option value="">–</option><option value="X">X</option></select>
            : <input value={wert} onChange={(e) => setWert(e.target.value)} className={zahlSpalte ? 'num' : ''} />}</label>
          <label>Bereich<select value={bereich} onChange={(e) => setBereich(e.target.value as typeof bereich)}>
            <option value="alle">Gesamtes LV</option>
            {lgId && <option value="lg">Aktuelle Leistungsgruppe</option>}
            {ulgId && <option value="ulg">Aktuelle Unterleistungsgruppe</option>}
            <option value="markierung">Positionen mit Markierung …</option>
          </select></label>
          {bereich === 'markierung' && <label>Markierung<input value={markierung} maxLength={1} onChange={(e) => setMarkierung(e.target.value)} /></label>}
        </div>
        <footer className="pad row">
          <span className="muted small">Texte ohne Menge bleiben unverändert.</span>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Abbrechen</button>
          <button className="btn danger" onClick={() => anwenden(spalte, undefined, b())}>Werte löschen</button>
          <button className="btn primary" disabled={!wert.trim()} onClick={() => anwenden(spalte, zahlSpalte ? zahl(wert) : wert, b())}>Eintragen</button>
        </footer>
      </div>
    </div>
  );
}

function summe2(a?: string, b?: string): string | undefined {
  if (a === undefined && b === undefined) return undefined;
  const n = (x?: string) => Math.round(Number(x ?? 0) * 100);
  const s = n(a) + n(b);
  return (s / 100).toFixed(2);
}
