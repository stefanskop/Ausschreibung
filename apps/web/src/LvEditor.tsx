import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { a2063Ausgabe, versionsParameter } from './a2063Ausgabe';
import {
  addFolgeposition,
  addLeistungsgruppe,
  addPosition,
  addUnterleistungsgruppe,
  allePositionen,
  lvUmgebung,
  mengenAktualisieren,
  aufzahlungAnlegen,
  einfuegen,
  findPosition,
  findUlg,
  formatDecimal,
  gruppenSummen,
  gruppeAendern,
  gruppeLoeschen,
  kopieren,
  lgSumme,
  loeschen,
  normalizeDecimal,
  positionsbetrag,
  toPlainText,
  ulgSumme,
  umnummerieren,
  variantenzusammenstellung,
  verschieben,
  wahlpositionAnlegen,
  zaehltZurSumme,
  zusammenfuehren,
  zusammenstellung,
  type AusmassVariable,
  type AusmassZeile,
  type RechenUmgebung,
  type Leistungsverzeichnis,
  type Preisstatistik,
  type Position,
  type RichText,
  type Zwischenablage,
  datentraegerPruefen,
  positionsSchluessel,
  type DatentraegerBericht,
  epAufteilen,
  epAusAnteilen,
  hatPreisanteile,
  type LbAuswahl,
  schutzVerletzung,
  abrechnungsmengenUebernehmen,
  type UebernahmeOptionen, PROGNOSE_FELDER, prognoseVon, zNummernKonflikte } from '@ausschreibung/core';
import { api, ApiError, VERBINDUNG, type LvEvent, type LvSummary, type Projekt } from './api';
import { RichTextView } from './RichTextView';
import { RichTextEditor } from './RichTextEditor';
import { darfBearbeiten, useBenutzer } from './App';
import { LeistungsbuchDialog } from './LeistungsbuchDialog';
import { LV_ART_TEXT, ProjektOeffnenDialog } from './ProjektOeffnen';
import { AbrechnenHinweis } from './AbrechnenHinweis';
import { Aufgabenleiste, Menuezeile, type MenuePunkt, PROGRAMMNAME, Titelzeile, type LeistenGruppe } from './Aufgabenleiste';
import { LvTabelle, SPALTENGRUPPEN, spaltenLesen, type Spaltengruppe } from './LvTabelle';
import { QuickInfo, type QuickInfoBereich } from './QuickInfo';
import { LvDruckDialog } from './LvDruckDialog';
import { RechnungDruckDialog } from './RechnungDruckDialog';
import { RechnungsverwaltungDialog } from './RechnungsverwaltungDialog';
import { PreisperiodenDialog } from './PreisperiodenDialog';
import { VersionsverwaltungDialog } from './VersionsverwaltungDialog';
import { ERechnungDialog } from './ERechnungDialog';
import { DirektfakturaDialog, KurzansichtDialog } from './DirektfakturaDialog';
import { beteiligterLesen, decodeXml, exportOnpr, gestellteRechnungEintragen, importFile, isZip, lbPreiseEinlesen, zusatzLvEinlesen } from '@ausschreibung/core';
import { GruppierungDialog } from './GruppierungDialog';
import { PreisspiegelDruckDialog } from './PreisspiegelDruckDialog';
import { PrognoseErfassen } from './PrognoseErfassen';
import { OnlvExportDialog } from './OnlvExportDialog';
import { Projektdaten } from './Projektdaten';
import { SummenblattDruckDialog } from './SummenblattDruckDialog';
import { MassenRechnenDialog } from './MassenRechnenDialog';
import { BieterpreiseErfassen } from './BieterpreiseErfassen';
import { Ausschreibung, VorlageGenerierenDialog } from './Ausschreibung';
import { LvUmrechnenDialog, UmrechnungsprotokollDialog, PruefsummenDialog } from './LvUmrechnenDialog';
import { Planung } from './Planung';
import { Vergabe } from './Vergabe';
import { Vergabeeinheiten } from './Vergabeeinheiten';
import { Preisspeicher } from './Preisspeicher';
import { Abrechnung, type AbrechnungAnsicht } from './Abrechnung';
import { Werkzeuge } from './Werkzeuge';
import { Unternehmer, type UnternehmerTeil } from './Unternehmer';
import { Kalkulation } from './Kalkulation';
import { Bim } from './Bim';
import { AusmassEditor, VariablenEditor } from './Ausmass';

type Auswahl = { lg?: string; ulg?: string };

const PZ_KURZ: Record<string, string> = { normalposition: '', normalposition_einer_variante: '', eventualposition: 'E', wahlposition: 'W', grundposition: 'G' };
const pzText = (p: Position) => `${PZ_KURZ[p.positionsart ?? ''] ?? ''}${p.zz ? ` ${p.zz}${p.variantennummer ? `/${p.variantennummer}` : ''}` : ''}`.trim();
type Teilnehmer = { verbindung: string; name: string; positionen?: string[] };
const ABLAGE_KEY = 'ausschreibung.zwischenablage';
const MAX_HISTORY = 100;

function leseAblage(): Zwischenablage | null {
  try {
    const a = JSON.parse(localStorage.getItem(ABLAGE_KEY) ?? 'null');
    return a?.typ === 'ausschreibung/positionen' ? a : null;
  } catch {
    return null;
  }
}

/** Tastenkürzel nur außerhalb von Eingabefeldern (dort gilt das Rückgängig des Browsers) */
function inEingabe(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  return t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName);
}

export function LvEditor({ id, onClose, onOpen, startEintrag }: { id: string; onClose: () => void; onOpen?: (id: string, start?: string) => void; /** Eintrag der Aufgabenleiste, der nach dem Laden ausgeführt wird (aus der Projektverwaltung) */ startEintrag?: string }) {
  const benutzer = useBenutzer();
  const schreibrecht = darfBearbeiten(benutzer);
  const [lv, setLvState] = useState<Leistungsverzeichnis | null>(null);
  const [anwesend, setAnwesend] = useState<Teilnehmer[]>([]);
  const [verbunden, setVerbunden] = useState(false);
  const [fremdGespeichert, setFremdGespeichert] = useState<{ von?: string; version: number } | null>(null);
  const [lbDialog, setLbDialog] = useState(false);
  const [gruppeDialog, setGruppeDialog] = useState<string | null>(null);
  const [verschiebenDialog, setVerschiebenDialog] = useState(false);
  const [version, setVersion] = useState(0);
  const startAusgefuehrt = useRef(false);
  // Befehle aus Fenstermenüs (Aufmaßblattverzeichnis, AMBL bearbeiten): Einträge der Aufgabenleiste oder Sonderbefehle
  const befehlRef = useRef<(b: string) => void>(() => {});
  useEffect(() => {
    const h = (e: Event) => befehlRef.current((e as CustomEvent<string>).detail);
    window.addEventListener('lveditor:befehl', h);
    return () => window.removeEventListener('lveditor:befehl', h);
  }, []);
  const [oeffnen, setOeffnen] = useState(false);
  const [pruefsummen, setPruefsummen] = useState(false);
  /** Projektstadien: alle LVs desselben Bauvorhabens */
  const [stadien, setStadien] = useState<LvSummary[]>([]);
  useEffect(() => {
    api.list().then((alle) => {
      const ich = alle.find((x) => x.id === id);
      setStadien(ich?.projektId ? alle.filter((x) => x.projektId === ich.projektId && x.art !== 'leistungsbuch') : ich ? [ich] : []);
    }).catch(() => {});
  }, [id]);
  const [dirty, setDirty] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; fehler?: boolean } | null>(null);
  const [auswahl, setAuswahl] = useState<Auswahl>({});
  const [posId, setPosId] = useState<string | null>(null);
  const [pruefung, setPruefung] = useState<DatentraegerBericht | null>(null);
  const [markiert, setMarkiert] = useState<Set<string>>(new Set());
  const anker = useRef<string | null>(null);
  const [ansicht, setAnsicht] = useState<'quickinfo' | 'tabelle' | 'lv' | 'ausschreibung' | 'prognose' | 'bieterpreise' | 'zusammenstellung' | 'vergabe' | 'vergabeeinheiten' | 'preisspeicher' | 'kalkulation' | 'abrechnung' | 'bim' | 'werkzeuge' | 'unternehmer' | 'planung' | 'abrechnen-hinweis'>('tabelle');
  /** Ausschreibungs-LV: gewählter Abrechnen-Eintrag, der im Auftrags-LV ausgeführt wird */
  const [abrZiel, setAbrZiel] = useState<{ id: string; text: string }>({ id: 'quick-abrechnen', text: 'Quick Info' });
  const [qiBereich, setQiBereich] = useState<QuickInfoBereich>('ausschreiben');
  const [prognoseModus, setPrognoseModus] = useState(false);
  const [rechnungDruck, setRechnungDruck] = useState(false);
  const [rechnungsverwaltung, setRechnungsverwaltung] = useState(false);
  const [preisperioden, setPreisperioden] = useState<'perioden' | 'gruppen' | null>(null);
  const [direktfaktura, setDirektfaktura] = useState(false);
  const [versionenOffen, setVersionenOffen] = useState(false);
  const [eRechnung, setERechnung] = useState<{ nr: number; art?: string } | null>(null);
  const [kurzansichtOffen, setKurzansichtOffen] = useState(false);
  const [psDruck, setPsDruck] = useState(false);
  const [gruppierungOffen, setGruppierungOffen] = useState(false);
  // „Grundeinstellungen Preisvergleich“ öffnet wie im Original die Projektdaten-Seite Preisvergleich (Bieterdaten)
  const [stammAuf, setStammAuf] = useState(0);
  const [onlvExport, setOnlvExport] = useState(false);
  const [projektdatenOffen, setProjektdatenOffen] = useState<false | true | 'allgemein' | 'kenndaten'>(false);
  const [sbDruck, setSbDruck] = useState(false);
  const [amblDruck, setAmblDruck] = useState(false);
  const [massenRechnen, setMassenRechnen] = useState(false);
  const [umrechnen, setUmrechnen] = useState<null | 'prozent' | 'waehrung'>(null);
  const [umProtokoll, setUmProtokoll] = useState(false);
  const [generieren, setGenerieren] = useState<null | 'stoffgruppen' | 'einheitspreise' | 'langtexte'>(null);
  const [druckDialog, setDruckDialog] = useState<null | { preise?: boolean; kurz?: boolean; mengenberechnung?: boolean }>(null);
  const [detailAn, setDetailAn] = useState(() => localStorage.getItem('ausschreibung.lvtabelle.detail') === '1');
  const [abrAnsicht, setAbrAnsicht] = useState<AbrechnungAnsicht | undefined>();
  const [unTeil, setUnTeil] = useState<UnternehmerTeil | undefined>();
  const [preise, setPreise] = useState<Record<string, Preisstatistik> | null>(null);
  const [suche, setSuche] = useState('');
  const [projekte, setProjekte] = useState<Projekt[]>([]);
  const istLb = lv?.art === 'leistungsbuch';

  // Rückgängig/Wiederherstellen: unveränderliche Zustände in Stapeln
  const lvRef = useRef<Leistungsverzeichnis | null>(null);
  // Nummern der Standard-Leistungsbücher: neue Z-Positionen dürfen sie nicht verwenden
  const [lbNummern, setLbNummern] = useState<ReadonlySet<string>>();
  useEffect(() => { api.lbNummern().then((r) => setLbNummern(new Set(r.nummern))).catch(() => setLbNummern(undefined)); }, [id]);
  // Z-Positionen mit einer im Leistungsbuch vergebenen Nummer (z.B. nach Kurztextänderung einer Standardposition) melden
  const zKonflikte = useMemo(() => (lv && lbNummern?.size && !istLb ? zNummernKonflikte(lv, lbNummern) : []), [lv, lbNummern, istLb]);
  const zKonfliktSchluessel = zKonflikte.join(',');
  useEffect(() => {
    if (zKonflikte.length) setMeldung({ fehler: true, text: `${zKonflikte.length} frei formulierte Position(en) mit einer Nummer aus dem Standard-Leistungsbuch: ${zKonflikte.slice(0, 5).join(', ')}${zKonflikte.length > 5 ? ' …' : ''}. Bitte die ULG umnummerieren (Z-Positionen erhalten dabei freie Nummern).` });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zKonfliktSchluessel]);
  lvRef.current = lv;
  const vergangen = useRef<Leistungsverzeichnis[]>([]);
  const zukunft = useRef<Leistungsverzeichnis[]>([]);
  const [, rerender] = useState(0);

  /** Zuletzt vom Server geladener/gespeicherter Stand (Basis für das Zusammenführen) */
  const basisRef = useRef<Leistungsverzeichnis | null>(null);

  const setLv = (v: Leistungsverzeichnis) => {
    basisRef.current = structuredClone(v);
    vergangen.current = [];
    zukunft.current = [];
    setLvState(v);
  };

  useEffect(() => { localStorage.setItem('ausschreibung.letztesLv', id); }, [id]);
  const neuLaden = useCallback(async () => {
    const s = await api.get(id);
    setLv(s.lv);
    setVersion(s.version);
    setDirty(false);
    setFremdGespeichert(null);
  }, [id]);

  useEffect(() => {
    neuLaden().catch((e) => setMeldung({ text: e.message, fehler: true }));
    api.projekte().then(setProjekte).catch(() => {});
  }, [neuLaden]);

  // Live: Anwesenheit und Speichern durch andere
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const versionRef = useRef(version);
  versionRef.current = version;
  useEffect(() => {
    const es = api.events(id);
    es.onmessage = (m) => {
      const ev = JSON.parse(m.data) as LvEvent;
      if (ev.typ === 'anwesend') {
        setAnwesend(ev.teilnehmer.filter((t) => t.verbindung !== VERBINDUNG));
        setVerbunden(ev.teilnehmer.some((t) => t.verbindung === VERBINDUNG));
      }
      else if (ev.typ === 'gespeichert' && ev.verbindung !== VERBINDUNG && ev.version > versionRef.current) {
        if (!dirtyRef.current) {
          neuLaden().then(() => setMeldung({ text: `${ev.von ?? 'Jemand'} hat das LV gespeichert – aktualisiert.` }));
        } else setFremdGespeichert({ von: ev.von, version: ev.version });
      } else if (ev.typ === 'geloescht') setMeldung({ text: `${ev.von ?? 'Jemand'} hat dieses LV gelöscht.`, fehler: true });
    };
    es.onerror = () => setVerbunden(false);
    return () => es.close();
  }, [id, neuLaden]);

  /** Änderung auf einer Kopie ausführen; der alte Stand wandert auf den Rückgängig-Stapel. */
  const mutate = useCallback((fn: (draft: Leistungsverzeichnis) => void): boolean => {
    const cur = lvRef.current;
    if (!cur) return false;
    const draft = structuredClone(cur);
    try {
      fn(draft);
      const verletzt = schutzVerletzung(cur, draft);
      if (verletzt) throw new Error(`${verletzt} Der Schutz lässt sich unter „Allgemeine Projektdaten“ aufheben.`);
    } catch (e) {
      setMeldung({ text: (e as Error).message, fehler: true });
      return false;
    }
    vergangen.current.push(cur);
    if (vergangen.current.length > MAX_HISTORY) vergangen.current.shift();
    zukunft.current = [];
    lvRef.current = draft;
    setLvState(draft);
    setDirty(true);
    return true;
  }, []);

  const rueckgaengig = useCallback(() => {
    const prev = vergangen.current.pop();
    if (!prev || !lvRef.current) return;
    zukunft.current.push(lvRef.current);
    lvRef.current = prev;
    setLvState(prev);
    setDirty(true);
    rerender((x) => x + 1);
  }, []);

  const wiederherstellen = useCallback(() => {
    const next = zukunft.current.pop();
    if (!next || !lvRef.current) return;
    vergangen.current.push(lvRef.current);
    lvRef.current = next;
    setLvState(next);
    setDirty(true);
    rerender((x) => x + 1);
  }, []);

  /** Holt den neuesten Serverstand und führt die eigenen Änderungen hinein (Drei-Wege-Merge). */
  const zusammenfuehrenMitServer = useCallback(async () => {
    const cur = lvRef.current, basis = basisRef.current;
    if (!cur || !basis) return null;
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r));
    const s = await api.get(id);
    const r = zusammenfuehren(basis, lvRef.current ?? cur, s.lv);
    vergangen.current.push(lvRef.current ?? cur);
    zukunft.current = [];
    basisRef.current = structuredClone(s.lv);
    lvRef.current = r.lv;
    versionRef.current = s.version;
    setLvState(r.lv);
    setVersion(s.version);
    setDirty(true);
    setFremdGespeichert(null);
    return r;
  }, [id]);

  const konfliktText = (r: NonNullable<Awaited<ReturnType<typeof zusammenfuehrenMitServer>>>) => {
    const teile: string[] = [];
    if (r.konflikte.length) {
      const liste = r.konflikte.slice(0, 5).map((k) => k.bezeichnung).join(', ');
      teile.push(`${r.konflikte.length} Konflikt(e): ${liste}${r.konflikte.length > 5 ? ' …' : ''} – dort gilt der Stand des anderen Benutzers (bzw. Ihre Änderung, wenn er das Element gelöscht hat). Ihr Stand ist mit „Rückgängig“ wiederherstellbar.`);
    }
    teile.push(...r.hinweise);
    return teile.join(' ');
  };

  const speichern = useCallback(async (): Promise<boolean> => {
    const aktuell = lvRef.current;
    if (!aktuell) return false;
    // Offenen Editor zuerst übernehmen (blur)
    (document.activeElement as HTMLElement | null)?.blur?.();
    await new Promise((r) => setTimeout(r));
    const sichern = async () => {
      const stand = lvRef.current ?? aktuell;
      const s = await api.save(stand, versionRef.current);
      basisRef.current = structuredClone(stand);
      versionRef.current = s.version;
      setVersion(s.version);
      setDirty(false);
    };
    try {
      await sichern();
      setMeldung({ text: 'Gespeichert' });
      return true;
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) {
        setMeldung({ text: (e as Error).message, fehler: true });
        return false;
      }
    }
    // Jemand anderer hat inzwischen gespeichert: zusammenführen
    try {
      const r = await zusammenfuehrenMitServer();
      if (!r) return false;
      if (r.konflikte.length || r.hinweise.length) {
        setMeldung({ text: `Zusammengeführt, aber noch nicht gespeichert. ${konfliktText(r)} Bitte prüfen und erneut speichern.`, fehler: true });
        return false;
      }
      await sichern();
      setMeldung({ text: `Ihre Änderungen wurden mit dem neueren Stand zusammengeführt und gespeichert (${r.uebernommen} Änderung(en)).` });
      return true;
    } catch (e) {
      setMeldung({ text: (e as Error).message, fehler: true });
      return false;
    }
  }, [zusammenfuehrenMitServer]);

  // --- Positionssperren ----------------------------------------------------
  /** Positionen, die gerade andere bearbeiten: posId → Name */
  const fremdeSperren = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of anwesend) for (const p of t.positionen ?? []) m.set(p, t.name);
    return m;
  }, [anwesend]);
  useEffect(() => {
    if (!schreibrecht || !verbunden) return;
    const t = setTimeout(() => { api.sperre(id, posId ? [posId] : []).catch(() => {}); }, 150);
    return () => clearTimeout(t);
  }, [id, posId, verbunden, schreibrecht]);
  const gesperrt = (ids: string[]) => {
    const g = ids.filter((x) => fremdeSperren.has(x));
    if (g.length) setMeldung({ text: `${g.length} Position(en) werden gerade von ${[...new Set(g.map((x) => fremdeSperren.get(x)))].join(', ')} bearbeitet.`, fehler: true });
    return g.length > 0;
  };

  // --- Auswahl, Zwischenablage ------------------------------------------
  const ausgewaehlt = () => (markiert.size ? [...markiert] : posId ? [posId] : []);

  const aktionKopieren = useCallback(() => {
    if (!lvRef.current) return;
    const ids = markiert.size ? [...markiert] : posId ? [posId] : [];
    if (!ids.length) return;
    const ablage = kopieren(lvRef.current, ids);
    localStorage.setItem(ABLAGE_KEY, JSON.stringify(ablage));
    const n = ablage.grundtexte.reduce((a, g) => a + g.positionen.length, 0);
    setMeldung({ text: `${n} Position(en) kopiert. Ziel-ULG wählen und „Einfügen“ (Strg+V) – auch in einem anderen LV.` });
    rerender((x) => x + 1);
  }, [markiert, posId]);

  const aktionEinfuegen = useCallback(() => {
    const ablage = leseAblage();
    if (!ablage) return setMeldung({ text: 'Die Zwischenablage ist leer.', fehler: true });
    if (!auswahl.ulg) return setMeldung({ text: 'Bitte zuerst links die Ziel-Unterleistungsgruppe auswählen.', fehler: true });
    let neu: string[] = [];
    if (mutate((d) => { const f = findUlg(d, auswahl.ulg!); if (f) neu = einfuegen(f.ulg, ablage, { lgNr: f.lg.nr, lbNummern }); })) {
      setMarkiert(new Set(neu));
      setPosId(neu[0] ?? null);
      setMeldung({ text: `${neu.length} Position(en) eingefügt.` });
    }
  }, [auswahl.ulg, mutate, lbNummern]);

  const aktionLoeschen = useCallback(() => {
    const ids = markiert.size ? [...markiert] : posId ? [posId] : [];
    if (!ids.length || gesperrt(ids) || !confirm(`${ids.length} Position(en) löschen?`)) return;
    mutate((d) => { loeschen(d, ids); });
    setMarkiert(new Set());
    setPosId(null);
  }, [markiert, posId, mutate, fremdeSperren]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 's') { e.preventDefault(); speichern(); return; }
      if (mod && e.key.toLowerCase() === 'p' && ansicht === 'tabelle') { e.preventDefault(); { const c = lvRef.current; if (c) setPruefung(datentraegerPruefen(c)); } return; }
      if (e.key === 'F2' && e.shiftKey && ansicht === 'tabelle') { e.preventDefault(); setAnsicht('lv'); return; }
      if (!schreibrecht || inEingabe(e) || (ansicht !== 'lv' && ansicht !== 'tabelle')) return;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); rueckgaengig(); }
      else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); wiederherstellen(); }
      else if (mod && e.key.toLowerCase() === 'c') { e.preventDefault(); aktionKopieren(); }
      else if (mod && e.key.toLowerCase() === 'v' && !istLb) { e.preventDefault(); aktionEinfuegen(); }
      else if (e.key === 'Delete' && !istLb) { e.preventDefault(); aktionLoeschen(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [speichern, rueckgaengig, wiederherstellen, aktionKopieren, aktionEinfuegen, aktionLoeschen, schreibrecht, ansicht, istLb]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const zeilen = useMemo(() => {
    if (!lv) return [];
    const q = suche.trim().toLowerCase();
    return [...allePositionen(lv)].filter((k) => {
      if (auswahl.ulg && k.ulg.id !== auswahl.ulg) return false;
      if (auswahl.lg && k.lg.id !== auswahl.lg) return false;
      if (q) {
        const hay = `${k.nr} ${k.pos.stichwort ?? ''} ${k.pos.stichwortKurz ?? ''} ${toPlainText(k.pos.langtext)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [lv, auswahl, suche]);

  const umgebung = useMemo(() => (lv ? lvUmgebung(lv) : {}), [lv]);
  if (!lv) return <div className="start-main">{meldung ? <div className="error">{meldung.text}</div> : 'Lade …'}</div>;

  const aktuell = posId ? findPosition(lv, posId) : undefined;
  const zs = zusammenstellung(lv);
  const anzahlZ = [...allePositionen(lv)].filter((k) => k.pos.herkunftskennzeichen === 'Z').length;
  const varianten = ansicht === 'zusammenstellung' ? variantenzusammenstellung(lv) : [];
  const exp = (f: 'onlv' | 'onlb' | 'xlsx' | 'pdf' | 'docx' | 'x81' | 'x83' | 'x84' | 'x86' | 'ausmass-pdf', q = '') => {
    if (f === 'onlv' || f === 'x81' || f === 'x83' || f === 'x84' || f === 'x86') {
      // Prüfung vor dem Datenträger-Export: bei Fehlern Protokoll zeigen und nachfragen
      const b = datentraegerPruefen(lv);
      const fehler = b.meldungen.filter((m) => m.stufe === 'fehler');
      if (fehler.length) {
        setPruefung(b);
        if (!confirm(`Die Prüfung vor dem Export meldet ${fehler.length} Fehler:\n\n${fehler.slice(0, 8).map((m) => `${m.ort ?? ''} ${m.text}`).join('\n')}${fehler.length > 8 ? '\n…' : ''}\n\nTrotzdem exportieren? (Das Prüfprotokoll bleibt eingeblendet.)`)) return;
      }
    }
    if (dirty) setMeldung({ text: 'Hinweis: Export verwendet den zuletzt gespeicherten Stand.', fehler: true });
    const mitVersion = f === 'onlv' || f === 'onlb' ? `${q}${q ? '&' : '?'}${versionsParameter()}` : q;
    window.open(api.exportUrl(lv.id, f, mitVersion), '_blank');
  };

  /** Zur Position (Schlüssel wie „011202A“) springen */
  const springen = (ort: string) => {
    const key = ort.replace(/\s/g, '');
    const k = [...allePositionen(lv)].find((x) => positionsSchluessel(x.nr, x.pos.mfv) === key);
    if (!k) return;
    setAnsicht(ansicht === 'lv' ? 'lv' : 'tabelle'); setAuswahl({}); setSuche(''); setPosId(k.pos.id); setMarkiert(new Set([k.pos.id]));
  };

  const mengenermittlungAendern = (z: AusmassZeile[]) => posId && mutate((d) => {
    const k = findPosition(d, posId);
    if (!k) return;
    k.pos.mengenermittlung = z.length ? z : undefined;
    mengenAktualisieren(d);
  });
  const variablenAendern = (v: AusmassVariable[]) => mutate((d) => { d.ausmassVariablen = v.length ? v : undefined; mengenAktualisieren(d); });
  const updatePos = (patch: Partial<Position>) => posId && mutate((d) => { const k = findPosition(d, posId); if (k) Object.assign(k.pos, patch); });
  const updateGrundtext = (langtext: RichText) => posId && mutate((d) => {
    const k = findPosition(d, posId);
    if (!k) return;
    k.gt.grundtext = { ...(k.gt.grundtext ?? {}), langtext };
    // Geänderter Standardtext ist nicht mehr standardisiert
    k.gt.grundtext.herkunftskennzeichen = 'Z';
    for (const p of k.gt.positionen) p.herkunftskennzeichen = 'Z';
  });

  const ulgAktiv = auswahl.ulg ? findUlg(lv, auswahl.ulg) : undefined;
  const klickZeile = (e: React.MouseEvent, pid: string) => {
    if (e.shiftKey && anker.current) {
      const ids = zeilen.map((z) => z.pos.id);
      const [a = 0, b = 0] = [ids.indexOf(anker.current), ids.indexOf(pid)].sort((x, y) => x - y);
      setMarkiert(new Set(ids.slice(a, b + 1)));
    } else if (e.ctrlKey || e.metaKey) {
      const next = new Set(markiert.size ? markiert : posId ? [posId] : []);
      if (next.has(pid)) next.delete(pid); else next.add(pid);
      setMarkiert(next);
      anker.current = pid;
    } else {
      setMarkiert(new Set([pid]));
      anker.current = pid;
    }
    setPosId(pid);
  };
  const anzahlMarkiert = ausgewaehlt().length;
  const ablageVorhanden = !!leseAblage();

  // Aufgabenleiste und Menüzeile: nach Arbeitsbereichen (Ausschreiben, Vergeben, Kalkulieren, Abrechnen, Verwalten)
  type Ansicht = typeof ansicht;
  const zeige = (a: Ansicht, abr?: AbrechnungAnsicht) => () => { setAnsicht(a); if (abr) setAbrAnsicht(abr); };
  const unternehmer = (t: UnternehmerTeil) => () => { setAnsicht('unternehmer'); setUnTeil(t); };
  const unAktiv = (t: UnternehmerTeil) => ansicht === 'unternehmer' && (unTeil ?? 'angebot') === t;
  const istAusschreibung = lv.art === 'ausschreibungs-lv', istAngebot = lv.art === 'angebots-lv';
  const drucken = (f: Parameters<typeof api.exportUrl>[1], q = '') => () => {
    if (dirty) setMeldung({ text: 'Hinweis: Druck verwendet den zuletzt gespeicherten Stand.', fehler: true });
    const mitVersion = f === 'onlv' || f === 'onlb' ? `${q}${q ? '&' : '?'}${versionsParameter()}` : q;
    window.open(api.exportUrl(lv.id, f, mitVersion), '_blank');
  };
  /** Datei auswählen und als XML-Text lesen */
  const dateiLesen = async (accept: string, fn: (text: string, name: string) => void) => {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = accept;
    inp.onchange = async () => {
      const f = inp.files?.[0]; if (!f) return;
      try {
        const bytes = new Uint8Array(await f.arrayBuffer());
        if (isZip(bytes)) throw new Error('Bitte die Datei vorher entpacken.');
        fn(decodeXml(bytes), f.name);
      } catch (e) { setMeldung({ text: (e as Error).message, fehler: true }); }
    };
    inp.click();
  };
  const einlesenStart = () => { if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return; onClose(); window.setTimeout(() => window.dispatchEvent(new CustomEvent('ausschreibung:start', { detail: 'einlesen' })), 150); };
  const abrMengen = (mitBerechnung: boolean) => {
    if (!confirm(`Die LV-Mengen werden durch die geprüften Mengen aus den Aufmaßblättern ersetzt${mitBerechnung ? ' (mit den Ansätzen als Mengenberechnung)' : ''}. Fortfahren?`)) return;
    let r = { geaendert: 0, ohneAufmass: 0 };
    if (mutate((d) => { r = abrechnungsmengenUebernehmen(d, { mengenberechnung: mitBerechnung }); }))
      setMeldung({ text: `${r.geaendert} LV-Mengen aus den Aufmaßblättern übernommen${r.ohneAufmass ? `, ${r.ohneAufmass} Positionen ohne Aufmaß unverändert` : ''}. Rückgängig mit Strg+Z.` });
  };
  const vorlageUebernehmen = async (lbId: string, auswahl: LbAuswahl[], optionen: UebernahmeOptionen) => {
    let v = version;
    if (dirty) { const s = await api.save(lv, version); v = s.version; }
    const r = await api.uebernahme(lv.id, lbId, auswahl, v, optionen);
    setLv(r.lv); setVersion(r.version); setDirty(false);
    const mitMengen = optionen.mengen || optionen.mengenermittlung || Object.keys(optionen.mengenJePosition ?? {}).length;
    setMeldung({ text: `${r.ergebnis.neuePositionen.length} Position(en) übernommen${r.ergebnis.bereitsVorhanden.length ? `, ${r.ergebnis.bereitsVorhanden.length} waren bereits vorhanden` : ''}${mitMengen ? '.' : '. Bitte Mengen eintragen.'}` });
  };
  const alsLeistungsbuch = async () => {
    const kennung = prompt('Kennung des neuen Leistungsbuchs (1–6 Zeichen, z.B. SKB)');
    if (!kennung) return;
    const bezeichnung = prompt('Bezeichnung', `Eigene Texte ${kennung.toUpperCase()}`);
    if (!bezeichnung) return;
    try {
      if (dirty) await speichern();
      await api.alsLeistungsbuch(lv.id, { kennung, bezeichnung });
      setMeldung({ text: `Leistungsbuch LB-${kennung.toUpperCase()} angelegt (Startseite → Leistungsbücher).` });
    } catch (e) {
      setMeldung({ text: (e as Error).message, fehler: true });
    }
  };
  const ein = (id: string, text: string, onClick: () => void, aktiv = false, titel?: string) => ({ id, text, onClick, aktiv, titel });
  const schliessen = () => { if (!dirty || confirm('Ungespeicherte Änderungen verwerfen?')) onClose(); };
  const quick = (b: QuickInfoBereich) => ein(`quick-${b}`, 'Quick Info', () => { setAnsicht('quickinfo'); setQiBereich(b); }, ansicht === 'quickinfo' && qiBereich === b, 'Kennzahlen und Stand auf einen Blick');
  const letzteRechnung = lv.abrechnung?.rechnungen.reduce((m, r) => Math.max(m, r.nr), 0) ?? 0;
  const leiste: LeistenGruppe[] = [
    { id: 'ausschreiben', titel: istLb ? 'Leistungsbuch' : 'Ausschreiben', symbol: '▤', eintraege: [
      quick('ausschreiben'),
      ein('projektdaten', 'Allgemeine Projektdaten', () => setProjektdatenOffen(true), !!projektdatenOffen),
      ...(!istLb ? [ein('ausschreibung', 'Ausschreibung', zeige('ausschreibung'), ansicht === 'ausschreibung', 'Positionen aus Leistungsbüchern und Vorlageprojekten übernehmen')] : []),
      ein('tabelle', istLb ? 'Leistungsbuch bearbeiten' : 'LV bearbeiten', () => { setAnsicht('tabelle'); setPrognoseModus(false); }, ansicht === 'tabelle' && !prognoseModus, 'Tabellenansicht mit allen Spalten (F9: Positionsdetail)'),
      ein('lv', 'LV-Explorer', zeige('lv'), ansicht === 'lv', 'Gliederungsbaum, Positionsliste und Detail nebeneinander'),
      ...(!istLb ? [ein('prognose', 'Prognosemenge erfassen', () => { setAnsicht('prognose'); setPrognoseModus(false); }, ansicht === 'prognose', 'Erwartete Mengen für Preisspiegel und Kostenprognose')] : []),
      ...(!istLb ? [ein('zusammenstellung', 'Zusammenstellung', zeige('zusammenstellung'), ansicht === 'zusammenstellung')] : []),
      ...(!istLb ? [ein('preisspeicher', 'Preise aus Preisspeicher', zeige('preisspeicher'), ansicht === 'preisspeicher', 'Preise aus früheren Angeboten und Aufträgen, auf den heutigen Preisstand umgerechnet')] : []),
      ein('drucken', istLb ? 'Leistungsbuch drucken' : 'LV drucken', () => setDruckDialog({})),
      ...(istAusschreibung ? [
        ein('preisvergleich', 'Preisvergleich bearbeiten', zeige('bieterpreise'), ansicht === 'bieterpreise', 'Bieterpreise je Bieter erfassen'),
        ein('preisspiegel', 'Preisvergleich drucken', () => setPsDruck(true)),
        ein('vergabeeinheiten', 'Vergabeeinheiten', zeige('vergabeeinheiten'), ansicht === 'vergabeeinheiten', 'Gesamt-LV auf Pakete aufteilen; Budget, Vergabesumme und Rest je Paket'),
        ein('ps-grund', 'Grundeinstellungen Preisvergleich', () => { zeige('vergabe')(); setStammAuf((n) => n + 1); }, ansicht === 'vergabe', 'Bieter, Angebote einlesen, Preisspiegel, Wertung, Vergabevermerk'),
      ] : []),
      ein('pruefen', 'Datenträger prüfen', () => setPruefung(datentraegerPruefen(lv)), false, 'Prüfprotokoll nach ÖNORM A 2063'),
    ] },
    ...(istAngebot ? [{ id: 'abrechnen', titel: 'Abrechnen', symbol: '▮', eintraege: [
      quick('abrechnen'),
      ein('verzeichnis', 'Aufmaßblattverzeichnis', zeige('abrechnung', 'verzeichnis'), ansicht === 'abrechnung' && abrAnsicht === 'verzeichnis'),
      ein('blaetter', 'AMBL bearbeiten', zeige('abrechnung', 'blaetter'), ansicht === 'abrechnung' && abrAnsicht === 'blaetter'),
      ein('korrigieren', 'AMBL korrigieren', zeige('abrechnung', 'verzeichnis'), false, 'Im Aufmaßblattverzeichnis das Blatt wählen und mit F3 zur Korrektur öffnen'),
      ein('ambl-druck', 'AMBL drucken', () => setAmblDruck(true), false, 'Blätter eingrenzen, Prüfstatus und Preise wählen'),
      ein('summenblatt', 'Summenblatt drucken', () => setSbDruck(true)),
      ein('rechnung-druck', 'Rechnung drucken', () => setRechnungDruck(true), false, 'Rechnung mit Druckoptionen, als E-Rechnung oder ÖNORM-Datenträger'),
      ein('rechnungen', 'Rechnungen, Regie, Nachträge', zeige('abrechnung', 'rechnungen'), ansicht === 'abrechnung' && (abrAnsicht ?? 'rechnungen') === 'rechnungen'),
      ein('vergleich', 'Mengenvergleich', zeige('abrechnung', 'vergleich'), ansicht === 'abrechnung' && abrAnsicht === 'vergleich'),
      ein('tarif', 'Tarifrechnungen', zeige('abrechnung', 'tarif'), ansicht === 'abrechnung' && abrAnsicht === 'tarif'),
      ein('kostensplit', 'Kostensplit', zeige('abrechnung', 'kostensplit'), ansicht === 'abrechnung' && abrAnsicht === 'kostensplit', 'Rechnungen auf Kostenträger oder Bauteile aufteilen'),
      ein('einstellungen', 'Rechnungsangaben, Haftbriefe', zeige('abrechnung', 'einstellungen'), ansicht === 'abrechnung' && abrAnsicht === 'einstellungen'),
      ein('mobil', 'Aufmaß mobil erfassen', () => window.open(`?mobil=${lv.id}`, '_blank'), false, 'Erfassung am Handy auf der Baustelle; funktioniert auch ohne Netz'),
    ] }] : istAusschreibung ? [{ id: 'abrechnen', titel: 'Abrechnen', symbol: '▮', eintraege: ([
      ['quick-abrechnen', 'Quick Info'], ['verzeichnis', 'Aufmaßblattverzeichnis'], ['blaetter', 'AMBL bearbeiten'], ['korrigieren', 'AMBL korrigieren'],
      ['ambl-druck', 'AMBL drucken'], ['summenblatt', 'Summenblatt drucken'], ['rechnung-druck', 'Rechnung drucken'], ['rechnungen', 'Rechnungen, Regie, Nachträge'],
    ] as const).map(([id, text]) => ein(id, text, () => { setAbrZiel({ id, text }); setAnsicht('abrechnen-hinweis'); }, ansicht === 'abrechnen-hinweis' && abrZiel.id === id,
      'Abgerechnet wird im Auftrags-LV: hier erstellen oder öffnen')) }] : []),
    { id: 'verwalten', titel: 'Verwalten', symbol: 'T', eintraege: [
      quick('verwalten'),
      ein('uebersicht', 'Projektverwaltung', schliessen, false, 'Zurück zur Projekt- und LV-Übersicht'),
      ein('oeffnen', 'Projekt öffnen', () => (onOpen ? setOeffnen(true) : schliessen()), false, 'Anderes Projekt öffnen'),
      ein('exit', 'Programmende Exit', schliessen, false, 'Projekt schließen'),
      ein('lb-einlesen', 'A2063 LB einlesen', einlesenStart),
      ein('lv-einlesen', 'A2063 LV einlesen', einlesenStart),
      ...(istAngebot ? [ein('preise', 'Preise ausgeben (ONLV)', () => setOnlvExport(true), false, 'Angebots-LV mit Preisen als ÖNORM-A-2063-Datenträger')] : []),
      ein('onlv', istLb ? 'Leistungsbuch erstellen (ONLB)' : 'A2063 LV erstellen', () => (istLb ? exp('onlb') : setOnlvExport(true))),
      ...(istAngebot ? [{ ...ein('onre', 'A2063 AR/RE erstellen', drucken('onre'), false, lv.abrechnung?.rechnungen.length ? 'Abrechnungsdatenträger (ONRE)' : 'Noch keine Rechnung angelegt'), gesperrt: !lv.abrechnung?.rechnungen.length }] : []),
      ...(!istLb ? [ein('werkzeuge', 'Werkzeuge', zeige('werkzeuge'), ansicht === 'werkzeuge', 'Zusammenführen, Umrechnen, Listen, Teil-LV')] : []),
    ] },
    { id: 'verknuepfen', titel: 'Verknüpfen', symbol: '↱', eintraege: [
      ein('links', 'Diverse Internetlinks', () => window.dispatchEvent(new CustomEvent('ausschreibung:adressliste', { detail: { art: 'internet' } })), false, 'Eigene Internetadressen verwalten und aufrufen'),
      ein('mails', 'Diverse E-Mailadressen', () => window.dispatchEvent(new CustomEvent('ausschreibung:adressliste', { detail: { art: 'email', mail: lv.kenndaten.auftraggeber ? beteiligterLesen(lv.kenndaten.auftraggeber).email : undefined } })), false, 'Eigene E-Mail-Adressen verwalten, Nachricht erstellen'),
      ein('docx', 'Externe Textverarbeitung', () => exp('docx'), false, 'LV als Word-Datei öffnen'),
      ein('xlsx', 'Externe Tabellenkalkulation', () => exp('xlsx'), false, 'LV als Excel-Datei öffnen'),
      ...(!istLb ? [ein('gaeb', 'GAEB-Datenträger (DA 83)', () => exp('x83'))] : []),
    ] },
    ...(!istLb ? [{ id: 'kalkulieren', titel: 'Kalkulieren', symbol: '∑', eintraege: [
      ein('kalkulation', 'Kalkulation', zeige('kalkulation'), ansicht === 'kalkulation'),
      ein('unternehmer', 'Angebot und Nachunternehmer', unternehmer('angebot'), unAktiv('angebot') || unAktiv('nu'), 'Angebotsbearbeitung, Nachunternehmer-Anfragen'),
      ein('stundenvorgabe', 'Stundenvorgabe', unternehmer('stunden'), unAktiv('stunden')),
      ein('planung', 'Leistungs- und Mittelplanung', zeige('planung'), ansicht === 'planung'),
      ein('bim', 'BIM-Mengen', zeige('bim'), ansicht === 'bim'),
    ] }] : []),
    ...(!istLb ? [{ id: 'controlling', titel: 'Controlling', symbol: '%', eintraege: [
      ein('sollist', 'Soll-Ist und Leistungsbewertung', unternehmer('controlling'), unAktiv('controlling')),
      ein('bas', 'Stundenkontrolle (BAS)', unternehmer('bas'), unAktiv('bas'), 'BAS-Vergleich und Stundennachkalkulation'),
    ] }] : []),
  ];
  const geh = (id: string) => leiste.flatMap((g) => g.eintraege).find((x) => x.id === id);
  // Fenstertitel wie im Original: „[Leistungsverzeichnis (EUR)]“, sonst der aktive Eintrag
  const aktiverEintrag = leiste.flatMap((g) => g.eintraege).find((x) => x.aktiv);
  const fensterTitel = ansicht === 'abrechnung' && abrAnsicht === 'verzeichnis' ? 'Aufmaßblattverzeichnis - Abrechnungs- und Korrekturmodus'
    : ansicht === 'abrechnung' && abrAnsicht === 'blaetter' ? 'AMBL bearbeiten'
    : ansicht === 'tabelle' || ansicht === 'lv' ? `${istLb ? 'Leistungsbuch' : 'Leistungsverzeichnis'} (${lv.kenndaten.waehrung ?? 'EUR'})`
    : aktiverEintrag ? (aktiverEintrag.id.startsWith('quick') ? 'Quick Info' : aktiverEintrag.text) : 'Leistungsverzeichnis';
  befehlRef.current = (b: string) => {
    if (b === 'massen-rechnen') setMassenRechnen(true);
    else if (b === 'abr-mengen') abrMengen(false);
    else if (b === 'abr-mengen-mb') abrMengen(true);
    else if (b === 'rueckgaengig') rueckgaengig();
    else if (b === 'wiederherstellen') wiederherstellen();
    else if (b === 'hgog') setGruppierungOffen(true);
    else if (b === 'rechnungsverwaltung') setRechnungsverwaltung(true);
    else if (b === 'direktfaktura') setDirektfaktura(true);
    else if (b === 'preisperioden') setPreisperioden('perioden');
    else if (b === 'indexgruppen') setPreisperioden('gruppen');
    else if (b === 'versionen') setVersionenOffen(true);
    else if (b === 'kurzansicht') setKurzansichtOffen(true);
    else geh(b)?.onClick();
  };
  if (startEintrag && !startAusgefuehrt.current) {
    startAusgefuehrt.current = true;
    const e = geh(startEintrag);
    if (e) queueMicrotask(e.onClick);
  }
  const punkt = (id: string, text?: string) => { const x = geh(id); return x ? { text: text ?? x.text, onClick: x.onClick } : null; };
  const lvAktion = ansicht === 'lv' || ansicht === 'tabelle';
  type MenueDef = { titel: string; punkte: (MenuePunkt | null | false | undefined)[] };
  const alleMenues = ([
    { titel: 'Projekt', punkte: [
      schreibrecht && !!onOpen && { text: 'Neues Projekt', onClick: async () => {
        if (dirty && !confirm('Ungespeicherte Änderungen verwerfen?')) return;
        const n = await api.create({ lvCode: '01', vorhaben: lv.kenndaten.vorhaben ?? 'Neues Bauvorhaben', lvBezeichnung: 'Neues LV', projektId: stadien.find((x) => x.id === lv.id)?.projektId });
        onOpen?.(n.lv.id, 'projektdaten');
      } },
      !!onOpen && { text: 'Öffnen', onClick: () => setOeffnen(true) },
      { text: 'Schließen', onClick: schliessen },
      { text: 'Speichern', kurz: 'Strg+S', gesperrt: !schreibrecht || !dirty, onClick: () => void speichern() },
      { text: 'Projektverwaltung', trenner: true, onClick: schliessen },
      { text: 'Versionsverwaltung', onClick: () => setVersionenOffen(true) },
      { text: 'Projektstadien', trenner: true, unter: [
        ...stadien.map((x) => ({ text: `${x.id === lv.id ? '✓ ' : ''}${x.lvCode ?? ''} ${x.lvBezeichnung ?? ''} (${LV_ART_TEXT[x.art] ?? x.art})`, gesperrt: x.id === lv.id || !onOpen,
          onClick: () => { if (!dirty || confirm('Ungespeicherte Änderungen verwerfen?')) onOpen?.(x.id); } })),
        { text: 'Projektstadien verwalten', trenner: stadien.length > 0, onClick: schliessen },
      ] },
    ] },
    { titel: 'Bearbeiten', punkte: [
      istLb ? { text: 'Allgemeine Projektdaten', onClick: () => setProjektdatenOffen(true) } : { text: 'Allgemeine Projektdaten', unter: [
        { text: 'Ausschreibung', onClick: () => setProjektdatenOffen('allgemein') },
        { text: 'Leistungsverzeichnis', onClick: () => setProjektdatenOffen('kenndaten') },
        istAusschreibung && { text: 'Preisvergleich', onClick: () => { zeige('vergabe')(); setStammAuf((n) => n + 1); } },
      ] },
      !istLb && { text: 'Ausschreibung', trenner: true, unter: [
        punkt('ausschreibung'),
        { text: 'Fehlerprotokoll', onClick: () => setPruefung(datentraegerPruefen(lv)) },
        { text: 'HG/OG Nummern ändern …', onClick: () => setGruppierungOffen(true) },
        { text: 'Langtexte generieren', trenner: true, gesperrt: !schreibrecht, onClick: () => setGenerieren('langtexte') },
        { text: 'Stoffgruppen generieren', gesperrt: !schreibrecht, onClick: () => setGenerieren('stoffgruppen') },
        punkt('preisspeicher'),
        { text: 'Einheitspreise generieren', gesperrt: !schreibrecht, onClick: () => setGenerieren('einheitspreise') },
      ] },
      { text: istLb ? 'Leistungsbuch' : 'Leistungsverzeichnis', trenner: istLb, unter: [
        punkt('tabelle'), punkt('lv'), punkt('prognose'), punkt('zusammenstellung'),
        { text: 'Rückgängig', kurz: 'Strg+Z', trenner: true, gesperrt: !schreibrecht || !vergangen.current.length, onClick: rueckgaengig },
        { text: 'Wiederherstellen', kurz: 'Strg+Y', gesperrt: !schreibrecht || !zukunft.current.length, onClick: wiederherstellen },
        { text: 'Kopieren', kurz: 'Strg+C', trenner: true, gesperrt: !lvAktion || !anzahlMarkiert, onClick: aktionKopieren },
        { text: 'Einfügen', kurz: 'Strg+V', gesperrt: !lvAktion || !schreibrecht || !ablageVorhanden, onClick: aktionEinfuegen },
        { text: 'Löschen', kurz: 'Entf', gesperrt: !lvAktion || !schreibrecht || !anzahlMarkiert, onClick: aktionLoeschen },
      ] },
      istAusschreibung && { text: 'Preisvergleich', unter: [punkt('preisvergleich'), punkt('ps-grund'), punkt('vergabeeinheiten')] },
      istAngebot && { text: 'Abrechnung', trenner: true, unter: [punkt('verzeichnis'), punkt('blaetter'), punkt('rechnungen'), punkt('kostensplit'), { text: 'Rechnungsverwaltung', onClick: () => setRechnungsverwaltung(true) }, { text: 'Direktfaktura', onClick: () => setDirektfaktura(true) }, { text: 'Preisperioden bestimmen', onClick: () => setPreisperioden('perioden') }, { text: 'Indexgruppen festlegen', onClick: () => setPreisperioden('gruppen') }, punkt('vergleich'), punkt('tarif'), punkt('einstellungen'), punkt('mobil')] },
      !istLb && { text: 'Kalkulation und Controlling', trenner: !istAngebot, unter: [punkt('kalkulation'), punkt('unternehmer'), punkt('stundenvorgabe'), punkt('planung'), punkt('bim'), punkt('sollist'), punkt('bas')] },
    ] },
    { titel: 'Anzeigen', punkte: [
      !istLb && { text: 'LV Übersicht', onClick: zeige('zusammenstellung') },
      { text: 'LV Prüfsummen', onClick: () => setPruefsummen(true) },
      !istLb && { text: 'LV Umrechnungsprotokoll', onClick: () => setUmProtokoll(true) },
      istAngebot && { text: 'Rechnung', trenner: true, onClick: () => setKurzansichtOffen(true) },
    ] },
    !istLb && { titel: 'Rechnen', punkte: [
      { text: 'Leistungsverzeichnis umrechnen', unter: [
        { text: 'Prozent-/Pauschalumrechnung …', onClick: () => setUmrechnen('prozent') },
        { text: 'Währungsumrechnung …', onClick: () => setUmrechnen('waehrung') },
      ] },
      istAngebot && { text: 'Abrechnung …', gesperrt: !schreibrecht || !lv.abrechnung?.aufmassblaetter?.length, onClick: () => setMassenRechnen(true) },
    ] },
    { titel: 'Drucken', punkte: [
      !istLb && { text: 'Ausschreibung', unter: [
        { text: 'LV Fehlerprotokoll', onClick: () => setPruefung(datentraegerPruefen(lv)) },
        { text: 'Lückentexte', onClick: drucken('liste-pdf', '?art=luecken') },
        { text: 'Schuttmassenberechnung', onClick: drucken('liste-pdf', '?art=schutt') },
        { text: 'Wesentliche Positionen', onClick: drucken('liste-pdf', '?art=wesentlich') },
        { text: 'Zusatzpositionen', onClick: drucken('liste-pdf', '?art=zusatz') },
        istAusschreibung && { text: 'Niederschrift Angebotsöffnung', trenner: true, onClick: drucken('oeffnungsprotokoll-pdf') },
      ] },
      { text: istLb ? 'Leistungsbuch' : 'Leistungsverzeichnis', unter: [
        { text: 'Drucken …', onClick: () => setDruckDialog({}) },
        { text: 'Langtext', trenner: true, onClick: () => setDruckDialog({ kurz: false }) },
        { text: 'Kurztext', onClick: () => setDruckDialog({ kurz: true }) },
        !istLb && { text: 'Mit Preisen', onClick: () => setDruckDialog({ preise: true }) },
        !istLb && { text: 'Mengenermittlung (PDF)', trenner: true, onClick: () => exp('ausmass-pdf') },
      ] },
      istAusschreibung && { text: 'Preisvergleich', unter: [
        { text: 'Preisvergleich …', onClick: () => setPsDruck(true) },
        { text: 'Angebotsprotokoll', onClick: drucken('oeffnungsprotokoll-pdf') },
        { text: 'ABC-Analyse (Excel)', onClick: drucken('abc-xlsx') },
        { text: 'Abweichungsanalyse', onClick: drucken('abweichung-pdf') },
        { text: 'Anmerkungen', onClick: () => window.open(api.exportUrl(lv.id, 'liste-pdf', '?art=anmerkungen'), '_blank') },
        { text: 'Alternative Varianten', onClick: drucken('varianten-pdf') },
        { text: 'Idente Positionen in HG/OG', onClick: drucken('idente-pdf', lv.gruppierung?.obergruppen.length ? '?hgog=1' : '') },
        { text: 'Preisspiegel nach LG-Summen', trenner: true, onClick: drucken('preisspiegel-lg-pdf') },
        { text: 'Vergabevermerk', onClick: drucken('vergabevermerk-pdf') },
      ] },
      istAngebot && { text: 'Abrechnung', trenner: true, unter: [
        { text: 'Aufmaßblätter (PDF)', onClick: drucken('aufmassblaetter-pdf') },
        { text: 'Summenblatt …', onClick: () => setSbDruck(true) },
      ] },
      istAngebot && { text: 'Rechnung …', onClick: () => setRechnungDruck(true) },
    ] },
    { titel: 'Datenaustausch', punkte: [
      { text: 'A2063 Leistungsbeschreibung einlesen', onClick: einlesenStart },
      { text: 'A2063 Leistungsbeschreibung exportieren', gesperrt: !istLb, onClick: () => exp('onlb') },
      { text: 'A2063 Preis von LB-Preisdatenträger einlesen', trenner: true, gesperrt: !schreibrecht, onClick: () => void dateiLesen('.onpr,.xml', (text) => {
        let r: ReturnType<typeof lbPreiseEinlesen> | undefined;
        if (mutate((d) => { r = lbPreiseEinlesen(d, text); })) setMeldung({ text: `${r!.zugeordnet} Preise übernommen${r!.kopf.preisherausgeber ? ` (${r!.kopf.preisherausgeber})` : ''}${r!.unbekannt.length ? `, ${r!.unbekannt.length} Positionen nicht im ${istLb ? 'LB' : 'LV'}: ${r!.unbekannt.slice(0, 5).join(', ')}${r!.unbekannt.length > 5 ? ' …' : ''}` : ''}. Rückgängig mit Strg+Z.`, fehler: !r!.zugeordnet });
      }) },
      { text: 'A2063 LB-Preisdatenträger exportieren', onClick: () => {
        const blob = new Blob([exportOnpr(lv, { version: a2063Ausgabe() })], { type: 'application/xml' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `${lv.kenndaten.lvCode ?? 'LB'}.onpr`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      } },
      { text: 'A2063 Leistungsverzeichnis einlesen', trenner: true, onClick: einlesenStart },
      { text: 'A2063 Leistungsverzeichnis exportieren …', gesperrt: istLb, onClick: () => setOnlvExport(true) },
      { text: 'A2063 Zusatz- bzw. Vertragsanpassungs LV einlesen', gesperrt: !istAngebot || !schreibrecht, onClick: () => void dateiLesen('.onlv,.xml', (text, name) => {
        let r: ReturnType<typeof zusatzLvEinlesen> | undefined;
        const quelle = importFile(name, text);
        if (mutate((d) => { r = zusatzLvEinlesen(d, quelle); })) setMeldung({ text: r!.positionen ? `${r!.positionen} Positionen als Nachtrag ${r!.nachtrag.nr} „${r!.nachtrag.bezeichnung}“ eingefügt${r!.vorhanden.length ? `, ${r!.vorhanden.length} waren bereits im LV` : ''}. Rückgängig mit Strg+Z.` : 'Das Zusatz-LV enthält keine neuen Positionen.', fehler: !r!.positionen });
      }) },
      { text: 'A2063 Abrechnungsdatenträger einlesen', trenner: true, gesperrt: !istAngebot || !schreibrecht, onClick: () => { setAnsicht('abrechnung'); setAbrAnsicht('rechnungen'); setTimeout(() => document.querySelector<HTMLInputElement>('input[accept=".onre,.xml"]')?.click(), 120); } },
      { text: 'A2063 Abrechnungsdatenträger exportieren', gesperrt: !istAngebot || !lv.abrechnung?.rechnungen.length, onClick: drucken('onre') },
      { text: 'Weitere Formate', trenner: true, unter: [
        !istLb && { text: 'GAEB X83 (Angebotsaufforderung)', onClick: () => exp('x83') },
        !istLb && { text: 'GAEB X81 (Leistungsbeschreibung)', onClick: () => exp('x81') },
        !istLb && { text: istAngebot ? 'GAEB X84 (Angebotsabgabe)' : 'GAEB X86 (mit Preisen)', onClick: () => exp(istAngebot ? 'x84' : 'x86') },
        istAngebot && { text: 'GAEB X86 (Auftrag)', onClick: () => exp('x86') },
        { text: 'Excel (XLSX)', trenner: !istLb, onClick: () => exp('xlsx') },
        { text: 'PDF Langtext', onClick: () => exp('pdf') },
        { text: 'PDF Kurztext', onClick: () => exp('pdf', '?kurz=1') },
        !istLb && { text: 'PDF mit Preisen', onClick: () => exp('pdf', '?preise=1') },
        { text: 'Word (DOCX)', onClick: () => exp('docx') },
        !istLb && { text: 'Word mit Preisen', onClick: () => exp('docx', '?preise=1') },
        !istLb && { text: 'Mengenermittlung (PDF)', onClick: () => exp('ausmass-pdf') },
      ] },
      istAngebot && schreibrecht && { text: 'Abrechnungsmengen übernehmen', trenner: true, gesperrt: !lv.abrechnung?.aufmassblaetter?.length, onClick: () => abrMengen(false) },
      istAngebot && schreibrecht && { text: 'Abrechnungsmengen in LV-Mengenberechnung übernehmen', gesperrt: !lv.abrechnung?.aufmassblaetter?.length, onClick: () => abrMengen(true) },
      !istLb && schreibrecht && { text: 'Als eigenes Leistungsbuch speichern …', trenner: true, onClick: () => void alsLeistungsbuch() },
    ] },
    { titel: 'Extras', punkte: [
      { text: 'Adressverwaltung', gesperrt: true },
      { text: 'Dokumentverwaltung', gesperrt: true },
      { text: 'Textbausteine', gesperrt: true },
      { text: 'Datenaustausch', trenner: true, unter: [] },
      !istLb && { text: 'Optionen', trenner: true, onClick: zeige('werkzeuge') },
      { text: 'Lizenzmanager', trenner: true, gesperrt: true },
      { text: 'Update', trenner: true, gesperrt: true },
      { text: 'Add-Ins', trenner: true, gesperrt: true },
      { text: 'Quick-Menü anpassen', trenner: true, onClick: () => window.dispatchEvent(new CustomEvent('ausschreibung:leiste-anpassen')) },
    ] },
    { titel: '?', punkte: [
      { text: 'Datenträger prüfen', onClick: () => setPruefung(datentraegerPruefen(lv)) },
      { text: 'Info …', trenner: true, onClick: () => alert(`${PROGRAMMNAME} – Ausschreibung, Vergabe und Abrechnung nach ÖNORM A 2063`) },
    ] },
  ] as (MenueDef | false)[]).filter((m): m is MenueDef => !!m);
  // Hauptmenü wie im Original: Datenaustausch liegt unter Extras (Adress-/Dokumentverwaltung führt das Projektmanagement)
  {
    const d = alleMenues.find((m) => m.titel === 'Datenaustausch');
    const x = alleMenues.find((m) => m.titel === 'Extras')?.punkte.find((q) => q && q.text === 'Datenaustausch');
    if (d && x) x.unter = d.punkte;
  }
  const menues = alleMenues.filter((m) => m.titel !== 'Datenaustausch');

  // Menüzeile des LV-Fensters („LV bearbeiten“): Bearbeiten, Tabelle, Datenaustausch, Fenster, ?
  const befehl = (b: string) => () => window.dispatchEvent(new CustomEvent('lvtabelle:befehl', { detail: b }));
  const spaltenStand = spaltenLesen();
  const datenaustauschMenue = alleMenues.find((m) => m.titel === 'Datenaustausch');
  const lvFensterMenues = ansicht !== 'tabelle' ? null : [
    { titel: 'Bearbeiten', punkte: [
      { text: 'Position nach Nummer suchen', kurz: 'F2', onClick: befehl('suchen') },
      { text: 'LV-Explorer', kurz: 'Umschalt+F2', onClick: zeige('lv') },
      { text: 'Position nach Text suchen', kurz: 'F3', onClick: befehl('suchen') },
      { text: 'darüberliegende Zelle kopieren', kurz: 'F4', trenner: true, gesperrt: !schreibrecht, onClick: befehl('zelle-oben') },
      { text: 'Position in Zwischenablage kopieren', kurz: 'F6', onClick: befehl('kopieren') },
      { text: 'Position aus Zwischenablage einfügen', kurz: 'F7', gesperrt: !schreibrecht || !ablageVorhanden, onClick: befehl('einfuegen') },
      { text: 'Position löschen', kurz: 'Alt+Entf', trenner: true, gesperrt: !schreibrecht, onClick: befehl('loeschen') },
      { text: 'Position einfügen', kurz: 'Alt+Einfg', gesperrt: !schreibrecht, onClick: befehl('pos-einfuegen') },
      { text: 'Spaltenwerte löschen', kurz: 'F5', trenner: true, gesperrt: !schreibrecht || istLb, onClick: befehl('sammel') },
      { text: 'Spaltenwerte eintragen', gesperrt: !schreibrecht || istLb, onClick: befehl('sammel') },
      { text: 'nur Preise', trenner: true, gesperrt: !schreibrecht || istLb, onClick: befehl('nur-preise') },
      { text: 'nur Mengen', gesperrt: !schreibrecht || istLb, onClick: befehl('nur-mengen') },
      { text: 'LV sortieren', trenner: true, gesperrt: !schreibrecht, onClick: befehl('sortieren') },
      { text: 'HG/OG kopieren', gesperrt: true },
      { text: 'LV Struktur prüfen', kurz: 'Strg+P', trenner: true, onClick: () => setPruefung(datentraegerPruefen(lv)) },
      { text: "Schriftart der Langtexte auf 'Arial' ändern", onClick: () => setMeldung({ text: 'Die Langtexte werden einheitlich in Arial gespeichert und ausgegeben; es war keine Änderung nötig.' }) },
    ] },
    { titel: 'Tabelle', punkte: [
      { text: 'Spalten ein/aus', unter: (Object.keys(SPALTENGRUPPEN) as Spaltengruppe[]).filter((k) => !istLb || k === 'herkunft' || k === 'menge')
        .map((k) => ({ text: `${spaltenStand[k] ? '✓ ' : '    '}${SPALTENGRUPPEN[k]}`, onClick: befehl(`spalte:${k}`) })) },
      { text: 'Optimale Breite', onClick: befehl('optimale-breite') },
    ] },
    { titel: 'Datenaustausch', punkte: [
      { text: 'Abrechnungsmengen übernehmen', gesperrt: !istAngebot || !schreibrecht || !lv.abrechnung?.aufmassblaetter?.length, onClick: () => abrMengen(false) },
      { text: 'Abrechnungsmengen in LV-Mengenberechnung übernehmen', gesperrt: !istAngebot || !schreibrecht || !lv.abrechnung?.aufmassblaetter?.length, onClick: () => abrMengen(true) },
      { text: 'BKS an Kostenmanagement übergeben', trenner: true, gesperrt: true },
      { text: 'Weitere Formate und A2063', trenner: true, unter: (datenaustauschMenue?.punkte ?? []).filter((x) => !(x && /^Abrechnungsmengen/.test(x.text))) },
    ] },
    { titel: 'Fenster', punkte: [
      { text: `1 ${fensterTitel}`, gesperrt: true },
      { text: 'Hauptmenü', trenner: true, unter: menues.filter((m) => m.titel !== '?').map((m) => ({ text: m.titel, unter: m.punkte })) },
      { text: 'Schließen', trenner: true, onClick: () => { setAnsicht('quickinfo'); setQiBereich('ausschreiben'); } },
    ] },
    menues.find((m) => m.titel === '?')!,
  ];

  const detailAside = (
    <aside className="detail">
            {aktuell ? (
              <PositionDetail
                key={aktuell.pos.id}
                nr={aktuell.nr}
                pos={aktuell.pos}
                grundtext={aktuell.gt.grundtext?.langtext}
                anzahlImGrundtext={aktuell.gt.positionen.length}
                update={updatePos}
                updateGrundtext={updateGrundtext}
                readOnly={!schreibrecht || fremdeSperren.has(aktuell.pos.id)}
                gesperrtVon={fremdeSperren.get(aktuell.pos.id)}
                leistungsbuch={istLb}
                nachtraege={lv.art === 'angebots-lv' ? lv.abrechnung?.nachtraege.map((n) => ({ nr: n.nr, bezeichnung: n.bezeichnung })) : undefined}
                preis={preise?.[aktuell.pos.id]}
                umgebung={umgebung}
                variablen={lv.ausmassVariablen ?? []}
                mengenermittlungAendern={mengenermittlungAendern}
                variablenAendern={variablenAendern}
                tops={lv.tops}
                zweitsprache={lv.zweitsprache}
                preisanteile={hatPreisanteile(lv)}
                preiseLaden={preise === null && lv.art !== 'leistungsbuch' ? () => { setPreise({}); api.preise(lv.id).then(setPreise).catch(() => setPreise({})); } : undefined}
              />
            ) : (
              <div className="muted pad">Position auswählen (Strg/Umschalt-Klick für Mehrfachauswahl)</div>
            )}
    </aside>
  );

  return (
    <div className="editor">
      <header className="programmkopf">
        <Titelzeile fenster={fensterTitel}>
          <span className="titel-lv">{lv.kenndaten.lvCode} {lv.kenndaten.lvBezeichnung}{lv.kenndaten.vorhaben ? ` · ${lv.kenndaten.vorhaben}` : ''}</span>
        </Titelzeile>
        <div className="menueleiste">
          <span className="menue-logo" aria-hidden>▦</span>
          {ansicht === 'ausschreibung' || ansicht === 'prognose' || ansicht === 'bieterpreise' || (ansicht === 'abrechnung' && (abrAnsicht === 'verzeichnis' || abrAnsicht === 'blaetter')) ? <span key={`${ansicht}-${abrAnsicht}`} id="fenster-menue" className="fenster-menue" /> : <Menuezeile menues={lvFensterMenues ?? menues} />}
          <span className="spacer" />
          {anwesend.length > 0 && (
            <span className="presence" title="Hat dieses LV ebenfalls geöffnet">
              {[...new Map(anwesend.map((a) => [a.name, a])).values()].map((a) => <span key={a.verbindung} className="chip">{a.name}</span>)}
            </span>
          )}
          {schreibrecht ? (
            <button className={`btn small${dirty ? ' primary' : ''}`} onClick={speichern} title="Strg+S">{dirty ? 'Speichern*' : 'Gespeichert'}</button>
          ) : (
            <span className="badge">nur Lesen</span>
          )}
          <button className="btn small" onClick={() => { if (!dirty || confirm('Ungespeicherte Änderungen verwerfen?')) onClose(); }} title="Zur Projektverwaltung">Schließen</button>
        </div>
      </header>
      {pruefsummen && <PruefsummenDialog lv={lv} onClose={() => setPruefsummen(false)} />}
      {oeffnen && <ProjektOeffnenDialog ausser={lv.id} onClose={() => setOeffnen(false)} onOeffnen={(x) => { setOeffnen(false); if (!dirty || confirm('Ungespeicherte Änderungen verwerfen?')) onOpen?.(x); }} />}
      <div className="mit-leiste">
      <Aufgabenleiste schluessel={istLb ? 'lb' : 'lv'} gruppen={leiste} />
      <div className="leiste-inhalt">
      {meldung && <div className={meldung.fehler ? 'error banner' : 'ok banner'} onClick={() => setMeldung(null)}>{meldung.text}</div>}
      {pruefung && (
        <div className="pruef-panel">
          <div className="row center"><strong>Prüfprotokoll</strong><span className="muted small">{pruefung.meldungen.filter((m) => m.stufe === 'fehler').length} Fehler · {pruefung.meldungen.filter((m) => m.stufe === 'warnung').length} Warnungen</span><span className="spacer" />
            <button className="btn tiny" onClick={() => setPruefung(datentraegerPruefen(lv))}>neu prüfen</button><button className="btn tiny" onClick={() => setPruefung(null)}>schließen</button></div>
          <ul>{pruefung.meldungen.filter((m) => m.stufe !== 'hinweis').slice(0, 200).map((m, i) => (
            <li key={i} className={m.stufe}>{m.ort && <button className="link mono" onClick={() => springen(m.ort!)}>{m.ort}</button>} {m.text}</li>
          ))}</ul>
        </div>
      )}
      {fremdGespeichert && (
        <div className="warn">
          {fremdGespeichert.von ?? 'Jemand anderer'} hat eine neuere Version gespeichert (Version {fremdGespeichert.version}). Ihre Änderungen werden beim Speichern automatisch zusammengeführt.
          <button className="btn small" onClick={() => { if (confirm('Eigene Änderungen verwerfen und neu laden?')) neuLaden(); }}>Neu laden</button>
          <button className="btn small primary" onClick={async () => {
            try {
              const r = await zusammenfuehrenMitServer();
              if (r) setMeldung({ text: r.konflikte.length || r.hinweise.length ? `Zusammengeführt. ${konfliktText(r)}` : `Zusammengeführt (${r.uebernommen} eigene Änderung(en) übernommen). Bitte speichern.`, fehler: r.konflikte.length > 0 });
            } catch (e) { setMeldung({ text: (e as Error).message, fehler: true }); }
          }}>Änderungen zusammenführen</button>
        </div>
      )}
      {generieren && <VorlageGenerierenDialog lv={lv} art={generieren} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onClose={() => setGenerieren(null)} />}
      {umrechnen && <LvUmrechnenDialog lv={lv} art={umrechnen} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onClose={() => setUmrechnen(null)} />}
      {umProtokoll && <UmrechnungsprotokollDialog lv={lv} schreibrecht={schreibrecht} mutate={mutate} onClose={() => setUmProtokoll(false)} />}
      {projektdatenOffen && <Projektdaten start={projektdatenOffen === true ? undefined : projektdatenOffen} lv={lv} schreibrecht={schreibrecht} projekte={projekte} mutate={mutate} onClose={() => setProjektdatenOffen(false)} />}
      {massenRechnen && <MassenRechnenDialog lv={lv} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onClose={() => setMassenRechnen(false)} />}
      {sbDruck && <SummenblattDruckDialog lv={lv} dirty={dirty} onClose={() => setSbDruck(false)} />}
      {amblDruck && <SummenblattDruckDialog art="ambl" lv={lv} dirty={dirty} onClose={() => setAmblDruck(false)} />}
      {onlvExport && <OnlvExportDialog lv={lv} dirty={dirty} onClose={() => setOnlvExport(false)} />}
      {gruppierungOffen && <GruppierungDialog lv={lv} schreibrecht={schreibrecht} mutate={mutate} onClose={() => setGruppierungOffen(false)} />}
      {psDruck && <PreisspiegelDruckDialog lv={lv} dirty={dirty} onClose={() => setPsDruck(false)} />}
      {rechnungDruck && <RechnungDruckDialog lv={lv} dirty={dirty} onClose={() => setRechnungDruck(false)} onVerwaltung={zeige('abrechnung', 'rechnungen')}
        onRechnungsverwaltung={() => setRechnungsverwaltung(true)} onERechnung={(nr, art) => setERechnung({ nr, art })} onAufschlaege={zeige('abrechnung', 'einstellungen')}
        onGestellt={async (g) => {
          if (!schreibrecht) return true;
          mutate((d) => { if (d.abrechnung) d.abrechnung.rechnungsverwaltung = gestellteRechnungEintragen(d.abrechnung.rechnungsverwaltung, g); });
          return speichern();
        }} />}
      {eRechnung && <ERechnungDialog lv={lv} nr={eRechnung.nr} rechnungsart={eRechnung.art} onClose={() => setERechnung(null)} />}
      {versionenOffen && <VersionsverwaltungDialog lvId={lv.id} dirty={dirty} schreibrecht={schreibrecht} speichern={speichern} onWiederhergestellt={neuLaden}
        onKopie={(nid) => { setVersionenOffen(false); onOpen?.(nid); }} onClose={() => setVersionenOffen(false)} />}
      {preisperioden && <PreisperiodenDialog lv={lv} schreibrecht={schreibrecht} mutate={mutate} start={preisperioden} meldung={(text, fehler) => setMeldung({ text, fehler })} onClose={() => setPreisperioden(null)} />}
      {direktfaktura && <DirektfakturaDialog lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onClose={() => setDirektfaktura(false)} />}
      {kurzansichtOffen && <KurzansichtDialog lv={lv} onClose={() => setKurzansichtOffen(false)} />}
      {rechnungsverwaltung && <RechnungsverwaltungDialog lv={lv} schreibrecht={schreibrecht} mutate={mutate} onClose={() => setRechnungsverwaltung(false)} />}
      {druckDialog && <LvDruckDialog lv={lv} voreinstellung={druckDialog} dirty={dirty} onClose={() => setDruckDialog(null)} />}
      {lbDialog && (
        <LeistungsbuchDialog
          lv={lv}
          onClose={() => setLbDialog(false)}
          onUebernehmen={async (lbId, auswahl, optionen) => { await vorlageUebernehmen(lbId, auswahl, optionen); setLbDialog(false); }}
        />
      )}
      {gruppeDialog && (
        <GruppenDialog
          lv={lv}
          gruppeId={gruppeDialog}
          readOnly={!schreibrecht}
          onClose={() => setGruppeDialog(null)}
          onSpeichern={(d) => { if (mutate((x) => gruppeAendern(x, gruppeDialog, d))) setGruppeDialog(null); }}
          onLoeschen={() => {
            if (!confirm('Gruppe mit allen Positionen löschen?')) return;
            mutate((x) => { gruppeLoeschen(x, gruppeDialog); });
            setAuswahl({});
            setGruppeDialog(null);
          }}
        />
      )}
      {verschiebenDialog && (
        <div className="modal-bg" onClick={() => setVerschiebenDialog(false)}>
          <div className="modal small-modal pad" onClick={(e) => e.stopPropagation()}>
            <h3>{anzahlMarkiert} Position(en) verschieben nach …</h3>
            <select size={14} className="ulg-select" onChange={(e) => {
              const ziel = e.target.value;
              let neu: string[] = [];
              if (mutate((d) => { neu = verschieben(d, ausgewaehlt(), ziel); })) {
                setMarkiert(new Set(neu));
                setPosId(neu[0] ?? null);
                setAuswahl({ ulg: ziel });
                setMeldung({ text: `${neu.length} Position(en) verschoben.` });
              }
              setVerschiebenDialog(false);
            }}>
              {lv.leistungsgruppen.flatMap((g) => g.ulgs.map((u) => <option key={u.id} value={u.id}>{g.nr}{u.nr} {u.ueberschrift}</option>))}
            </select>
            <p className="muted small">Die Positionen erhalten in der Ziel-ULG die nächste freie Grundtextnummer.</p>
          </div>
        </div>
      )}

      {ansicht === 'bieterpreise' && <BieterpreiseErfassen lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onBieterVerwalten={zeige('vergabe')} />}
      {ansicht === 'vergabe' && (
        <Vergabe
          lv={lv}
          schreibrecht={schreibrecht}
          mutate={mutate}
          sichern={async () => (!dirty || (await speichern()) ? versionRef.current : null)}
          uebernehmen={(neu, v) => { setLv(neu); setVersion(v); versionRef.current = v; setDirty(false); }}
          meldung={(text, fehler) => setMeldung({ text, fehler })}
          onOpen={onOpen}
          stammAuf={stammAuf}
        />
      )}
      {ansicht === 'preisspeicher' && <Preisspeicher lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onPreise={setPreise} />}
      {ansicht === 'vergabeeinheiten' && (
        <Vergabeeinheiten lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onOpen={onOpen}
          sichern={async () => (!dirty || (await speichern()) ? versionRef.current : null)} />
      )}
      {ansicht === 'kalkulation' && (
        <Kalkulation lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} />
      )}
      {ansicht === 'bim' && (
        <Bim lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} />
      )}
      {ansicht === 'planung' && (
        <Planung lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} />
      )}
      {ansicht === 'unternehmer' && (
        <Unternehmer lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} teil={unTeil} onTeil={setUnTeil} />
      )}
      {ansicht === 'prognose' && <PrognoseErfassen lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} />}
      {ansicht === 'ausschreibung' && (
        <Ausschreibung lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} onUebernehmen={vorlageUebernehmen} />
      )}
      {ansicht === 'werkzeuge' && (
        <Werkzeuge lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} springen={springen} />
      )}
      {ansicht === 'abrechnung' && (
        <Abrechnung lv={lv} schreibrecht={schreibrecht} mutate={mutate} meldung={(text, fehler) => setMeldung({ text, fehler })} ansicht={abrAnsicht} onAnsicht={setAbrAnsicht} />
      )}
      {ansicht === 'zusammenstellung' && (
        <main className="pad">
          <table className="grid narrow">
            <thead><tr><th>LG</th><th>Bezeichnung</th><th className="num">Summe EUR</th></tr></thead>
            <tbody>
              {zs.leistungsgruppen.map((l) => <tr key={l.nr}><td>{l.nr}</td><td>{l.ueberschrift}</td><td className="num">{formatDecimal(l.summe)}</td></tr>)}
              {gruppenSummen(lv).map((z) => <tr key={`${z.ebene}${z.nr}`} className={`zs-${z.ebene}`}><td>{z.ebene.toUpperCase()} {z.nr}</td><td>{z.ueberschrift}{z.lgs.length ? <span className="muted small"> (LG {z.lgs.join(', ')})</span> : null}</td><td className="num">{formatDecimal(z.summe)}</td></tr>)}
              <tr className="sum"><td /><td>Leistungssumme</td><td className="num">{formatDecimal(zs.leistungssumme)}</td></tr>
              <tr><td /><td>Umsatzsteuer {zs.ustProzent} %</td><td className="num">{formatDecimal(zs.ust)}</td></tr>
              <tr className="sum"><td /><td>Angebotspreis brutto</td><td className="num">{formatDecimal(zs.angebotspreisBrutto)}</td></tr>
            </tbody>
          </table>
          {varianten.length > 0 && <>
            <h3>Variantenzusammenstellung</h3>
            <table className="grid narrow">
              <thead><tr><th>ZZ</th><th>Variante</th><th>Wahlpositionen</th><th className="num">ersetzt (Normal)</th><th className="num">Wahl</th><th className="num">Leistungssumme</th><th className="num">Differenz</th></tr></thead>
              <tbody>
                {varianten.map((v) => (
                  <tr key={`${v.zz}/${v.variantennummer}`}>
                    <td>{v.zz}</td><td>{v.variantennummer}</td><td className="mono small">{v.positionen.join(', ')}</td>
                    <td className="num">{formatDecimal(v.normalSumme)}</td><td className="num">{formatDecimal(v.wahlSumme)}</td>
                    <td className="num">{formatDecimal(v.leistungssumme)}</td>
                    <td className={`num ${v.differenz.startsWith('-') ? 'gut' : ''}`}>{v.differenz.startsWith('-') ? '' : '+'}{formatDecimal(v.differenz)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="muted small">Je Zuordnungskennzeichen ersetzen die Wahlpositionen einer Variante die Normalpositionen mit demselben ZZ. Werte netto ohne Nachlass.</p>
          </>}
        </main>
      )}

      {ansicht === 'abrechnen-hinweis' && (
        <AbrechnenHinweis lv={lv} stadien={stadien} ziel={abrZiel.id} zielText={abrZiel.text} schreibrecht={schreibrecht} speichern={async () => (dirty ? speichern() : true)}
          onOpen={onOpen} meldung={(text, fehler) => setMeldung({ text, fehler })} />
      )}
      {ansicht === 'quickinfo' && (
        <QuickInfo lv={lv} bereich={qiBereich} dirty={dirty} version={version}
          aktionen={(leiste.find((g) => g.id === qiBereich)?.eintraege ?? []).filter((x) => !x.id.startsWith('quick')).slice(0, 6).map((x) => ({ text: x.text, onClick: x.onClick }))} />
      )}
      {ansicht === 'tabelle' && (
        <div className={`tabelle-layout${detailAn ? ' mit-detail' : ''}`}>
          <LvTabelle
            prognose={prognoseModus}
            lv={lv} schreibrecht={schreibrecht} istLb={istLb} preisanteile={hatPreisanteile(lv)} mutate={mutate} posId={posId} lbNummern={istLb ? undefined : lbNummern}
            onAuswahl={(z, ulg) => { setPosId(z.art === 'pos' ? z.id : null); setMarkiert(new Set(z.art === 'pos' ? [z.id] : [])); setAuswahl(ulg ? { ulg } : {}); }}
            detail={detailAn} onDetail={() => { const n = !detailAn; setDetailAn(n); localStorage.setItem('ausschreibung.lvtabelle.detail', n ? '1' : '0'); }}
            rueckgaengig={rueckgaengig} wiederherstellen={wiederherstellen} kannRueck={!!vergangen.current.length} kannVor={!!zukunft.current.length}
            kopieren={aktionKopieren} einfuegen={aktionEinfuegen} loeschen={aktionLoeschen} gesperrt={(x) => fremdeSperren.get(x)}
          />
          {detailAn && detailAside}
        </div>
      )}
      {ansicht === 'lv' && (
        <div className="lv-layout">
          <aside className="tree">
            <div className={`node ${!auswahl.lg && !auswahl.ulg ? 'sel' : ''}`} onClick={() => setAuswahl({})}>{istLb ? 'Gesamtes Leistungsbuch' : 'Gesamtes LV'}</div>
            {lv.leistungsgruppen.map((lg) => (
              <div key={lg.id}>
                <div className={`node lg ${auswahl.lg === lg.id ? 'sel' : ''}`} onClick={() => setAuswahl({ lg: lg.id })} onDoubleClick={() => setGruppeDialog(lg.id)} title="Doppelklick: bearbeiten">
                  <span className="nr">{lg.nr}</span> {lg.ueberschrift}
                  {!istLb && <span className="sum">{formatDecimal(lgSumme(lg))}</span>}
                </div>
                {lg.ulgs.map((u) => (
                  <div key={u.id} className={`node ulg ${auswahl.ulg === u.id ? 'sel' : ''}`} onClick={() => setAuswahl({ ulg: u.id })} onDoubleClick={() => setGruppeDialog(u.id)} title="Doppelklick: bearbeiten">
                    <span className="nr">{lg.nr}{u.nr}</span> {u.ueberschrift}
                    {!istLb && <span className="sum">{formatDecimal(ulgSumme(u))}</span>}
                  </div>
                ))}
              </div>
            ))}
            {schreibrecht && <div className="tree-actions">
              <button className="btn small" onClick={() => {
                const t = prompt('Überschrift der neuen Leistungsgruppe'); if (!t) return;
                const nr = prompt('LG-Nummer (2-stellig, leer = automatisch)') || undefined;
                mutate((d) => { addLeistungsgruppe(d, t, nr); });
              }}>+ LG</button>
              <button className="btn small" disabled={!auswahl.lg && !auswahl.ulg} onClick={() => {
                const t = prompt('Überschrift der neuen Unterleistungsgruppe'); if (!t) return;
                const lgId = auswahl.lg ?? lv.leistungsgruppen.find((l) => l.ulgs.some((u) => u.id === auswahl.ulg))?.id;
                mutate((d) => { const lg = d.leistungsgruppen.find((l) => l.id === lgId); if (lg) addUnterleistungsgruppe(lg, t); });
              }}>+ ULG</button>
              <button className="btn small" disabled={!auswahl.lg && !auswahl.ulg} onClick={() => setGruppeDialog((auswahl.ulg ?? auswahl.lg)!)}>Gruppe bearbeiten</button>
              {!istLb && <button className="btn small" onClick={() => setLbDialog(true)}>Aus Leistungsbuch oder Vorlage …</button>}
            </div>}
          </aside>

          <section className="positions">
            <div className="toolbar">
              <input className="search" placeholder="Suchen (Pos.-Nr., Stichwort, Langtext)" value={suche} onChange={(e) => setSuche(e.target.value)} />
              {schreibrecht && <>
                <button className="btn small" disabled={!ulgAktiv} title={ulgAktiv ? '' : 'Zuerst eine ULG auswählen'} onClick={() => {
                  let neu = '';
                  mutate((d) => { const f = findUlg(d, auswahl.ulg!); if (f) neu = addPosition(f.ulg, istLb ? { menge: undefined, positionsart: undefined, leistungsteil: undefined, nichtAngeboten: undefined } : {}, istLb ? undefined : { lgNr: f.lg.nr, nummern: lbNummern }).pos.id; });
                  setTimeout(() => { setPosId(neu); setMarkiert(new Set([neu])); });
                }}>+ Position</button>
                <button className="btn small" disabled={!aktuell} onClick={() => {
                  let neu = '';
                  mutate((d) => { const k = posId && findPosition(d, posId); if (k) neu = addFolgeposition(k.gt, {}, istLb ? undefined : { praefix: `${k.lg.nr}${k.ulg.nr}${k.gt.nr}`, nummern: lbNummern }).id; });
                  setTimeout(() => { setPosId(neu); setMarkiert(new Set([neu])); });
                }}>+ Folgeposition</button>
                {!istLb && <>
                  <button className="btn small" disabled={!aktuell} title="Wahlposition (Variante) zur gewählten Normalposition anlegen" onClick={() => {
                    let neu = '';
                    if (mutate((d) => { neu = wahlpositionAnlegen(d, posId!)?.id ?? ''; })) setTimeout(() => { setPosId(neu); setMarkiert(new Set([neu])); });
                  }}>+ Wahlposition</button>
                  <button className="btn small" disabled={!aktuell} title="Aufzahlung (Az) zur gewählten Position anlegen" onClick={() => {
                    let neu = '';
                    if (mutate((d) => { neu = aufzahlungAnlegen(d, posId!)?.id ?? ''; })) setTimeout(() => { setPosId(neu); setMarkiert(new Set([neu])); });
                  }}>+ Aufzahlung</button>
                </>}
                <span className="sep" />
                <button className="btn small" disabled={!anzahlMarkiert} onClick={aktionKopieren} title="Strg+C">Kopieren</button>
                <button className="btn small" disabled={!ablageVorhanden || !ulgAktiv} onClick={aktionEinfuegen} title="Strg+V – in die gewählte ULG">Einfügen</button>
                <button className="btn small" disabled={!anzahlMarkiert} onClick={() => { if (!gesperrt(ausgewaehlt())) setVerschiebenDialog(true); }}>Verschieben …</button>
                <button className="btn small" disabled={!ulgAktiv} title="Frei formulierte Positionen der ULG lückenlos neu nummerieren" onClick={() => {
                  let z: Record<string, string> = {};
                  if (mutate((d) => { const f = findUlg(d, auswahl.ulg!); if (f) z = umnummerieren(f.lg, f.ulg, istLb ? undefined : lbNummern); })) {
                    const n = Object.keys(z).length;
                    setMeldung({ text: n ? `${n} Position(en) umnummeriert: ${Object.entries(z).slice(0, 6).map(([a, b]) => `${a}→${b}`).join(', ')}${n > 6 ? ' …' : ''}` : 'Keine Änderung nötig.' });
                  }
                }}>Umnummerieren</button>
                <button className="btn small danger" disabled={!anzahlMarkiert} onClick={aktionLoeschen} title="Entf">Löschen</button>
              </>}
              <span className="muted">{zeilen.length} Positionen{anzahlMarkiert > 1 ? ` · ${anzahlMarkiert} markiert` : ''}</span>
            </div>
            <div className="table-wrap">
              <table className="grid">
                <thead>
                  <tr><th>Pos.-Nr.</th><th>Stichwort</th>{!istLb && <th>PZ</th>}{!istLb && <th className="num">Menge</th>}<th>EH</th>{!istLb && <><th className="num">EP</th><th className="num">GB</th></>}</tr>
                </thead>
                <tbody>
                  {zeilen.map(({ pos, nr }) => {
                    const gb = positionsbetrag(pos);
                    const sel = markiert.has(pos.id) || (!markiert.size && pos.id === posId);
                    return (
                      <tr key={pos.id} className={`clickable ${sel ? 'sel' : ''} ${pos.einheit === undefined ? 'textpos' : ''}`} onClick={(e) => klickZeile(e, pos.id)}>
                        <td className="mono">{nr}{pos.mfv}{fremdeSperren.has(pos.id) && <span className="lock" title={`Wird von ${fremdeSperren.get(pos.id)} bearbeitet`}> 🔒 {fremdeSperren.get(pos.id)}</span>}</td>
                        <td>{pos.stichwort ?? `${pos.stichwortKurz ?? ''} ${pos.stichwortLuecke ?? ''}`}</td>
                        {!istLb && <td className="nowrap">{pzText(pos)}</td>}
                        {!istLb && <td className={`num ${pos.einheit !== undefined && Number(pos.menge ?? 0) === 0 ? 'zero' : ''}`}>{pos.mengenermittlung?.length ? <span className="mengen-b" title="Menge aus Mengenermittlung">B</span> : null}{formatDecimal(pos.menge)}</td>}
                        <td>{pos.einheit}</td>
                        {!istLb && <>
                          <td className="num">{formatDecimal(pos.einheitspreis)}</td>
                          <td className={`num ${!zaehltZurSumme(pos) ? 'muted' : ''}`}>{gb ? formatDecimal(gb) : ''}</td>
                        </>}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!istLb && (
              <footer className="sumbar">
                Leistungssumme netto: <strong>{formatDecimal(zs.leistungssumme)} EUR</strong>
                {anzahlZ > 0 && <span className="muted small" title="Frei formulierte Positionen (Herkunftskennzeichen Z)"> · {anzahlZ} Z-Positionen</span>}
              </footer>
            )}
          </section>

          {detailAside}
        </div>
      )}
      </div>
      </div>
    </div>
  );
}

function PositionDetail({
  nr, pos, grundtext, anzahlImGrundtext, update, updateGrundtext, readOnly, leistungsbuch, gesperrtVon, nachtraege, preis, preiseLaden,
  umgebung, variablen, mengenermittlungAendern, variablenAendern, tops, zweitsprache, preisanteile,
}: {
  preisanteile?: boolean;
  tops?: string[];
  zweitsprache?: string;
  umgebung: RechenUmgebung;
  variablen: AusmassVariable[];
  mengenermittlungAendern: (z: AusmassZeile[]) => void;
  variablenAendern: (v: AusmassVariable[]) => void;
  nachtraege?: { nr: string; bezeichnung: string }[];
  preis?: Preisstatistik;
  preiseLaden?: () => void;
  gesperrtVon?: string;
  nr: string;
  pos: Position;
  grundtext?: RichText;
  anzahlImGrundtext: number;
  update: (p: Partial<Position>) => void;
  updateGrundtext: (rt: RichText) => void;
  readOnly: boolean;
  leistungsbuch: boolean;
}) {
  const [bearbeiten, setBearbeiten] = useState<'langtext' | 'grundtext' | null>(null);
  const [ausmassOffen, setAusmassOffen] = useState(!!pos.mengenermittlung?.length);
  const [variablenOffen, setVariablenOffen] = useState(false);
  useEffect(() => { preiseLaden?.(); }, [preiseLaden]);
  const istMenge = pos.einheit !== undefined;
  const standard = pos.herkunftskennzeichen !== 'Z';
  const hinweisStandard = standard && !leistungsbuch && (
    <p className="muted small">Standardposition: Nach einer Textänderung wird sie als frei formuliert (Z) gekennzeichnet.</p>
  );
  return (
    <fieldset className="pad plain" disabled={readOnly}>
      {gesperrtVon && <div className="warn small">🔒 {gesperrtVon} bearbeitet diese Position gerade. Sie ist für Sie schreibgeschützt.</div>}
      <h3 className="mono">{nr}{pos.mfv} {pos.herkunftskennzeichen && <span className="badge">{pos.herkunftskennzeichen}</span>} {pos.vorbemerkungskennzeichen && <span className="badge">{pos.vorbemerkungskennzeichen}</span>}</h3>
      <label>Stichwort
        <input value={pos.stichwort ?? pos.stichwortKurz ?? ''} onChange={(e) => update(pos.stichwortKurz !== undefined ? { stichwortKurz: e.target.value } : { stichwort: e.target.value })} />
      </label>
      {istMenge && !leistungsbuch && (
        <div className="row">
          <label>Menge
            {pos.mengenermittlung?.length
              ? <input className="num" readOnly title="Summe der Mengenermittlung" value={formatDecimal(pos.menge, 3)} />
              : <input className="num" key={pos.menge} defaultValue={pos.menge?.replace('.', ',')} onBlur={(e) => update({ menge: normalizeDecimal(e.target.value) })} />}
          </label>
          <label>EH<input value={pos.einheit ?? ''} onChange={(e) => update({ einheit: e.target.value })} /></label>
          {([1, 2, 3, 4] as const).map((n) => (
            <label key={n} title="Erwartete tatsächliche Menge als alternative Vergleichsmenge für Preisspiegel, Wertung und Druck (wird nicht ausgeschrieben)">Prognose {n}
              <input key={`p${n}${prognoseVon(pos, n)}`} placeholder="–" defaultValue={prognoseVon(pos, n)?.replace('.', ',')} onBlur={(e) => update({ [PROGNOSE_FELDER[n]]: normalizeDecimal(e.target.value) })} />
            </label>
          ))}
          <label>Positionsart
            <select value={pos.positionsart ?? 'normalposition'} onChange={(e) => {
              const art = e.target.value;
              update(art === 'wahlposition'
                ? { positionsart: art, zz: pos.zz || '01', variantennummer: pos.variantennummer && pos.variantennummer !== '0' ? pos.variantennummer : '1' }
                : { positionsart: art, variantennummer: art === 'normalposition_einer_variante' ? pos.variantennummer ?? '0' : undefined });
            }}>
              <option value="normalposition">Normalposition</option>
              <option value="wahlposition">Wahlposition</option>
              <option value="eventualposition">Eventualposition</option>
              {!['normalposition', 'wahlposition', 'eventualposition'].includes(pos.positionsart ?? 'normalposition') && <option value={pos.positionsart}>{pos.positionsart}</option>}
            </select>
          </label>
        </div>
      )}
      {istMenge && !leistungsbuch && (
        <div className="row">
          <label title="Zuordnungskennzeichen: verbindet Normal- und Wahlpositionen einer Gruppe (2 Zeichen, z.B. 01)">Zuordnungskennz. (ZZ)
            <input maxLength={2} value={pos.zz ?? ''} placeholder="–" onChange={(e) => update({ zz: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') || undefined })} />
          </label>
          {pos.positionsart === 'wahlposition' || pos.positionsart === 'normalposition_einer_variante' ? (
            <label>Variante
              <select value={pos.variantennummer ?? ''} onChange={(e) => update({ variantennummer: e.target.value })}>
                {(pos.positionsart === 'wahlposition' ? '123456789' : '0123456789').split('').map((v) => <option key={v} value={v}>{v}</option>)}
              </select>
            </label>
          ) : <label />}
        </div>
      )}
      {istMenge && !leistungsbuch && (
        <div className="mengenermittlung">
          <button type="button" className="btn small" onClick={() => setAusmassOffen(!ausmassOffen)}>
            {ausmassOffen ? '▾' : '▸'} Mengenermittlung{pos.mengenermittlung?.length ? ` (${pos.mengenermittlung.length} ${pos.mengenermittlung.length === 1 ? "Zeile" : "Zeilen"})` : ''}
          </button>
          {' '}
          <button type="button" className="btn small" onClick={() => setVariablenOffen(!variablenOffen)} title="LV-weite Variablen für alle Mengenermittlungen">
            {variablenOffen ? '▾' : '▸'} LV-Variablen{variablen.length ? ` (${variablen.length})` : ''}
          </button>
          {variablenOffen && <VariablenEditor variablen={variablen} umgebung={umgebung} readOnly={readOnly} onChange={variablenAendern} />}
          {ausmassOffen && (
            <AusmassEditor
              zeilen={pos.mengenermittlung ?? []}
              einheit={pos.einheit}
              readOnly={readOnly}
              umgebung={umgebung}
              onChange={mengenermittlungAendern}
            />
          )}
        </div>
      )}
      {istMenge && !leistungsbuch && (
        <details className="weitere-angaben" open={!!(pos.stoffgruppe || (pos.topMengen && Object.keys(pos.topMengen).length) || pos.stichwortZweit)}>
          <summary className="small">Stoffgruppe{tops?.length ? ', Tops' : ''}{zweitsprache ? `, Zweitsprache (${zweitsprache})` : ''}</summary>
          <label>Stoffgruppe<input key={`sg${pos.id}`} defaultValue={pos.stoffgruppe ?? ''} placeholder="z.B. Beton, Stahl" onBlur={(e) => update({ stoffgruppe: e.target.value.trim() || undefined })} /></label>
          {!!tops?.length && (
            <div className="top-mengen">
              {tops.map((t) => (
                <label key={t}>{t}
                  <input className="num" key={`${t}${pos.topMengen?.[t] ?? ''}`} defaultValue={pos.topMengen?.[t]?.replace('.', ',') ?? ''} placeholder="–" onBlur={(e) => {
                    const v = normalizeDecimal(e.target.value.replace(/\./g, '').replace(',', '.'));
                    const tm = { ...pos.topMengen };
                    if (v === undefined) delete tm[t]; else tm[t] = v;
                    update({ topMengen: Object.keys(tm).length ? tm : undefined });
                  }} />
                </label>
              ))}
              {pos.topMengen && (() => {
                const rest = Number(pos.menge ?? 0) - Object.values(pos.topMengen).reduce((x, v) => x + Number(v), 0);
                return Math.abs(rest) > 0.0005 ? <span className="small muted">nicht zugeordnet: {formatDecimal(rest.toFixed(3), 3)} {pos.einheit}</span> : null;
              })()}
            </div>
          )}
          {zweitsprache && <>
            <label>Stichwort ({zweitsprache})<input key={`sz${pos.id}`} defaultValue={pos.stichwortZweit ?? ''} onBlur={(e) => update({ stichwortZweit: e.target.value.trim() || undefined })} /></label>
            <label>Langtext ({zweitsprache})<textarea rows={4} key={`lz${pos.id}`} defaultValue={pos.langtextZweit ?? ''} onBlur={(e) => update({ langtextZweit: e.target.value.trim() || undefined })} /></label>
          </>}
        </details>
      )}
      {istMenge && nachtraege && (
        <label>Nachtrag
          <select value={pos.nachtrag ?? ''} onChange={(e) => update({ nachtrag: e.target.value || undefined })}>
            <option value="">– Hauptauftrag –</option>
            {nachtraege.map((n) => <option key={n.nr} value={n.nr}>{n.nr} {n.bezeichnung}</option>)}
            {pos.nachtrag && !nachtraege.some((n) => n.nr === pos.nachtrag) && <option value={pos.nachtrag}>{pos.nachtrag}</option>}
          </select>
        </label>
      )}
      {istMenge && leistungsbuch && (
        <label>Einheit<input value={pos.einheit ?? ''} onChange={(e) => update({ einheit: e.target.value })} /></label>
      )}
      {istMenge && !leistungsbuch && (
        <div className="row">
          {preisanteile && <>
            <label title="Preisanteil Lohn">Lohn<input className="num" key={`l${pos.preisanteilLohn}`} defaultValue={pos.preisanteilLohn?.replace('.', ',')} onBlur={(e) => { const v = normalizeDecimal(e.target.value); if (v !== pos.preisanteilLohn) update(epAusAnteilen(v, pos.preisanteilSonstiges)); }} /></label>
            <label title="Preisanteil Sonstiges">Sonstiges<input className="num" key={`s${pos.preisanteilSonstiges}`} defaultValue={pos.preisanteilSonstiges?.replace('.', ',')} onBlur={(e) => { const v = normalizeDecimal(e.target.value); if (v !== pos.preisanteilSonstiges) update(epAusAnteilen(pos.preisanteilLohn, v)); }} /></label>
          </>}
          <label title={preisanteile ? 'Ein neuer Einheitspreis wird im bisherigen Verhältnis auf Lohn und Sonstiges aufgeteilt' : undefined}>Einheitspreis (EUR)<input className="num" key={pos.einheitspreis} defaultValue={pos.einheitspreis?.replace('.', ',')} onBlur={(e) => { const v = normalizeDecimal(e.target.value); if (v === pos.einheitspreis) return; update(preisanteile ? epAufteilen(pos, v) : { einheitspreis: v }); }} /></label>
          <label>Gesamtbetrag<input className="num" readOnly value={formatDecimal(positionsbetrag(pos))} /></label>
        </div>
      )}
      {istMenge && !leistungsbuch && preis && (
        <div className="preishinweis" title={preis.werte.map((w) => `${formatDecimal(w.ep)} € – ${w.quelle}${w.datum ? `, ${w.datum.slice(0, 7)}` : ''}${w.epOriginal ? ` (damals ${formatDecimal(w.epOriginal)} €)` : ''}`).join('\n')}>
          <span>Preisdatenbank ({preis.anzahl} Preis{preis.anzahl === 1 ? '' : 'e'}): min {formatDecimal(preis.min)} · <strong>Median {formatDecimal(preis.median)}</strong> · max {formatDecimal(preis.max)} €</span>
          {!readOnly && <button type="button" className="btn tiny" onClick={() => update({ einheitspreis: preis.median })}>Median als EP übernehmen</button>}
        </div>
      )}
      {(grundtext?.length || bearbeiten === 'grundtext') ? (
        <>
          <div className="section-title">
            Grundtext {anzahlImGrundtext > 1 && <span className="muted small">(gilt für {anzahlImGrundtext} Folgepositionen)</span>}
            {!readOnly && <button className="btn small" onClick={() => setBearbeiten(bearbeiten === 'grundtext' ? null : 'grundtext')}>{bearbeiten === 'grundtext' ? 'Fertig' : 'Bearbeiten'}</button>}
          </div>
          {bearbeiten === 'grundtext' ? <>{hinweisStandard}<RichTextEditor value={grundtext} onChange={updateGrundtext} minHeight={80} /></> : <RichTextView value={grundtext} />}
        </>
      ) : null}
      <div className="section-title">
        Langtext
        {!readOnly && <button className="btn small" onClick={() => setBearbeiten(bearbeiten === 'langtext' ? null : 'langtext')}>{bearbeiten === 'langtext' ? 'Fertig' : 'Bearbeiten'}</button>}
      </div>
      {bearbeiten === 'langtext' ? (
        <>
          {hinweisStandard}
          <RichTextEditor
            value={pos.langtext}
            onChange={(rt) => update(standard && !leistungsbuch ? { langtext: rt, herkunftskennzeichen: 'Z' } : { langtext: rt })}
          />
        </>
      ) : (
        <RichTextView value={pos.langtext} />
      )}
    </fieldset>
  );
}

function GruppenDialog({
  lv, gruppeId, readOnly, onClose, onSpeichern, onLoeschen,
}: {
  lv: Leistungsverzeichnis;
  gruppeId: string;
  readOnly: boolean;
  onClose: () => void;
  onSpeichern: (d: { nr: string; ueberschrift: string; vorbemerkung?: RichText }) => void;
  onLoeschen: () => void;
}) {
  const lg = lv.leistungsgruppen.find((l) => l.id === gruppeId);
  const f = lg ? undefined : findUlg(lv, gruppeId);
  const g = lg ?? f?.ulg;
  const [nr, setNr] = useState(g?.nr ?? '');
  const [ueberschrift, setUeberschrift] = useState(g?.ueberschrift ?? '');
  const vorbemerkung = useRef<RichText | undefined>(g?.vorbemerkung);
  if (!g) return null;
  return (
    <div className="modal-bg" onClick={onClose}>
      <form className="modal medium-modal pad" onClick={(e) => e.stopPropagation()} onSubmit={(e) => {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        setTimeout(() => {
          const vb = vorbemerkung.current;
          const leer = !vb || vb.length === 0 || (vb.length === 1 && typeof vb[0] !== 'string' && vb[0]!.children.length === 0);
          onSpeichern({ nr, ueberschrift, vorbemerkung: leer ? undefined : vb });
        });
      }}>
        <h3>{lg ? 'Leistungsgruppe' : `Unterleistungsgruppe in LG ${f!.lg.nr}`}</h3>
        <fieldset className="plain" disabled={readOnly}>
          <div className="row">
            <label style={{ maxWidth: 90 }}>Nummer<input value={nr} maxLength={2} onChange={(e) => setNr(e.target.value)} /></label>
            <label>Überschrift<input value={ueberschrift} onChange={(e) => setUeberschrift(e.target.value)} /></label>
          </div>
          <div className="section-title">Vorbemerkung</div>
          <RichTextEditor value={g.vorbemerkung} onChange={(rt) => { vorbemerkung.current = rt; }} minHeight={180} />
          <div className="row end">
            {!readOnly && <button type="button" className="btn danger" onClick={onLoeschen}>Gruppe löschen</button>}
            <span className="spacer" />
            <button type="button" className="btn" onClick={onClose}>Abbrechen</button>
            {!readOnly && <button type="submit" className="btn primary">Übernehmen</button>}
          </div>
        </fieldset>
      </form>
    </div>
  );
}

