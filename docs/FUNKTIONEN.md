# Rezeptkiste – Funktionsumfang

Stand: 28.11.2026

Rezeptkiste ist eine Rezept-App für die Familie. Sie läuft als Web-App (PWA) auf iPhone und Android, funktioniert offline und gleicht Sammlungen über private GitHub-Repos ab. Einen eigenen Server gibt es nicht.

## Grundprinzip

- **App:** statische Web-App, ausgeliefert über GitHub Pages aus diesem Repo. Installation über „Zum Home-Bildschirm“.
- **Daten:** Jede Sammlung ist ein eigenes privates GitHub-Repo (z.B. `meine-rezepte`). Die App hält eine Kopie auf dem Gerät und gleicht ab, sobald Netz da ist.
- **Zugang:** pro Sammlung ein Fine-grained Personal Access Token, beschränkt auf genau dieses Repo. Er wird per Einladung (QR-Code/Link) verteilt, Familienmitglieder brauchen kein GitHub-Konto.
- **Format:** ein Ordner pro Rezept mit `recipe.md` (YAML-Kopfdaten + Markdown-Schritte), siehe [FORMAT.md](FORMAT.md).
- **Konflikte:** Eine Datei pro Rezept bzw. pro Planwoche. Lehnt GitHub ein Update wegen einer zwischenzeitlichen Änderung ab, führt die App beide Stände zusammen oder fragt nach.
- **Später:** Der Abgleich ist austauschbar gebaut, damit die Repos auf einen eigenen Forgejo/Gitea-Server (Raspberry Pi) umziehen können.

## Version 1

### Sammlungen & Teilen
- Mehrere Sammlungen. Jede neue Installation startet mit **Privat**: nur auf dem Gerät, sichtbar markiert mit „keine Sicherung“. Optional später mit einem eigenen Repo verbindbar.
- Jede Sammlung lässt sich **als Standard festlegen**. Die Standard-Sammlung öffnet sich beim Start. Ausnahme: Lädt die App auf einer Rezeptseite neu (z. B. im Kochmodus, nachdem das Handy sie aus dem Speicher geworfen hat), öffnet sich die Sammlung dieses Rezepts. Neue Rezepte landen in der gerade geöffneten Sammlung.
- Ein Rezept in eine andere Sammlung **kopieren** (Rezept → ⋯ → „In … kopieren“). Die Bilder kommen als eigene Kopien mit, der Bildnachweis bleibt beim Hauptbild. Fehlt ein Bild auf dem Gerät noch (nicht abgeglichen), sagt die Meldung das. Über **„Öffnen“** in der Meldung geht es direkt zur Kopie in der anderen Sammlung. Die Kopien sind danach unabhängig.
- Teilen pro Sammlung per QR-Code oder Link, wahlweise **„kann bearbeiten“** oder **„kann nur ansehen“**.
- Rezepte liegen **unverschlüsselt** im privaten Repo, damit sie auf GitHub lesbar und für KI-Assistenten bearbeitbar sind.

### Rezepte ansehen & finden
- **Galerie** der Rezepte einer Sammlung: Kacheln mit Bild, Name, Zeit und Ernährungs-Badges.
- **Anzahl** über der Galerie: „85 Rezepte“, bei aktiver Suche oder aktivem Filter „12 von 85 Rezepten“.
- **Badge-Filter** durch Antippen, mehrere Badges müssen alle zutreffen:
  - Tags, Kategorie, Ernährung (vegan, vegetarisch …), Schwierigkeit, Zeit (≤ 30 / ≤ 60 min)
  - Allergene als Ausschluss („ohne Nüsse“)
- **Textsuche** in Name, Beschreibung, Zutaten und Tags.
- **Sortierung:** A–Z, nach Gruppen, neueste, kürzeste Zeit, Schwierigkeit, zuletzt gekocht, „Überrasch mich“ (zufällig).
  Die App merkt sich die zuletzt gewählte Sortierung auch über einen Neustart hinweg; Suche und Filter starten dagegen immer leer.
- **Favoriten:** Der Stern auf jeder Kachel bzw. Zeile der Galerie markiert ein Rezept als Favorit. Favoriten stehen immer ganz vorn,
  egal welche Sortierung gewählt ist; bei „Nach Gruppen“ unter der eigenen Überschrift „Favoriten“. Suche und Filter gelten auch für sie.
  Favoriten sind persönlich: Sie bleiben auf dem Gerät, werden nicht abgeglichen und gehen auch in Sammlungen, die man nur ansehen kann.
- **Nach Gruppen:** Ähnliche Gerichte stehen unter einer gemeinsamen Überschrift (z. B. „Pasta · 12“), innerhalb einer Gruppe A–Z.
  Die Gruppe wird automatisch erkannt, es muss nichts gepflegt werden:
  - Gruppen: Pasta, Reis & Risotto, Kartoffeln & Knödel, Suppen & Eintöpfe, Salate & Bowls, Currys, Fleisch, Fisch & Meeresfrüchte,
    Gemüse & Hülsenfrüchte, Pizza & Quiche, Brot & Brötchen, Kuchen & Gebäck, Desserts, Pfannkuchen & Waffeln, Frühstück,
    Getränke, Snacks & Fingerfood, Saucen, Dips & Aufstriche, sonst „Sonstiges“.
  - Maßgeblich ist zuerst der **Name**: Bei zusammengesetzten Wörtern zählt der hintere Teil („Nudel**salat**“ → Salate,
    „Kartoffel**suppe**“ → Suppen), bei „… mit …“ das Gericht vorn („Spaghetti mit Pesto“ → Pasta, „Lachs mit Reis“ → Fisch).
  - Verrät der Name nichts, zählen die **Tags** (z. B. Tag „Pasta“), danach Nudeln, Reis oder Kartoffeln in den **Zutaten**.
  - Landet ein Rezept unter „Sonstiges“, hilft ein passender Tag.

### Rezept
- Anzeige mit Zutaten (inkl. Abschnitten), Schritten, Nährwerten pro Portion, Allergenen, Quelle. Jede Zutat mit Piktogramm (siehe Einkaufsliste), auch im Kochmodus.
- **Portionen umrechnen.** Zutaten ohne Menge („n.B.“, „etwas“) bleiben unverändert.
- **Kochmodus:** große Schrift, Schritt für Schritt, Bildschirm bleibt an. Wer ihn kurz verlässt, landet beim Zurückkehren wieder beim selben Schritt (einige Stunden lang; „Fertig“ beginnt beim nächsten Mal vorn).
  - **Abschnitte einzeln kochen:** Hat die Zubereitung mehrere Abschnitte (z. B. „Braten“ und „Soße“), startet der ▶-Knopf neben der Überschrift den Kochmodus nur für diesen Abschnitt. Die Schritte behalten ihre Nummern aus dem Rezept („Schritt 5 · 1 von 3“). Jeder Abschnitt merkt sich seinen Schritt selbst, so kann man zwischen ihnen wechseln; das Rezept bleibt dabei an der Stelle, an der man den Abschnitt gestartet hat. „Kochen“ oben spielt weiterhin das ganze Rezept ab. „Zum Schritt“ bei einem Timer aus einem anderen Abschnitt wechselt ins ganze Rezept.
  - **Timer:** Zeitangaben im Schritt („20 Minuten“, „1 Std. 30 Min.“, „5–7 Min.“, „eine halbe Stunde“, auch englisch) sind antippbar und starten einen Timer; bei Spannen gilt der kleinere Wert. Der Timer heißt nach seinem Schritt („Schritt 3“); stehen in einem Schritt mehrere Zeitangaben, bekommen ihre Timer Buchstaben in der Reihenfolge im Text („Schritt 3a“, „Schritt 3b“). Mehrere Timer laufen gleichzeitig und stehen als Leiste oben, auch beim Weiterblättern. Über die Uhr oben öffnet sich das Timer-Panel: anhalten/fortsetzen, „+1 Min.“, löschen, zum zugehörigen Schritt springen oder einen eigenen Timer starten (Schnellwahl 5/10/15/30/60 Min. oder beliebige Minutenzahl über −/+).
  - Läuft ein Timer ab, klingelt und vibriert das Handy (Vibration nur auf Android) bis zu einer Minute lang, und der Timer blinkt rot – ein Tipp darauf schaltet den Alarm aus.
  - Timer laufen weiter, wenn man den Kochmodus verlässt: Die Rezeptansicht zeigt „2 Timer laufen“ und führt zurück in den Kochmodus; läuft einer anderswo in der App ab, erscheint oben ein Banner mit „Alarm aus“. Die Timer merken sich ihre Endzeit (pro Gerät) und stimmen daher auch nach einem Neuladen.
  - Grenze einer Web-App: Der Alarm klingelt nur, solange die App geöffnet ist. Im Hintergrund oder bei gesperrtem Bildschirm kommt kein Ton – beim Zurückkehren klingelt ein inzwischen abgelaufener Timer sofort. Nach einem Neuladen der App oder der Rückkehr aus dem Hintergrund gibt der Browser den Ton erst nach der nächsten Berührung wieder frei (bis dahin nur Anzeige, auf dem iPhone besonders streng). Auf dem iPhone bleibt der Ton im Lautlos-Modus stumm.
- **Bearbeiten** auf dem Handy (Stift im Rezept oder Menü): alle Felder, Zutaten und Schritte inkl. Abschnitten. Umsortieren, Einfügen und Entfernen über das ⋮-Menü jeder Zeile, auch über Abschnittsgrenzen hinweg. Zutaten lassen sich außerdem am Griff (⠿) links in der Zeile per Drag & Drop an eine andere Stelle ziehen – mit Maus oder Finger, ebenfalls in einen anderen Abschnitt; die übrigen Zeilen rücken beim Ziehen schon nach, Esc bricht ab.
  - Mengen als `200`, `1,5`, `½`, `1 ½` oder `3/4`. Ein Hinweis zur Zutat folgt nach einem Komma: „Mehl, gesiebt“. Steht „n. B.“ oder „nach Belieben“ im Zutatenfeld („Salz n. B.“) und sind Menge und Einheit leer, wird es beim Speichern zur Einheit „n.B.“.
  - Ungültige Eingaben werden markiert. Beim Abbrechen mit Änderungen fragt die App nach. Nach der Zurück-Geste bleibt der Entwurf erhalten, solange die App offen ist.
  - Gespeichert werden nur die geänderten Felder, damit Änderungen aus einem zwischenzeitlichen Abgleich erhalten bleiben. Beim Umbenennen bleibt der Ordner im Repo gleich.
- **Neues Rezept:** Plus-Knopf in der Galerie (bzw. „Rezept anlegen“ in einer leeren Sammlung), gleiches Formular, nur der Name ist Pflicht. Der Ordner im Repo entsteht aus dem Namen. Nicht in Nur-Ansehen-Sammlungen.
- **Von Webseite importieren:** Im Formular „Neues Rezept“ einen Link einfügen, z.B. von Chefkoch. Name, Beschreibung, Portionen, Zeit, Zutaten (in Menge, Einheit, Zutat und Hinweis zerlegt; „n. B.“ zählt auch hinter dem Namen als Mengenangabe: „Salz n. B.“), Schritte samt Abschnitten, Nährwerte, Stichwörter, Quelle und das Hauptbild landen im Formular und lassen sich vor dem Speichern prüfen. Der Bildnachweis nennt Autor und Seite.
  - Funktioniert mit allen Seiten, die ihre Rezeptdaten nach schema.org/Recipe einbetten. Das tun fast alle großen Rezeptseiten (Chefkoch, Lecker, EatSmarter, Kitchen Stories, BBC Good Food, Allrecipes …).
  - Braucht den Worker aus [BRING.md](BRING.md), weil der Browser fremde Seiten nicht lesen darf. Der Worker gibt nur die Rezeptdaten zurück.
  - **Im Web suchen:** Oben im Dialog einen Suchbegriff eingeben (vorbelegt mit dem schon eingetragenen Namen) und „Suchen“: Die App öffnet die Suchmaschine mit „… Rezept“ in einem neuen Fenster, in der installierten App über der App, das Formular bleibt erhalten. Die Suchmaschine ist wählbar (Ecosia, DuckDuckGo, Google, Startpage, Qwant) und wird pro Gerät gemerkt. Zurück kommt das Rezept auf Android über „Teilen“ → Rezeptkiste, sonst Link kopieren und mit dem Einfügen-Knopf neben dem Adressfeld übernehmen. Eine Trefferliste in der App gibt es nicht: Die Suchmaschinen bieten dafür keine freie Schnittstelle.
  - **Teilen (Android):** In der installierten App erscheint die Rezeptkiste im „Teilen“-Menü des Browsers. Ein geteilter Link öffnet direkt „Neues Rezept“ und importiert. Ist gerade eine Nur-Ansehen-Sammlung offen, lässt sich eine andere Sammlung wählen. War die App schon vorher installiert, taucht sie im Teilen-Menü erst nach einem Update durch Chrome auf (das kann einige Tage dauern) oder nach einer Neuinstallation. Auf dem iPhone können Web-Apps kein Teilen-Ziel sein, dort den Link einfügen.
- **Rezept aus Foto oder Text:** Im Formular „Neues Rezept“ ein Rezept mit der Kamera fotografieren oder Fotos aus der Galerie wählen (Rezeptkarte, Kochbuchseite, auch handschriftlich, mehrere Fotos pro Rezept) oder Rezepttext einfügen. Eine KI schreibt die Fotos ab und erkennt daraus gleich Name, Portionen, Zeit, Zutaten und Schritte samt Abschnitten – geprüft und korrigiert wird im Formular. Die Zutaten werden wie beim Webseiten-Import in Menge, Einheit, Zutat und Hinweis zerlegt. Die Fotos kommen als Bilder ins Formular (das erste als Hauptbild) und lassen sich dort entfernen. Mehrseitige Rezepte: alle Fotos zusammen aus der Galerie wählen. Eingefügter Text wird mit „Rezept erkennen“ erkannt.
  - Braucht den Worker aus [BRING.md](BRING.md#rezept-aus-foto-oder-text) mit der Workers-AI-Bindung `AI` (kostenloses Tageskontingent, kein API-Schlüssel). Fotos und Text gehen an den Worker und Cloudflare Workers AI.
- **Fehlende Angaben vorschlagen:** Knopf im Rezept-Formular (neu und bearbeiten). Schlägt für leere Felder Schwierigkeit, Zeit, Kategorie (aus den vorhandenen der Sammlung), Tags, Ernährung, Allergene und Nährwerte pro Portion vor. Jeder Vorschlag lässt sich abwählen. Übernommen wird nur in leere Felder, gespeichert erst mit „Speichern“.
  - Nährwerte werden aus der mitgelieferten Schweizer Nährwertdatenbank (BLV) berechnet: Die KI ordnet jede Zutat einem Lebensmittel aus einer Vorauswahl zu. Gewichte in g/kg/ml/l rechnet die App selbst, „1 Zwiebel“ oder „2 EL“ schätzt die KI. „So gerechnet“ zeigt Lebensmittel und Gewicht je Zutat. Zutaten ohne passendes Lebensmittel werden aufgelistet.
  - Allergene mit Hinweis „Bitte prüfen“, da die KI z. B. bei Fertigprodukten etwas übersehen kann.
  - Braucht den Worker mit Workers-AI-Bindung wie „Aus Foto oder Text“ ([BRING.md](BRING.md#fehlende-angaben-vorschlagen)).
- **Rezept mit KI erstellen:** Im Formular „Neues Rezept“ beschreiben, was man kochen möchte (Gericht, Zutaten, Ernährung, Zeit, Personen). Die KI schreibt ein vollständiges Rezept ins Formular, mit dem Stichwort „KI-Vorschlag“. Schon hinzugefügte Bilder bleiben. Keine Online-Suche: Die KI schreibt aus ihrem Wissen.
- **Rezept mit KI anpassen:** Knopf im Rezept-Formular (neu und bearbeiten). Das Rezept nach einem Wunsch umschreiben lassen („vegetarisch“, „für 2 Personen“, „ohne Backofen“ …), Vorschläge zum Antippen. Übernommen werden Name, Beschreibung, Portionen, Zeit, Zutaten und Schritte; Bilder, Kategorie, Tags, Quelle und Tipps bleiben. Ein Hinweis oben im Formular zeigt, was geändert wurde, mit „Rückgängig“. Ändern sich die Zutaten, werden Nährwerte, Allergene und Ernährungsformen geleert (neu über „Fehlende Angaben vorschlagen“).
  - Braucht den Worker mit Workers-AI-Bindung wie „Aus Foto oder Text“ ([BRING.md](BRING.md#rezept-mit-ki-erstellen-oder-anpassen)). Wunsch und Rezept gehen an den Worker und Cloudflare Workers AI.
- **Als Kopie speichern:** Beim Bearbeiten speichert „Als Kopie“ den Stand des Formulars als neues Rezept in derselben Sammlung; das Original bleibt unverändert. Bei gleichem Namen kommt „(Kopie)“ dahinter. Die Bilder bekommt die Kopie als eigene Kopien. Auf dem Handy zeigt der Knopf unten nur das Kopier-Symbol (Tooltip „Als neues Rezept speichern …“).
- **Bilder:** mehrere pro Rezept, das erste ist das Hauptbild (Galerie-Kachel, Export, Bildnachweis). In der Rezeptansicht lassen sich mehrere Bilder oben durchwischen (Punkte zum Antippen); „Foto entfernen“ im ⋯-Menü entfernt das gerade gezeigte. Hinzufügen: in der Rezeptansicht mit dem Kamera-Knopf bzw. ⋯ → „Foto aufnehmen“ / „Foto aus Galerie“ (wird zum Hauptbild) oder im Formular (neu und bearbeiten) unter „Bilder“ – dort auch mehrere auf einmal aus der Galerie, entfernen und „Als Hauptbild“; übernommen erst mit „Speichern“. Automatisch verkleinert (JPEG, höchstens 1600 px). Bilder, die direkt ins Repo gelegt werden (z. B. PNG aus ChatGPT), wandelt der Abgleich ebenso um und ersetzt sie im Repo.
- **Bild online suchen:** Suche nach frei lizenzierten Bildern bei Openverse und Wikimedia Commons, vorbelegt mit dem Rezeptnamen. Bild antippen, „Übernehmen“: Es wird zum Hauptbild. Urheber, Lizenz und Quelle werden als Bildnachweis im Rezept gespeichert (`image_credit`) und klein im Bild angezeigt. Ein eigenes Foto oder „Foto entfernen“ löscht den Nachweis. Kein Schlüssel, kein eigener Server nötig.

### Exportieren & drucken
- **Einzelnes Rezept:** im Rezept über **⋯ → Exportieren & drucken**, auch in Nur-Ansehen-Sammlungen.
  - **Drucken oder als PDF speichern:** öffnet den Druckdialog des Geräts; dort „Als PDF speichern“ wählen. Gedruckt wird ein schlichtes Rezeptblatt (immer hell, ohne Knöpfe und Navigation) mit der gerade gewählten Portionszahl. Der Rezeptname wird zum Dateinamen des PDFs.
  - **Als Text teilen:** Name, Portionen, Zeit, Zutaten (umgerechnet), Schritte, Tipps und Quelle als einfacher Text – auf dem Handy über das Teilen-Menü (Messenger, E-Mail, Notizen), am Computer in die Zwischenablage.
  - **Rezept-Datei (Markdown):** die `recipe.md` im Rezeptkiste-Format ([FORMAT.md](FORMAT.md)), ohne Bilder. Lässt sich als `recipes/<ordner>/recipe.md` in ein anderes Sammlungs-Repo legen. Für eine Kopie in derselben Sammlung vorher die Zeile `id:` löschen (die App vergibt dann eine neue), sonst meldet der Abgleich eine doppelte id.
- **Ganze Sammlung:** unter **Mehr → ⋯ an der Sammlung → Sammlung exportieren**. Die App baut ein ZIP und bietet es danach zum Speichern an (Handy: Teilen-Menü bzw. Downloads, Computer: Download). Zwei Formate:
  - **Rezeptkiste-Format:** genau die Dateien eines Sammlungs-Repos – `collection.yaml`, `FORMAT.md`, alle Rezepte mit allen Bildern, Wochenplan, Einkaufsliste und „Immer im Haus“ (falls geändert). Entpackt in ein neues, leeres Repo legen und dieses als **neue** Sammlung hinzufügen (**Mehr → Sammlung hinzufügen → Einladung annehmen oder Repo verbinden**) – zum Umziehen, Archivieren oder Weitergeben. Die bisherige Sammlung danach bei Bedarf vom Gerät entfernen. Nicht die exportierte Sammlung selbst mit diesem Repo verbinden: Der erste Abgleich kennt die Fotos dann noch nicht und legt sie doppelt an. Um eine Sammlung „nur auf diesem Gerät“ zu sichern, reicht ohnehin **Mit GitHub-Repo verbinden** mit einem leeren Repo.
  - **Für andere Rezept-Apps:** ein Ordner pro Rezept mit `recipe.json` nach [schema.org/Recipe](https://schema.org/Recipe) und dem Hauptbild als `full.jpg` – der Aufbau von Nextcloud Kochbuch, den u. a. Mealie und Tandoor importieren. Abschnittsüberschriften der Schritte stehen vor dem ersten Schritt des Abschnitts, Tipps am Ende der Beschreibung; Zutaten-Abschnitte, Allergene und weitere Bilder gehen dabei verloren.
- Das ZIP entsteht auf dem Gerät, ohne Netz und ohne Server.

### Wochenplaner (eigener Tab)
- Gehört zu einer Sammlung, in einer geteilten Sammlung ist der Plan für alle gleich.
- Pro Tag standardmäßig Abendessen, weitere Mahlzeiten per „+“. Auch Freitext-Einträge („Reste“, „Auswärts“).
- Portionen pro Eintrag.
- **Verschieben und Tauschen**: Pfeil-Knopf (↕) am Eintrag antippen, dann einen Tag („Hierher verschieben“) oder ein Gericht an einem anderen Tag („Tauschen“). Mahlzeit und Portionen bleiben erhalten. Während des Verschiebens lässt sich die Woche wechseln – so geht es auch in die nächste Woche. „Abbrechen“, erneutes Antippen des Eintrags oder Esc beendet den Modus.
- **Ziehen (Drag & Drop)**: Den Pfeil-Knopf (↕) festhalten und das Gericht auf einen anderen Tag der Woche ziehen. Steht dort schon etwas zur selben Mahlzeit, rutscht es einen Tag weiter (beim Hochziehen nach unten, beim Runterziehen nach oben) – die Kette endet an der nächsten freien Stelle. Die Vorschau zeigt das schon beim Ziehen; am Bildschirmrand scrollt die Seite mit. Andere Mahlzeiten (z. B. ein Mittagessen) bleiben stehen. Esc bricht ab.

### Einkaufsliste
- Aus einzelnen Rezepten oder der ganzen Planwoche, gleiche Zutaten werden zusammengefasst.
- Einzelne Zutaten per Einkaufswagen-Knopf in der Zutatenliste (auch im Kochmodus), in der gewählten Portionsmenge. Ein Haken zeigt, was schon auf der Liste steht; nochmal tippen nimmt die Zutat wieder herunter.
- Abhaken durch Wischen, eigene Einträge möglich.
- **Immer im Haus**: Zutaten, die man normalerweise da hat (Standard: Wasser, Salz, Pfeffer, Öl, Zucker …), werden beim Einkaufen eines ganzen Rezepts oder der Planwoche übersprungen; die Meldung nennt, was weggelassen wurde. Über den Einkaufswagen an der einzelnen Zutat lassen sie sich weiterhin gezielt einkaufen.
  - Erkannt werden auch „heißes Wasser“, „frisch gemahlener schwarzer Pfeffer“, „Öl zum Anbraten“ oder „Salz und Pfeffer“ – zusammengesetzte Wörter und andere Sorten aber nicht („Mineralwasser“, „Olivenöl“ und „weißer Pfeffer“ werden eingekauft).
  - Liste bearbeiten über den Knopf **🏠 Immer im Haus** unten auf der Einkaufsliste: Einträge antippen zum Entfernen, neue ergänzen (mehrere mit Komma), „Standardliste“ stellt die Vorgabe wieder her.
  - Gilt pro Sammlung und wird mit abgeglichen (`pantry.yaml`). Die Standardliste ist auf allen Geräten gleich (deutsch), unabhängig von der eingestellten Sprache.
- Piktogramm pro Eintrag, automatisch aus dem Namen erkannt (z.B. Kirschtomaten → 🍅). Unbekanntes bekommt den Anfangsbuchstaben.
- **An Bring! senden** (optional): Ein Knopf schickt alle offenen Einträge in eine feste Bring-Liste und hakt sie danach ab. Die Menge steht in Bring als Freitext unter dem Artikel („600 g“).
  - Namen werden dem Bring-Artikelkatalog zugeordnet, damit Bild und Kategorie erscheinen (Ei → Eier, Kirschtomaten → Tomaten mit „Kirschtomaten“ in der Beschreibung; Zusätze nach einem Komma wie bei „Koriander, frisch“ landen ebenfalls in der Beschreibung).
  - Steht ein Artikel schon auf der Bring-Liste, werden die Mengen zusammengeführt („1 l“ + „250 ml“ = „1,25 l“) statt überschrieben – auch bei Einträgen aus der Bring-App, ohne einen zweiten Eintrag anzulegen.
  - Läuft über einen kleinen, eigenen Cloudflare Worker (`bring-proxy/`), weil Bring keine Anfragen direkt aus dem Browser zulässt. Einrichtung: [BRING.md](BRING.md).
  - Ein Worker pro Haushalt: Er ist mit einem Bring-Konto verbunden, alle schreiben in dessen geteilte Liste.
  - Einrichten unter **Mehr → Bring!**. Weitergeben per eigenem QR-Code/Link oder gleich mit der Sammlungs-Einladung („Bring-Verbindung mitgeben“).
  - **Zutaten direkt an Bring!** (Schalter unter **Mehr → Bring!**): „Einkaufen“ im Rezept, der Einkaufswagen an einzelnen Zutaten und „Zutaten der Woche einkaufen“ schicken die Zutaten dann sofort in die Bring-Liste statt auf die Einkaufsliste der Rezeptkiste. Gleiche Zutaten werden vorher zusammengefasst. Ist Bring! nicht erreichbar (z.B. offline), landen sie wie gewohnt auf der Einkaufsliste. Schon gesendete Zutaten bekommen einen Haken, damit sie nicht doppelt ankommen. Funktioniert auch in Sammlungen, die nur zum Ansehen freigegeben sind.
  - Gilt pro Gerät und wird nicht mit den Sammlungen abgeglichen.

### KI-Anbindung (ChatGPT / Claude)
- **Über das Repo:** KI-Assistenten mit GitHub-Zugriff (Claude Code, ChatGPT/Codex) bearbeiten und ergänzen Rezepte direkt im Sammlungs-Repo. Jedes Sammlungs-Repo enthält dafür eine `FORMAT.md`.
- **KI-Brücke in der App:** Ein Knopf kopiert eine Anweisung plus Rezept in die Zwischenablage (z.B. „Mach das vegetarisch“, „Rezept aus diesem Text erstellen“). Die Antwort wird in die App eingefügt, und vor dem Speichern zeigt die App die Änderungen an.
- **Bild per KI:** Ein Knopf kopiert eine fertige Bild-Anweisung. Das Bild wird in ChatGPT erzeugt und dann hochgeladen oder direkt von ChatGPT ins Repo gelegt (`recipes/<rezept>/image.jpg`).

### Abgleich mit GitHub (umgesetzt)
- Sammlung verbinden per Einladung (QR-Code scannen oder Link einfügen) oder direkt mit Repo + Zugangsschlüssel. Einrichtung: [EINRICHTUNG.md](EINRICHTUNG.md).
- Automatischer Abgleich: beim Öffnen, kurz nach jeder Änderung, jede Minute. Status unter dem Sammlungsnamen, Tippen gleicht sofort ab.
- Drei-Wege-Zusammenführung: Rezepte pro Feld, Wochenplan und Einkaufsliste pro Eintrag, „Immer im Haus“ als Menge (Hinzugefügtes und Entferntes beider Seiten bleibt). Fotos werden mit übertragen.
- Ein Commit pro Abgleich. Hat jemand zwischendurch geschrieben, wird neu eingelesen und erneut versucht.
- „Nur ansehen“: Änderungen auf dem Gerät gesperrt, es wird nie hochgeladen.
- Fehlerhafte Dateien im Repo werden gemeldet, aber nicht überschrieben oder gelöscht.

### Darstellung
- Unter **Mehr → Darstellung**: Hell, Dunkel oder Automatisch (folgt dem Gerät).
- Sechs Farbthemen: Terrakotta (Standard), Basilikum, Minze, Zitrone, Himbeere, Blaubeere – jeweils mit heller und dunkler Variante, Kontraste nach WCAG AA.
- Die Wahl gilt pro Gerät und wird nicht mit den Sammlungen abgeglichen.
- Das App-Icon (eine Kiste mit Herz – im Browser-Tab und auf dem Home-Bildschirm) trägt die Farben des Themas. Auf dem Home-Bildschirm gilt das Thema, das beim Installieren aktiv war; danach das Thema zu wechseln, ändert das installierte Icon nicht zuverlässig (das entscheidet das Betriebssystem). Die Icons erzeugt `npm run icons` aus den Farben in `src/styles.css`.

### Sprache
- Unter **Mehr → Sprache**: Deutsch, English oder Automatisch (Standard). Automatisch folgt der Sprache des Geräts: Deutsch, wenn das Gerät Deutsch bevorzugt, sonst Englisch.
- Übersetzt wird die Oberfläche samt Datums- und Zahlenformat (`1,5 kg` / `1.5 kg`, „KW 48“ / „Week 48“). Rezepte, Kategorien, Tags und Einkaufslisten bleiben, wie sie in der Sammlung stehen.
- Die Wahl gilt pro Gerät und wird nicht mit den Sammlungen abgeglichen. Mahlzeiten im Wochenplan werden immer mit deutschem Namen gespeichert (siehe [FORMAT.md](FORMAT.md)) und nur in der Anzeige übersetzt.
- Texte liegen in `src/lib/messages/de.ts` und `en.ts`; fehlt eine englische Übersetzung, schlägt `npm run build` fehl.

### Alle Daten löschen
- Unter **Mehr → Über**: „Alle Daten auf diesem Gerät löschen“ öffnet eine Rückfrage mit „Abbrechen“.
- Die Rückfrage nennt, was verloren geht: Rezepte in Sammlungen ohne Repo (unwiederbringlich) und verbundene Sammlungen, die zuletzt nicht abgeglichen wurden. Verbundene Sammlungen bleiben im Repo erhalten.
- „Alles löschen“ wird erst nach einem kurzen Moment antippbar, damit ein versehentlicher Doppeltipp nichts löscht.

### App-Version & Updates
- Unter **Mehr → Über** steht, welche Version läuft: Versionsnummer, Stand (Datum des Commits) und Commit-Kennung (verlinkt auf GitHub).
- Beim Öffnen von „Mehr“ sieht die App nach, ob auf dem Server eine neuere Version liegt (`version.json`, wird nie zwischengespeichert). Angezeigt wird „Neueste Version“, „Neue Version verfügbar“ oder „Offline – keine Prüfung möglich“.
- **Jetzt aktualisieren** lädt die neue Version und startet die App neu. **Nach Updates suchen** prüft sofort erneut.
- Unabhängig davon holt sich die App neue Versionen weiterhin selbst beim nächsten Start.

### Altbestand
- Ein JSON-Export der alten Rezept-App lässt sich mit `scripts/export-to-collection.ts` in ein Sammlungs-Repo umwandeln. Einen JSON-Import in der App gibt es nicht mehr.
- Bilder werden dabei nicht übernommen (im Export sind nur Dateinamen enthalten).

## Offen

- **Bring!:** Die Anbindung nutzt die inoffizielle Bring-Schnittstelle (die der Bring-Web-App). Ändert Bring sie, muss `bring-proxy/worker.js` angepasst werden. Eine offizielle Schnittstelle mit Listenauswahl gibt es derzeit nicht.

## Später

- Direkter ChatGPT/Claude-Connector über den Raspberry Pi.
- Umzug der Sammlungen auf einen eigenen Git-Server (Forgejo/Gitea).
- Native App-Hülle (Capacitor), falls die Web-App nicht reicht.
