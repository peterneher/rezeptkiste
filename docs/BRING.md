# Rezeptkiste – Einkaufsliste an Bring! senden

Mit dem Knopf **„An Bring! senden“** landen alle offenen Einträge der Einkaufsliste in einer festen Bring-Liste, z.B. „Zuhause“. Danach sind sie in der Rezeptkiste abgehakt.

Bring lässt keine Anfragen direkt aus dem Browser zu. Deshalb braucht es einen kleinen Vermittler: einen **Cloudflare Worker**. Das ist ein Mini-Programm bei Cloudflare, kostenlos und ohne eigenen Server.

```
Rezeptkiste  ──►  dein Worker (Cloudflare)  ──►  Bring
                  meldet sich mit einem          Einträge erscheinen
                  Bring-Konto an                 auf allen Handys
```

- **Einmal pro Haushalt.** Eine Person richtet den Worker ein, alle anderen bekommen nur einen QR-Code.
- **Das Bring-Passwort bleibt beim Worker.** Es liegt verschlüsselt bei Cloudflare und kommt weder in die App noch ins Repo. Die App kennt nur die Adresse des Workers und einen selbst gewählten App-Schlüssel.
- **Kosten:** keine. Der Gratis-Tarif erlaubt 100.000 Anfragen pro Tag.

> **Hinweis:** Bring hat keine offizielle öffentliche Schnittstelle. Der Worker nutzt dieselbe Schnittstelle wie die Bring-Web-App. Das ist für den privaten Gebrauch üblich, aber von Bring nicht offiziell vorgesehen. Ändert Bring etwas, funktioniert der Knopf vorübergehend nicht. Der Rest der Rezeptkiste ist davon nicht betroffen.

## 1. Vorbereiten

- **Bring-Konto mit Passwort.** Wer sich bei Bring nur über Google oder Apple anmeldet, hat eventuell kein Passwort. Dann in der Bring-App eines festlegen.
  *Tipp:* Noch sauberer ist ein **eigenes Bring-Konto nur für den Worker**, z.B. mit einer Zweit-Adresse. Lade es in eure gemeinsame Bring-Liste ein. Dann liegt nicht dein persönliches Passwort beim Worker.
- **App-Schlüssel ausdenken:** eine lange Zufallszeichenkette, z.B. aus einem Passwort-Manager (mindestens 32 Zeichen). Er schützt den Worker vor Fremden.

## 2. Worker anlegen

### Variante A: im Browser (ohne Programmierkenntnisse)

1. Auf [dash.cloudflare.com](https://dash.cloudflare.com) kostenlos registrieren.
2. **Workers & Pages** → **Erstellen** → **Worker erstellen** (Vorlage „Hello World“). Als Name z.B. `rezeptkiste-bring` eintragen → **Bereitstellen**.
3. **Code bearbeiten**: den gesamten Inhalt durch [`bring-proxy/worker.js`](../bring-proxy/worker.js) ersetzen → **Bereitstellen**.
4. Im Worker unter **Einstellungen → Variablen und Geheimnisse** hinzufügen:

   | Name | Typ | Wert |
   |---|---|---|
   | `BRING_EMAIL` | Geheimnis | E-Mail des Bring-Kontos |
   | `BRING_PASSWORD` | Geheimnis | Passwort des Bring-Kontos |
   | `APP_TOKEN` | Geheimnis | dein App-Schlüssel aus Schritt 1 |
   | `ALLOWED_ORIGINS` | Text | `https://peterneher.github.io` |

   `ALLOWED_ORIGINS` ist die Adresse, unter der die Rezeptkiste läuft, ohne Pfad. Mehrere Adressen werden durch Komma getrennt, z.B. `https://peterneher.github.io,http://localhost:5173`.

5. Die Adresse des Workers notieren. Sie steht oben, z.B. `https://rezeptkiste-bring.<dein-name>.workers.dev`.

### Variante B: mit der Kommandozeile

```bash
cd bring-proxy
npx wrangler login
npx wrangler secret put BRING_EMAIL
npx wrangler secret put BRING_PASSWORD
npx wrangler secret put APP_TOKEN
npx wrangler deploy
```

`ALLOWED_ORIGINS` steht in [`bring-proxy/wrangler.toml`](../bring-proxy/wrangler.toml). Wer die App unter einer anderen Adresse betreibt, passt sie dort an.

**Kurztest:** Die Worker-Adresse im Browser öffnen. Die Antwort `{"error":"App-Schlüssel falsch"}` bedeutet: Der Worker läuft.

## 3. In der App verbinden

1. **Mehr → Bring! → Eigener Worker**
2. Die Adresse des Workers und den App-Schlüssel eintragen → **Verbinden**
3. Die Bring-Liste wählen, in die eingekauft wird.

Danach erscheint in der Einkaufsliste der Knopf **„An Bring! senden (Liste)“**. Die Zielliste lässt sich jederzeit unter **Mehr → Bring!** wechseln.

Wer die Einkaufsliste der Rezeptkiste gar nicht nutzen will, schaltet unter **Mehr → Bring!** die Option **„Zutaten aus Rezepten direkt an Bring! senden“** ein. Dann gehen Zutaten aus Rezepten und dem Wochenplan sofort an Bring!. Die Option gilt nur auf diesem Gerät und wird beim Weitergeben nicht mitgegeben.

## 4. An den Haushalt weitergeben

Es gibt zwei Wege, beide brauchen kein Cloudflare- oder Bring-Passwort:

- **Mit der Sammlungs-Einladung:** Unter **Mehr → Sammlung → ⋯ → Jemanden einladen** ist „Bring-Verbindung mitgeben“ angehakt. Wer die Einladung annimmt, hat Bring gleich mit eingerichtet.
- **Einzeln:** Unter **Mehr → Bring! → An Haushaltsmitglieder weitergeben** gibt es einen QR-Code bzw. Link. Die andere Person scannt ihn unter **Mehr → Bring! → Code aus dem Haushalt**.

Wer den Code hat, sieht die Namen der Bring-Listen und kann Einträge hinzufügen. Einträge lesen oder löschen kann er damit nicht. Gebt ihn trotzdem nur im Haushalt weiter.

## Rezepte importieren

Derselbe Worker holt auch Rezepte von Webseiten wie Chefkoch. Rezeptseiten erlauben, genau wie Bring, keine Anfragen direkt aus dem Browser. Ist der Worker unter **Mehr → Bring!** verbunden, gibt es im Formular **Neues Rezept** den Knopf **„Von Webseite importieren“**. Auf Android kann man einen Link auch aus dem Browser per **Teilen → Rezeptkiste** schicken.

```
Rezeptkiste  ──►  dein Worker  ──►  Rezeptseite (z.B. chefkoch.de)
                  liest nur die eingebetteten
                  Rezeptdaten (schema.org) aus
```

- **Worker schon eingerichtet?** Dann den Code des Workers einmal durch die aktuelle [`bring-proxy/worker.js`](../bring-proxy/worker.js) ersetzen (Variante A: **Code bearbeiten → Bereitstellen**, Variante B: `npx wrangler deploy`). Ein älterer Worker meldet „Der Worker kennt den Import noch nicht“.
- **Nur Import, ohne Bring?** Geht derzeit nicht. Die Import-Endpunkte selbst brauchen nur `APP_TOKEN`, aber zum Verbinden fragt die Rezeptkiste die Bring-Listen ab. Dafür braucht der Worker die Bring-Zugangsdaten.
- **Was der Worker abruft:** nur öffentliche http(s)-Adressen, keine lokalen oder internen Ziele, höchstens 5 MB pro Seite und 10 MB pro Bild. Er gibt nur die Rezeptdaten zurück, keine Kommentare und Bewertungen. Auf Cloudflare erreicht der Worker ohnehin keine privaten Netze. Wer `worker.js` woanders betreibt (z.B. auf einem eigenen Server), sollte wissen: Die Prüfung erkennt keine Domainnamen, die auf interne Adressen zeigen.
- **Seite ohne Rezeptdaten?** Manche kleine Blogs betten keine schema.org-Daten ein. Dann meldet die App „Auf dieser Seite wurden keine Rezeptdaten gefunden“, und das Rezept muss von Hand eingetragen werden. Einige Seiten sperren außerdem Anfragen aus Rechenzentren. Dann meldet die App den Fehler der Seite, z.B. „Die Rezeptseite antwortet mit Fehler 403“.
- **Bilder** sind urheberrechtlich geschützt. Für die private Familiensammlung ist das üblich. Quelle und Bildnachweis werden mitgespeichert.

## Fragen

**Was kommt in Bring an?** Der Name als Artikel und die Menge als Beschreibung darunter, z.B. „Mehl“ mit „600 g“.

**Warum heißt der Artikel in Bring manchmal anders?** Bring zeigt Bild und Kategorie nur für Namen aus seinem Artikelkatalog. Der Worker lädt diesen öffentlichen Katalog und ordnet die Namen zu:

| Rezeptkiste | in Bring | Beschreibung |
|---|---|---|
| Ei, Zwiebel, Apfel | Eier, Zwiebeln, Äpfel | Menge |
| Mehl Type 550, rote Zwiebeln | Mehl, Zwiebeln | „Type 550 · 500 g“, „rote · 2“ |
| Kirschtomaten, Knoblauchzehen | Tomaten, Knoblauch | „Kirschtomaten · 200 g“ |
| Koriander, frisch | Koriander | „frisch · 1 Bund“ |

Passt nichts, kommt der Name unverändert als freier Eintrag an, ohne Bild.

**Steht der Artikel schon auf der Bring-Liste?** Dann führt der Worker die Mengen zusammen. Bring selbst würde die alte Angabe sonst einfach ersetzen. Auch Einträge, die in der Bring-App angelegt wurden, werden ergänzt statt verdoppelt.
- Gleiche Einheit wird addiert: „1 l“ und „250 ml“ ergibt „1,25 l“.
- Sonst werden die Angaben angehängt: „1 Packung + 250 ml“.
- Ohne neue Menge bleibt die vorhandene Angabe stehen.

**Was passiert in der Rezeptkiste?** Die gesendeten Einträge werden abgehakt. Mit **Leeren** verschwinden sie, mit dem Haken lassen sie sich wieder öffnen.

**Fehlermeldung „nicht erreichbar … ALLOWED_ORIGINS“?** Entweder ist das Gerät offline, die Adresse ist falsch, oder die Adresse der Rezeptkiste fehlt in `ALLOWED_ORIGINS`.

**„Bring-Anmeldung fehlgeschlagen“?** E-Mail oder Passwort im Worker stimmen nicht. Die Geheimnisse neu setzen.

**App-Schlüssel ändern?** `APP_TOKEN` im Worker neu setzen. Danach auf jedem Gerät unter **Mehr → Bring!** trennen und neu verbinden bzw. einen neuen Code weitergeben. Alte Codes funktionieren dann nicht mehr.

**Kann ich einen Worker für mehrere Haushalte betreiben?** Nicht mit diesem Worker: Er kennt nur ein Bring-Konto. Jeder Haushalt richtet seinen eigenen ein.
