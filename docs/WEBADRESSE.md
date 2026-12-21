# Ausschreibung über eine eigene Webadresse (Synology)

Wie beim Projektmanagement: Die NAS hat eine DDNS-Adresse mit Let's-Encrypt-Zertifikat,
der Reverse Proxy der NAS leitet einen eigenen HTTPS-Port an den Container weiter.
Im Folgenden ist `firma.synology.me` die vorhandene DDNS-Adresse und `8444` der neue Port
(das Projektmanagement verwendet bereits `8443`).

## 1. Reverse Proxy
Systemsteuerung → **Anmeldeportal → Erweitert → Reverse Proxy → Erstellen**

| | Quelle | Ziel |
|---|---|---|
| Protokoll | HTTPS | HTTP |
| Hostname | `firma.synology.me` | `localhost` |
| Port | `8444` | `8090` |

Unter **Benutzerdefinierte Kopfzeile → Erstellen → WebSocket** übernehmen.

## 2. Zertifikat
Systemsteuerung → **Sicherheit → Zertifikat → Einstellungen**: dem Dienst
`firma.synology.me:8444` das Let's-Encrypt-Zertifikat zuweisen.

## 3. Router
Portweiterleitung **8444 → NAS** anlegen (wie 8443 für das Projektmanagement).

## 4. Container-Einstellungen
In der Compose-Datei (`deploy/docker-compose.yml`) ergänzen und das Projekt neu erstellen:

```yaml
      - OEFFENTLICHE_URL=https://firma.synology.me:8444
      - SECURE_COOKIES=1
      # Wenn die Ausschreibung als Reiter im Projektmanagement erscheint:
      - PM_ORIGIN=http://192.168.1.10:8080,https://firma.synology.me:8443
```

Für „Passwort vergessen“ und Einladungen per E-Mail zusätzlich das Postfach eintragen
(`SMTP_HOST`, `SMTP_PORT`, `SMTP_BENUTZER`, `SMTP_PASSWORT`, `SMTP_ABSENDER`). Ohne Postfach
zeigt die Benutzerverwaltung den Einladungslink zum Weitergeben an.

Danach ist das Programm unter `https://firma.synology.me:8444` erreichbar.
