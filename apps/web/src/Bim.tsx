import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  allePositionen, bimAbrechnungsgrad, bimAufgemessen, bimElementEntfernen, bimElementStand, bimFehlendeBauteile, bimFiltern, bimOhneZuordnung, bimMengenarten, bimMengeVorschlag, bimRegelAnwenden, bimRegelZeilenEntfernen, bimSortieren, bimZuordnungen,
  formatDecimal, grundKlasse, KLASSEN_TEXT, neueBimRegel, positionsSchluessel,
  type BimElement, type BimFilter, type BimGruppierung, type BimModell, type BimRegel, type Leistungsverzeichnis,
} from '@ausschreibung/core';
import { api } from './api';
import { Bim3d } from './Bim3d';
import { BimAbrechnungForm, BimElementForm, einheitPasst } from './BimZuordnung';

interface Props {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const GRUPPIERUNG: Record<BimGruppierung, string> = { element: 'je Bauteil', geschoss: 'je Geschoß', typ: 'je Typ', summe: 'eine Summe' };
type Bereich = 'position' | 'element' | 'abrechnen';
const KEINE: ReadonlySet<string> = new Set();
/** Zeilen werden beim Scrollen schrittweise nachgeladen */
const ANZEIGE_SCHRITT = 400;
type Spalte = 'bauteil' | 'name' | 'typ' | 'geschoss' | 'material' | 'menge' | 'position' | 'grad';
const ZAHL_SPALTEN: ReadonlySet<Spalte> = new Set<Spalte>(['menge', 'grad']);
const f3 = (x: number) => formatDecimal(String(Math.round(x * 1000) / 1000), 3);
const klassenText = (k: string) => `${KLASSEN_TEXT[k] ?? k.replace(/^Ifc/, '')}`;

function filterText(f: BimFilter): string {
  const t: string[] = [];
  if (f.klassen?.length) t.push(f.klassen.map(klassenText).join(', '));
  if (f.geschosse?.length) t.push(f.geschosse.join(', '));
  if (f.typ) t.push(`Typ „${f.typ}“`);
  if (f.material) t.push(`Material „${f.material}“`);
  if (f.name) t.push(`Name „${f.name}“`);
  if (f.eigenschaft?.name) t.push(`${f.eigenschaft.name}${f.eigenschaft.wert ? ` = „${f.eigenschaft.wert}“` : ''}`);
  if (f.bauteile?.length) t.push(f.bauteile.length === 1 ? '1 einzeln gewähltes Bauteil' : `${f.bauteile.length} einzeln gewählte Bauteile`);
  return t.join(' · ') || 'alle Bauteile';
}

interface ZeileProps {
  e: BimElement;
  gewaehlt: boolean;
  menge: string;
  positionen?: string;
  /** Abgerechneter Anteil; null = noch nichts, undefined = Spalte ausgeblendet */
  grad?: number | null;
  onKlick: (gid: string, bereich: boolean) => void;
}

/** Zeile der Bauteilliste; memo, damit beim Anhaken nur die betroffenen Zeilen neu gezeichnet werden */
const BauteilZeile = memo(function BauteilZeile({ e, gewaehlt, menge, positionen, grad, onKlick }: ZeileProps) {
  const m = e.mengen[menge];
  return (
    <tr title={e.gid} className={gewaehlt ? 'sel' : undefined} onMouseDown={(ev) => { if (ev.shiftKey) ev.preventDefault(); }} onClick={(ev) => onKlick(e.gid, ev.shiftKey)}>
      {/* Der Klick (auch die Leertaste) wird von der Zeile behandelt */}
      <td className="bim-haken"><input type="checkbox" checked={gewaehlt} readOnly aria-label={`${klassenText(grundKlasse(e.klasse))} ${e.name ?? ''} wählen`} /></td>
      <td>{klassenText(grundKlasse(e.klasse))}</td>
      <td>{e.name}</td>
      <td>{e.typ}</td>
      <td>{e.geschoss}</td>
      <td>{e.material}</td>
      <td className="num">{m ? f3(m.wert) : '–'}</td>
      <td className="mono small">{positionen}</td>
      {grad !== undefined && <td className="num">{grad === null ? '' : `${formatDecimal(String(grad), 0)} %`}</td>}
    </tr>
  );
});

/** BIM: IFC-Modelle einlesen, Bauteile filtern und Mengen Positionen zuordnen */
export function Bim({ lv, schreibrecht, mutate, meldung }: Props) {
  const modelle = lv.bim?.modelle ?? [];
  const regeln = lv.bim?.regeln ?? [];
  const [modellId, setModellId] = useState<string | undefined>(modelle.at(-1)?.id);
  const [modell, setModell] = useState<BimModell | null>(null);
  const [laedt, setLaedt] = useState(false);
  const [filter, setFilter] = useState<BimFilter>({});
  const [menge, setMenge] = useState('');
  const [position, setPosition] = useState('');
  const [gruppierung, setGruppierung] = useState<BimGruppierung>('geschoss');
  const [faktor, setFaktor] = useState('');
  const [ziel, setZiel] = useState('');
  const [zeige3d, setZeige3d] = useState(false);
  const istAuftrag = lv.art === 'angebots-lv';
  /** Im Auftrags-LV bleiben die beauftragten Mengen unverändert; nur Regeln für Rechnungen werden neu gerechnet */
  const aenderbar = (r: BimRegel) => !istAuftrag || !!r.rechnungId;
  const [auswahl, setAuswahl] = useState<ReadonlySet<string>>(KEINE);
  const [nurGewaehlte, setNurGewaehlte] = useState(false);
  const [sortierung, setSortierung] = useState<{ spalte: Spalte; absteigend: boolean } | null>(null);
  const [anzahlSichtbar, setAnzahlSichtbar] = useState(ANZEIGE_SCHRITT);
  const tabelleRef = useRef<HTMLDivElement>(null);
  /** Zuletzt angeklicktes Bauteil: Beginn eines Bereichs mit Umschalt+Klick */
  const ankerRef = useRef<string | undefined>(undefined);
  const [bereich, setBereich] = useState<Bereich>(istAuftrag ? 'abrechnen' : 'position');
  const [abrPosition, setAbrPosition] = useState('');
  const dateiRef = useRef<HTMLInputElement>(null);
  const auswahlLeeren = () => { ankerRef.current = undefined; setAuswahl(KEINE); };

  useEffect(() => {
    if (!modellId) { setModell(null); return; }
    let ab = false;
    setLaedt(true);
    auswahlLeeren();
    api.bimModell(lv.id, modellId)
      .then((m) => { if (!ab) setModell(m); })
      .catch((e) => meldung(`Modell konnte nicht geladen werden: ${(e as Error).message}`, true))
      .finally(() => { if (!ab) setLaedt(false); });
    return () => { ab = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lv.id, modellId]);

  const positionen = useMemo(() => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined)
    .map((k) => ({ key: positionsSchluessel(k.nr, k.pos.mfv), text: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '), einheit: k.pos.einheit })), [lv]);
  const elemente = modell?.elemente ?? [];
  const klassen = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of elemente) m.set(grundKlasse(e.klasse), (m.get(grundKlasse(e.klasse)) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [elemente]);
  const geschosse = useMemo(() => [...new Set(elemente.map((e) => e.geschoss ?? ''))].filter(Boolean), [elemente]);
  const eigenschaftNamen = useMemo(() => [...new Set(elemente.flatMap((e) => Object.keys(e.eigenschaften)))].sort(), [elemente]);
  const gefiltert = useMemo(() => bimFiltern(elemente, filter), [elemente, filter]);
  const gefiltertIds = useMemo(() => new Set(gefiltert.map((e) => e.gid)), [gefiltert]);
  const filterAktiv = gefiltert.length < elemente.length;
  const gewaehlt = auswahl.size === 1 ? elemente.find((e) => auswahl.has(e.gid)) : undefined;
  const auswahlElemente = useMemo(() => (auswahl.size ? elemente.filter((e) => auswahl.has(e.gid)) : []), [elemente, auswahl]);
  const ausgeblendet = auswahlElemente.filter((e) => !gefiltertIds.has(e.gid)).length;
  const alleGewaehlt = gefiltert.length > 0 && gefiltert.every((e) => auswahl.has(e.gid));
  /** Angehakte Bauteile gehen vor; ohne Haken gilt der Filter */
  const betroffen = auswahl.size ? auswahlElemente : gefiltert;
  // Entspricht die Auswahl genau dem Filter, wird der Filter gespeichert: Er erfasst auch neue Bauteile im nächsten Modellstand
  const einzeln = auswahl.size > 0 && !(alleGewaehlt && !ausgeblendet);
  const regelFilter = useMemo<BimFilter>(() => (einzeln ? { bauteile: [...auswahl] } : filter), [einzeln, auswahl, filter]);
  const arten = useMemo(() => bimMengenarten(ausgeblendet ? elemente.filter((e) => gefiltertIds.has(e.gid) || auswahl.has(e.gid)) : gefiltert), [elemente, gefiltert, gefiltertIds, auswahl, ausgeblendet]);
  const gleicheTypen = useMemo(() => {
    const typen = new Set(auswahlElemente.map((e) => e.typ).filter(Boolean));
    return typen.size ? gefiltert.filter((e) => typen.has(e.typ) && !auswahl.has(e.gid)) : [];
  }, [auswahlElemente, gefiltert, auswahl]);

  const mehrereWaehlen = (els: BimElement[], an: boolean) => setAuswahl((alt) => {
    const neu = new Set(alt);
    for (const e of els) if (an) neu.add(e.gid); else neu.delete(e.gid);
    return neu;
  });
  const umschalten = (gid: string) => { ankerRef.current = gid; setAuswahl((alt) => { const neu = new Set(alt); if (!neu.delete(gid)) neu.add(gid); return neu; }); };
  const aufgemessen = useMemo(() => (istAuftrag ? bimAufgemessen(lv) : new Map()) as ReturnType<typeof bimAufgemessen>, [lv, istAuftrag]);
  const grad = useMemo(() => bimAbrechnungsgrad(aufgemessen, abrPosition || undefined), [aufgemessen, abrPosition]);
  const elementStand = useMemo(() => bimElementStand(lv, modell ?? undefined), [lv, modell]);
  const zuordnung = useMemo(() => (modell ? bimZuordnungen(modell, regeln) : new Map<string, string[]>()), [modell, regeln]);
  const zugeordnetIds = useMemo(() => new Set(zuordnung.keys()), [zuordnung]);
  const ohneZuordnung = useMemo(() => {
    if (!modell || !regeln.length) return [];
    const m = new Map<string, number>();
    for (const [k, n] of bimOhneZuordnung(modell, zugeordnetIds)) m.set(grundKlasse(k), (m.get(grundKlasse(k)) ?? 0) + n);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [modell, regeln, zugeordnetIds]);
  const pos = positionen.find((p) => p.key === position);
  const mengeAktiv = arten.some((a) => a.name === menge) ? menge : bimMengeVorschlag(arten, pos?.einheit) ?? arten[0]?.name ?? '';
  const mitMenge = betroffen.filter((e) => e.mengen[mengeAktiv]).length;
  const summe = betroffen.reduce((s, e) => s + (e.mengen[mengeAktiv]?.wert ?? 0), 0);
  const art = arten.find((a) => a.name === mengeAktiv);
  const rechnungen = lv.abrechnung?.rechnungen ?? [];

  const spalten: [Spalte, string][] = [
    ['bauteil', 'Bauteil'], ['name', 'Name'], ['typ', 'Typ'], ['geschoss', 'Geschoß'], ['material', 'Material'], ['menge', mengeAktiv], ['position', 'Position'],
    ...(istAuftrag ? [['grad', 'Abgerechnet'] as [Spalte, string]] : []),
  ];
  const liste = useMemo(() => {
    const basis = nurGewaehlte && auswahl.size ? auswahlElemente : gefiltert;
    if (!sortierung) return basis;
    const wert: Record<Spalte, (e: BimElement) => string | number | undefined> = {
      bauteil: (e) => klassenText(grundKlasse(e.klasse)), name: (e) => e.name, typ: (e) => e.typ, geschoss: (e) => e.geschoss, material: (e) => e.material,
      menge: (e) => e.mengen[mengeAktiv]?.wert, position: (e) => zuordnung.get(e.gid)?.join(', '), grad: (e) => grad.get(e.gid),
    };
    return bimSortieren(basis, wert[sortierung.spalte], sortierung.absteigend);
    // Die Auswahl zählt nur bei „Nur gewählte zeigen“, sonst würde jeder Haken neu sortieren
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gefiltert, nurGewaehlte ? auswahlElemente : null, nurGewaehlte, sortierung, mengeAktiv, zuordnung, grad]);
  const listeGewaehlt = liste.length > 0 && liste.every((e) => auswahl.has(e.gid));
  const sortieren = (spalte: Spalte) => setSortierung((alt) => (alt?.spalte !== spalte ? { spalte, absteigend: false } : alt.absteigend ? null : { spalte, absteigend: true }));
  // Neue Reihenfolge oder anderer Filter: Liste wieder von oben
  useEffect(() => { setAnzahlSichtbar(ANZEIGE_SCHRITT); if (tabelleRef.current) tabelleRef.current.scrollTop = 0; }, [filter, sortierung, nurGewaehlte, modell]);
  useEffect(() => { if (!auswahl.size) setNurGewaehlte(false); }, [auswahl]);

  const klickRef = useRef<(gid: string, bereich: boolean) => void>(() => undefined);
  klickRef.current = (gid, bereich) => {
    const von = bereich ? liste.findIndex((e) => e.gid === ankerRef.current) : -1;
    if (von < 0) { umschalten(gid); return; }
    const bis = liste.findIndex((e) => e.gid === gid);
    mehrereWaehlen(liste.slice(Math.min(von, bis), Math.max(von, bis) + 1), !auswahl.has(gid));
    ankerRef.current = gid;
  };
  const zeileKlick = useCallback((gid: string, bereich: boolean) => klickRef.current(gid, bereich), []);

  const toggle = (liste: string[] | undefined, wert: string) => {
    const l = liste ?? [];
    const neu = l.includes(wert) ? l.filter((x) => x !== wert) : [...l, wert];
    return neu.length ? neu : undefined;
  };

  const hochladen = async (file: File) => {
    setLaedt(true);
    try {
      const info = await api.bimHochladen(lv.id, file);
      const alteRegeln = regeln.length > 0 && modelle.length > 0;
      const umhaengen = alteRegeln && confirm(`„${file.name}“ eingelesen (${info.anzahlElemente} Bauteile).\n\nDie bestehenden Zuordnungsregeln auf dieses Modell übertragen${istAuftrag ? '? Die beauftragten Mengen bleiben unverändert.' : ' und alle Mengen neu übernehmen?'}`);
      let neuModell: BimModell | undefined;
      if (umhaengen) neuModell = await api.bimModell(lv.id, info.id);
      mutate((d) => {
        d.bim ??= { modelle: [], regeln: [] };
        d.bim.modelle.push(info);
        if (umhaengen && neuModell) {
          for (const r of d.bim.regeln) { r.modellId = info.id; if (aenderbar(r)) bimRegelAnwenden(d, neuModell, r); }
        }
      });
      setModellId(info.id);
      meldung(`IFC-Modell „${file.name}“ eingelesen: ${info.anzahlElemente} Bauteile.${umhaengen ? ` Regeln übertragen${istAuftrag ? '.' : ', Mengen neu übernommen.'}${neuModell ? fehlendText(neuModell, regeln) : ''}` : ''}`);
    } catch (e) {
      meldung((e as Error).message, true);
    } finally {
      setLaedt(false);
    }
  };

  const modellEntfernen = async (id: string) => {
    const n = regeln.filter((r) => r.modellId === id).length;
    if (!confirm(`Modell entfernen?${n ? ` ${n} Zuordnungsregel(n) und die übernommenen BIM-Zeilen werden ebenfalls entfernt.` : ''}`)) return;
    await api.bimLoeschen(lv.id, id);
    mutate((d) => {
      if (!d.bim) return;
      for (const r of d.bim.regeln.filter((x) => x.modellId === id)) bimRegelZeilenEntfernen(d, r.id);
      d.bim.regeln = d.bim.regeln.filter((r) => r.modellId !== id);
      d.bim.modelle = d.bim.modelle.filter((m) => m.id !== id);
    });
    if (modellId === id) setModellId(modelle.filter((m) => m.id !== id).at(-1)?.id);
  };

  const regelAnlegen = () => {
    if (!modell || !pos || !mengeAktiv) return;
    const r: BimRegel = { ...neueBimRegel(modell.id, pos.key, structuredClone(regelFilter), mengeAktiv, gruppierung), faktor: faktor.trim() || undefined, rechnungId: ziel || undefined };
    let ergebnis: { zeilen: number; summe: string } | undefined;
    try {
      mutate((d) => {
        d.bim ??= { modelle: [], regeln: [] };
        d.bim.regeln.push(r);
        ergebnis = bimRegelAnwenden(d, modell, r);
      });
      if (ergebnis) meldung(`${ergebnis.zeilen} Zeile(n) mit ${formatDecimal(ergebnis.summe, 3)} ${art?.einheit ?? ''} in Position ${pos.key} übernommen.`);
      auswahlLeeren();
    } catch (e) {
      meldung((e as Error).message, true);
    }
  };

  const fehlendText = (m: BimModell, rs: BimRegel[]) => {
    const n = rs.reduce((s, r) => s + bimFehlendeBauteile(m, r.filter), 0);
    return n ? ` Achtung: ${n} einzeln gewählte${n === 1 ? 's Bauteil gibt' : ' Bauteile gibt'} es in diesem Modellstand nicht mehr.` : '';
  };

  const neuUebernehmen = (ids?: string[]) => {
    if (!modell) return;
    const zuRechnen = regeln.filter((r) => r.modellId === modell.id && aenderbar(r) && (!ids || ids.includes(r.id)));
    mutate((d) => { for (const r of d.bim?.regeln ?? []) if (zuRechnen.some((b) => b.id === r.id)) bimRegelAnwenden(d, modell, r); });
    meldung(`${zuRechnen.length} Regel(n) neu übernommen.${fehlendText(modell, zuRechnen)}`);
  };

  const regelEntfernen = (id: string) => mutate((d) => {
    bimRegelZeilenEntfernen(d, id);
    if (d.bim) d.bim.regeln = d.bim.regeln.filter((r) => r.id !== id);
  });

  const elementEntfernen = (id: string, name: string) => {
    if (!confirm(`Zuordnung „${name}“ entfernen? Die Mengen aus dem Modell und die dafür angelegten, sonst nicht verwendeten Positionen werden entfernt.`)) return;
    mutate((d) => { bimElementEntfernen(d, id); });
  };

  const regelSumme = (r: BimRegel) => (modell && r.modellId === modell.id
    ? bimFiltern(modell.elemente, r.filter).reduce((s, e) => s + (e.mengen[r.menge]?.wert ?? 0), 0) : undefined);

  return (
    <main className="bim pad">
      <div className="row center">
        <h2>BIM-Mengenermittlung</h2>
        <span className="spacer" />
        {modelle.length > 0 && (
          <label className="inline">Modell
            <select value={modellId ?? ''} onChange={(e) => setModellId(e.target.value)}>
              {modelle.map((m) => <option key={m.id} value={m.id}>{m.dateiname} ({m.anzahlElemente} Bauteile, {new Date(m.importiertAm).toLocaleDateString('de-AT')})</option>)}
            </select>
          </label>
        )}
        {modellId && <a className="btn small" href={api.bimXlsxUrl(lv.id, modellId)}>Bauteilliste Excel</a>}
        {modellId && schreibrecht && <button className="btn small danger" onClick={() => modellEntfernen(modellId)}>Modell entfernen</button>}
        {schreibrecht && <button className="btn small primary" disabled={laedt} onClick={() => dateiRef.current?.click()}>IFC-Modell einlesen …</button>}
        <input ref={dateiRef} type="file" accept=".ifc,.ifczip" hidden aria-label="IFC-Datei" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void hochladen(f); }} />
      </div>
      {laedt && <p className="muted">Modell wird verarbeitet …</p>}
      {!modelle.length && !laedt && (
        <div className="leer">
          <p>Noch kein Modell. Lesen Sie ein IFC-Modell (IFC 2x3, IFC 4) aus ArchiCAD, Revit, Allplan oder einem anderen CAD-Programm ein.</p>
          <p className="muted small">Die Mengen werden aus den Mengensätzen des Modells gelesen oder, wenn diese fehlen, aus der Geometrie berechnet
            (Volumen, Oberfläche, Grund- und Seitenfläche, Länge, Breite, Höhe; bei mehrschichtigen Bauteilen auch je Schicht).</p>
        </div>
      )}
      {modell && (
        <div className="bim-layout">
          <aside className="bim-filter">
            <h4>Bauteile</h4>
            {klassen.map(([k, n]) => (
              <label key={k} className="inline small"><input type="checkbox" checked={!!filter.klassen?.includes(k)} onChange={() => setFilter({ ...filter, klassen: toggle(filter.klassen, k) })} /> {klassenText(k)} <span className="muted">({n})</span></label>
            ))}
            {geschosse.length > 0 && <h4>Geschoße</h4>}
            {geschosse.map((g) => (
              <label key={g} className="inline small"><input type="checkbox" checked={!!filter.geschosse?.includes(g)} onChange={() => setFilter({ ...filter, geschosse: toggle(filter.geschosse, g) })} /> {g}</label>
            ))}
            <h4>Suche</h4>
            <label className="small">Typ enthält<input value={filter.typ ?? ''} onChange={(e) => setFilter({ ...filter, typ: e.target.value || undefined })} /></label>
            <label className="small">Material enthält<input value={filter.material ?? ''} onChange={(e) => setFilter({ ...filter, material: e.target.value || undefined })} /></label>
            <label className="small">Name enthält<input value={filter.name ?? ''} onChange={(e) => setFilter({ ...filter, name: e.target.value || undefined })} /></label>
            <label className="small">Eigenschaft
              <input list="bim-eigenschaften" value={filter.eigenschaft?.name ?? ''} placeholder="z.B. Pset_WallCommon.IsExternal"
                onChange={(e) => setFilter({ ...filter, eigenschaft: e.target.value ? { name: e.target.value, wert: filter.eigenschaft?.wert ?? '' } : undefined })} />
            </label>
            {filter.eigenschaft?.name && <label className="small">Wert enthält<input value={filter.eigenschaft.wert} onChange={(e) => setFilter({ ...filter, eigenschaft: { name: filter.eigenschaft!.name, wert: e.target.value } })} /></label>}
            <datalist id="bim-eigenschaften">{eigenschaftNamen.map((n) => <option key={n} value={n} />)}</datalist>
            <button className="btn small" onClick={() => setFilter({})}>Filter zurücksetzen</button>
          </aside>

          <section className="bim-liste">
            {zeige3d && modellId && (
              <Bim3d lvId={lv.id} modellId={modellId} hervorgehoben={gefiltertIds} filterAktiv={filterAktiv} zugeordnet={zugeordnetIds} ausgewaehlt={auswahl} onWahl={umschalten} abgerechnet={istAuftrag ? grad : undefined} />
            )}
            <div className="row center">
              <button className={`btn small${zeige3d ? ' active' : ''}`} onClick={() => setZeige3d(!zeige3d)}>{zeige3d ? '3D-Ansicht ausblenden' : '3D-Ansicht'}</button>
              <strong>{gefiltert.length} von {elemente.length} Bauteilen</strong>
              
              <span className="spacer" />
              <label className="inline">Menge
                <select value={mengeAktiv} onChange={(e) => setMenge(e.target.value)}>
                  {arten.map((a) => <option key={a.name} value={a.name}>{a.name} ({a.einheit}){a.anzahl < gefiltert.length + ausgeblendet ? ` – ${a.anzahl} Bauteile` : ''}</option>)}
                </select>
              </label>
              <span>{auswahl.size ? 'Summe der Auswahl' : 'Summe'} <strong>{f3(summe)} {art?.einheit}</strong>{mitMenge < betroffen.length && <span className="muted small"> ({mitMenge} von {betroffen.length} mit dieser Menge)</span>}</span>
            </div>
            <div className="row center bim-auswahl">
              <button className="btn small" disabled={!gefiltert.length || alleGewaehlt} onClick={() => mehrereWaehlen(gefiltert, true)}>{filterAktiv ? 'Alle gefilterten' : 'Alle'} anhaken ({gefiltert.length})</button>
              {auswahl.size > 0 && <>
                <strong>{auswahl.size} gewählt</strong>
                {ausgeblendet > 0 && !nurGewaehlte && <span className="small muted">(davon {ausgeblendet} durch den Filter ausgeblendet)</span>}
                <button className="btn small" title="Alle gefilterten Bauteile mit demselben Typ wie die gewählten anhaken" disabled={!gleicheTypen.length} onClick={() => mehrereWaehlen(gleicheTypen, true)}>Gleiche Typen dazu{gleicheTypen.length ? ` (${gleicheTypen.length})` : ''}</button>
                <button className={`btn small${nurGewaehlte ? ' active' : ''}`} aria-pressed={nurGewaehlte} onClick={() => setNurGewaehlte(!nurGewaehlte)}>Nur gewählte zeigen</button>
                <button className="btn small" onClick={auswahlLeeren}>Auswahl aufheben</button>
              </>}
              {!auswahl.size && <span className="small muted">Zeile anklicken zum Anhaken, Umschalt+Klick für einen Bereich</span>}
              <span className="spacer" />
              {istAuftrag && <span className="small muted">{[...grad.values()].filter((x) => x >= 100).length} von {elemente.length} Bauteilen abgerechnet{abrPosition ? ` (Position ${abrPosition})` : ''}</span>}
            </div>
            <div className="table-wrap" ref={tabelleRef} onScroll={(ev) => {
              const t = ev.currentTarget;
              if (anzahlSichtbar < liste.length && t.scrollTop + t.clientHeight > t.scrollHeight - 600) setAnzahlSichtbar(anzahlSichtbar + ANZEIGE_SCHRITT);
            }}>
              <table className="grid bim-tabelle">
                <thead><tr>
                  <th className="bim-haken"><input type="checkbox" aria-label="Alle angezeigten Bauteile anhaken" title="Alle angezeigten anhaken oder abwählen" disabled={!liste.length} checked={listeGewaehlt} ref={(x) => { if (x) x.indeterminate = !listeGewaehlt && liste.some((e) => auswahl.has(e.gid)); }} onChange={() => mehrereWaehlen(liste, !listeGewaehlt)} /></th>
                  {spalten.map(([key, titel]) => {
                    const aktiv = sortierung?.spalte === key;
                    return (
                      <th key={key} className={ZAHL_SPALTEN.has(key) ? 'num' : undefined} aria-sort={aktiv ? (sortierung.absteigend ? 'descending' : 'ascending') : undefined}>
                        <button type="button" className="bim-sort" title={!aktiv ? 'Aufsteigend sortieren' : sortierung.absteigend ? 'Reihenfolge des Modells' : 'Absteigend sortieren'} onClick={() => sortieren(key)}>
                          {titel}<span className="bim-pfeil" aria-hidden="true">{aktiv ? (sortierung.absteigend ? '▼' : '▲') : ''}</span>
                        </button>
                      </th>
                    );
                  })}
                </tr></thead>
                <tbody>
                  {liste.slice(0, anzahlSichtbar).map((e) => (
                    <BauteilZeile key={e.gid} e={e} gewaehlt={auswahl.has(e.gid)} menge={mengeAktiv} positionen={zuordnung.get(e.gid)?.join(', ')} grad={istAuftrag ? grad.get(e.gid) ?? null : undefined} onKlick={zeileKlick} />
                  ))}
                </tbody>
              </table>
            </div>
            {gewaehlt && (
              <div className="bim-wahl">
                <strong>{klassenText(grundKlasse(gewaehlt.klasse))}{gewaehlt.name ? ` „${gewaehlt.name}“` : ''}</strong>
                {gewaehlt.typ && <span> · {gewaehlt.typ}</span>}{gewaehlt.geschoss && <span> · {gewaehlt.geschoss}</span>}{gewaehlt.material && <span> · {gewaehlt.material}</span>}
                {zuordnung.get(gewaehlt.gid) && <span className="mono small"> · Pos. {zuordnung.get(gewaehlt.gid)!.join(', ')}</span>}
                <div className="small muted">{Object.entries(gewaehlt.mengen).map(([k, m]) => `${k} ${f3(m.wert)}`).join(' · ')}</div>
                {aufgemessen.get(gewaehlt.gid)?.map((x) => <div key={x.zeileId} className="small">Abgerechnet in Aufmaßblatt {x.blattNr}, Position <span className="mono">{x.position}</span>: {formatDecimal(x.anteil, 0)} %{x.geprueft ? ' (geprüft)' : ''}</div>)}
                <button className="btn small" onClick={auswahlLeeren}>×</button>
              </div>
            )}

            {schreibrecht && (
              <div className="bim-regel">
                <div className="bim-bereiche">
                  {istAuftrag && <button className={`btn small${bereich === 'abrechnen' ? ' active' : ''}`} onClick={() => setBereich('abrechnen')}>Bauteile abrechnen</button>}
                  {!istAuftrag && <button className={`btn small${bereich === 'element' ? ' active' : ''}`} onClick={() => setBereich('element')}>Bauelement zuordnen</button>}
                  <button className={`btn small${bereich === 'position' ? ' active' : ''}`} onClick={() => setBereich('position')}>Mengen in Position übernehmen</button>
                </div>
                {bereich === 'element' && <BimElementForm lv={lv} modell={modell} mutate={mutate} meldung={meldung} filter={regelFilter} filterText={filterText(regelFilter)} gefiltert={betroffen} gruppierungen={GRUPPIERUNG} onErledigt={auswahlLeeren} />}
                {bereich === 'abrechnen' && <BimAbrechnungForm lv={lv} modell={modell} mutate={mutate} meldung={meldung} auswahl={auswahl} position={abrPosition} onPosition={setAbrPosition} onErledigt={auswahlLeeren} />}
                {bereich === 'position' && <>
                <div className="row">
                  <label>Position
                    <select value={position} onChange={(e) => setPosition(e.target.value)} aria-label="Position">
                      <option value="">– Position wählen –</option>
                      {positionen.map((p) => <option key={p.key} value={p.key}>{p.key} {p.text} ({p.einheit})</option>)}
                    </select>
                  </label>
                  <label>Zeilen
                    <select value={gruppierung} onChange={(e) => setGruppierung(e.target.value as BimGruppierung)}>
                      {Object.entries(GRUPPIERUNG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label>Faktor<input className="w6" value={faktor} placeholder="z.B. 1,05" onChange={(e) => setFaktor(e.target.value)} /></label>
                  {rechnungen.length > 0 && (
                    <label>Ziel
                      <select value={ziel} onChange={(e) => setZiel(e.target.value)}>
                        <option value="">Mengenermittlung (LV)</option>
                        {rechnungen.map((r) => <option key={r.id} value={r.id}>Ausmaß {r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                {pos && art && pos.einheit && !einheitPasst(pos.einheit, art.einheit) && (
                  <p className="warn small">Achtung: Die Position hat die Einheit „{pos.einheit}“, die gewählte Menge ist in {art.einheit}.</p>
                )}
                <p className="small">{auswahl.size
                  ? <>Übernommen {auswahl.size === 1 ? 'wird' : 'werden'} <strong>{auswahl.size === 1 ? 'das angehakte Bauteil' : `die ${auswahl.size} angehakten Bauteile`}</strong>.</>
                  : <>Nichts angehakt: Übernommen werden <strong>alle {gefiltert.length} {filterAktiv ? 'gefilterten ' : ''}Bauteile</strong>.</>}{mengeAktiv && mitMenge < betroffen.length && ` ${betroffen.length - mitMenge} davon ohne „${mengeAktiv}“ ${betroffen.length - mitMenge === 1 ? 'wird' : 'werden'} ausgelassen.`}</p>
                <button className="btn primary" disabled={!pos || !mengeAktiv || !mitMenge} onClick={regelAnlegen}>
                  {mitMenge} {mitMenge === 1 ? 'Bauteil' : 'Bauteile'} ({f3(summe)} {art?.einheit}) übernehmen
                </button>
                <p className="muted small">{einzeln ? 'Die angehakten Bauteile werden als Regel gespeichert. Ein neuer Modellstand aktualisiert ihre Mengen; neue Bauteile kommen nur über einen Filter automatisch dazu.' : 'Der Filter wird als Regel gespeichert. Nach einem neuen Modellstand können alle Regeln mit einem Klick neu übernommen werden.'}</p>
                </>}
              </div>
            )}
          </section>
        </div>
      )}

      {elementStand.length > 0 && (
        <section className="bim-regeln">
          <h3>Zugeordnete Bauelemente</h3>
          <table className="grid">
            <thead><tr><th>Bauelement</th><th>Bauteile</th><th>Menge</th><th className="num">Elementmenge</th><th>Positionen</th><th className="num">Kosten netto</th><th /></tr></thead>
            <tbody>
              {elementStand.map((s) => (
                <tr key={s.zuordnungId}>
                  <td>{s.name}</td>
                  <td>{filterText(s.filter)}{s.bauteile !== undefined && <span className="muted"> ({s.bauteile})</span>}{s.modellId !== modellId && <span className="muted small"> (anderes Modell)</span>}</td>
                  <td>{s.menge}</td>
                  <td className="num">{s.elementmenge !== undefined && `${formatDecimal(s.elementmenge, 3)} ${s.einheit}`}</td>
                  <td className="mono small">{s.positionen.join(', ')}</td>
                  <td className="num" title={s.ohnePreis ? `${s.ohnePreis} Position(en) ohne Einheitspreis` : undefined}>{s.kosten !== undefined && s.ohnePreis < s.positionen.length ? `${formatDecimal(s.kosten, 2)}${s.ohnePreis ? ' *' : ''}` : '–'}</td>
                  <td>{schreibrecht && !istAuftrag && <button className="btn tiny danger" title="Zuordnung samt Mengen entfernen" onClick={() => elementEntfernen(s.zuordnungId, s.name)}>×</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {elementStand.some((s) => s.ohnePreis > 0 && s.ohnePreis < s.positionen.length) && <p className="muted small">* Nicht alle Positionen dieses Bauelements haben einen Einheitspreis.</p>}
        </section>
      )}

      {ohneZuordnung.length > 0 && !istAuftrag && (
        <p className="small bim-offen">Noch ohne Zuordnung: {ohneZuordnung.map(([k, n]) => `${n} × ${klassenText(k)}`).join(', ')}</p>
      )}

      {regeln.length > 0 && (
        <section className="bim-regeln">
          <div className="row center">
            <h3>Zuordnungsregeln</h3>
            <span className="spacer" />
            {schreibrecht && modell && regeln.some(aenderbar) && <button className="btn small" onClick={() => neuUebernehmen()}>Alle Regeln neu übernehmen</button>}
          </div>
          <table className="grid">
            <thead><tr><th>Position</th><th>Bauteile</th><th>Menge</th><th>Zeilen</th><th>Ziel</th><th className="num">Summe</th><th /></tr></thead>
            <tbody>
              {regeln.map((r) => {
                const s = regelSumme(r);
                const p = positionen.find((x) => x.key === r.position);
                const re = rechnungen.find((x) => x.id === r.rechnungId);
                return (
                  <tr key={r.id}>
                    <td className="mono" title={p?.text}>{r.position} <span className="muted">{p?.text}</span>{r.element && <span className="muted small"> ({r.element.name})</span>}</td>
                    <td>{filterText(r.filter)}{modell && r.modellId === modell.id && bimFehlendeBauteile(modell, r.filter) > 0 && <span className="warn-text small"> ({bimFehlendeBauteile(modell, r.filter)} nicht mehr im Modell)</span>}{r.modellId !== modellId && <span className="muted small"> (anderes Modell)</span>}</td>
                    <td>{r.menge}{r.faktor ? ` × ${r.faktor}` : ''}</td>
                    <td>{GRUPPIERUNG[r.gruppierung]}</td>
                    <td>{re ? `Ausmaß ${re.art === 'schluss' ? 'SR' : `${re.nr}. TR`}` : 'LV'}</td>
                    <td className="num">{s === undefined ? '' : f3(s)}</td>
                    <td className="nowrap">
                      {schreibrecht && modell && r.modellId === modell.id && aenderbar(r) && <button className="btn tiny" onClick={() => neuUebernehmen([r.id])}>neu übernehmen</button>}
                      {schreibrecht && !r.element && aenderbar(r) && <button className="btn tiny danger" title="Regel und übernommene Zeilen entfernen" onClick={() => regelEntfernen(r.id)}>×</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </main>
  );
}
