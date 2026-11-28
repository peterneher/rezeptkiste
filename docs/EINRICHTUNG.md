# Rezeptkiste – Sammlung mit GitHub einrichten

Eine Sammlung wird über ein **privates GitHub-Repo** gesichert und mit anderen geteilt. Die App spricht direkt mit GitHub – es gibt keinen eigenen Server. Für den Zugang braucht die App einen **Zugangsschlüssel** (Fine-grained Personal Access Token), der nur für dieses eine Repo gilt.

Das Einrichten macht eine Person einmal am PC. Alle anderen werden danach per QR-Code eingeladen und brauchen **kein** GitHub-Konto.

## 1. Privates Repo anlegen

Auf github.com: **+** → **New repository** → Name z.B. `rezeptkiste-familie` → **Private** → **Create repository**. Das Repo darf leer sein; die App legt den Inhalt beim ersten Abgleich an.

## 2. Zugangsschlüssel zum Bearbeiten anlegen

1. github.com → Profilbild oben rechts → **Settings**
2. Links ganz unten **Developer settings** → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**
3. Ausfüllen:
   - **Token name:** `Rezeptkiste Familie – bearbeiten`
   - **Expiration:** z.B. *Custom* → in einem Jahr (danach neuen Schlüssel anlegen, siehe unten)
   - **Repository access:** *Only select repositories* → `rezeptkiste-familie`
   - **Permissions → Repository permissions → Contents:** *Read and write*
     (*Metadata: Read-only* wird automatisch gesetzt – mehr ist nicht nötig)
4. **Generate token** und den Schlüssel (beginnt mit `github_pat_`) sofort kopieren – GitHub zeigt ihn nur einmal.

## 3. Optional: Schlüssel nur zum Ansehen

Wie oben, aber **Token name** `Rezeptkiste Familie – ansehen` und **Contents:** *Read-only*. Diesen Schlüssel braucht man nur, um Einladungen „kann nur ansehen“ zu erstellen.

## 4. In der App verbinden

1. **Mehr → Sammlung hinzufügen → Einladung annehmen oder Repo verbinden**
2. Reiter **Eigenes GitHub-Repo**: Repo (`peterneher/rezeptkiste-familie` oder der GitHub-Link) und den Schlüssel einfügen, **ansehen und bearbeiten** → **Verbinden**
3. Bei der Sammlung **… → Als Standard festlegen**, wenn neue Rezepte dort landen sollen

Eine bestehende Sammlung (z.B. „Privat“) lässt sich über **… → Mit GitHub-Repo verbinden** genauso sichern – ihre Rezepte werden dabei ins Repo hochgeladen.

## 5. Familie einladen

1. Bei der verbundenen Sammlung **… → Jemanden einladen**
2. **kann bearbeiten** oder **kann nur ansehen** (dafür den Nur-Lesen-Schlüssel aus Schritt 3 einfügen)
3. QR-Code zeigen – oder **Link kopieren / Teilen** und z.B. per Messenger schicken

Auf dem anderen Handy: Rezeptkiste installieren ([Anleitung](../README.md#installation)) → **Mehr → Sammlung hinzufügen → Einladung annehmen oder Repo verbinden** → **QR-Code scannen** oder den Link einfügen → **Verbinden**.

> **Hinweis:** Wer einen Einladungslink antippt, landet im Browser statt in der installierten App (vor allem auf dem iPhone). Die Einladungsseite bietet dann „Link kopieren“ an – den Link in der App einfügen.

## Sicherheit

- Ein Einladungscode enthält den Zugangsschlüssel. **Wie ein Passwort behandeln** und nur an Familie weitergeben.
- Der Schlüssel gilt nur für das eine Repo – auf andere Repos oder das GitHub-Konto hat er keinen Zugriff.
- Ist ein Code in falsche Hände geraten oder abgelaufen: Auf GitHub unter *Fine-grained tokens* den alten Schlüssel löschen, einen neuen anlegen, in der App **… → Verbindung trennen** und neu verbinden, dann neu einladen. Abgelaufene Schlüssel zeigt die App als „Zugangsschlüssel ungültig oder abgelaufen“ an.

## Wie der Abgleich funktioniert

- Jede Sammlung liegt **vollständig auf dem Gerät** und funktioniert offline.
- Abgeglichen wird automatisch: beim Öffnen der App, kurz nach jeder Änderung und jede Minute, solange die App offen ist. Ein Tipp auf die Statuszeile unter dem Sammlungsnamen gleicht sofort ab.
- Haben zwei Personen gleichzeitig etwas geändert, wird **pro Feld** zusammengeführt (z.B. Zeit hier, Tags dort). Nur wenn beide *dasselbe* Feld unterschiedlich geändert haben, gewinnt die Fassung des Geräts, das gerade abgleicht – das steht dann unter **… → Zusammengeführt**.
- Einkaufsliste und Wochenplan werden **pro Eintrag** zusammengeführt – gleichzeitig abhaken funktioniert.
- Jede Änderung ist im Git-Verlauf des Repos gespeichert und lässt sich dort zurückholen.
- Rezepte können auch direkt im Repo bearbeitet werden (von Hand oder von ChatGPT/Claude) – Format siehe [FORMAT.md](FORMAT.md). Dateien mit Fehlern meldet die App unter **…**, ohne sie zu überschreiben.
