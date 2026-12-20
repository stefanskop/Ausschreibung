import { useEffect, useMemo, useRef, useState } from 'react';
import { useSpaltenbreiten } from './spaltenbreiten';
import { createPortal } from 'react-dom';
import { Menuezeile } from './Aufgabenleiste';
import {
  allePositionen, ausVorlageGenerieren, summenblatt, formatDecimal, kurztextVon, lvEinfuegen, normalizeDecimal, toPlainText,
  type LbAuswahl, type Leistungsverzeichnis, type UebernahmeOptionen,
} from '@ausschreibung/core';
import { api, type LvSummary } from './api';

/**
 * „Ausschreibung“: Positionen aus Vorlageprojekten (Leistungsbücher oder frühere LVs) markieren, Mengen erfassen
 * und ins LV übernehmen. Register 1 – Vorlage, 2 – Positionen, 3 – Optionen wie im Ausschreibungsfenster.
 */
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const lvName = (x: LvSummary) => [x.lvCode, x.lvBezeichnung, x.vorhaben && `(${x.vorhaben})`].filter(Boolean).join(' ') || x.id;
const erste = (t: string, n = 90) => { const z = t.split(/\r?\n/).map((x) => x.trim()).find(Boolean) ?? ''; return z.length > n ? `${z.slice(0, n - 1)}…` : z; };

const VORLAGEN = 'ausschreibung.vorlagen';
const OPTIONEN = 'ausschreibung.uebernahmeoptionen';
const BAUM = 'ausschreibung.vorlagebaum.';
const SCHABLONEN = 'ausschreibung.schablonen';
/** Ausschreibungsschablone: häufig benötigte Positionen eines Vorlageprojekts (Nummer 000–999) */
interface Schablone { nr: string; name: string; vorlageId: string; positionen: string[]; mengen: Record<string, string> }
const schablonenLesen = (): Schablone[] => { try { return JSON.parse(localStorage.getItem(SCHABLONEN) ?? '[]'); } catch { return []; } };
interface Optionen {
  gruppenMarkieren: boolean; kalkulation: boolean; preise: boolean; mengen: boolean; mengenermittlung: boolean; langtexte: boolean;
  vorbemerkungen: boolean; stoffgruppen: boolean; lueckeninhalte: boolean; wesentliche: boolean;
}
const STANDARD: Optionen = { gruppenMarkieren: true, kalkulation: true, preise: true, mengen: true, mengenermittlung: false, langtexte: true, vorbemerkungen: true, stoffgruppen: true, lueckeninhalte: false, wesentliche: false };
const lies = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? { ...d, ...JSON.parse(v) } : d; } catch { return d; } };

type Zeile =
  | { art: 'lg' | 'ulg'; id: string; nr: string; text: string; positionen: string[] }
  | { art: 'gp'; id: string; nr: string; text: string; positionen: string[] }
  | { art: 'pos'; id: string; nr: string; key: string; text: string; gtId: string; einheit?: string; menge?: string; langtext?: string };

type Props = {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  onUebernehmen: (vorlageId: string, auswahl: LbAuswahl[], optionen: UebernahmeOptionen) => Promise<void>;
};

export function Ausschreibung({ lv, schreibrecht, mutate, meldung, onUebernehmen }: Props) {
  const [register, setRegister] = useState<1 | 2 | 3>(1);
  // Gruppennummern voranstellen: übernommene Leistungsgruppen dieser OG/HG zuordnen
  const [ogNr, setOgNr] = useState('');
  const [hgNr, setHgNr] = useState('');
  const [alle, setAlle] = useState<LvSummary[]>([]);
  const [vorlagen, setVorlagen] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(VORLAGEN) ?? '[]'); } catch { return []; } });
  const [aktivId, setAktivId] = useState<string | null>(null);
  const [vorlage, setVorlage] = useState<Leistungsverzeichnis | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [o, setO] = useState<Optionen>(() => lies(OPTIONEN, STANDARD));
  const [offen, setOffen] = useState<Set<string>>(new Set());
  const [markiert, setMarkiert] = useState<Set<string>>(new Set());
  const [mengen, setMengen] = useState<Record<string, string>>({});
  const [suche, setSuche] = useState('');
  const [aktZeile, setAktZeile] = useState(0);
  const anker = useRef<number | null>(null);
  const vorlagenBox = useRef<HTMLDivElement>(null);
  const positionenBox = useRef<HTMLDivElement>(null);
  useSpaltenbreiten(vorlagenBox, 'ausschreibung-vorlagen');
  useSpaltenbreiten(positionenBox, 'ausschreibung-positionen');
  const [busy, setBusy] = useState(false);
  const [nurMarkierte, setNurMarkierte] = useState(false);
  const [langtextAn, setLangtextAn] = useState(false);
  const [dialog, setDialog] = useState<null | 'demarkieren' | 'schablone-oeffnen' | 'schablone-speichern'>(null);
  const [menueSlot, setMenueSlot] = useState<HTMLElement | null>(null);
  useEffect(() => { setMenueSlot(document.getElementById('fenster-menue')); }, []);

  useEffect(() => {
    // Vorlagen: Leistungsbücher und Leistungsverzeichnisse (die LV-Liste enthält keine Leistungsbücher)
    Promise.all([api.list('leistungsbuch').catch(() => []), api.list().catch(() => [])])
      .then(([lbs, lvs]) => setAlle([...lbs, ...lvs].filter((x) => x.id !== lv.id)));
  }, [lv.id]);
  useEffect(() => { localStorage.setItem(VORLAGEN, JSON.stringify(vorlagen)); }, [vorlagen]);
  useEffect(() => { localStorage.setItem(OPTIONEN, JSON.stringify(o)); }, [o]);
  useEffect(() => { if (!aktivId && vorlagen.length) setAktivId(vorlagen[0]!); }, [vorlagen, aktivId]);
  useEffect(() => {
    setVorlage(null); setMarkiert(new Set()); setMengen({}); setOffen(new Set());
    if (!aktivId) return;
    setLaedt(true);
    api.get(aktivId).then((s) => {
      setVorlage(s.lv);
      // zuletzt geöffnete LG/ULG dieser Vorlage wiederherstellen; sonst kleine Vorlagen ganz aufklappen, große nur bis zur LG
      const gemerkt = (() => { try { return JSON.parse(localStorage.getItem(BAUM + aktivId) ?? 'null') as { offen: string[]; zeile?: string } | null; } catch { return null; } })();
      if (gemerkt) { setOffen(new Set(gemerkt.offen)); zeileWiederherstellen.current = gemerkt.zeile ?? null; }
      else if ([...allePositionen(s.lv)].length <= 400) setOffen(new Set(s.lv.leistungsgruppen.flatMap((g) => [g.id, ...g.ulgs.map((u) => u.id)])));
    }).catch((e) => meldung((e as Error).message, true)).finally(() => setLaedt(false));
  }, [aktivId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Baumzustand und aktuelle Zeile je Vorlage merken
  const zeileWiederherstellen = useRef<string | null>(null);
  useEffect(() => {
    if (!vorlage || !aktivId || vorlage.id !== aktivId) return;
    localStorage.setItem(BAUM + aktivId, JSON.stringify({ offen: [...offen], zeile: zeilen[aktZeile]?.id }));
  }, [offen, aktZeile, vorlage, aktivId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const id = zeileWiederherstellen.current;
    if (!id || !vorlage || register !== 2) return;
    const i = zeilen.findIndex((z) => z.id === id);
    zeileWiederherstellen.current = null;
    if (i >= 0) { setAktZeile(i); setTimeout(() => document.querySelector(`.ausschr-tabelle tr[data-zeile="${i}"]`)?.scrollIntoView({ block: 'center' }), 50); }
  }, [vorlage, register]); // eslint-disable-line react-hooks/exhaustive-deps
  const name = (id: string) => { const x = alle.find((a) => a.id === id); return x ? lvName(x) : id; };
  const imLv = useMemo(() => new Set([...allePositionen(lv)].map((k) => k.nr)), [lv]);

  /** Alle Zeilen der Vorlage (ohne Auf-/Zuklappen) */
  const baum = useMemo(() => {
    const out: (Zeile & { eltern: string[] })[] = [];
    if (!vorlage) return out;
    for (const lg of vorlage.leistungsgruppen) {
      const lgPos: string[] = [];
      out.push({ art: 'lg', id: lg.id, nr: lg.nr, text: lg.ueberschrift ?? '', positionen: lgPos, eltern: [] });
      for (const ulg of lg.ulgs) {
        const ulgPos: string[] = [];
        out.push({ art: 'ulg', id: ulg.id, nr: `${lg.nr}${ulg.nr}`, text: ulg.ueberschrift ?? '', positionen: ulgPos, eltern: [lg.id] });
        for (const gt of ulg.grundtexte) {
          const geteilt = gt.positionen.some((p) => p.typ === 'folgeposition');
          const gtPos = gt.positionen.map((p) => p.id);
          lgPos.push(...gtPos); ulgPos.push(...gtPos);
          if (geteilt) out.push({ art: 'gp', id: gt.id, nr: `${lg.nr}${ulg.nr}${gt.nr}`, text: erste(toPlainText(gt.grundtext?.langtext)), positionen: gtPos, eltern: [lg.id, ulg.id] });
          for (const p of gt.positionen) { const nr = `${lg.nr}${ulg.nr}${gt.nr}${p.ftnr ?? ''}`; out.push({ art: 'pos', id: p.id, nr, key: `${nr}${p.mfv ?? ''}`, text: kurztextVon(p), gtId: gt.id, einheit: p.einheit, menge: p.menge, langtext: [toPlainText(gt.grundtext?.langtext), toPlainText(p.langtext)].filter(Boolean).join('\n\n'), eltern: [lg.id, ulg.id] }); }
        }
      }
    }
    return out;
  }, [vorlage]);

  const zeilen = useMemo(() => {
    const q = suche.trim().toLowerCase();
    if (q) {
      // Nummernsuche (z.B. „0102“) vom Anfang der Positionsnummer, sonst Volltext in Nummer und Kurztext
      const nachNr = /^[0-9][0-9a-z]*$/.test(q);
      const treffer = baum.filter((z) => z.art === 'pos' && (nachNr ? z.nr.toLowerCase().startsWith(q) : `${z.nr} ${z.text}`.toLowerCase().includes(q)));
      const ids = new Set(treffer.flatMap((z) => z.eltern));
      return baum.filter((z) => (z.art === 'pos' ? treffer.includes(z) : ids.has(z.id) || (z.art === 'gp' && treffer.some((t) => t.art === 'pos' && t.gtId === z.id)))).slice(0, 3000);
    }
    if (nurMarkierte) return baum.filter((z) => z.art === 'lg' || z.art === 'ulg' ? z.positionen.some((i) => markiert.has(i)) : z.art === 'pos' ? markiert.has(z.id) : z.positionen.some((i) => markiert.has(i))).slice(0, 3000);
    return baum.filter((z) => z.eltern.every((e) => offen.has(e))).slice(0, 3000);
  }, [baum, offen, suche, nurMarkierte, markiert]);

  const markierenAus = (ids: string[], an: boolean) => setMarkiert((m) => { const n = new Set(m); for (const i of ids) (an ? n.add(i) : n.delete(i)); return n; });
  const umschalten = (z: Zeile) => {
    if (!schreibrecht) return;
    if (z.art === 'pos') markierenAus([z.id], !markiert.has(z.id));
    else markierenAus(z.positionen, !z.positionen.every((i) => markiert.has(i)));
  };
  /** Umschalt+Klick bzw. zweites F6: alle Zeilen zwischen Anker und Ziel markieren */
  const bereich = (bis: number) => {
    if (!schreibrecht) return;
    const von = anker.current ?? bis;
    const [a, b] = von < bis ? [von, bis] : [bis, von];
    markierenAus(zeilen.slice(a, b + 1).flatMap((z) => (z.art === 'pos' ? [z.id] : z.positionen)), true);
    anker.current = null;
  };
  const gruppenStatus = (z: Zeile) => {
    if (z.art === 'pos') return markiert.has(z.id) ? 'voll' : '';
    const n = z.positionen.filter((i) => markiert.has(i)).length;
    if (!n) return '';
    if (n === z.positionen.length) return 'voll';
    return o.gruppenMarkieren ? 'teil' : '';
  };
  const klappen = (id: string) => setOffen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const alleAuf = (auf: boolean) => setOffen(auf && vorlage ? new Set(vorlage.leistungsgruppen.flatMap((g) => [g.id, ...g.ulgs.map((u) => u.id)])) : new Set());
  const springe = (richtung: -1 | 1 | 'erste' | 'letzte') => {
    const idx = zeilen.map((z, i) => (gruppenStatus(z) === 'voll' && z.art === 'pos' ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return;
    const ziel = richtung === 'erste' ? idx[0]! : richtung === 'letzte' ? idx[idx.length - 1]! : richtung === 1 ? idx.find((i) => i > aktZeile) ?? idx[0]! : [...idx].reverse().find((i) => i < aktZeile) ?? idx[idx.length - 1]!;
    setAktZeile(ziel);
    document.querySelector(`.ausschr-tabelle tr[data-zeile="${ziel}"]`)?.scrollIntoView({ block: 'nearest' });
  };

  const uebernehmen = async () => {
    // ohne Markierung gilt die aktuelle Zeile (Position bzw. alle Positionen der Gruppe)
    const akt = zeilen[aktZeile];
    const auswahl = markiert.size ? markiert : new Set(akt ? (akt.art === 'pos' ? [akt.id] : akt.positionen) : []);
    if (!vorlage || !aktivId || !auswahl.size) return;
    const jeGt = new Map<string, string[]>();
    for (const z of baum) if (z.art === 'pos' && auswahl.has(z.id)) jeGt.set(z.gtId, [...(jeGt.get(z.gtId) ?? []), z.id]);
    const mengenJePosition: Record<string, string> = {};
    for (const [id, m] of Object.entries(mengen)) { const n = zahl(m); if (n !== undefined && auswahl.has(id)) mengenJePosition[id] = n; }
    setBusy(true);
    try {
      await onUebernehmen(aktivId, [...jeGt].map(([grundtextId, positionIds]) => ({ grundtextId, positionIds })), {
        preise: o.preise, mengen: o.mengen, mengenermittlung: o.mengenermittlung, langtexte: o.langtexte, vorbemerkungen: o.vorbemerkungen,
        kalkulation: o.kalkulation, stoffgruppen: o.stoffgruppen, lueckeninhalte: o.lueckeninhalte, wesentliche: o.wesentliche, mengenJePosition,
        ...(ogNr.trim() ? { obergruppe: ogNr.trim(), hauptgruppe: hgNr.trim() || undefined } : {}),
      });
      setMarkiert(new Set()); setMengen({});
    } catch (e) { meldung((e as Error).message, true); } finally { setBusy(false); }
  };

  const zusammenfuegen = () => {
    if (!vorlage) return;
    let e: ReturnType<typeof lvEinfuegen> | undefined;
    if (mutate((d) => { e = lvEinfuegen(d, vorlage, 'zusammenfuehren'); }))
      meldung(`${e!.positionen} Positionen aus „${name(aktivId!)}“ zusammengefügt${e!.konflikte.length ? `, ${e!.konflikte.length} waren bereits vorhanden` : ''}. Rückgängig mit Strg+Z.`);
  };

  /** Datenaustausch › LV-Mengen bzw. Abrechnungsmengen aus dem Vorlageprojekt übernehmen (markiert die Positionen) */
  const mengenUebernehmen = (art: 'lv' | 'abrechnung') => {
    if (!vorlage) return;
    const quelle = new Map<string, string>();
    if (art === 'lv') { for (const z of baum) if (z.art === 'pos' && z.menge && Number(z.menge)) quelle.set(z.id, z.menge); }
    else {
      const jeKey = new Map(summenblatt(vorlage, { umfang: 'ohne-abgrenzung' }).zeilen.map((x) => [x.key, x.geprueft !== '0.000' ? x.geprueft : x.original]));
      for (const z of baum) if (z.art === 'pos') { const m = jeKey.get(z.key); if (m && Number(m)) quelle.set(z.id, m); }
    }
    if (!quelle.size) { meldung(art === 'lv' ? 'Das Vorlageprojekt enthält keine LV-Mengen.' : 'Das Vorlageprojekt enthält keine Abrechnungsmengen.', true); return; }
    setMengen((m) => { const n = { ...m }; for (const [id, v] of quelle) n[id] = formatDecimal(v, 3); return n; });
    markierenAus([...quelle.keys()], true);
    meldung(`${quelle.size} ${art === 'lv' ? 'LV-Mengen' : 'Abrechnungsmengen'} übernommen und Positionen markiert.`);
  };
  const aktuelle = zeilen[aktZeile];
  const aktuelleUebernehmbar = register === 2 && !!vorlage && !!aktuelle && (aktuelle.art === 'pos' || aktuelle.positionen.length > 0);
  const tasten = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === 'F6' && aktuelle) {
      e.preventDefault();
      // F6 setzt den Bereichsanfang, ein zweites F6 an anderer Stelle markiert den Bereich
      if (anker.current !== null && anker.current !== aktZeile) bereich(aktZeile);
      else { anker.current = aktZeile; umschalten(aktuelle); }
    }
    else if ((e.key === ' ' || (e.key.length === 1 && /[a-z0-9+*]/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey)) && aktuelle) {
      // Eingabe in der Spalte P markiert die Position (Leertaste schaltet um)
      e.preventDefault();
      if (e.key === ' ') umschalten(aktuelle); else if (gruppenStatus(aktuelle) !== 'voll') umschalten(aktuelle);
    }
    else if (e.key === 'F5') { e.preventDefault(); setDialog('demarkieren'); }
    else if (e.key === 'F9') { e.preventDefault(); setLangtextAn((x) => !x); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setAktZeile((i) => Math.min(zeilen.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAktZeile((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && aktuelle) { e.preventDefault(); umschalten(aktuelle); setAktZeile((i) => Math.min(zeilen.length - 1, i + 1)); }
  };
  const fensterMenues = [
    { titel: 'Bearbeiten', punkte: [
      { text: 'Markieren', kurz: 'F6', gesperrt: !schreibrecht || register !== 2 || !aktuelle, onClick: () => aktuelle && umschalten(aktuelle) },
      { text: 'Markierungen löschen …', kurz: 'F5', gesperrt: !markiert.size, onClick: () => setDialog('demarkieren') },
      { text: 'Darüberliegende Gruppen nachmarkieren', onClick: () => { setO({ ...o, gruppenMarkieren: true }); meldung('Darüberliegende Gruppen werden wieder automatisch markiert.'); } },
      { text: 'Positionen übernehmen', trenner: true, gesperrt: !schreibrecht || (!markiert.size && !aktuelleUebernehmbar) || busy, onClick: () => void uebernehmen() },
      { text: 'LV Zusammenfügen', gesperrt: !schreibrecht || !vorlage, onClick: zusammenfuegen },
      { text: 'Gruppennummern voranstellen', trenner: true, onClick: () => { setRegister(3); requestAnimationFrame(() => document.querySelector<HTMLInputElement>('input[aria-label="Obergruppe"]')?.focus()); } },
      { text: 'HG/OG Nummern ändern', onClick: () => window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: 'hgog' })) },
    ] },
    { titel: 'Datenaustausch', punkte: [
      { text: 'LV-Mengen übernehmen', gesperrt: !schreibrecht || !vorlage, onClick: () => mengenUebernehmen('lv') },
      { text: 'Abrechnungsmengen übernehmen', gesperrt: !schreibrecht || !vorlage?.abrechnung?.aufmassblaetter?.length, onClick: () => mengenUebernehmen('abrechnung') },
      { text: 'Mengen aus B2063 importieren', trenner: true, gesperrt: true },
      { text: 'Objektmengen übernehmen', gesperrt: true },
      { text: 'Nemetschek CAD Mengenermittlung importieren', gesperrt: true },
      { text: 'Fehlende Gruppenüberschriften ergänzen', trenner: true, gesperrt: true },
    ] },
    { titel: 'Ansicht', punkte: [
      { text: `${langtextAn ? '✓ ' : ''}LV-Langtext`, kurz: 'F9', onClick: () => setLangtextAn(!langtextAn) },
      { text: `${nurMarkierte ? '✓ ' : ''}Nur markierte Positionen sichtbar`, onClick: () => { setNurMarkierte(!nurMarkierte); setRegister(2); } },
      { text: 'Alle Gruppen aufklappen', trenner: true, onClick: () => alleAuf(true) },
      { text: 'Alle Gruppen zuklappen', onClick: () => alleAuf(false) },
    ] },
    { titel: 'Schablone', punkte: [
      { text: 'Öffnen …', onClick: () => setDialog('schablone-oeffnen') },
      { text: 'Speichern unter …', gesperrt: !markiert.size || !aktivId, onClick: () => setDialog('schablone-speichern') },
    ] },
    { titel: '?', punkte: [
      { text: 'Ausschreibung', onClick: () => meldung('Ausschreibung: im Register 1 Vorlageprojekte wählen, im Register 2 Positionen markieren (F6, Enter oder Menge), im Register 3 die Übernahmeoptionen festlegen.') },
    ] },
  ];
  const schabloneAnwenden = (sc: Schablone) => {
    const anwenden = () => { setMarkiert(new Set(sc.positionen)); setMengen(sc.mengen); setRegister(2); meldung(`Schablone ${sc.nr} „${sc.name}“: ${sc.positionen.length} Positionen markiert.`); };
    if (sc.vorlageId !== aktivId) {
      if (!vorlagen.includes(sc.vorlageId)) setVorlagen([...vorlagen, sc.vorlageId]);
      setAktivId(sc.vorlageId);
      setTimeout(anwenden, 600);
    } else anwenden();
    setDialog(null);
  };

  const haken = (k: keyof Optionen, text: string, eingerueckt = false) => (
    <label className={`inline${eingerueckt ? ' einrueck' : ''}`}><input type="checkbox" checked={o[k]} onChange={(e) => setO({ ...o, [k]: e.target.checked })} /> {text}</label>
  );

  return (
    <main className="ausschreibung">
      {menueSlot && createPortal(<Menuezeile menues={fensterMenues} />, menueSlot)}
      {dialog === 'demarkieren' && <DemarkierenDialog onClose={() => setDialog(null)} onOk={(von, bis) => {
        const ids = baum.filter((z) => z.art === 'pos' && (!von || z.nr >= von) && (!bis || z.nr <= bis.padEnd(z.nr.length, '\uffff'))).map((z) => z.id);
        markierenAus(ids, false);
        setMengen((m) => { const n = { ...m }; for (const i of ids) delete n[i]; return n; });
        setDialog(null);
      }} />}
      {(dialog === 'schablone-oeffnen' || dialog === 'schablone-speichern') && (
        <SchablonenDialog speichern={dialog === 'schablone-speichern'} name={name} onClose={() => setDialog(null)} onOeffnen={schabloneAnwenden}
          neu={aktivId ? { vorlageId: aktivId, positionen: [...markiert], mengen } : undefined} meldung={meldung} />
      )}
      <div className="ausschr-werkzeug">
        <button className="btn small primary" disabled={!schreibrecht || (!markiert.size && !aktuelleUebernehmbar) || busy} onClick={() => void uebernehmen()} title={markiert.size ? 'Markierte Positionen ins LV übernehmen' : 'Aktuelle Position bzw. Gruppe ins LV übernehmen (mehrere: in Spalte P markieren)'}>
          Positionen übernehmen{markiert.size ? ` (${markiert.size})` : ''}
        </button>
        <input className="ausschr-suche" value={suche} onChange={(e) => { setSuche(e.target.value); setRegister(2); }} placeholder="Suchen: Nummer oder Text" aria-label="Positionen suchen" />
        <span className="trenner" />
        <button className="btn tiny" title="Erste markierte" onClick={() => springe('erste')}>⏮</button>
        <button className="btn tiny" title="Vorige markierte" onClick={() => springe(-1)}>◀</button>
        <span className="muted small">{zeilen.length ? `${Math.min(aktZeile + 1, zeilen.length)}/${zeilen.length}` : ''}</span>
        <button className="btn tiny" title="Nächste markierte" onClick={() => springe(1)}>▶</button>
        <button className="btn tiny" title="Letzte markierte" onClick={() => springe('letzte')}>⏭</button>
        <span className="trenner" />
        <button className="btn tiny" title="Alle Gruppen aufklappen" onClick={() => alleAuf(true)}>⊞</button>
        <button className="btn tiny" title="Alle Gruppen zuklappen" onClick={() => alleAuf(false)}>⊟</button>
        <button className="btn tiny" title="Markierungen aufheben" disabled={!markiert.size} onClick={() => { setMarkiert(new Set()); setMengen({}); }}>Markierung aufheben</button>
        {register === 2 && <span className="muted small ausschr-hilfe">{markiert.size ? `${markiert.size} markiert · ` : ''}Mehrfachauswahl: Strg/⌘+Klick, Umschalt+Klick für Bereich, Kästchen in Spalte P</span>}
      </div>
      <div className="ausschr-register">
        {([1, 2, 3] as const).map((r) => (
          <button key={r} className={register === r ? 'aktiv' : ''} onClick={() => setRegister(r)}><u>{r}</u> - {['Vorlage', 'Positionen', 'Optionen'][r - 1]}</button>
        ))}
        {aktivId && <span className="ausschr-vorlage">Vorlageprojekt : {name(aktivId)}</span>}
      </div>

      {register === 1 && (
        <div className="ausschr-inhalt">
          <div className="lvt-box" ref={vorlagenBox}>
            <table className="lvt">
              <thead><tr><th className="lvt-nr" /><th>Projekt</th><th>Art</th><th /></tr></thead>
              <tbody>
                {vorlagen.map((id, i) => (
                  <tr key={id} className={id === aktivId ? 'aktiv-schwarz' : ''} onClick={() => setAktivId(id)} onDoubleClick={() => { setAktivId(id); setRegister(2); }}>
                    <td className="lvt-nr">{i + 1}</td>
                    <td>{name(id)}</td>
                    <td>{alle.find((a) => a.id === id)?.art === 'leistungsbuch' ? 'Leistungsbuch' : 'LV'}</td>
                    <td className="mitte"><button className="btn tiny" title="Aus der Liste entfernen" onClick={(e) => { e.stopPropagation(); setVorlagen(vorlagen.filter((x) => x !== id)); if (aktivId === id) setAktivId(null); }}>✕</button></td>
                  </tr>
                ))}
                <tr>
                  <td className="lvt-nr">{vorlagen.length + 1}</td>
                  <td colSpan={3}>
                    <select value="" aria-label="Vorlageprojekt hinzufügen" onChange={(e) => { const id = e.target.value; if (!id) return; setVorlagen([...vorlagen.filter((x) => x !== id), id]); setAktivId(id); }}>
                      <option value="">– Vorlageprojekt hinzufügen –</option>
                      {!alle.length && <option value="" disabled>Keine Vorlagen vorhanden</option>}
                      <optgroup label="Leistungsbücher">{alle.filter((a) => a.art === 'leistungsbuch').map((a) => <option key={a.id} value={a.id}>{lvName(a)}</option>)}</optgroup>
                      <optgroup label="Leistungsverzeichnisse">{alle.filter((a) => a.art !== 'leistungsbuch').map((a) => <option key={a.id} value={a.id}>{lvName(a)}</option>)}</optgroup>
                    </select>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="ausschr-fuss">
            <button className="btn" disabled={!schreibrecht || !vorlage} onClick={zusammenfuegen} title="Gesamtes Vorlageprojekt in dieses LV einfügen (gleiche Gruppen zusammenführen)"><u>L</u>V Zusammenfügen</button>
            {laedt && <span className="muted small">Vorlage wird geladen …</span>}
          </div>
        </div>
      )}

      {register === 2 && (
        <div className="ausschr-inhalt">
          {!aktivId ? <p className="pad muted">Bitte zuerst im Register „1 - Vorlage“ ein Vorlageprojekt wählen.</p>
            : laedt || !vorlage ? <p className="pad muted">Vorlage wird geladen …</p> : (
            <div className={`ausschr-positionen${langtextAn ? ' mit-langtext' : ''}`}>
            <div className="lvt-box" ref={positionenBox} tabIndex={0} onKeyDown={tasten}>
              <table className="lvt ausschr-tabelle">
                <thead><tr><th className="lvt-nr" /><th className="mitte">+/-</th><th className="lvt-posnr">Pos.Nr.</th><th>Kurztext</th><th className="lvt-gr">GR</th><th className="mitte">P</th><th className="num">LV-Menge</th><th>EH</th></tr></thead>
                <tbody>
                  {zeilen.map((z, i) => {
                    const st = gruppenStatus(z);
                    const vorhanden = z.art === 'pos' && imLv.has(z.nr);
                    return (
                      <tr key={z.id} data-zeile={i} className={`lvt-${z.art === 'ulg' ? 'ulg' : z.art}${i === aktZeile ? ' aktiv' : ''}${vorhanden ? ' ausser' : ''}`} onClick={(e) => {
                        // Mehrfachauswahl wie im Explorer: Strg/⌘+Klick schaltet um, Umschalt+Klick markiert den Bereich
                        if (e.shiftKey) { e.preventDefault(); window.getSelection()?.removeAllRanges(); if (anker.current === null) anker.current = aktZeile; bereich(i); }
                        else if (e.ctrlKey || e.metaKey) {
                          // erste Strg-Auswahl: die bisher aktuelle Zeile gehört mit dazu
                          const vorher = zeilen[aktZeile];
                          if (!markiert.size && vorher && aktZeile !== i && schreibrecht) markierenAus(vorher.art === 'pos' ? [vorher.id] : vorher.positionen, true);
                          anker.current = i; umschalten(z);
                        }
                        else anker.current = i;
                        setAktZeile(i);
                      }} onDoubleClick={() => umschalten(z)} title={vorhanden ? 'Bereits im LV' : 'Mehrfachauswahl: Strg/⌘+Klick, Bereich mit Umschalt+Klick, Kästchen in Spalte P, Doppelklick oder Leertaste'}>
                        <td className="lvt-nr">{i + 1}</td>
                        <td className="mitte">{(z.art === 'lg' || z.art === 'ulg') && !suche && <button className="klapp" onClick={(e) => { e.stopPropagation(); klappen(z.id); }}>{offen.has(z.id) ? '-' : '+'}</button>}</td>
                        <td className="lvt-posnr mono">{z.nr}</td>
                        <td className="lvt-kurz">{z.text}</td>
                        <td className="lvt-gr">{z.art === 'lg' ? 'LG' : z.art === 'ulg' ? 'UG' : z.art === 'gp' ? 'GP' : '--'}</td>
                        <td className={`ausschr-p ${st}`} onClick={(e) => { e.stopPropagation(); setAktZeile(i); if (e.shiftKey && anker.current !== null) bereich(i); else { anker.current = i; umschalten(z); } }} role="checkbox" aria-checked={st === 'voll'} aria-label={`${z.nr} markieren`}><span className="ausschr-kaestchen">{st === 'voll' ? '✓' : st === 'teil' ? '•' : ''}</span></td>
                        <td className="num">
                          {z.art === 'pos' && z.einheit !== undefined && (
                            <input className="ausschr-menge" value={mengen[z.id] ?? (o.mengen && z.menge && Number(z.menge) ? formatDecimal(z.menge, 3) : '')} disabled={!schreibrecht}
                              aria-label={`LV-Menge ${z.nr}`}
                              onChange={(e) => { setMengen({ ...mengen, [z.id]: e.target.value }); if (zahl(e.target.value) && Number(zahl(e.target.value))) markierenAus([z.id], true); }} />
                          )}
                        </td>
                        <td>{z.art === 'pos' ? z.einheit : ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {zeilen.length >= 3000 && <p className="muted small pad">Es werden die ersten 3000 Zeilen gezeigt. Bitte Gruppen zuklappen oder die Suche verwenden.</p>}
            </div>
            {langtextAn && (
              <aside className="ausschr-langtext" aria-label="LV-Langtext">
                <div className="ausschr-langtext-kopf">LV-Langtext{aktuelle ? ` – ${aktuelle.nr}` : ''}<button className="btn tiny" onClick={() => setLangtextAn(false)}>✕</button></div>
                <pre>{aktuelle?.art === 'pos' ? `${aktuelle.text}\n\n${aktuelle.langtext ?? ''}` : aktuelle?.text ?? ''}</pre>
              </aside>
            )}
            </div>
          )}
        </div>
      )}

      {register === 3 && (
        <div className="ausschr-inhalt pad ausschr-optionen">
          <fieldset className="ausschr-gruppennr">
            <legend>Gruppennummern voranstellen</legend>
            <label><input aria-label="Hauptgruppe" maxLength={10} disabled={!ogNr.trim()} value={hgNr} onChange={(e) => setHgNr(e.target.value)} /> Hauptgruppe</label>
            <label><input aria-label="Obergruppe" className="gelb" maxLength={10} value={ogNr} onChange={(e) => setOgNr(e.target.value)} /> Obergruppe</label>
          </fieldset>
          <fieldset>
            <legend>Übernahmeoptionen</legend>
            <div className="zwei-spalten">
              <div>
                {haken('gruppenMarkieren', 'Darüberliegende Gruppen automatisch markieren')}
                {haken('kalkulation', 'Kalkulationsansätze')}
                {haken('preise', 'Preise')}
                {haken('mengen', 'LV-Menge')}
                {haken('mengenermittlung', 'LV-Mengenberechnung')}
                {haken('langtexte', 'Langtexte')}
                {haken('vorbemerkungen', 'Vorbemerkungen neuer Gruppen', true)}
              </div>
              <div>
                {haken('stoffgruppen', 'Stoffgruppen')}
                {haken('lueckeninhalte', 'Lückeninhalte')}
                {haken('wesentliche', 'Markierungen der wesentlichen Positionen')}
              </div>
            </div>
          </fieldset>
          <p className="muted small">Preise, Mengen, Kalkulation und Lückeninhalte werden nur aus Leistungsverzeichnissen übernommen; Leistungsbücher enthalten diese Angaben nicht. In der Spalte „LV-Menge“ erfasste Mengen haben Vorrang.</p>
        </div>
      )}
    </main>
  );
}

function DemarkierenDialog({ onOk, onClose }: { onOk: (von: string, bis: string) => void; onClose: () => void }) {
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog klein" role="dialog" aria-label="Markierungen löschen">
        <header><strong>Markierungen löschen</strong></header>
        <div className="pad stack">
          <p className="small muted">Ohne Grenzen werden die Markierungen aller Positionen entfernt.</p>
          <div className="row"><label>von Position<input value={von} onChange={(e) => setVon(e.target.value.trim())} /></label><label>bis Position<input value={bis} onChange={(e) => setBis(e.target.value.trim())} /></label></div>
        </div>
        <footer className="row end"><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" onClick={() => onOk(von, bis)}>Ok</button></footer>
      </div>
    </div>
  );
}

function SchablonenDialog({ speichern, neu, name, onOeffnen, onClose, meldung }: {
  speichern: boolean; neu?: Omit<Schablone, 'nr' | 'name'>; name: (id: string) => string;
  onOeffnen: (s: Schablone) => void; onClose: () => void; meldung: (t: string, f?: boolean) => void;
}) {
  const [liste, setListe] = useState<Schablone[]>(schablonenLesen);
  const [wahl, setWahl] = useState<string | null>(null);
  const frei = () => { for (let i = 0; i < 1000; i++) { const n = String(i).padStart(3, '0'); if (!liste.some((s) => s.nr === n)) return n; } return ''; };
  const [nr, setNr] = useState(frei);
  const [bez, setBez] = useState('');
  const schreiben = (l: Schablone[]) => { setListe(l); localStorage.setItem(SCHABLONEN, JSON.stringify(l)); };
  const ok = () => {
    if (speichern) {
      if (!neu || !/^\d{1,3}$/.test(nr)) { meldung('Schablonennummer 0 bis 999 angeben.', true); return; }
      const n = nr.padStart(3, '0');
      schreiben([...liste.filter((s) => s.nr !== n), { nr: n, name: bez || `Schablone ${n}`, ...neu }].sort((a, b) => a.nr.localeCompare(b.nr)));
      meldung(`Schablone ${n} gespeichert (${neu.positionen.length} Positionen).`);
      onClose();
    } else { const s = liste.find((x) => x.nr === wahl); if (s) onOeffnen(s); }
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog" role="dialog" aria-label={speichern ? 'Schablone speichern' : 'Schablone öffnen'}>
        <header><strong>{speichern ? 'Schablone speichern unter' : 'Schablone öffnen'}</strong></header>
        <div className="pad stack">
          {speichern && <div className="row"><label>Nummer<input value={nr} onChange={(e) => setNr(e.target.value.trim())} /></label><label>Bezeichnung<input value={bez} onChange={(e) => setBez(e.target.value)} /></label></div>}
          <div className="table-wrap kurz">
            <table className="grid">
              <thead><tr><th>Nr.</th><th>Bezeichnung</th><th>Vorlageprojekt</th><th className="num">Positionen</th><th /></tr></thead>
              <tbody>
                {liste.map((s) => (
                  <tr key={s.nr} className={`clickable${wahl === s.nr ? ' sel' : ''}`} onClick={() => { setWahl(s.nr); if (speichern) { setNr(s.nr); setBez(s.name); } }} onDoubleClick={() => !speichern && onOeffnen(s)}>
                    <td>{s.nr}</td><td>{s.name}</td><td className="muted">{name(s.vorlageId)}</td><td className="num">{s.positionen.length}</td>
                    <td><button className="btn tiny" title="Schablone löschen" onClick={(e) => { e.stopPropagation(); schreiben(liste.filter((x) => x.nr !== s.nr)); }}>✕</button></td>
                  </tr>
                ))}
                {!liste.length && <tr><td colSpan={5} className="muted">Noch keine Schablonen gespeichert.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
        <footer className="row end"><button className="btn" onClick={onClose}>Abbrechen</button><button className="btn primary" disabled={!speichern && !wahl} onClick={ok}>Ok</button></footer>
      </div>
    </div>
  );
}

/** „Stoffgruppen generieren“ bzw. „Einheitspreise generieren“ aus einem Vorlage-LV */
export function VorlageGenerierenDialog({ lv, art, mutate, meldung, onClose }: { lv: Leistungsverzeichnis; art: 'stoffgruppen' | 'einheitspreise' | 'langtexte'; mutate: Props['mutate']; meldung: Props['meldung']; onClose: () => void }) {
  const [liste, setListe] = useState<LvSummary[]>([]);
  const [quelle, setQuelle] = useState('');
  const [ueberschreiben, setUeberschreiben] = useState(false);
  const [von, setVon] = useState('');
  const [bis, setBis] = useState('');
  useEffect(() => {
    Promise.all([art === 'langtexte' ? api.list('leistungsbuch').catch(() => []) : Promise.resolve([]), api.list().catch(() => [])])
      .then(([lbs, lvs]) => setListe([...lbs, ...lvs].filter((x) => x.id !== lv.id && x.art !== 'leistungsbuch' || (art === 'langtexte' && x.id !== lv.id))));
  }, [lv.id, art]);
  const titel = art === 'stoffgruppen' ? 'Stoffgruppen generieren' : art === 'langtexte' ? 'Langtexte generieren' : 'Einheitspreise generieren';
  const was = art === 'stoffgruppen' ? 'Stoffgruppen' : art === 'langtexte' ? 'Langtexte' : 'Einheitspreise';
  const los = async () => {
    try {
      const v = (await api.get(quelle)).lv;
      let r: ReturnType<typeof ausVorlageGenerieren> | undefined;
      if (mutate((d) => { r = ausVorlageGenerieren(d, v, art, { ueberschreiben, von: von.trim() || undefined, bis: bis.trim() || undefined }); })) {
        meldung(`${r!.gesetzt} ${was} übernommen${r!.ohneVorlage ? `, ${r!.ohneVorlage} Positionen ohne passende Vorlage` : ''}. Rückgängig mit Strg+Z.`);
        onClose();
      }
    } catch (e) { meldung((e as Error).message, true); }
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog klein" role="dialog" aria-label={titel}>
        <header><strong>{titel}</strong></header>
        <div className="pad stack">
          <p className="small muted">{art === 'stoffgruppen' ? 'Übernimmt die Stoffgruppe' : art === 'langtexte' ? 'Übernimmt die Langtexte (Grundtext und Folgetext)' : 'Übernimmt Einheitspreis und Preisanteile (bei gleicher Einheit)'} aus gleichnummerigen Positionen des Vorlageprojekts.</p>
          <label>Vorlageprojekt<select value={quelle} onChange={(e) => setQuelle(e.target.value)}>
            <option value="">– LV wählen –</option>
            {liste.map((x) => <option key={x.id} value={x.id}>{lvName(x)}</option>)}
          </select></label>
          <div className="row"><label>Generieren von Position<input aria-label="von Position" value={von} onChange={(e) => setVon(e.target.value)} placeholder="alle" /></label>
            <label>bis Position<input aria-label="bis Position" value={bis} onChange={(e) => setBis(e.target.value)} placeholder="alle" /></label></div>
          <label className="inline"><input type="checkbox" checked={ueberschreiben} onChange={(e) => setUeberschreiben(e.target.checked)} /> {art === 'langtexte' ? 'alle Positionen generieren (vorhandene Langtexte überschreiben)' : 'vorhandene Werte überschreiben'}</label>
        </div>
        <footer className="row end">
          <button className="btn" onClick={onClose}>Abbrechen</button>
          <button className="btn primary" disabled={!quelle} onClick={() => void los()}>Generieren</button>
        </footer>
      </div>
    </div>
  );
}
