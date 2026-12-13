# Ausschreibung

Programm für die Ausschreibung, Vergabe und Abrechnung von Bauleistungen in Österreich
(Leistungsverzeichnisse nach ÖNORM A 2063 / B 2063).

Läuft als **Web-Anwendung mit Server** (mehrere Benutzer gleichzeitig), später zusätzlich als
**Desktop-Programm** (Einzelplatz, offline). Funktionsumfang und Ausbauplan: [docs/ROADMAP.md](docs/ROADMAP.md).

## Stand (Phase 1 – Fundament)

- Datenmodell für Leistungsverzeichnisse (LG → ULG → Grundtext → Folge-/ungeteilte Position, Langtexte mit Lücken)
- **ONLV-Import und -Export** (ÖNORM A 2063, Schema 2015-07-15), verlustfreier Round-Trip
- **Excel-Export** (XLSX mit Formeln, Zusammenstellung je LG)
- **PDF-Export** (Deckblatt mit Angebotssumme, Inhaltsverzeichnis, Lang- oder Kurztext-LV, Zusammenstellung)
- Centgenaue Berechnung (Eventual-/Wahlpositionen zählen nicht zur Summe), Nachlass, USt.
- Web-LV-Editor: Gliederungsbaum mit Summen, Positionstabelle, Suche, Positionsdetails, Positionen/LG/ULG anlegen und löschen, Projektdaten
- REST-API mit optimistischer Sperre (gleichzeitiges Bearbeiten erkennt Konflikte)

## Schnellstart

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

Umgebungsvariablen des Servers: `PORT` (3000), `HOST` (127.0.0.1), `DATA_DIR` (./data), `WEB_DIR` (../web/dist).

## Aufbau

| Pfad | Inhalt |
| --- | --- |
| `packages/core` | Fachlogik ohne UI: Datenmodell, Formate (ONLV …), Berechnung, XLSX/PDF-Export. Läuft im Browser, am Server und in der Desktop-App. |
| `apps/server` | REST-API (Fastify). Speicherung vorerst als Dateien, PostgreSQL folgt für den Mehrbenutzerbetrieb. |
| `apps/web` | Oberfläche (React + Vite). |
| `docs/` | Roadmap und Architektur |

## Tests mit echten Projektdateien

Echte LV-Dateien enthalten Kunden- und Personendaten und gehören **nicht** ins Repository
(das Repository ist öffentlich). Legen Sie sie lokal unter `testdata/private/` ab
(per `.gitignore` ausgeschlossen); `pnpm test` prüft dann automatisch für jede `*.onlv`
den verlustfreien Round-Trip.
