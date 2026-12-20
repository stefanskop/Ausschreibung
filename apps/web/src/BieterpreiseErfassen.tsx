import { api } from './api';
import { useSpaltenbreiten } from './spaltenbreiten';
import { useMemo, useRef, useState } from 'react';
import { FensterMenue } from './Aufgabenleiste';
import {
  angebotssumme, betrag, bieterpreisSetzen, formatDecimal, kurztextVon, leereVergabe, lvTabelle, newId, normalizeDecimal,
  type Angebot, type AngebotsPreis, type Leistungsverzeichnis,
} from '@ausschreibung/core';

/**
 * „Bieterpreise erfassen“: Bieter wählen, Lohn/Sonstiges bzw. Einheitspreis je Position eintippen (Enter springt
 * zur nächsten Position), N = nicht angeboten, A = Anmerkung. Kopf mit der aktuellen Position und Angebotssumme.
 */
const zahl = (v: string) => normalizeDecimal(v.trim().replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
const d = (v: string | undefined, n = 2) => (v === undefined || v === '' ? '' : formatDecimal(v, n));

type Props = {
  lv: Leistungsverzeichnis;
  schreibrecht: boolean;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  onBieterVerwalten: () => void;
};

export function BieterpreiseErfassen({ lv, schreibrecht, mutate, meldung, onBieterVerwalten }: Props) {
  const bieter = lv.vergabe?.bieter ?? [];
  const [bieterId, setBieterId] = useState(bieter[0]?.id ?? '');
  const angebot = lv.vergabe?.angebote.find((a) => a.bieterId === bieterId);
  const tab = useMemo(() => lvTabelle(lv), [lv]);
  const posZeilen = useMemo(() => tab.map((z, i) => ({ z, i })).filter(({ z }) => z.art === 'pos' && z.pos?.einheit !== undefined), [tab]);
  const [akt, setAkt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useSpaltenbreiten(box, 'bieterpreise');
  const aktZeile = tab[akt];
  const ro = !schreibrecht || !bieterId;
  const mitAnteile = useMemo(() => posZeilen.some(({ z }) => z.pos?.preisanteilLohn !== undefined) || !!angebot && Object.values(angebot.preise).some((p) => p.preisanteilLohn !== undefined), [posZeilen, angebot]);
  const [anteile, setAnteile] = useState<boolean>(lv.vergabe?.eingaben?.preisanteile ?? mitAnteile);
  const ppEingabe = !!lv.vergabe?.eingaben?.pp;
  const summe = useMemo(() => (angebot ? angebotssumme(lv, angebot) : undefined), [lv, angebot]);

  const keyVon = (i: number) => { const z = tab[i]; return z?.pos ? z.posNr : ''; };
  const preis = (i: number): AngebotsPreis | undefined => angebot?.preise[keyVon(i)];
  const setzen = (i: number, fn: (p: AngebotsPreis) => void) => {
    const key = keyVon(i);
    mutate((dr) => {
      dr.vergabe ??= leereVergabe();
      let a = dr.vergabe.angebote.find((x) => x.bieterId === bieterId);
      if (!a) { a = { id: newId('ang'), bieterId, preise: {} } as Angebot; dr.vergabe.angebote.push(a); }
      const p = (a.preise[key] ??= {});
      fn(p);
      if (Object.values(p).every((v) => v === undefined || v === false)) delete a.preise[key];
    });
  };
  const wertSetzen = (i: number, feld: 'ep' | 'lohn' | 'sonst', v: string) => {
    const n = v.trim() ? zahl(v) : undefined;
    if (v.trim() && n === undefined) { meldung(`„${v}“ ist keine gültige Zahl.`, true); return; }
    setzen(i, (p) => bieterpreisSetzen(p, feld, n));
  };
  const geheZu = (i: number, spalte?: string) => {
    const n = Math.max(0, Math.min(tab.length - 1, i));
    setAkt(n);
    requestAnimationFrame(() => {
      const tr = box.current?.querySelector<HTMLTableRowElement>(`tr[data-zeile="${n}"]`);
      tr?.scrollIntoView({ block: 'nearest' });
      if (spalte) tr?.querySelector<HTMLInputElement>(`input[data-spalte="${spalte}"]`)?.focus();
    });
  };
  const naechste = (i: number, richtung: 1 | -1, spalte: string) => {
    const liste = posZeilen.map((x) => x.i);
    const ziel = richtung === 1 ? liste.find((x) => x > i) : [...liste].reverse().find((x) => x < i);
    if (ziel !== undefined) geheZu(ziel, spalte);
  };
  const eingabe = (i: number, feld: 'ep' | 'lohn' | 'sonst', wert: string | undefined, disabled: boolean) => (
    <input key={`${bieterId}:${i}:${feld}:${wert ?? ''}`} data-spalte={feld} className="num" defaultValue={d(wert)} disabled={disabled} aria-label={`${feld} ${tab[i]?.posNr}`}
      onFocus={(e) => { setAkt(i); e.currentTarget.select(); }}
      onBlur={(e) => { if (e.target.value !== d(wert)) wertSetzen(i, feld, e.target.value); }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); e.currentTarget.blur(); naechste(i, 1, feld === 'sonst' && e.key === 'Enter' ? 'lohn' : feld); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); e.currentTarget.blur(); naechste(i, -1, feld); }
        else if (e.key === 'Escape') { e.currentTarget.value = d(wert); e.currentTarget.blur(); }
      }} />
  );
  const posNr = posZeilen.findIndex((x) => x.i === akt);

  const befehl = (id: string) => () => window.dispatchEvent(new CustomEvent('lveditor:befehl', { detail: id }));
  const fensterMenues = [
    { titel: 'Bearbeiten', punkte: [
      { text: 'Bieter', unter: bieter.map((b) => ({ text: `${b.id === bieterId ? '✓ ' : ''}${b.name}`, onClick: () => setBieterId(b.id) })) },
      { text: 'Bieter verwalten …', onClick: befehl('ps-grund') },
      { text: `${anteile ? '✓ ' : ''}Preisanteile Lohn/Sonstiges erfassen`, trenner: true, onClick: () => setAnteile(!anteile) },
      { text: 'Erste Position', trenner: true, onClick: () => posZeilen[0] && geheZu(posZeilen[0].i) },
      { text: 'Vorige Position', onClick: () => naechste(akt, -1, anteile ? 'lohn' : 'ep') },
      { text: 'Nächste Position', onClick: () => naechste(akt, 1, anteile ? 'lohn' : 'ep') },
      { text: 'Letzte Position', onClick: () => posZeilen.length && geheZu(posZeilen[posZeilen.length - 1]!.i) },
      { text: 'Rückgängig', kurz: 'Strg+Z', trenner: true, gesperrt: !schreibrecht, onClick: befehl('rueckgaengig') },
      { text: 'Wiederherstellen', kurz: 'Strg+Y', gesperrt: !schreibrecht, onClick: befehl('wiederherstellen') },
    ] },
    { titel: 'Fenster', punkte: [
      { text: 'LV bearbeiten', onClick: befehl('tabelle') },
      { text: 'Preisvergleich drucken …', onClick: befehl('preisspiegel') },
      { text: 'Grundeinstellungen Preisvergleich', onClick: befehl('ps-grund') },
    ] },
    { titel: 'Datenaustausch', punkte: [
      { text: 'Angebote einlesen (ONLV, GAEB, Excel) …', onClick: onBieterVerwalten },
      { text: 'Preisspiegel als Excel', onClick: () => window.open(api.exportUrl(lv.id, 'preisspiegel-xlsx'), '_blank') },
    ] },
    { titel: '?', punkte: [
      { text: 'Bieterpreise erfassen', onClick: () => meldung('Je Bieter den Einheitspreis oder die Preisanteile Lohn/Sonstiges erfassen; N kennzeichnet „nicht angeboten“. Pfeiltasten und Enter springen zur nächsten Position.') },
    ] },
  ];

  return (
    <main className="bieterpreise">
      <FensterMenue menues={fensterMenues} />
      <div className="ausschr-werkzeug">
        <button className="btn tiny" title="Erste Position" onClick={() => posZeilen[0] && geheZu(posZeilen[0].i)}>⏮</button>
        <button className="btn tiny" title="Vorige Position" onClick={() => naechste(akt, -1, anteile ? 'lohn' : 'ep')}>◀</button>
        <span className="muted small prog-zaehler">{posZeilen.length ? `${posNr + 1 || '–'}/${posZeilen.length}` : '0/0'}</span>
        <button className="btn tiny" title="Nächste Position" onClick={() => naechste(akt, 1, anteile ? 'lohn' : 'ep')}>▶</button>
        <button className="btn tiny" title="Letzte Position" onClick={() => posZeilen.length && geheZu(posZeilen[posZeilen.length - 1]!.i)}>⏭</button>
        <span className="trenner" />
        <label className="inline small"><input type="checkbox" checked={anteile} onChange={(e) => setAnteile(e.target.checked)} /> Preisanteile Lohn/Sonstiges erfassen</label>
        <span className="trenner" />
        <button className="btn tiny" onClick={befehl('ps-grund')}>Bieter verwalten …</button>
      </div>
      <div className="bp-kopf">
        <div className="zeile">
          <span className="bp-label">Bieter</span>
          <span className="bp-label">Position</span>
          <span className="feld mono w-nr">{aktZeile?.posNr}</span>
          <span className="feld breit">{aktZeile?.pos ? kurztextVon(aktZeile.pos) : aktZeile?.kurztext}</span>
          <span className="feld num w-betrag">{aktZeile?.pos ? d(aktZeile.pos.menge) : ''}</span>
          <span className="feld w-eh">{aktZeile?.pos?.einheit}</span>
        </div>
        <div className="zeile">
          <select value={bieterId} onChange={(e) => setBieterId(e.target.value)} aria-label="Bieter" className="bp-bieter">
            {!bieter.length && <option value="">– keine Bieter –</option>}
            {bieter.map((b, i) => <option key={b.id} value={b.id}>{String(i + 1).padStart(2, '0')} - {b.name}</option>)}
          </select>
          <span className="feld num w-betrag" title="Lohn">{d(preis(akt)?.preisanteilLohn)}</span>
          <span className="feld num w-betrag" title="Sonstiges">{d(preis(akt)?.preisanteilSonstiges)}</span>
          <span className="breit" />
          <span className="feld num w-betrag" title="Einheitspreis">{d(preis(akt)?.ep)}</span>
          <span className="feld num w-betrag" title="Angebotssumme netto">{summe !== undefined ? d(summe) : ''}</span>
        </div>
      </div>
      {!bieter.length ? <p className="pad muted">Noch keine Bieter erfasst. <button className="btn small" onClick={onBieterVerwalten}>Bieter anlegen</button></p> : (
        <div className="lvt-box" ref={box}>
          <table className="lvt bp-tabelle">
            <thead><tr>
              <th className="lvt-nr" /><th className="lvt-posnr">Pos.Nr.</th><th>Kurztext</th><th>Art</th><th className="num">LV-Menge</th><th>EH</th>
              {anteile && <><th className="num">Lohn</th><th className="num">Sonstiges</th></>}<th className="num">Einheitspreis</th><th className="num">Positionspreis</th>
              <th title="nicht angeboten">N</th><th title="Anmerkung">A</th>
            </tr></thead>
            <tbody>
              {tab.map((z, i) => {
                if (z.art !== 'pos') return (
                  <tr key={z.id} data-zeile={i} className={`lvt-${z.art}${i === akt ? ' aktiv' : ''}`} onClick={() => setAkt(i)}>
                    <td className="lvt-nr">{i + 1}</td><td className="lvt-posnr mono">{z.posNr}</td><td className="lvt-kurz" colSpan={anteile ? 10 : 8}>{z.kurztext}</td>
                  </tr>
                );
                const p = preis(i);
                const mitEh = z.pos?.einheit !== undefined;
                const gb = mitEh && p?.ep !== undefined && !p.nichtAngeboten ? betrag(z.pos!.menge ?? '0', p.ep) : undefined;
                return (
                  <tr key={z.id} data-zeile={i} className={`${i === akt ? 'aktiv' : ''}${p?.nichtAngeboten ? ' ausser' : ''}`} onClick={() => setAkt(i)}>
                    <td className="lvt-nr">{i + 1}</td>
                    <td className="lvt-posnr mono">{z.posNr}</td>
                    <td className="lvt-kurz">{z.kurztext}</td>
                    <td className="mitte">{z.p}</td>
                    <td className="num">{mitEh ? d(z.pos!.menge) : ''}</td>
                    <td>{z.pos?.einheit}</td>
                    {anteile && <>
                      <td className="bp-zelle">{mitEh && eingabe(i, 'lohn', p?.preisanteilLohn, ro || !!p?.nichtAngeboten)}</td>
                      <td className="bp-zelle">{mitEh && eingabe(i, 'sonst', p?.preisanteilSonstiges, ro || !!p?.nichtAngeboten)}</td>
                    </>}
                    <td className="bp-zelle">{mitEh && (anteile ? <span className="num bp-ep">{d(p?.ep)}</span> : eingabe(i, 'ep', p?.ep, ro || !!p?.nichtAngeboten))}</td>
                    {ppEingabe && mitEh ? (
                      <td className={`bp-zelle${p?.gbBieter !== undefined && gb !== undefined && Number(p.gbBieter) !== Number(gb) ? ' bp-abw' : ''}`} title={`Positionspreis berechnet: ${d(gb)}`}>
                        <input key={`${bieterId}:${i}:pp:${p?.gbBieter ?? ''}`} className="num" defaultValue={d(p?.gbBieter)} disabled={ro || !!p?.nichtAngeboten} aria-label={`Positionspreis Bieter ${z.posNr}`}
                          onFocus={(e) => { setAkt(i); e.currentTarget.select(); }}
                          onBlur={(e) => { const v = e.target.value.trim(); if (v === d(p?.gbBieter)) return; const n = v ? zahl(v) : undefined; if (v && n === undefined) { meldung(`„${v}“ ist keine gültige Zahl.`, true); return; } setzen(i, (q) => { q.gbBieter = n; }); }} />
                      </td>
                    ) : <td className="num">{d(gb)}</td>}
                    <td className="mitte">{mitEh && <input type="checkbox" disabled={ro} checked={!!p?.nichtAngeboten} aria-label={`nicht angeboten ${z.posNr}`}
                      onChange={(e) => setzen(i, (q) => { q.nichtAngeboten = e.target.checked || undefined; if (e.target.checked) { q.ep = undefined; q.preisanteilLohn = undefined; q.preisanteilSonstiges = undefined; } })} />}</td>
                    <td className="mitte" title={p?.anmerkung}>
                      {mitEh && <button className="bp-anm" disabled={ro} onClick={() => { const t = prompt('Anmerkung zum Preis', p?.anmerkung ?? ''); if (t !== null) setzen(i, (q) => { q.anmerkung = t.trim() || undefined; }); }}>{p?.anmerkung ? 'X' : '·'}</button>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
