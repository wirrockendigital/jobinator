# Jobinator und n8n

Jobinator meldet Ereignisse per Webhook an n8n. n8n kann darauf über die normale Schnittstelle reagieren (Aufgaben, Notizen …).
**Senden kann n8n nicht:** Mails und Bewerbungen verschickt nur ein Mensch in Jobinator.

## Einrichten

1. In n8n `jobinator-beispiel.json` importieren (Menü → Import from File).
2. Im Knoten **Webhook** die *Production URL* kopieren.
3. In Jobinator unter **Einstellungen → Automation** einen Webhook mit dieser Adresse anlegen und die Ereignisse ankreuzen.
   Das **Geheimnis** wird nur einmal angezeigt.
4. In n8n ein Credential **Crypto** anlegen, Geheimnis als *Hmac Secret* eintragen (so wie angezeigt), im Knoten **HMAC berechnen** auswählen.
5. In Jobinator unter **Einstellungen → API-Schlüssel** einen Schlüssel erstellen. In n8n ein Credential **Bearer Auth** mit diesem
   Schlüssel anlegen und in den beiden HTTP-Request-Knoten auswählen (Header `Authorization: Bearer <Schlüssel>`).
6. In den HTTP-Request-Knoten `https://jobinator.example.org` durch deine Jobinator-Adresse ersetzen.
7. Workflow veröffentlichen/aktivieren. In Jobinator **Testen** drücken: Es kommt ein `ping` an.

Das Beispiel legt bei Status *abgeschickt* eine Aufgabe „Nachfassen“ in 14 Tagen an und nach einem Klick auf einen Kurzlink eine Aufgabe „bald nachfassen“ in 2 Tagen (den Klick selbst trägt Jobinator schon in den Verlauf ein).

Braucht n8n 2.7 oder neuer mit Crypto-Knoten Version 2 (Geheimnis im Credential).

## Ereignisse

Jede Anfrage ist ein `POST` mit `{ "id": 17, "event": "…", "at": "…", "data": { … } }`.

| Ereignis | `data` |
|---|---|
| `application.created` | `id`, `company_id`, `job_id`, `status` |
| `application.status` | `application_id`, `from`, `to` |
| `appointment.saved` (neu oder geändert) | `id`, `application_id`, `due_at` |
| `job.found` | `id`, `title`, `company_name` |
| `link.clicked` | `id`, `link_id`, `application_id`, `at` |
| `ping` (Knopf „Testen“) | leer |

## Signatur prüfen

Kopfzeile `x-jobinator-signature: sha256=<hex>` = HMAC-SHA256 über den unveränderten Body mit dem Geheimnis.
Deshalb ist im Webhook-Knoten **Raw Body** an. Außerdem: `x-jobinator-event` und `x-jobinator-delivery` (gleich `id`).

## Zustellung

- Alle 30 Sekunden. Nur eine 2xx-Antwort zählt; Weiterleitungen werden nicht verfolgt.
- Schlägt etwas fehl, wartet der Webhook und versucht es erneut (nach 10 Fehlern nur noch alle 10 Minuten). Nichts geht verloren.
  Auch nach dem Wiedereinschalten eines Webhooks wird Liegengebliebenes nachgeliefert.
- **Mindestens einmal:** Ein Ereignis kann selten doppelt ankommen. Wenn das stört, an `id` erkennen.
- Das Beispiel antwortet sofort mit 200. Scheitert danach ein Knoten, stellt Jobinator nicht neu zu; siehe n8n → Executions.
