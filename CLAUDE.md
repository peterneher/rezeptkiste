# CLAUDE.md

Rezeptkiste: Offline-Rezept-App (PWA) für die Familie – React 19 + TypeScript + Vite, Daten in IndexedDB (`idb-keyval`), Sammlungen werden über private GitHub-Repos synchronisiert. Optionaler Bring!-Proxy als Cloudflare Worker in [bring-proxy/](bring-proxy/).

Sprache im Projekt (UI, Doku, Commit-Messages): **Deutsch**.

## Arbeitsweise mit Git (verbindlich)

- **Code-Änderungen eines Chats passieren immer in einem eigenen Worktree auf einem eigenen Branch** – nie direkt auf `main` im Haupt-Checkout.
  - Branch-Name mit Präfix je nach Art: `feature/<name>`, `fix/<name>` oder `enhancement/<name>` (kurz, kebab-case, deutsch oder englisch).
  - Worktree als Geschwisterordner anlegen, Schema `../rezeptkiste-<name>`:
    ```bash
    git worktree add -b feature/<name> ../rezeptkiste-<name> main
    cd ../rezeptkiste-<name> && npm ci
    ```
  - Vorher mit `git worktree list` prüfen, ob es für das Thema schon einen Worktree gibt, und dann diesen weiterverwenden.
- **Committen in diesen Branch ist erlaubt** (ohne Rückfrage), gern in sinnvollen Zwischenschritten.
- **Am Ende des Chats fragen, ob der Branch in `main` gemerged werden soll.** Erst nach ausdrücklichem Ja mergen. Nicht pushen, außer es wird verlangt.
- Nach einem Merge anbieten, Worktree und Branch aufzuräumen (`git worktree remove ../rezeptkiste-<name>`, `git branch -d <branch>`).

## Befehle

```bash
npm run dev        # Dev-Server (--host, im WLAN erreichbar)
npm run build      # tsc --noEmit + vite build nach dist/
npm test           # Unit-Tests (Vitest, tests/unit/)
npm run test:e2e   # Build + Playwright (Android-Chrome + iPhone-WebKit, tests/e2e/)
npm run test:all   # beides
npm run screens    # Screenshots erzeugen (@screens)
npm run icons      # App-Icons neu erzeugen (scripts/make-icons.mjs)
```

Vor dem Merge-Vorschlag mindestens `npm run build` und `npm test` laufen lassen; bei UI-Änderungen auch `npm run test:e2e`.

## Struktur

- [src/views/](src/views/) – Seiten der App, [src/components/](src/components/) – UI-Bausteine, [src/lib/](src/lib/) – Logik (Format, Sync, Umrechnen, Suche, Bring! …)
- [tests/unit/](tests/unit/) – Vitest, [tests/e2e/](tests/e2e/) – Playwright (GitHub wird in `github-mock.ts` gemockt)
- [docs/](docs/) – Nutzer-Doku: `FUNKTIONEN.md`, `FORMAT.md` (Datenformat der Sammlungen), `EINRICHTUNG.md`, `BRING.md`

## Konventionen

- Neue oder geänderte Funktionen in [docs/FUNKTIONEN.md](docs/FUNKTIONEN.md) nachtragen; Änderungen am Datenformat in [docs/FORMAT.md](docs/FORMAT.md).
- Zu neuer Logik in `src/lib/` passende Unit-Tests ergänzen.
- Abhängigkeiten in `package.json` mit exakten Versionen pinnen (kein `^`/`~`). `.npmrc` setzt `legacy-peer-deps=true` – nicht entfernen.
