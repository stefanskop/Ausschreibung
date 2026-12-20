import { useState } from 'react';
import { mengenAusBlaettern, type BlattAuswahl, type BlattKriterium, type Leistungsverzeichnis } from '@ausschreibung/core';

/**
 * „Rechnen › Abrechnung“ (Abrechnungsmassen rechnen): Auswahlkriterien wie beim Summenblatt, Ziel-Abrechnung (AZ)
 * und „Auf bestehende Massen aufsummieren“. Ohne Eingrenzung wird die Gesamtmenge bis zum AZ der Rechnung ermittelt,
 * mit Eingrenzung zählen genau die eingegrenzten Blätter.
 * Bei aktiver Preisgleitung ist die Aufsummierung wie im Original nicht verfügbar.
 */
const KRITERIEN: [BlattKriterium, string][] = [['lz', 'LZ'], ['az', 'AZ'], ['bauteil', 'Bauteilcode'], ['blatt', 'Aufmaßblatt'], ['firma', 'Firma'], ['partie', 'Partie'], ['vorgang', 'Vorgang'], ['takt', 'Takt']];

type Props = {
  lv: Leistungsverzeichnis;
  mutate: (fn: (d: Leistungsverzeichnis) => void) => boolean;
  meldung: (text: string, fehler?: boolean) => void;
  onClose: () => void;
};

export function MassenRechnenDialog({ lv, mutate, meldung, onClose }: Props) {
  const rechnungen = [...(lv.abrechnung?.rechnungen ?? [])].sort((a, b) => a.nr - b.nr);
  const [rid, setRid] = useState(rechnungen.at(-1)?.id ?? '');
  const [g, setG] = useState<Record<string, string>>({});
  const [umfang, setUmfang] = useState<NonNullable<BlattAuswahl['umfang']>>('ohne-abgrenzung');
  const [aufsummieren, setAufsummieren] = useState(false);
  const pg = !!lv.abrechnung?.preisgleitung?.aktiv;
  const feld = (k: string, label: string) => (
    <label className="sb-feld"><span>{label}</span>
      <input className="kurz" aria-label={label} value={g[k] ?? ''} onChange={(e) => setG({ ...g, [k]: e.target.value })} />
    </label>
  );
  const eingegrenzt = Object.values(g).some((v) => v.trim()) || umfang !== 'ohne-abgrenzung';
  const rechnen = () => {
    const r = rechnungen.find((x) => x.id === rid);
    if (!r) { meldung('Bitte zuerst eine Rechnung (Abrechnungszeitraum) anlegen.', true); return; }
    const w = (k: string) => g[k]?.trim() || undefined;
    const auswahl: BlattAuswahl | undefined = eingegrenzt ? {
      bereiche: Object.fromEntries(KRITERIEN.filter(([k]) => w(`${k}Von`) || w(`${k}Bis`)).map(([k]) => [k, { von: w(`${k}Von`), bis: w(`${k}Bis`) }])),
      posVon: w('posVon'), posBis: w('posBis'), umfang,
    } : undefined;
    let n = 0;
    if (mutate((d) => { const t = d.abrechnung?.rechnungen.find((y) => y.id === r.id); if (t) n = mengenAusBlaettern(d, t, { auswahl, aufsummieren: aufsummieren && !pg }); })) {
      meldung(`Abrechnungsmassen für ${n} Positionen ${aufsummieren && !pg ? 'aufsummiert' : 'gerechnet'} (${r.art === 'schluss' ? 'Schlussrechnung' : `${r.nr}. Teilrechnung`}).`);
      onClose();
    }
  };
  return (
    <div className="modal-bg" onMouseDown={(ev) => ev.target === ev.currentTarget && onClose()}>
      <div className="modal druck-dialog summenblatt-dialog" role="dialog" aria-label="Abrechnungsmassen rechnen">
        <header><strong>Abrechnungsmassen rechnen</strong></header>
        <div className="pad">
          <p className="sb-hinweis">Soll lediglich eine gezielte Teilmenge aus den abgerechneten Massen errechnet werden, so sind die jeweiligen Grenzen anzugeben.</p>
          <label className="sb-feld sb-voll"><span>Abrechnung</span>
            <select aria-label="Abrechnung" value={rid} onChange={(e) => setRid(e.target.value)}>
              {!rechnungen.length && <option value="">– keine Rechnung angelegt –</option>}
              {rechnungen.map((x) => <option key={x.id} value={x.id}>{x.art === 'schluss' ? 'Schlussrechnung' : `${x.nr}. Teilrechnung`}{x.status === 'geprueft' ? ' (geprüft)' : ''}</option>)}
            </select>
          </label>
          <div className="sb-raster">
            {KRITERIEN.slice(0, 3).map(([k, t]) => <div className="sb-paar" key={k}>{feld(`${k}Von`, `von ${t}`)}{feld(`${k}Bis`, `bis ${t}`)}</div>)}
            <div className="sb-paar">{feld('posVon', 'von Position')}{feld('posBis', 'bis Position')}</div>
            {KRITERIEN.slice(3).map(([k, t]) => <div className="sb-paar" key={k}>{feld(`${k}Von`, `von ${t}`)}{feld(`${k}Bis`, `bis ${t}`)}</div>)}
            <label className="sb-feld sb-voll"><span>Umfang</span>
              <select value={umfang} onChange={(e) => setUmfang(e.target.value as typeof umfang)} aria-label="Umfang">
                <option value="ohne-abgrenzung">Nur Abrechnungsaufmaßblätter</option>
                <option value="alle">Alle Aufmaßblätter</option>
                <option value="nur-abgrenzung">Nur Abgrenzungsblätter</option>
              </select>
            </label>
            <label className="inline" title={pg ? 'Bei Preisgleitung nicht verfügbar' : 'Ergebnis auf die bereits errechneten Massen addieren'}>
              <input type="checkbox" disabled={pg} checked={aufsummieren && !pg} onChange={(e) => setAufsummieren(e.target.checked)} /> Auf bestehende Massen aufsummieren
            </label>
            <div className="row end"><button className="btn small" onClick={() => setG({})}>alle Kriterien löschen</button></div>
          </div>
        </div>
        <footer className="row end">
          <button className="btn primary" disabled={!rid} onClick={rechnen}>Rechnen</button>
          <button className="btn" onClick={onClose}>Abbrechen</button>
        </footer>
      </div>
    </div>
  );
}
