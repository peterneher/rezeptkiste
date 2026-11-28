# Rezeptkiste

Rezept-App für die Familie: offline auf dem Handy, Portionen umrechnen, Wochenplan, Einkaufsliste – Sammlungen werden über private GitHub-Repos geteilt.

- Funktionsumfang: [docs/FUNKTIONEN.md](docs/FUNKTIONEN.md)
- Datenformat der Sammlungen: [docs/FORMAT.md](docs/FORMAT.md)
- Sammlung mit GitHub sichern und teilen: [docs/EINRICHTUNG.md](docs/EINRICHTUNG.md)
- Einkaufsliste an Bring! senden (optional, eigener Cloudflare Worker): [docs/BRING.md](docs/BRING.md)

## Installation

Die App ist eine Web-App: Sie wird einmal über den Browser installiert, bekommt ein eigenes Icon und läuft danach im Vollbild und offline – ohne App Store.

**Adresse:** https://peterneher.github.io/rezeptkiste/

### iPhone / iPad

| Browser | So geht's |
|---|---|
| **Safari** (empfohlen) | Unten auf **Teilen** (Quadrat mit Pfeil) → **„Zum Home-Bildschirm“** → **„Hinzufügen“** |
| Chrome, Edge, Firefox | **Teilen**-Symbol (Adressleiste bzw. Menü) → **„Zum Home-Bildschirm“**. Fehlt die Option (ältere iOS-Versionen), die Seite in Safari öffnen. |

### Android

| Browser | So geht's |
|---|---|
| **Chrome** (empfohlen) | Hinweis **„App installieren“** antippen – oder Menü **⋮** → **„App installieren“** |
| Samsung Internet | Installieren-Symbol in der Adressleiste – oder Menü **≡** → **„Seite hinzufügen zu“** → **„Startbildschirm“** |
| Firefox | Menü **⋮** → **„Installieren“** bzw. **„Zum Startbildschirm hinzufügen“** |
| Edge | Menü **…** → **„Zum Telefon hinzufügen“** bzw. **„App installieren“** |

### PC / Mac

| Browser | So geht's |
|---|---|
| Chrome, Edge | Installieren-Symbol rechts in der Adressleiste – oder Menü → **„App installieren“** |
| Safari (macOS 14+) | Menü **Ablage** → **„Zum Dock hinzufügen“** |
| Firefox | Keine Installation möglich, die Seite funktioniert aber normal im Browser |

Die App zeigt unter **Mehr** eine passende Anleitung für das jeweilige Gerät; in Chrome, Edge und Samsung Internet gibt es dort einen Knopf **„Jetzt installieren“**.

### Wichtig

- **Daten liegen pro Installation.** Die installierte App hat einen eigenen Speicher – getrennt vom Browser und von anderen Browsern. Immer über das App-Icon öffnen.
- **Ohne verbundenes Repo gibt es keine Sicherung.** Die Sammlung „Privat“ liegt nur auf dem Gerät (markiert mit „keine Sicherung“). Wird die App gelöscht, sind diese Rezepte weg.
- **Updates kommen automatisch** beim nächsten Öffnen der App.

## Entwicklung

```bash
npm ci
npm run dev        # Entwicklungsserver, auch im WLAN erreichbar (--host)
npm run build      # Produktions-Build nach dist/
```

## Tests

```bash
npm test           # Unit-Tests (Vitest): Umrechnen, Import, Suche/Filter, Datum
npm run test:e2e   # UI-Tests (Playwright) als Android (Chrome) und iPhone (WebKit)
npm run test:all   # beides
npm run screens    # Screenshots aller Ansichten (hell/dunkel) nach screenshots/
```

Einmalig für die UI-Tests: `npx playwright install chromium webkit`

Die Testdaten in `tests/fixtures/legacy-export.json` sind ein synthetischer Export im Format der alten Rezept-App – keine echten Familienrezepte.

## Veröffentlichung

Jeder Push auf `main` führt alle Tests aus und veröffentlicht die App bei Erfolg auf GitHub Pages:
https://peterneher.github.io/rezeptkiste/

## Lizenz

[PolyForm Noncommercial 1.0.0](LICENSE.md) – Nutzung, Änderung und Weitergabe sind für nicht-kommerzielle Zwecke erlaubt (z.B. privat, in der Familie, für gemeinnützige Organisationen). Kommerzielle Nutzung ist nicht gestattet.

Required Notice: Copyright 2026 Peter Neher – Rezeptkiste (https://github.com/peterneher/rezeptkiste)
