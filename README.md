# Modern Signal Monitor

Home-Assistant-Dashboardkarte im Glasdesign. Sie gruppiert Funksensoren nach Raum und zeigt Messwert, Einheit, vier Signalbalken und eine Bewertung. Ein Klick auf einen Messwert öffnet die Home-Assistant-Entitätsdetails.

Mehr über SmartSphere erfährst du auf [www.smart-sphere.eu](https://www.smart-sphere.eu/).

## Installation

### Manuell

1. Kopiere `modern-signal-monitor.js` nach `/config/www/modern-signal-monitor.js`.
2. Registriere unter **Einstellungen → Dashboards → Ressourcen** die URL `/local/modern-signal-monitor.js?v=1.1.0` als JavaScript-Modul. Die Ressourcenverwaltung ist im erweiterten Benutzermodus sichtbar.
3. Füge im Dashboard eine manuelle Karte mit folgender Konfiguration hinzu.

```yaml
type: custom:modern-signal-monitor
title: Funksignale
```

### HACS

Füge `https://github.com/Letasil/Modern-Signal-Monitor` als benutzerdefiniertes Dashboard-Repository hinzu und lade die Karte herunter. Prüfe den Ressourceneintrag `/hacsfiles/Modern-Signal-Monitor/modern-signal-monitor.js` (JavaScript-Modul) und lade das Dashboard neu.

## Sensoren

Standardmäßig erkennt die Karte aktivierte Sensorentitäten mit Geräteklasse `signal_strength` oder eindeutigen Signalbezeichnungen, etwa RSSI, Signalstärke oder Linkquality, und passender Einheit. Einheitenloses Linkquality wird als LQI auf einer Skala von 0 bis 255 interpretiert. Die Karte gruppiert alle Messwerte derselben Home-Assistant-Geräte-ID in einer Zeile. Sie verwendet den Raum des Geräts oder ersatzweise den einer zugehörigen Entität. Die Karte verwendet die aktuellen Zustände aus Home Assistant. Auch Attribute wie `rssi_device`, `rssi_peer`, `wifi_rssi` und `linkquality` werden bei Lichtern, Schaltern und anderen Entitäten gelesen. Die Karte zeigt erkannte Verbindungsarten wie Zigbee, WLAN, Bluetooth oder Matter am Gerät. Mehrere belegte Kategorien erscheinen gemeinsam. Erkannte Geräte ohne Messwert erscheinen mit **Kein Signalwert**. Bei fehlender Geräte-ID bleibt die Entität separat. Deaktivierte Entitäten ohne Zustand liefern keinen Messwert.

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

## Release 1.1.0

Die Karte läuft ohne Build-Schritt. Für ein GitHub-Release den gewünschten Commit mit `v1.1.0` taggen und die unveränderte Datei `modern-signal-monitor.js` als Release-Anhang verwenden. `hacs.json`, `README.md` und `modern-signal-monitor.js` liegen im Stammverzeichnis des Repositorys.
