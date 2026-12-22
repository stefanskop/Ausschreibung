import { useEffect, useMemo, useState } from 'react';
import {
  abrechnungsVorschlaege, allePositionen, aufmassblaetter, bauteileInsAufmassblatt, bauteilZeilen, bimElementDoppelt, bimElementZuordnen, bimMengenarten, bimMengeVorschlag,
  formatDecimal, neuesAufmassblatt, positionsSchluessel,
  type Bauelement, type BimElement, type BimFilter, type BimGruppierung, type BimModell, type Leistungsverzeichnis,
} from '@ausschreibung/core';
import { stammdaten } from './api';

interface Props {
  lv: Leistungsverzeichnis;
  modell: BimModell;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
}

const mengeText = (n: number) => `${n} ${n === 1 ? 'Bauteil' : 'Bauteile'}`;

/** Nr. 5: gefilterte Bauteile einem Bauelement zuordnen; daraus entstehen Positionen und Mengen */
export function BimElementForm({ lv, modell, mutate, meldung, filter, filterText, gefiltert, gruppierungen, onErledigt }: Props & { onErledigt: () => void; filter: BimFilter; filterText: string; gefiltert: BimElement[]; gruppierungen: Record<BimGruppierung, string> }) {
  const [elemente, setElemente] = useState<Bauelement[] | null>(null);
  const [elementId, setElementId] = useState('');
  const [menge, setMenge] = useState('');
  const [faktor, setFaktor] = useState('');
  const [gruppierung, setGruppierung] = useState<BimGruppierung>('geschoss');
  useEffect(() => {
    stammdaten.liste('bauelement').then((l) => setElemente(l.sort((a, b) => a.name.localeCompare(b.name)))).catch((e) => { setElemente([]); meldung((e as Error).message, true); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const e = elemente?.find((x) => x.id === elementId);
  const arten = useMemo(() => bimMengenarten(gefiltert), [gefiltert]);
  const mengeAktiv = arten.some((a) => a.name === menge) ? menge : bimMengeVorschlag(arten, e?.einheit) ?? arten[0]?.name ?? '';
  const art = arten.find((a) => a.name === mengeAktiv);
  const mit = gefiltert.filter((x) => x.mengen[mengeAktiv]);
  const summe = mit.reduce((s, x) => s + x.mengen[mengeAktiv]!.wert, 0);
  const doppelt = useMemo(() => (e ? bimElementDoppelt(lv, modell, e.id, new Set(gefiltert.map((x) => x.gid))) : 0), [lv, modell, e, gefiltert]);

  const zuordnen = () => {
    if (!e) return;
    if (doppelt && !confirm(`${mengeText(doppelt)} dieser Auswahl ${doppelt === 1 ? 'ist' : 'sind'} „${e.name}“ bereits zugeordnet und würde${doppelt === 1 ? '' : 'n'} doppelt zählen. Trotzdem zuordnen?`)) return;
    try {
      let r: ReturnType<typeof bimElementZuordnen> | undefined;
      mutate((d) => { r = bimElementZuordnen(d, modell, e, { filter, menge: mengeAktiv, faktor, gruppierung }); });
      if (r) {
        meldung(`„${e.name}“ zugeordnet: ${r.neu.length} Positionen angelegt, ${r.vorhanden.length} vorhandene verwendet.${r.ersetzt.length ? ` Die bisherige Menge von ${r.ersetzt.join(', ')} wurde durch die Menge aus dem Modell ersetzt.` : ''}`);
        onErledigt();
      }
    } catch (err) { meldung((err as Error).message, true); }
  };

  if (elemente && !elemente.length) {
    return <p className="muted small">Es gibt noch keine Bauelemente. Ein Bauelement fasst Positionen mit Mengenfaktor zusammen, z.B. einen Wandaufbau je m². Speichern Sie es im LV unter „Werkzeuge“ aus vorhandenen Positionen.</p>;
  }
  return (
    <>
      <p className="muted small">Jede Position des Bauelements wird in ihrer Leistungsgruppe angelegt oder wiederverwendet und bekommt ihre Menge aus dem Modell. Auswahl: {filterText}.</p>
      <div className="row">
        <label>Bauelement
          <select value={elementId} onChange={(x) => setElementId(x.target.value)}>
            <option value="">– Bauelement wählen –</option>
            {(elemente ?? []).map((x) => <option key={x.id} value={x.id}>{x.gruppe ? `${x.gruppe}: ` : ''}{x.name} ({x.teile.length} Pos., je {x.einheit})</option>)}
          </select>
        </label>
        <label>Menge des Bauelements
          <select value={mengeAktiv} onChange={(x) => setMenge(x.target.value)}>
            {arten.map((a) => <option key={a.name} value={a.name}>{a.name} ({a.einheit})</option>)}
          </select>
        </label>
        <label>Faktor<input className="w6" value={faktor} placeholder="z.B. 1,05" onChange={(x) => setFaktor(x.target.value)} /></label>
        <label>Zeilen
          <select value={gruppierung} onChange={(x) => setGruppierung(x.target.value as BimGruppierung)}>
            {Object.entries(gruppierungen).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
      </div>
      {e && (
        <ul className="small bim-teile">
          {e.teile.map((t, i) => (
            <li key={i}><span className="mono">{t.herkunft ? `${t.herkunft.lg}${t.herkunft.ulg}${t.herkunft.gt}${t.position.ftnr ?? ''}` : 'neu'}</span> {t.position.stichwort ?? [t.position.stichwortKurz, t.position.stichwortLuecke].filter(Boolean).join(' ')} <span className="muted">{formatDecimal(t.faktor, 4)} {t.position.einheit} je {e.einheit}</span></li>
          ))}
        </ul>
      )}
      {doppelt > 0 && <p className="warn small">{mengeText(doppelt)} dieser Auswahl {doppelt === 1 ? 'ist' : 'sind'} dem Bauelement bereits zugeordnet.</p>}
      <button className="btn primary" disabled={!e || !mit.length} onClick={zuordnen}>
        {mengeText(mit.length)} ({formatDecimal(summe.toFixed(3), 3)} {art?.einheit}) zuordnen
      </button>
    </>
  );
}

/** Nr. 6: im Modell gewählte Bauteile als Zeilen in ein Aufmaßblatt übernehmen */
export function BimAbrechnungForm({ lv, modell, mutate, meldung, auswahl, position, onPosition, onErledigt }: Props & { auswahl: ReadonlySet<string>; position: string; onPosition: (p: string) => void; onErledigt: () => void }) {
  const [blattId, setBlattId] = useState('');
  const [menge, setMenge] = useState('');
  const [faktor, setFaktor] = useState('');
  const [anteil, setAnteil] = useState('100');
  const positionen = useMemo(() => [...allePositionen(lv)].filter((k) => k.pos.einheit !== undefined).map((k) => ({
    key: positionsSchluessel(k.nr, k.pos.mfv), einheit: k.pos.einheit, text: k.pos.stichwort ?? [k.pos.stichwortKurz, k.pos.stichwortLuecke].filter(Boolean).join(' '),
  })), [lv]);
  const vorschlaege = useMemo(() => abrechnungsVorschlaege(lv, modell, auswahl), [lv, modell, auswahl]);
  const pos = positionen.find((p) => p.key === position);
  const arten = useMemo(() => bimMengenarten(modell.elemente.filter((e) => auswahl.has(e.gid))), [modell, auswahl]);
  const mengeAktiv = arten.some((a) => a.name === menge) ? menge : bimMengeVorschlag(arten, pos?.einheit) ?? arten[0]?.name ?? '';
  const art = arten.find((a) => a.name === mengeAktiv);
  const offene = aufmassblaetter(lv).filter((b) => b.status !== 'geprueft');
  const blatt = offene.find((b) => b.id === blattId) ?? (blattId === 'neu' ? undefined : offene.at(-1));

  const positionWaehlen = (key: string) => {
    onPosition(key);
    const v = vorschlaege.find((x) => x.position === key);
    setMenge(v?.menge ?? '');
    setFaktor(v?.faktor ?? '');
  };

  const vorschau = useMemo(() => {
    if (!pos || !auswahl.size || !mengeAktiv) return undefined;
    try { return { u: bauteilZeilen(lv, modell, { gids: auswahl, position: pos.key, menge: mengeAktiv, faktor, anteil }) }; } catch (e) { return { fehler: (e as Error).message }; }
  }, [lv, modell, pos, auswahl, mengeAktiv, faktor, anteil]);

  const uebernehmen = () => {
    if (!pos) return;
    try {
      let r: ReturnType<typeof bauteileInsAufmassblatt> | undefined;
      let nr = '';
      mutate((d) => {
        const b = blatt ?? neuesAufmassblatt(d, { bezeichnung: `Aus BIM-Modell ${modell.dateiname}`.slice(0, 60) });
        nr = b.nr;
        r = bauteileInsAufmassblatt(d, b.id, modell, { gids: auswahl, position: pos.key, menge: mengeAktiv, faktor, anteil });
      });
      if (!r) return;
      meldung(`${r.zeilen} Zeile(n) mit ${formatDecimal(r.summe, 3)} ${pos.einheit} in Aufmaßblatt ${nr}, Position ${pos.key} übernommen.${r.bereits.length ? ` ${mengeText(r.bereits.length)} waren schon abgerechnet und wurden ausgelassen.` : ''}`);
      onErledigt();
    } catch (e) { meldung((e as Error).message, true); }
  };

  const u = vorschau?.u;
  return (
    <>
      <p className="muted small">Bauteile in der 3D-Ansicht oder in der Liste anklicken, Umschalt+Klick in der Liste wählt einen Bereich. Jede Zeile merkt sich ihr Bauteil, deshalb kann es in derselben Position nicht doppelt abgerechnet werden.</p>
      <div className="row">
        <label>Position
          <select value={position} onChange={(e) => positionWaehlen(e.target.value)}>
            <option value="">– Position wählen –</option>
            {vorschlaege.length > 0 && (
              <optgroup label="Den Bauteilen zugeordnet">
                {vorschlaege.map((v) => { const p = positionen.find((x) => x.key === v.position); return p && <option key={`v-${p.key}`} value={p.key}>{p.key} {p.text} ({p.einheit})</option>; })}
              </optgroup>
            )}
            <optgroup label="Alle Positionen">
              {positionen.filter((p) => !vorschlaege.some((v) => v.position === p.key)).map((p) => <option key={p.key} value={p.key}>{p.key} {p.text} ({p.einheit})</option>)}
            </optgroup>
          </select>
        </label>
        <label>Menge
          <select value={mengeAktiv} onChange={(e) => setMenge(e.target.value)}>
            {arten.map((a) => <option key={a.name} value={a.name}>{a.name} ({a.einheit})</option>)}
          </select>
        </label>
        <label>Faktor<input className="w6" value={faktor} placeholder="z.B. 2" onChange={(e) => setFaktor(e.target.value)} /></label>
        <label title="Teilweise fertige Bauteile, z.B. 60 %. Der Rest kann später abgerechnet werden.">Anteil %<input className="w4" value={anteil} onChange={(e) => setAnteil(e.target.value)} /></label>
        <label>Aufmaßblatt
          <select value={blatt?.id ?? 'neu'} onChange={(e) => setBlattId(e.target.value)}>
            <option value="neu">+ Neues Aufmaßblatt</option>
            {offene.map((b) => <option key={b.id} value={b.id}>{b.nr} {b.bezeichnung ?? ''}</option>)}
          </select>
        </label>
      </div>
      {vorschau?.fehler && <p className="warn small">{vorschau.fehler}</p>}
      {u && u.bereits.length > 0 && <p className="warn small">{mengeText(u.bereits.length)} in dieser Position schon vollständig abgerechnet, {u.bereits.length === 1 ? 'wird' : 'werden'} ausgelassen.</p>}
      {u && u.gekuerzt.length > 0 && <p className="warn small">Bei {mengeText(u.gekuerzt.length)} ist nur noch ein Teil offen, es wird der Rest übernommen.</p>}
      {u && u.ohneMenge.length > 0 && <p className="warn small">{mengeText(u.ohneMenge.length)} ohne „{mengeAktiv}“, {u.ohneMenge.length === 1 ? 'wird' : 'werden'} ausgelassen.</p>}
      {pos && art && !einheitPasst(pos.einheit!, art.einheit) && !faktor.trim() && <p className="warn small">Achtung: Die Position hat die Einheit „{pos.einheit}“, die gewählte Menge ist in {art.einheit}.</p>}
      <button className="btn primary" disabled={!u?.zeilen} onClick={uebernehmen}>
        {u ? `${mengeText(u.zeilen)} (${formatDecimal(u.summe, 3)} ${pos!.einheit}) ins Aufmaßblatt übernehmen` : auswahl.size ? 'Position wählen' : 'Bauteile wählen'}
      </button>
    </>
  );
}

export function einheitPasst(posEinheit: string, mengenEinheit: string): boolean {
  const n = (x: string) => x.toLowerCase().replace('²', '2').replace('³', '3').replace(/^(lfm|lm)$/, 'm').replace(/^(st|stück|pa|psch)$/, 'stk');
  return n(posEinheit) === n(mengenEinheit);
}
