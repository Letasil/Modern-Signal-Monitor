# Modern Signal Monitor
[![GitHub release](https://img.shields.io/github/v/release/Letasil/modern-signal-monitor?label=Latest%20Release)](https://github.com/Letasil/modern-signal-monitor/releases)

Modern Signal Monitor ist eine responsive Lovelace-Karte von [SmartSphere](https://www.smart-sphere.eu/) für Home Assistant.

Die SmartSphere-Karte zeigt die Funkqualität installierter Thermostate, Sensoren und Aktoren nach Raum. Pro Gerät siehst du die Anbindung und die gemeldeten Signalwerte mit Bewertung.

## Screenshots

<img width="680" alt="Funksignale und Geräte nach Raum" src="https://github.com/user-attachments/assets/f883b707-6eed-468a-a3c6-4ee204f88952" />

Die Karte zeigt die Funkqualität installierter Thermostate, Sensoren und Aktoren nach Raum. Der Gerätename steht links. Rechts erscheinen die bewerteten Messwerte in Kurzform, etwa **RSSI · −72 dBm** und **LQI · 145**.

Klicke auf den Raumnamen, um die Geräte ein- oder auszublenden. Mit **Alle aufklappen** und **Alle zuklappen** schaltest du alle Räume um. Der aktive Filter und der passende Sammelschalter haben eine grüne Kontur. Geschlossene Räume mit schwachem Signal tragen eine gelbe Kennzeichnung. Die Filter zeigen alle Geräte, Geräte mit schwachem Signal oder Geräte ohne Raum. Die Auswahl bleibt bei neuen Messwerten erhalten.

Halte eine Gerätezeile mit Maus oder Finger etwa 0,6 Sekunden gedrückt, um die Home-Assistant-Geräteseite zu öffnen. Ein kurzer Klick auf einen Messwert öffnet dessen Entitätsdetails. Für die Geräteseite braucht die Entität eine Geräte-ID.

## Installation

### Manuell

1. Kopiere `modern-signal-monitor.js` nach `/config/www/modern-signal-monitor.js`.
2. Registriere unter **Einstellungen → Dashboards → Ressourcen** die URL `/local/modern-signal-monitor.js?v=1.5.1` als JavaScript-Modul. Die Ressourcenverwaltung ist im erweiterten Benutzermodus sichtbar.
3. Füge im Dashboard eine manuelle Karte mit folgender Konfiguration hinzu.

```yaml
type: custom:modern-signal-monitor
title: Funksignale
```

### Home Assistant Marketplace
[![Open your Home Assistant instance and open this repository in HACS or the Marketplace.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=Letasil&repository=modern-signal-monitor&category=plugin)

Alternativ kannst du das Repository per Link hinzufügen.

Öffne **Einstellungen → Marketplace → Über Link hinzufügen** und gib `https://github.com/Letasil/Modern-Signal-Monitor` ein. Wähle bei Bedarf den Typ **Dashboard** und installiere die Karte. Der Marketplace legt für die installierte Karte eine Update-Entität an. Sobald er eine neue Version erkennt, erscheint sie unter **Einstellungen → Updates** und lässt sich dort herunterladen und installieren. Für per Link hinzugefügte Repositories muss GitHub im Marketplace verbunden sein.

### HACS
> [!NOTE]
> Bei Home Assistant bis einschließlich 2026.10 kannst du die Karte über HACS installieren.

Füge `https://github.com/Letasil/Modern-Signal-Monitor` als benutzerdefiniertes Dashboard-Repository hinzu und lade die Karte herunter. Prüfe den Ressourceneintrag `/hacsfiles/Modern-Signal-Monitor/modern-signal-monitor.js` (JavaScript-Modul) und lade das Dashboard neu.

## Sensoren

Standardmäßig erkennt die Karte aktivierte Sensorentitäten mit Geräteklasse `signal_strength` oder eindeutigen Signalbezeichnungen, etwa RSSI, Signalstärke oder Linkquality, und passender Einheit. Einheitenloses Linkquality wird als LQI auf einer Skala von 0 bis 255 interpretiert. Die Karte gruppiert alle Messwerte derselben Home-Assistant-Geräte-ID in einer Zeile. Sie verwendet den Raum des Geräts oder ersatzweise den einer zugehörigen Entität. Die Karte verwendet die aktuellen Zustände aus Home Assistant. Auch Attribute wie `rssi_device`, `rssi_peer`, `wifi_rssi` und `linkquality` werden bei Lichtern, Schaltern und anderen Entitäten gelesen. Die Karte zeigt erkannte Verbindungsarten wie Zigbee, WLAN, Bluetooth oder Matter am Gerät. Mehrere belegte Kategorien erscheinen gemeinsam. Die automatische Auswahl berücksichtigt registrierte Automationsgeräte anhand ihrer Integration, Sensorart oder Aktorfunktion. Geräte der Companion App, erkennbare Handys, Tablets, PCs und reine Netzwerk-Clients bleiben ausgeblendet. Mit `entities` kannst du zusätzliche Signalentitäten ausdrücklich auswählen. Deaktivierte Entitäten ohne Zustand liefern keinen Messwert.

**OpenCCU mit Homematic(IP) Local:** Die Karte liest bei geladener Integration die Signalqualitätsübersicht jeder Zentrale über Home Assistant. Sie ordnet die Daten anhand von Konfigurationseintrag und Geräteadresse zu. Für HmIP-RF und BidCos-RF ergänzt sie fehlende Werte für **RSSI Gerät** und **RSSI Gegenstelle**. Eine bereits vorhandene Messung derselben Richtung hat Vorrang. Solange das Dashboard geöffnet ist, aktualisiert die Karte die Diagnose ungefähr einmal pro Minute. Unterstützt die Integration die Abfrage nicht oder fehlen Leserechte, zeigt die Karte weiterhin die verfügbaren Entitätswerte an.

**Kein Messwert gemeldet:** Geräte ohne numerischen Signalwert erscheinen gemeinsam am Ende der Liste. Sobald ein Wert eintrifft, erscheint das Gerät wieder in seinem zugewiesenen Raum. Diese Gruppierung gilt nur für die Karte. Raumzähler und Filter „Ohne Raum“ beziehen sich weiterhin auf die Zuordnung in Home Assistant.

**Zigbee-Thermostat ohne Wert?** Bei ZHA ergänzt die Karte fehlende RSSI- und LQI-Werte aus den letzten Gerätedaten des Koordinators, wenn dein Benutzer diese lesen darf. Bei Zigbee2MQTT prüfe auf der Geräteseite den Linkquality-Sensor und aktiviere ihn gegebenenfalls. Nach dem nächsten Funktelegramm kann ein Messwert vorliegen. Fehlt jede Messung, erscheint **Kein Messwert gemeldet**. Die Entfernung wird nicht zur Schätzung verwendet.

Optional kannst du die Anzeige auf einzelne Sensoren beschränken. Ersetze die Beispiel-IDs durch deine eigenen.

```yaml
type: custom:modern-signal-monitor
title: Funkverbindungen
entities:
  - sensor.thermostat_rssi_device
  - sensor.fensterkontakt_linkquality
```

## Bewertung

Die Grenzen sind Orientierungswerte für die Anzeige. dBm beschreibt Empfangsleistung, Prozent den gemeldeten relativen Wert und LQI die vom Gerät gemeldete Verbindungsqualität. Geräte und Funkverfahren können sich bei gleicher Bewertung unterschiedlich verhalten.

| Einheit | Schwach | Mäßig | Gut | Sehr gut |
| --- | --- | --- | --- | --- |
| dBm | unter −85 | ab −85 | ab −75 | ab −65 |
| % | unter 25 | ab 25 | ab 50 | ab 75 |
| LQI | unter 64 | ab 64 | ab 128 | ab 192 |

Es gilt jeweils die höchste erreichte Stufe. Fehlende oder unbekannte Messwerte erscheinen als **— / Ohne Bewertung**. Bei unklarer Skala oder Werten außerhalb des unterstützten Bereichs bleibt ein numerischer Rohwert sichtbar. Unterstützt werden negative dBm-Werte, 0–100 % und LQI 0–255.

## Release 1.5.1

Im Home-Assistant-Kartenkatalog passt sich die Vorschau der Spaltenbreite an und wird maximal 340 Pixel breit. Sie zeigt die drei Kennzahlen sowie ein Gerät als Beispiel. Im Dashboard bleibt die vollständige Raum- und Geräteliste verfügbar.

## Release 1.5.0

Die Karte läuft ohne Build-Schritt. `VERSION.txt`, `hacs.json`, `README.md` und `modern-signal-monitor.js` liegen im Stammverzeichnis. Der Workflow in `.github/workflows/validate.yml` prüft die Release-Dateien. `.github/workflows/release.yml` veröffentlicht beim Push eines passenden Versions-Tags die vollständige Kartendatei als Release-Anhang.
