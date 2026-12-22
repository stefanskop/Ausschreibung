# Ausschreibung

Programm für die Ausschreibung, Vergabe und Abrechnung von Bauleistungen in Österreich
(Leistungsverzeichnisse nach ÖNORM A 2063 / B 2063).

Läuft als **Web-Anwendung mit Server** (mehrere Benutzer gleichzeitig), später zusätzlich als
**Desktop-Programm** (Einzelplatz, offline). Funktionsumfang und Ausbauplan: [docs/ROADMAP.md](docs/ROADMAP.md).

## Stand

> **Zum Ausprobieren unter Windows** (ohne Programmierkenntnisse): siehe [ANLEITUNG-TEST.md](ANLEITUNG-TEST.md).

**Phase 14 (Unternehmerseite)**

- **Nachunternehmer-Anfragen** mit Teil-LV, Preisspiegel und Übernahme in die Kalkulation, **Stundenvorgabe**, **Soll-Ist-Vergleich**, **Angebotsbuch**

- **Preislisten** aus DATANORM, Excel oder CSV mit Artikelsuche und Rabattgruppen, **Betriebsmittel** mit Preiswartung
- Kalkulation mit Komponenten aus den Betriebsmitteln und Preisaktualisierung, **Lieferanten/Nachunternehmer** mit Beurteilung, **Bauelemente**

**Phase 13 (Datenaustausch)**

- **Excel- und CSV-Listen als LV einlesen** (ÖNORM-Nummern oder Ordnungszahlen wie 1.2.10)
- **Teil-LV zum Auspreisen** (ONLV, mit oder ohne Preise) und **Preise aus Datei übernehmen** (ONLV, GAEB, Excel, CSV; mit Aufschlag)
- **Datenträger prüfen**: Datei betrachten, ohne sie zu speichern, mit Plausibilitätsprüfung

**Phase 12 (LV-Werkzeuge)**

- **Preise umrechnen** (Prozent, Zielsumme, Faktor/Währung) mit Vorschau und Protokoll, **Sortieren**, **LV einfügen / Sammel-LV**
- **Prüfsummen** und **Mengendifferenzen** gegenüber einem anderen LV-Stand (PDF, Excel), **Bieterlücken füllen**
- **Zweitsprache** mit Übersetzungstabelle und Druck, **Stoffgruppen** und **Topzuordnung** mit Aufteilungsschlüssel, **Nachtragshistorie**

**Phase 11 (Rechnung)**

- **Aufschläge und Nachlässe** je Leistungsgruppe mit Mehr- und Mindergrenze, **Preisgleitung** nach Indexreihen (Basismonat, fester Anteil, Schwellenwert)
- **Haftbriefe** mit Ablaufwarnung und Ablöse des Rücklasses, **Rechnungsdeckblatt** mit Zahlungsfrist und Skonto
- **Abrechnungsdatei ONRE** (ÖNORM A 2063) einlesen und je Rechnung ausgeben, **E-Rechnung ebInterface 6.1** je Teil- oder Schlussrechnung, **Leistungsmeldung** je Leistungsgruppe und Periode (Excel)

**Phase 10 (Bauabrechnung)**

- **Aufmaßblätter** mit Kopf (Bauteil, Leistungs- und Abrechnungszeitraum, Abgrenzung), Verzeichnis nach Bauteil, Zeitraum und Status
- **Prüfung** mit Korrekturansatz, Streichen und Prüfvermerk je Zeile; Original bleibt sichtbar (PDF: durchgestrichen und rot)
- **Summenblatt**, Mengenübernahme in die Rechnung mit Prüfpfad zum Blatt, **Mengenvergleich** mit Schwellenwert, Korrekturprotokoll
- **Formelkatalog** (Flächen, Körper, Längen, Erdbau) und **Skizzen/Fotos** und gezeichnete Skizzen im Blatt

**Phase 9 (Vergabe vertiefen)**

- **Bestbieterermittlung** mit gewichteten Zuschlagskriterien, Preispunkten und Bewertung je Bieter
- **Preisübernahme ins LV** (Bieter, Billigst-, Mittel-, Medianpreise) mit Differenzliste vor dem Übernehmen
- **Prognosemengen**, **ABC-Analyse**, **Niederschrift über die Angebotsöffnung**, Anmerkungen je Bieterpreis

**Phase 8 (Anbindung an das Projektmanagement)**

- Gemeinsame Anmeldung mit dem Projektmanagement, Einbetten als Projekt-Reiter, Firmen und Kontakte von dort
- Schnittstelle für andere Programme: API-Schlüssel, externe Projekt-IDs, Webhooks (z.B. „Auftrag erteilt“), Beschreibung unter `/api/docs`
- Docker-Image für die Synology, siehe [docs/INTEGRATION.md](docs/INTEGRATION.md)

**Vergabe, Kosten und Modell (nach dem Vorbild von iTWO und ABK)**

- **Teilvergabe** je Leistungsgruppe und **Vergabeeinheiten** mit Budget, Vergabesumme und Rest je Paket
- **Vertiefte Angebotsprüfung** mit Aufklärungsschreiben (PDF, Word) und Ergebnis im Vergabevermerk
- **Preisspeicher mit Preisstand**: frühere Preise über einen Preisindex auf heute umrechnen und übernehmen
- **LV aus dem BIM-Modell** über Bauelemente und **Abrechnung im 3D-Modell** ins Aufmaßblatt
- **Kostensplit**: Rechnungen auf mehrere Kostenträger aufteilen

**Phase 7 (BIM)**

- **BIM-Mengenermittlung**: IFC-Modelle (IFC 2x3, IFC 4) einlesen, Bauteile nach Klasse, Geschoß, Typ, Material und Eigenschaften filtern,
  Mengen (aus dem Modell oder aus der Geometrie berechnet, auch je Schicht) über Regeln in Positionen oder ins Rechnungsausmaß übernehmen;
  Bauteile einzeln, als Bereich oder nach gleichem Typ anhaken, Liste per Klick auf die Spaltenüberschrift sortieren

**Phase 6 (Abgleich mit dem Auer-Funktionsumfang)**

- **Kalkulation nach ÖNORM B 2061**: Mittellohnpreis (K3), Gesamtzuschlag (K6), Positionskalkulation (K7),
  Einheitspreise mit Preisanteilen Lohn/Sonstiges ins LV übernehmen, K-Blätter als Excel
- **Bautagebuch** je Projekt mit Tagesabschluss, Auswertung (Personentage, Behinderungen, Schlechtwetter) und PDF
- **Projektpartner** je Projekt und Adressbuch über alle Projekte, **Projektkonto** mit Zahlungen, Skonto und offenen Beträgen je Auftragnehmer
- **Aufmaß mit Variablen und Mengenverweisen**: Zeilen- und LV-Variablen, Hilfsansätze, Verweise auf Mengen anderer Positionen, auch im Rechnungsausmaß und in den Ausmaßblättern

**Phase 5 (Weitere Formate)**

- **GAEB DA XML 3.3** einlesen (X80–X86) und ausgeben (X81, X83, X84, X86), Angebote als X84 in der Vergabe
- **GAEB 90** (D8x/P8x) einlesen (vorläufig, noch ohne echte Beispieldatei geprüft)
- **Word-Export** (DOCX) mit und ohne Preise
- **Fertiges Programmpaket** zum Ausprobieren, nur Node.js nötig ([ANLEITUNG-TEST.md](ANLEITUNG-TEST.md))

**Ergänzungen**

- **Teilangebote** und **Variantenwertung** im Preisspiegel, Rang je Leistungsgruppe
- **Vergabevermerk** als PDF und Word aus den Vergabedaten und einem kurzen Formular
- **Ausmaßblätter** als PDF (Mengenermittlung des LV, Ausmaß je Rechnung)
- **Mandanten** am Server: getrennte Datenbereiche für mehrere Büros, Verwaltung unter „Benutzer“

**Phase 4 (Kosten und Abrechnung)**

- **Mengenermittlung** mit Rechenansätzen je Position (z.B. `2*3,50*(0,25+0,1)`, Abzüge als negative Zeile)
- **Abrechnung** im Auftrags-LV: Teil- und Schlussrechnungen mit kumulierten Mengen oder Ausmaß,
  Rechnungsprüfung (eingereicht/geprüft), Deckungs-/Haftrücklass, Nachlass, USt., Rechnungs-PDF
- **Regieleistungen** und **Nachträge** (Positionen werden einem Nachtrag zugeordnet und zählen erst nach Beauftragung)
- **Kosten & Budget** je Projekt: Kostenplan nach ÖNORM B 1801-1, Kostenverfolgung mit Prognose und Abweichung
- **Preisdatenbank** aus allen Angeboten und Aufträgen: Preisspanne und Median direkt bei der Position

**Phase 3 (Ausschreibung und Vergabe)**

- **Bieterverwaltung** je LV mit Versanddatum; Unterlagen für Bieter als ONLV, Excel zum Ausfüllen und PDF
- **Angebote einlesen** als Angebots-ONLV oder ausgefüllte Excel-Datei, mit Prüfbericht
  (fehlende Preise, nicht angeboten, geänderte Mengen, Rechenfehler, unbekannte Positionen)
- **Preisspiegel** mit Rang, Nachlass, LG-Summen, Differenz zum Billigstbieter und
  Spekulationsprüfung (Abweichung vom Median, Preise 0), Ausdruck als Excel und PDF
- **Vergabevorschlag** und **Auftrags-LV** mit den Preisen des gewählten Bieters
- Angebots-LV (ONLV) mit Einheitspreisen, Preisanteilen und Positionspreisen lesen und schreiben

**Phase 2 (Mehrbenutzer, Leistungsbücher)**

- Mehrbenutzerbetrieb mit Anmeldung und Rollen (Leser, Bearbeiter, Administrator), Ersteinrichtung im Browser
- PostgreSQL oder eingebettete Datenbank (PGlite, ohne separaten Datenbankserver)
- Live-Zusammenarbeit: Anzeige, wer ein LV gerade geöffnet hat; Änderungen anderer werden automatisch nachgeladen,
  Konflikte beim gleichzeitigen Speichern werden erkannt; Änderungsprotokoll je LV
- **ONLB-Import** (Standardleistungsbücher, auch als ZIP) und Übernahme von Positionen ins LV
  inkl. LG/ULG-Überschriften und Vorbemerkungen
- **Projekte**: LVs nach Bauvorhaben ordnen (Projektnummer, Bauherr, Ort), Filter auf der Startseite
- **Langtext-Editor** mit Fett/Kursiv/Unterstrichen, Hoch-/Tiefstellung, Aufzählungen sowie
  Ausschreiberlücken und Bieterlücken (werden ÖNORM-konform als ONLV/ONLB exportiert)
- **Bearbeiten**: Mehrfachauswahl, Kopieren/Einfügen (auch zwischen LVs), Verschieben in andere ULG,
  Umnummerieren frei formulierter Positionen, Löschen, Rückgängig/Wiederherstellen (Strg+Z/Y),
  LG/ULG-Nummer, Überschrift und Vorbemerkung bearbeiten
- **ONLB-Export** und „Als eigenes Leistungsbuch speichern“ (Textbausteine ohne Mengen und Preise);
  verlustfreier Round-Trip für LB-HB 023 (2015 und 2021)
- **Beteiligte** (Auftraggeber, vergebende Stelle, LV-Ersteller) als Formular, auch auf dem PDF-Deckblatt
- **Wahlpositionen und Varianten** (Zuordnungskennzeichen, Variantennummer) mit Variantenzusammenstellung,
  **Aufzahlungen** (Az) zur Bezugsposition
- **Positionssperren**: Positionen, die jemand gerade bearbeitet, sind für andere schreibgeschützt
- **Zusammenführen** paralleler Änderungen beim Speichern (Konflikte werden gemeldet, Rückgängig möglich)
- ONLV/ONLB der Schemaversionen 2009, 2015 und 2021 werden gelesen und in ihrer Version wieder geschrieben

**Phase 1 (Fundament)**

- Datenmodell für Leistungsverzeichnisse (LG → ULG → Grundtext → Folge-/ungeteilte Position, Langtexte mit Lücken)
- **ONLV-Import und -Export** (ÖNORM A 2063, Schema 2015-07-15), verlustfreier Round-Trip
- **Excel-Export** (XLSX mit Formeln, Zusammenstellung je LG)
- **PDF-Export** (Deckblatt mit Angebotssumme, Inhaltsverzeichnis, Lang- oder Kurztext-LV, Zusammenstellung)
- Centgenaue Berechnung (Eventual-/Wahlpositionen zählen nicht zur Summe), Nachlass, USt.
- Web-LV-Editor: Gliederungsbaum mit Summen, Positionstabelle, Suche, Positionsdetails, Positionen/LG/ULG anlegen und löschen, Projektdaten
- REST-API mit optimistischer Sperre (gleichzeitiges Bearbeiten erkennt Konflikte)

## Schnellstart

Einfachster Weg: fertiges Paket unter [Releases](https://github.com/stefanskop/Ausschreibung/releases/latest)
(nur Node.js nötig, `node start.mjs`), siehe [ANLEITUNG-TEST.md](ANLEITUNG-TEST.md).
Aus dem Quellcode: `node scripts/start.mjs` (Einzelplatz) bzw. `node scripts/start.mjs --mehrbenutzer`;
Paket bauen: `node scripts/paket.mjs`.

Voraussetzungen: Node.js ≥ 22 und pnpm (`corepack enable`).

```bash
pnpm install
pnpm start            # baut die Oberfläche und startet den Server auf http://127.0.0.1:3000
```

Entwicklung mit Hot-Reload:

```bash
pnpm dev:server       # API auf Port 3000
pnpm dev:web          # Oberfläche auf http://localhost:5173 (leitet /api an den Server weiter)
pnpm test             # alle Tests
```

Beim ersten Aufruf legen Sie im Browser das Administratorkonto an; weitere Benutzer unter „Benutzer“.

### Betriebsarten des Servers

| Betriebsart | Einstellung |
| --- | --- |
| Mehrbenutzer, eingebettete Datenbank (Standard) | – (Daten in `DATA_DIR/db`) |
| Mehrbenutzer mit PostgreSQL | `DATABASE_URL=postgres://benutzer:passwort@host:5432/ausschreibung` |
| Einzelplatz ohne Anmeldung (Dateiablage) | `EINZELPLATZ=1` |

Weitere Umgebungsvariablen: `PORT` (3000), `HOST` (127.0.0.1; für Zugriff im Netzwerk `0.0.0.0`),
`DATA_DIR` (./data), `WEB_DIR` (../web/dist), `SECURE_COOKIES=1` (hinter HTTPS-Proxy),
`ADMIN_EMAIL`/`ADMIN_PASSWORT`/`ADMIN_NAME` (Administrator automatisch anlegen).
`FIBU_DATEI` (DATA_DIR/fibu/Rechnungen.xml; projektübergreifende FIBU-Sammeldatei, die das Buchhaltungsprogramm einliest).

Anbindung an das Projektmanagement (`PM_URL`, `PM_ORIGIN`, …), API-Schlüssel, Webhooks und der
Betrieb als Container auf der Synology: [docs/INTEGRATION.md](docs/INTEGRATION.md). Die Schnittstelle ist
unter `/api/docs` beschrieben.

Für den Betrieb im Netzwerk gehört ein HTTPS-Reverse-Proxy (z.B. Caddy oder nginx) vor den Server.

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `packages/core` | Fachlogik ohne UI: Datenmodell, Formate (ONLV …), Berechnung, XLSX/PDF-Export. Läuft im Browser, am Server und in der Desktop-App. |
| `apps/server` | REST-API (Fastify), Anmeldung und Rollen, PostgreSQL/PGlite oder Dateiablage, Live-Ereignisse (SSE). |
| `apps/web` | Oberfläche (React + Vite). |
| `docs/` | Roadmap und Architektur |

## Tests mit echten Projektdateien

Echte LV-Dateien enthalten Kunden- und Personendaten und gehören **nicht** ins Repository
(das Repository ist öffentlich). Legen Sie sie lokal unter `testdata/private/` ab
(per `.gitignore` ausgeschlossen); `pnpm test` prüft dann automatisch für jede `*.onlv`
den verlustfreien Round-Trip.
