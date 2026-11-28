# Rezeptkiste

Rezept-App für die Familie: offline auf dem Handy, Portionen umrechnen, Wochenplan, Einkaufsliste – Sammlungen werden über private GitHub-Repos geteilt.

- Funktionsumfang: [docs/FUNKTIONEN.md](docs/FUNKTIONEN.md)
- Datenformat der Sammlungen: [docs/FORMAT.md](docs/FORMAT.md)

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
