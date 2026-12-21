import { A2063_AKTUELL, istA2063Version, type A2063Version } from '@ausschreibung/core';

/** Gewählte Ausgabe der ÖNORM A 2063 für Datenträger; ohne Auswahl immer die aktuelle Fassung */
const SCHLUESSEL = 'a2063-ausgabe';

export function a2063Ausgabe(): A2063Version {
  try {
    const v = localStorage.getItem(SCHLUESSEL);
    return istA2063Version(v) ? v : A2063_AKTUELL;
  } catch {
    return A2063_AKTUELL;
  }
}

export function a2063AusgabeSetzen(v: A2063Version): void {
  try { localStorage.setItem(SCHLUESSEL, v); } catch { /* ohne Speicher gilt die Auswahl nur für diesen Export */ }
}

/** Abfrageparameter für Server-Exporte, z. B. `version=2021` */
export const versionsParameter = (): string => `version=${a2063Ausgabe()}`;
