# Rezeptkiste – der Helfer bei Cloudflare (Bring!, Rezept-Import, KI)

Einige Funktionen der Rezeptkiste brauchen einen kleinen Helfer im Internet, einen sogenannten **Cloudflare Worker**. Das ist ein Mini-Programm, das kostenlos bei der Firma Cloudflare läuft. Einen eigenen Server oder Programmierkenntnisse braucht man nicht.

| Funktion | Wozu der Helfer nötig ist |
|---|---|
| 🛒 **Einkaufsliste an Bring! senden** | Bring nimmt keine Einträge direkt aus dem Browser an. |
| 🌐 **Rezept von einer Webseite importieren** (z.B. Chefkoch) | Der Browser darf fremde Seiten nicht auslesen. |
| 📷 **Rezept aus Foto oder Text** | Die KI, die Fotos abliest, läuft bei Cloudflare. |
| ✨ **Fehlende Angaben vorschlagen** | ebenso |
| 🪄 **Rezept mit KI erstellen oder anpassen** | ebenso |

Alles andere in der Rezeptkiste funktioniert auch ohne Helfer.

```
Rezeptkiste  ──►  dein Helfer bei Cloudflare  ──►  Bring, Rezeptseiten, KI
```

- **Einmal pro Haushalt.** Eine Person richtet den Helfer ein. Alle anderen scannen nur einen QR-Code.
- **Kostenlos.** Der Gratis-Tarif von Cloudflare reicht für eine Familie bei Weitem. Man muss keine Zahlungsdaten hinterlegen, und ohne Zahlungsdaten kann auch nichts Geld kosten.
- **Das Bring-Passwort bleibt bei Cloudflare.** Es liegt dort verschlüsselt und kommt weder in die App noch ins Rezept-Repo.
- **Ein Bring-Konto ist derzeit Pflicht**, auch wenn man nur Rezepte importieren oder Fotos erkennen lassen möchte. Beim Verbinden fragt die App die Bring-Listen ab.

> **Hinweis:** Bring hat keine offizielle öffentliche Schnittstelle. Der Helfer nutzt dieselbe Schnittstelle wie die Bring-Web-App. Das ist für den privaten Gebrauch üblich, aber von Bring nicht offiziell vorgesehen. Ändert Bring etwas, funktioniert das Senden vorübergehend nicht. Der Rest der Rezeptkiste ist davon nicht betroffen.

## Einrichten

**Dauer:** etwa 20 Minuten. **Am besten am Computer**, auf dem Handy ist der Cloudflare-Editor sehr fummelig.

**Das brauchst du:**
- ein Bring-Konto mit E-Mail und Passwort (siehe Schritt 1)
- eine E-Mail-Adresse für die kostenlose Anmeldung bei Cloudflare
- Zettel oder Notiz-App, um zwei Dinge aufzuschreiben: den App-Schlüssel (Schritt 2) und die Adresse des Helfers (Schritt 4)

> **Englisch oder Deutsch?** Die Cloudflare-Seite ist je nach Einstellung deutsch oder englisch. Unten steht deshalb beides, z.B. **Bereitstellen** (*Deploy*). Cloudflare ändert die Seite gelegentlich. Heißt ein Knopf etwas anders, nach dem ähnlichsten Begriff suchen.

### Schritt 1: Bring-Konto vorbereiten

Der Helfer meldet sich mit E-Mail und Passwort bei Bring an.

- Wer sich bei Bring nur über **Google oder Apple** anmeldet, hat eventuell kein Passwort. Dann in der Bring-App unter den Konto-Einstellungen eines festlegen.
- *Tipp:* Noch sauberer ist ein **eigenes Bring-Konto nur für den Helfer**, z.B. mit einer Zweit-E-Mail-Adresse. Dieses Konto dann in die gemeinsame Bring-Liste des Haushalts einladen. So liegt nicht dein persönliches Passwort bei Cloudflare.

### Schritt 2: App-Schlüssel ausdenken

Der App-Schlüssel ist ein Passwort, das nur zwischen der Rezeptkiste und deinem Helfer gilt. Er verhindert, dass Fremde deinen Helfer benutzen. Merken muss ihn niemand, aber du brauchst ihn in Schritt 6 und 9.

- **Mindestens 32 Zeichen lang**, nur **Buchstaben ohne Umlaute, Ziffern und Bindestriche** (keine Leerzeichen, kein ä/ö/ü/ß).
- Am einfachsten aus einem Passwort-Manager („Passwort erzeugen“). Ohne Passwort-Manager: fünf zufällige Wörter und eine Zahl aneinanderhängen, z.B. nach dem Muster `Wort-Wort-Wort-Wort-Wort-1234`. *Nicht* ein Beispiel aus einer Anleitung nehmen.
- Aufschreiben bzw. in einer Notiz speichern.

### Schritt 3: Bei Cloudflare registrieren

1. [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up) öffnen, E-Mail und ein Passwort eingeben, registrieren.
2. Die Bestätigungs-E-Mail von Cloudflare öffnen und den Link darin antippen.
3. Fragt Cloudflare nach einem Tarif oder einer Domain: Es braucht **keine eigene Domain** und **keinen bezahlten Tarif**. Solche Schritte überspringen.

### Schritt 4: Helfer (Worker) anlegen

1. Links im Menü **Workers & Pages** öffnen (manchmal unter **Compute (Workers)** zu finden).
2. **Erstellen** (*Create*) → **Worker erstellen** bzw. **Mit „Hello World!“ beginnen** (*Start with Hello World!*).
3. Als Name `rezeptkiste-bring` eintragen → **Bereitstellen** (*Deploy*).
   Beim ersten Worker fragt Cloudflare eventuell nach einem eigenen Namen für die Adresse (*workers.dev subdomain*), z.B. deinem Familiennamen. Einfach einen wählen.
4. Cloudflare zeigt jetzt die **Adresse des Helfers**, etwa `https://rezeptkiste-bring.familie-muster.workers.dev`. **Aufschreiben.** Sie steht später auch oben auf der Seite des Workers.

### Schritt 5: Programmcode einfügen

Bisher enthält der Helfer nur ein Beispielprogramm, das „Hello World!“ sagt. Das wird jetzt durch das Programm der Rezeptkiste ersetzt.

1. In einem zweiten Browser-Tab die Datei [`bring-proxy/worker.js`](https://github.com/peterneher/rezeptkiste/blob/main/bring-proxy/worker.js) öffnen.
2. Oben rechts über dem Programmtext auf das Symbol **Copy raw file** klicken (zwei übereinanderliegende Rechtecke). Damit ist das ganze Programm kopiert. Wichtig: nicht nur einen Teil von Hand markieren.
3. Zurück im Cloudflare-Tab beim Worker auf **Code bearbeiten** (*Edit code*) klicken. Es öffnet sich ein Editor mit dem Beispielprogramm.
4. In den Programmtext klicken, mit **Strg+A** (Mac: **Cmd+A**) alles markieren und mit **Strg+V** (Mac: **Cmd+V**) einfügen. Das Beispielprogramm ist damit komplett ersetzt.
5. Oben rechts **Bereitstellen** (*Deploy*) klicken und bestätigen.
6. Über den Pfeil oben links bzw. den Namen des Workers zurück zur Übersicht des Workers.

### Schritt 6: Zugangsdaten eintragen

Jetzt bekommt der Helfer die Bring-Zugangsdaten und den App-Schlüssel. Diese Einträge heißen bei Cloudflare „Variablen“ bzw. „Geheimnisse“ (*Secrets*). Geheimnisse sind verschlüsselt und lassen sich nach dem Speichern nicht mehr ansehen, nur neu setzen.

1. Im Worker **Einstellungen** (*Settings*) → **Variablen und Geheimnisse** (*Variables and Secrets*) → **Hinzufügen** (*Add*).
2. Diese vier Einträge anlegen. Die Namen **genau so** abschreiben, mit Großbuchstaben und Unterstrich:

   | Typ | Name | Wert |
   |---|---|---|
   | **Geheimnis** (*Secret*) | `BRING_EMAIL` | E-Mail-Adresse des Bring-Kontos |
   | **Geheimnis** (*Secret*) | `BRING_PASSWORD` | Passwort des Bring-Kontos |
   | **Geheimnis** (*Secret*) | `APP_TOKEN` | dein App-Schlüssel aus Schritt 2 |
   | **Text** | `ALLOWED_ORIGINS` | `https://peterneher.github.io` |

   `ALLOWED_ORIGINS` ist die Adresse, unter der die Rezeptkiste läuft. Sie erlaubt nur dieser App, den Helfer zu benutzen. Genau so eintragen, ohne Schrägstrich am Ende.

3. **Bereitstellen** (*Deploy*) klicken.

### Schritt 7: KI einschalten

Nötig für **„Aus Foto oder Text“**, **„Fehlende Angaben vorschlagen“**, **„Mit KI erstellen“** und **„Mit KI anpassen“**. Wer nur Bring! und den Import von Webseiten nutzen will, kann diesen Schritt überspringen und später nachholen.

1. Im Worker **Einstellungen** (*Settings*) → **Bindungen** (*Bindings*) → **Bindung hinzufügen** (*Add binding*).
2. **Workers AI** wählen.
3. Als Variablenname (*Variable name*) genau `AI` eintragen (zwei Großbuchstaben).
4. **Bindung hinzufügen** bzw. **Bereitstellen** (*Deploy*).

Ein API-Schlüssel oder ein ChatGPT-Konto ist nicht nötig. Die KI läuft im Gratis-Kontingent von Cloudflare (Details unter [Rezept aus Foto oder Text](#rezept-aus-foto-oder-text)).

### Schritt 8: Kurztest

Die Adresse des Helfers (aus Schritt 4) in einem neuen Browser-Tab öffnen.

| Du siehst | Bedeutung |
|---|---|
| `{"error":"App-Schlüssel falsch"}` (oder `error: "App-Schlüssel falsch"`) | **Gut so.** Der Helfer läuft, das Programm ist ersetzt und der App-Schlüssel gesetzt. Ob Bring-Zugangsdaten und `ALLOWED_ORIGINS` stimmen, zeigt erst Schritt 9. |
| `Hello World!` | Der Programmcode wurde nicht ersetzt oder nicht bereitgestellt → Schritt 5 wiederholen. |
| `Worker nicht fertig eingerichtet: Secret APP_TOKEN fehlt` | Der App-Schlüssel fehlt oder ist falsch benannt → Schritt 6. |
| Seite nicht gefunden oder nicht erreichbar | Adresse vertippt? Sie steht oben auf der Seite des Workers. Beim allerersten Worker ist die Adresse oft erst nach ein paar Minuten erreichbar – kurz warten und neu laden. |

### Schritt 9: In der App verbinden

1. In der Rezeptkiste **Mehr → Bring! → Eigener Worker** öffnen.
2. Ins Feld **Adresse des Workers** die Adresse des Helfers aus Schritt 4 eintragen (mit `https://` am Anfang), ins Feld **App-Schlüssel (APP_TOKEN)** den App-Schlüssel aus Schritt 2 → **Verbinden**.
3. Die Bring-Liste wählen, in die eingekauft wird, z.B. „Zuhause“.

Fertig. In der Einkaufsliste gibt es jetzt den Knopf **„An Bring! senden (Liste)“**, und im Formular **Neues Rezept** funktionieren die Knöpfe **„Von Webseite importieren“** und **„Aus Foto oder Text“** (ohne Helfer zeigen sie nur einen Hinweis zur Einrichtung). Die Bring-Liste lässt sich jederzeit unter **Mehr → Bring!** wechseln.

Wer die Einkaufsliste der Rezeptkiste gar nicht nutzen will, schaltet unter **Mehr → Bring!** die Option **„Zutaten aus Rezepten direkt an Bring! senden“** ein. Dann gehen Zutaten aus Rezepten und dem Wochenplan sofort an Bring!. Die Option gilt nur auf diesem Gerät und wird beim Weitergeben nicht mitgegeben.

## An den Haushalt weitergeben

Die anderen im Haushalt müssen nichts bei Cloudflare tun und brauchen weder das Cloudflare- noch das Bring-Passwort. Es gibt zwei Wege:

- **Mit der Sammlungs-Einladung:** Unter **Mehr → Sammlung → ⋯ → Jemanden einladen** ist „Bring-Verbindung mitgeben“ angehakt. Wer die Einladung annimmt, hat den Helfer gleich mit eingerichtet.
- **Einzeln:** Unter **Mehr → Bring! → An Haushaltsmitglieder weitergeben** gibt es einen QR-Code bzw. Link. Die andere Person scannt ihn unter **Mehr → Bring! → Code aus dem Haushalt**.

Wer den Code hat, sieht die Namen der Bring-Listen und kann Einträge hinzufügen, aber keine lesen oder löschen. Gebt ihn trotzdem nur im Haushalt weiter.

## Helfer aktualisieren

Neue Funktionen der Rezeptkiste brauchen manchmal auch ein neues Programm im Helfer. Die App meldet das, z.B. mit **„Der Worker kennt den Import noch nicht“**. Dann:

1. Bei Cloudflare den Worker öffnen → **Code bearbeiten** (*Edit code*).
2. Wie in [Schritt 5](#schritt-5-programmcode-einfügen) das aktuelle Programm kopieren, alles ersetzen und **Bereitstellen** (*Deploy*).

Zugangsdaten, App-Schlüssel und KI-Bindung bleiben dabei erhalten. In der App und bei den anderen im Haushalt muss nichts neu eingerichtet werden. Fehlt die KI-Bindung noch, [Schritt 7](#schritt-7-ki-einschalten) nachholen.

## Wenn etwas nicht klappt

| Meldung in der App | Ursache und Lösung |
|---|---|
| **„Bring-Vermittler nicht erreichbar – …“** bzw. **„Worker nicht erreichbar – offline, Adresse falsch oder diese App ist im Worker nicht freigegeben“** | Hat das Gerät Internet? Ist die Adresse des Helfers richtig (beginnt mit `https://`, endet auf `workers.dev`)? Steht in `ALLOWED_ORIGINS` genau `https://peterneher.github.io` (ohne Schrägstrich am Ende)? → [Schritt 6](#schritt-6-zugangsdaten-eintragen) |
| **„App-Schlüssel falsch“** | Der Schlüssel in der App stimmt nicht mit `APP_TOKEN` bei Cloudflare überein. Oft ein Leerzeichen am Anfang oder Ende. Im Zweifel `APP_TOKEN` bei Cloudflare neu setzen und in der App neu verbinden. |
| **„Bring-Anmeldung fehlgeschlagen – E-Mail/Passwort im Worker prüfen“** | `BRING_EMAIL` oder `BRING_PASSWORD` stimmen nicht, oder das Bring-Konto hat kein Passwort (nur Google/Apple-Anmeldung) → [Schritt 1](#schritt-1-bring-konto-vorbereiten) und 6. |
| **„Worker nicht fertig eingerichtet: … fehlt“** bzw. **„… fehlen“** | Ein Eintrag aus [Schritt 6](#schritt-6-zugangsdaten-eintragen) fehlt oder ist anders geschrieben (Großbuchstaben, Unterstrich). |
| **„Der Worker kennt den Import noch nicht“** | Das Programm im Helfer ist älter als die App → [Helfer aktualisieren](#helfer-aktualisieren). |
| **„Im Worker ist die KI noch nicht eingerichtet“** | Die Bindung `AI` fehlt → [Schritt 7](#schritt-7-ki-einschalten). |
| **„Das heutige Gratis-Kontingent der KI ist aufgebraucht“** | Für heute sind die kostenlosen KI-Anfragen verbraucht. Ab 01:00 Uhr nachts (Sommerzeit 02:00 Uhr) geht es wieder. |

**App-Schlüssel ändern?** `APP_TOKEN` bei Cloudflare neu setzen. Danach auf jedem Gerät unter **Mehr → Bring!** trennen und neu verbinden bzw. einen neuen Code weitergeben. Alte Codes funktionieren dann nicht mehr.

**Bring-Passwort geändert?** `BRING_PASSWORD` bei Cloudflare neu setzen. In der App ändert sich nichts.

## Bring! im Alltag

**Was kommt in Bring an?** Der Name als Artikel und die Menge als Beschreibung darunter, z.B. „Mehl“ mit „600 g“.

**Warum heißt der Artikel in Bring manchmal anders?** Bring zeigt Bild und Kategorie nur für Namen aus seinem Artikelkatalog. Der Helfer lädt diesen Katalog und ordnet die Namen zu:

| Rezeptkiste | in Bring | Beschreibung |
|---|---|---|
| Ei, Zwiebel, Apfel | Eier, Zwiebeln, Äpfel | Menge |
| Mehl Type 550, rote Zwiebeln | Mehl, Zwiebeln | „Type 550 · 500 g“, „rote · 2“ |
| Kirschtomaten, Knoblauchzehen | Tomaten, Knoblauch | „Kirschtomaten · 200 g“ |
| Koriander, frisch | Koriander | „frisch · 1 Bund“ |

Passt nichts, kommt der Name unverändert als freier Eintrag an, ohne Bild.

**Steht der Artikel schon auf der Bring-Liste?** Dann werden die Mengen zusammengeführt. Bring selbst würde die alte Angabe sonst einfach ersetzen. Auch Einträge, die in der Bring-App angelegt wurden, werden ergänzt statt verdoppelt.
- Gleiche Einheit wird addiert: „1 l“ und „250 ml“ ergibt „1,25 l“.
- Sonst werden die Angaben angehängt: „1 Packung + 250 ml“.
- Ohne neue Menge bleibt die vorhandene Angabe stehen.

**Was passiert in der Rezeptkiste?** Die gesendeten Einträge werden abgehakt. Mit **Leeren** verschwinden sie, mit dem Haken lassen sie sich wieder öffnen.

**Ein Helfer für mehrere Haushalte?** Nein, er kennt nur ein Bring-Konto. Jeder Haushalt richtet seinen eigenen ein.

## Rezepte importieren

Ist der Helfer unter **Mehr → Bring!** verbunden, funktioniert im Formular **Neues Rezept** der Knopf **„Von Webseite importieren“**: Link einfügen, z.B. von Chefkoch, und Name, Zutaten, Schritte und Bild landen im Formular. Auf Android kann man einen Link auch aus dem Browser per **Teilen → Rezeptkiste** schicken.

```
Rezeptkiste  ──►  dein Helfer  ──►  Rezeptseite (z.B. chefkoch.de)
                  liest nur die eingebetteten
                  Rezeptdaten aus
```

- **Welche Seiten?** Alle, die ihre Rezeptdaten in einem Standardformat (schema.org) mitliefern. Das tun fast alle großen Rezeptseiten.
- **Seite ohne Rezeptdaten?** Manche kleine Blogs liefern keine. Dann meldet die App „Auf dieser Seite wurden keine Rezeptdaten gefunden“, und das Rezept muss von Hand eingetragen werden – oder man macht einen Screenshot und nutzt [„Aus Foto oder Text“](#rezept-aus-foto-oder-text). Einige Seiten sperren außerdem Anfragen von Cloudflare. Dann meldet die App den Fehler der Seite, z.B. „Die Rezeptseite antwortet mit Fehler 403“.
- **Was der Helfer abruft:** nur die angegebene Seite und ihr Bild. Er gibt nur die Rezeptdaten zurück, keine Kommentare oder Bewertungen.
- **Bilder** sind urheberrechtlich geschützt. Für die private Familiensammlung ist das üblich. Quelle und Bildnachweis werden mitgespeichert.

## Rezept aus Foto oder Text

Der Helfer kann auch Rezepte von Fotos erkennen, z.B. Omas Rezeptkarte oder eine Kochbuchseite, oder aus eingefügtem Text, z.B. aus einer Nachricht. Dafür nutzt er **Cloudflare Workers AI**: KI-Modelle, die direkt bei Cloudflare laufen. Einrichtung: [Schritt 7](#schritt-7-ki-einschalten).

```
Foto(s) ──► KI: Text abschreiben ──► KI: Text → Rezept ──► Formular (prüfen, korrigieren; Fotos als Bilder)
```

Im Formular **Neues Rezept** gibt es dafür den Knopf **„Aus Foto oder Text“**:

1. **„Foto aufnehmen“** öffnet direkt die Kamera, **„Aus Galerie“** wählt ein oder mehrere vorhandene Fotos. Bei Rezepten über mehrere Seiten alle Fotos zusammen aus der Galerie wählen.
2. Sobald die Fotos abgeschrieben sind, wird das Rezept **automatisch erkannt**: Name, Portionen, Zeit, Zutaten und Schritte samt Abschnitten landen im Formular. Dort prüfen und Lesefehler korrigieren, etwa „150 g“ statt „750 g“.
3. Die Fotos sind im Formular unter **Bilder** dabei (das erste als Hauptbild). Dort lassen sie sich entfernen, oder man wählt ein anderes als Hauptbild.

Text lässt sich auch direkt einfügen, z.B. aus Google Lens oder Live Text auf dem iPhone, und mit **„Rezept erkennen“** übernehmen.

- **Kosten:** keine. Der Gratis-Tarif enthält pro Tag ein Kontingent für KI-Anfragen (10.000 „Neurons“, Cloudflares Recheneinheit). Ein Rezept mit Foto braucht grob einige hundert, das reicht also für einige Dutzend Rezepte am Tag. Ist das Kontingent aufgebraucht, meldet die App das. Ab 01:00 Uhr nachts (Sommerzeit 02:00 Uhr) geht es wieder.
- **Datenschutz:** Fotos und Text gehen an deinen Helfer und an die KI bei Cloudflare, nicht an OpenAI oder Google. Der Helfer selbst speichert nichts; für die KI gelten die Datenschutzbestimmungen von Cloudflare.
- **Gute Fotos:** Seite möglichst gerade und formatfüllend, gleichmäßig hell, ohne Spiegelungen. Handschrift klappt meist, sehr verschnörkelte Schrift oder verblasste Bleistiftnotizen weniger. Unleserliche Stellen markiert die KI mit `[?]`.
- **Ergebnis prüfen:** Die KI soll nur übernehmen, was auf dem Foto bzw. im Text steht. Trotzdem können Mengen oder Schritte verrutschen. Deshalb landet das Rezept immer erst im Formular.

## Fehlende Angaben vorschlagen

Im Rezept-Formular (neu oder bearbeiten) füllt der Knopf **„Fehlende Angaben vorschlagen“** leere Felder: Schwierigkeit, Zeit, Kategorie, Tags, Ernährung, Allergene und Nährwerte pro Portion. Er braucht die KI aus [Schritt 7](#schritt-7-ki-einschalten). Meldet die App „Der Worker kennt den Import noch nicht“, den [Helfer aktualisieren](#helfer-aktualisieren).

```
Zutaten ──► App: passende Lebensmittel aus der Nährwerttabelle ──► KI: richtiges wählen, Gewicht schätzen
                                                                    └─► Schwierigkeit, Allergene … schätzen
App: Gewicht × Nährwerte pro 100 g ──► Nährwerte pro Portion
```

- **Nährwerte werden gerechnet, nicht geraten.** Die Werte stammen aus der [Schweizer Nährwertdatenbank](https://naehrwertdaten.ch) des Bundesamts für Lebensmittelsicherheit und Veterinärwesen (BLV), rund 1.000 allgemeine Lebensmittel, die in der App mitgeliefert werden. Die KI ordnet jede Zutat nur einem Lebensmittel aus einer Vorauswahl zu. Gewichte in g und kg rechnet die App selbst, ml und l mit der Dichte aus der Tabelle (z. B. für Milch, Sahne, Öl). Angaben wie „1 Zwiebel“, „2 EL Öl“ oder „250 ml Mehl“ schätzt die KI. Unter **„So gerechnet“** steht für jede Zutat, welches Lebensmittel und welches Gewicht verwendet wurde. Geschätzte Gewichte sind markiert.
- **Grenzen:** Zutaten ohne passendes Lebensmittel (z. B. Brühe, Gewürzmischungen, Fertigprodukte) werden nicht mitgerechnet, die App listet sie auf. Wasser zählt mit 0 kcal. Zubereitungsverluste (Fett in der Pfanne, Wasser beim Kochen) sind nicht berücksichtigt.
- **Allergene:** Die KI berücksichtigt auch versteckte Allergene (Gluten im Mehl, Sellerie in Brühe, Sulfite im Wein). Sie kann trotzdem etwas übersehen, etwa bei Fertigprodukten. Deshalb immer selbst prüfen.
- **Nur leere Felder:** Was schon eingetragen ist, bleibt unverändert. Jeder Vorschlag lässt sich vor dem Übernehmen abwählen, gespeichert wird erst mit **Speichern**.
- **Kosten:** Eine Anfrage braucht grob 100–200 Neurons des Gratis-Kontingents.

## Rezept mit KI erstellen oder anpassen

Zwei Knöpfe im Rezept-Formular, beide brauchen die KI aus [Schritt 7](#schritt-7-ki-einschalten). Meldet die App „Der Worker kennt den Import noch nicht“, den [Helfer aktualisieren](#helfer-aktualisieren).

- **„Mit KI erstellen“** (nur bei **Neues Rezept**): Beschreiben, was man kochen möchte – z. B. „schnelles vegetarisches Curry für 4, ohne Kokos, höchstens 30 Minuten“. Die KI schreibt ein vollständiges Rezept mit Zutaten, Mengen und Schritten ins Formular. Es bekommt das Stichwort **KI-Vorschlag**, damit man solche Rezepte später wiederfindet.
- **„Mit KI anpassen“** (neu und bearbeiten): Das Rezept im Formular nach einem Wunsch umschreiben lassen – z. B. „vegetarisch“, „für 2 Personen“, „ohne Backofen“, „glutenfrei“. Vorschläge lassen sich antippen und kombinieren. Die KI ändert nur, was der Wunsch erfordert; Bilder, Kategorie, Tags, Quelle und Tipps bleiben. Oben im Formular steht danach kurz, was geändert wurde, mit **„Rückgängig“**.
  - Haben sich die Zutaten geändert, leert die App Nährwerte, Allergene und Ernährungsformen, weil sie nicht mehr stimmen. **„Fehlende Angaben vorschlagen“** ergänzt sie neu.
  - Soll das Original erhalten bleiben: mit **„Als Kopie“** speichern statt mit **Speichern**. Das gespeicherte Original bleibt dann unverändert.
- **Keine Online-Suche:** Die KI schreibt aus ihrem Wissen, sie sucht nicht im Netz. Die Rezepte sind nicht erprobt – Mengen und Garzeiten beim ersten Kochen im Blick behalten. Gespeichert wird erst mit **Speichern** bzw. **Als Kopie**.
- **Datenschutz:** Wunsch und Rezept gehen an deinen Helfer und an die KI bei Cloudflare.
- **Kosten:** Eine Anfrage braucht grob einige hundert Neurons des Gratis-Kontingents.

## Für Entwickler:innen

### Einrichten mit der Kommandozeile

Statt Schritt 3–7 im Browser:

```bash
cd bring-proxy
npx wrangler login
npx wrangler secret put BRING_EMAIL
npx wrangler secret put BRING_PASSWORD
npx wrangler secret put APP_TOKEN
npx wrangler deploy
```

`ALLOWED_ORIGINS` und die Workers-AI-Bindung (`[ai]`) stehen schon in [`bring-proxy/wrangler.toml`](../bring-proxy/wrangler.toml). Aktualisieren: `npx wrangler deploy`.

### Weitere Einstellungen

| Variable | Bedeutung |
|---|---|
| `ALLOWED_ORIGINS` | Adresse(n), von denen die App den Worker aufrufen darf, ohne Pfad, durch Komma getrennt, z.B. `https://peterneher.github.io,http://localhost:5173` für die Entwicklung. Wer die App unter einer eigenen Adresse betreibt, trägt diese ein. |
| `BRING_LOCALE` | Sprache des Bring-Artikelkatalogs, Standard `de-DE`, z.B. `de-CH` oder `de-AT`. |
| `AI_MODEL` | anderes Workers-AI-Modell, z.B. `@cf/google/gemma-3-12b-it`. Standard ist *Mistral Small 3.1* (Apache-Lizenz): liest Bilder und kann gut Deutsch. Die Llama-Bildmodelle von Meta schließen Nutzer in der EU per Lizenz aus und werden deshalb nicht verwendet. |

### Technische Details

- **Nur Import, ohne Bring?** Die Endpunkte `/recipe`, `/image` und `/ai/*` brauchen nur `APP_TOKEN`. Die App fragt beim Verbinden aber die Bring-Listen ab und braucht dafür `BRING_EMAIL` und `BRING_PASSWORD`.
- **Abruf fremder Seiten:** nur öffentliche http(s)-Adressen, keine lokalen oder internen Ziele, höchstens 5 MB pro Seite und 10 MB pro Bild. Auf Cloudflare erreicht der Worker ohnehin keine privaten Netze. Wer `worker.js` woanders betreibt (z.B. auf einem eigenen Server): Die Prüfung erkennt keine Domainnamen, die auf interne Adressen zeigen.
- **KI-Kontingent:** Es wird um 00:00 UTC zurückgesetzt.
- **Nährwerttabelle aktualisieren:** `npm run nutrition` lädt die Excel-Datei des BLV (Version 7.1, Adresse in [`scripts/make-nutrition.mjs`](../scripts/make-nutrition.mjs)) und erzeugt `src/lib/nutritionData.ts` neu. Für eine neuere Version die Datei von [naehrwertdaten.ch/de/downloads](https://naehrwertdaten.ch/de/downloads/) laden und mit `npm run nutrition -- datei.xlsx` einlesen.
