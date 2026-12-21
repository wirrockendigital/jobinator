# UI/UX-Leitfaden Jobinator (verbindlich seit 18.12.2026)

Verbindlich für jede Oberflächen-Arbeit, auch für Subagenten. Wer davon abweicht, schreibt den Grund in den Auftrag oder Bericht.

## 0. Arbeitsweise (der eigentliche Hebel)

1. **Erst Entwurf, dann Bau.** Jede neue oder umgebaute Seite bekommt vorher einen klickbaren Entwurf in `mockups/` mit echten Beispieldaten, leerem Zustand und Fehlerfall. Gebaut wird erst nach Erics Freigabe. Der Auftrag an den bauenden Agenten nennt die freigegebene Mockup-Datei als Vorlage.
2. **Ein Vorbild je Bereich.** Abläufe richten sich nach einem genannten Vorbild (Tabelle unten), nicht nach dem Datenmodell. Vorbild heißt Abläufe und Aufbau übernehmen, nicht Optik, Texte oder Marken.
3. **Abnahme mit Bildern.** Vor und nach jeder Änderung Screenshots derselben Seiten (Desktop und Handy). Der Prüfer geht die Checkliste in Abschnitt 9 durch.

| Bereich | Vorbild für Aufbau und Ablauf |
|---|---|
| Ich (Profil, Lebenslauf), KI-Vorschläge | Aufbau wie „Einstellungen“ (**Shopify Polaris**): Übersicht in Gruppen, je Zeile Status, Klick öffnet die Unterseite; auf Lebenslauf und Nachweise die fertige Seite rechts. Einzelheiten nach **Reactive Resume v6**: Ausblenden per Schalter, KI-Vorschlag annehmen/ablehnen (seit 19.12.2026) |
| Bewerbungen (Tafel, Karte) | Huntr: Stufen-Tafel, erst kurz anlegen (Firma, Titel), dann ergänzen |
| Einstellungen, Speichern, leere Zustände, Einrichtung | **Shopify Polaris** (Regelwerk): Gruppen mit Zeilen und Status, Speicherleiste, Empty state, Setup guide |
| Formulare, Fehler, Texte | GOV.UK Design System; Ton wie Lexware (du, Nutzen statt Technik) |

Vorbild heißt: Aufbau und Ablauf übernehmen, nicht Optik, Texte oder Marken. Quellen am Ende.

## 1. Seitenaufbau

- Jede Seite hat dieselbe Form: **Titel oben links**, darunter ein Satz, wozu die Seite da ist (nur wenn nötig). **Hauptaktion oben rechts.** Darunter der Inhalt.
- **Genau ein Hauptknopf** (Akzentfarbe) je Ansicht. Alles andere ist sekundär oder ein Link.
- Inhalt höchstens ~1040 px breit und **mittig** im Hauptbereich, außer bei Tabellen, Tafeln und dem Postfach (volle Breite; das Postfach als Webmailer mit zwei Spalten über die volle Höhe: links die Liste, rechts die Mail, Eric 21.12.2026). Keine Karten-Raster mit ungleichen Höhen und leeren Flächen; lieber eine Spalte.
- Unterteilung einer Seite: Abschnitte untereinander (mit Sprungliste links, wenn mehr als 4), nicht mehr als 5 Reiter. Reiter nur, wenn die Teile wirklich getrennt bearbeitet werden.

## 2. Listen zuerst, Formulare auf Abruf

- Daten, von denen es mehrere geben kann (Mailkonten, Suchprofile, Quellen, Nachweise, Stationen), zeigt die Seite **als Liste**. Die Liste hat oben rechts „… hinzufügen“.
- **Anlegen und Bearbeiten öffnet ein Seitenpanel** (rechts, ~440 px) oder einen Dialog. Nie ein dauerhaft offenes „Neues …“-Formular neben der Liste.
  - Ausnahme: Wo man den Inhalt beim Ausfüllen sehen muss (Kalender, Spickzettel), **staucht** das Panel die Seite, statt sie zu überdecken; auf dem Handy wird es ein Blatt von unten bzw. Vollbild (Eric, 21.12.2026).
  - Senden einer Bewerbung ist ein breiter Dialog in der Mitte, kein Panel.
- Jede Listenzeile zeigt: Name, 1–2 wichtige Eckdaten, Status (z. B. „verbunden“, „aktiv“), rechts Aktionen (häufigste als Knopf, Rest unter „⋯“).
- **Leerer Zustand** (Polaris): Überschrift nennt den ersten Schritt („Erste Karriereseite eintragen“ statt „Keine Einträge“), dann ein Satz, was das ist und was es bringt, plus genau ein Knopf. Beispiel: „Noch keine Karriereseite. Trag die Jobseite einer Firma ein, Jobinator schaut täglich nach neuen Stellen. [Karriereseite hinzufügen]“.

## 3. Lesen vor Bearbeiten (Profil, Detailseiten)

- Gespeicherte Angaben erscheinen **als Leseansicht** (Label | Wert). Ein Stift-Knopf je Abschnitt öffnet die Bearbeitung im Seitenpanel.
- Ausnahme „Ich“: Die Übersicht ist die Leseansicht (Zeile mit Status); die Unterseite zeigt die Felder direkt und speichert automatisch.
- Ausnahme: Seiten, die man gerade ausfüllt (Erststart, Assistent), dürfen direkt Felder zeigen.

## 4. Formulare

- **Label über dem Feld**, Hinweistext zwischen Label und Feld. Nie Platzhalter als Label, nie „Kommagetrennt“ als Erklärung.
- **Eine Spalte.** Feldbreite passt zum Inhalt (PLZ schmal, Ort mittel, E-Mail breit, max. ~480 px).
- **Mehrfachwerte als Chips** (Begriff + ×, Eingabe „+ Begriff“, Enter fügt an).
- Zahlen mit Einheit im Feld („€ / Jahr“, „km“, „Tage“).
- Freiwilliges ist als „(freiwillig)“ markiert, nicht das Pflichtfeld.
- Selten Gebrauchtes und Technik liegen hinter „Für Fortgeschrittene“ **im** Formular, zu dem es gehört.
- **Speichern** (GitHub Primer, Polaris): je Ansicht genau eine Art, nie gemischt.
  - Panels und Dialoge: unten feste Leiste „Abbrechen | Speichern“, Speichern unten rechts.
  - Lange Seiten mit Feldern: bei Änderungen oben die Leiste „Ungespeicherte Änderungen · Verwerfen · Speichern“; wer die Seite verlässt, wird gefragt.
  - Die Seiten in „Ich“ speichern automatisch und zeigen „Gespeichert“ (wie Reactive Resume); dort gibt es keinen Speichern-Knopf. Öffnet eine Ich-Seite einen Dialog (z. B. „Station bearbeiten“), hat der Dialog trotzdem „Abbrechen | Speichern“ (Eric, 20.12.2026).
  - Schalter (an/aus) speichern sofort.
  - Kein frei schwebender Speichern-Knopf zwischen Abschnitten. Der Knopf ist nie ausgegraut (bei Fehlern zeigt er die Fehler) und trägt ein Verb mit Objekt, wo es nicht klar ist.
- **Fehler** am Feld in Klartext („Die Adresse braucht ein @“), bei mehreren zusätzlich oben eine Liste mit Sprungmarken.
- Datumsfelder ohne Vorgabe bleiben leer (nie das heutige Datum vorbelegen). Ausnahme: „Nachfassen am“ beim Senden ist mit heute + 7 Tagen vorbelegt (Eric, 21.12.2026).

## 5. Sichtbarkeit (Lebenslauf / nur KI / privat)

- Sichtbarkeit wird **je Abschnitt** einmal gewählt, mit Erklärung („Wer bekommt diese Angaben?“). Ein Standard pro Abschnitt: Kontakt = Unterlagen und KI; freiwillige Angaben (Geburt, Familie, Foto) = nur ich.
- **Abweichung je Feld** nur als kleines Schloss-Symbol am Feld, aufklappbar. In der Leseansicht steht ein Schild nur, wenn das Feld vom Abschnitt abweicht.
- Kein Auswahlfeld neben jedem Eingabefeld (Google-Konto: ein Symbol je Feld, Klick ändert).
- Einträge (Station, Projekt, Nachweis) lassen sich einzeln ausblenden („Nicht in Unterlagen“), wie in Reactive Resume.
- Die Vorschau zeigt immer, was eine Firma bekommt; Privates fehlt dort sichtbar.

## 6. Einstellungen

- Einstellungen sind eine **Übersicht in Gruppen** (Stellen finden · Schreiben · Konten · App · Daten), jede Zeile mit einem Satz und ihrem Status („verbunden“, „2 aktiv“, „nicht eingerichtet“). Ein Klick öffnet die Unterseite.
- Unterseiten folgen Abschnitt 2 (Liste + Panel).
- **Verbindungen** (Mail, Kalender, KI, Websuche) werden mit möglichst wenigen Angaben verbunden: Adresse + App-Passwort, Server sucht die App selbst; Serverdaten liegen unter „Server selbst eintragen“.
- Ist etwas kaputt oder fehlt Wichtiges (z. B. KI nicht angemeldet), zeigt die Übersicht **ein** Banner mit Knopf zum Beheben. Sonst keine Banner.
- Sicherheit (Zwei-Faktor, Schlüssel, Abmelden) ist eine eigene Unterseite, Abmelden zusätzlich im Benutzermenü.

## 7. Texte

- Du-Form, kurze Sätze, Alltagswörter. Fachwörter nur hinter „Für Fortgeschrittene“ oder mit Erklärung in einem Halbsatz.
- Knöpfe sagen, was passiert: „Konto verbinden“, „Suchprofil anlegen“, nicht „Weiter“, „OK“, „Hinzufügen“ ohne Objekt.
- Feldnamen als Alltagsbegriff oder Frage: „Stellen ausblenden, wenn darin vorkommt“ statt „K.-o.-Begriffe“.
- Keine internen Namen in der Oberfläche (Modul-IDs wie `recherche`, Anbieter-Ketten wie „Claude Code → LiteLLM“). Jede Zeichenkette kommt aus `i18n.js`.

## 8. Farbe, Abstand, Zustände

- **Akzentfarbe nur** für den Hauptknopf und den aktiven Navigationspunkt (und Fokus-Ring). Keine orangen Checkboxen-Listen, Zähler grau.
- Zähler an der Navigation nur, wenn sie eine Aufgabe bedeuten (z. B. ungelesene Mails), nicht als Schrittnummern.
- Status-Farben: grün = in Ordnung, gelb = braucht dich, rot = Fehler; immer mit Wort, nie nur Farbe.
- Abstände im 4er-Raster (4, 8, 12, 16, 24, 32). Gleiche Abstände zwischen gleichen Dingen.
- Hell und dunkel funktionieren beide; Kontrast mindestens 4,5:1 für Text.
- Jede Liste und jede Seite hat Laden, Leer und Fehler gestaltet (`ListState.vue`).
- Handy: jede Seite einspaltig benutzbar, Panels werden zu Vollbild-Blättern von unten.

## 9. Prüfliste vor der Abnahme

- [ ] Freigegebenes Mockup als Vorlage genannt und eingehalten
- [ ] Titel oben links, genau ein Hauptknopf oben rechts
- [ ] Mehrere Dinge = Liste; Anlegen/Bearbeiten im Panel oder Dialog
- [ ] Leerer Zustand mit Satz + Knopf; Laden und Fehler gestaltet
- [ ] Labels über den Feldern, eine Spalte, passende Breiten, Chips statt „kommagetrennt“
- [ ] Speichern an der festen Stelle (Panel-Fuß bzw. Speicherleiste)
- [ ] Kein Fachwort und keine interne ID in der ersten Ebene
- [ ] Akzentfarbe nur am Hauptknopf und an der Navigation
- [ ] Vorher/Nachher-Screenshots Desktop + Handy, hell + dunkel

## 10. Einrichtung und KI-Vorschläge

- Erststart: eine Karte „Einrichten · 2 von 5 erledigt“ (Polaris Setup guide) auf „Heute“, Schritte abhakbar, aufklappbar mit Knopf; nach Abschluss ausblendbar. Kein zweiter Fortschrittsring auf jeder Seite.
- KI-Ergebnisse sind Vorschläge: Unterschied zeigen, je Vorschlag „Übernehmen“ / „Verwerfen“. Nie still überschreiben (Teal-Fehler).

## Quellen (Recherche 18.12.2026)

- Reactive Resume: https://docs.rxresu.me/guides/editor-overview, https://docs.rxresu.me/guides/managing-sections, https://docs.rxresu.me/guides/building-career-knowledge, https://docs.rxresu.me/guides/whats-new-in-v6
- Huntr: https://help.huntr.co/en/articles/13413245-the-job-board
- Teal (Fehler, aus Tests): https://hirecarta.com/blog/teal-review
- Polaris/Shopify: https://shopify.dev/docs/api/app-home/patterns/templates/settings, https://shopify.dev/docs/api/app-home/latest/apis/user-interface-and-interactions/save-bar-api, https://shopify.dev/docs/api/app-home/latest/web-components/feedback-and-status-indicators/empty-state, https://shopify.dev/docs/api/app-home/patterns/compositions/setup-guide
- GitHub Primer, Speichern: https://primer.style/product/ui-patterns/saving/
- GOV.UK: https://design-system.service.gov.uk/components/text-input/, https://design-system.service.gov.uk/components/error-summary/, https://www.gov.uk/service-manual/design/form-structure
- NN/g: https://www.nngroup.com/articles/form-design-placeholders/, https://www.nngroup.com/articles/web-form-design/, https://www.nngroup.com/articles/empty-state-interface-design/
- Google-Konto, Sichtbarkeit: https://support.google.com/accounts/answer/6304920?hl=de
- Freigegebener Entwurf (Ich, Einstellungen): mockups/ui-entwurf-v2.html; Vorstufe mit verworfenen Richtungen: mockups/ui-entwuerfe.html
- Freigegebener Entwurf (Ich als Übersicht, Erklärung zu Arbeitszeugnissen, 19.12.2026): mockups/ui-entwurf-ich-uebersicht.html; ersetzt für „Ich“ den Aufbau aus v2
- Freigegebener Entwurf (Was dich ausmacht und Schreibstimme, geführt, mit Probe rechts, 21.12.2026): mockups/ui-entwurf-schreibstimme.html
