/* Modern Signal Monitor · Home Assistant · 1.0.0 */
const profiles = {
  dbm: { unit: "dBm", limits: [-85, -75, -65], valid: n => n < 0 },
  percent: { unit: "%", limits: [25, 50, 75], valid: n => n >= 0 && n <= 100 },
  lqi: { unit: "LQI", limits: [64, 128, 192], valid: n => n >= 0 && n <= 255 }
};
const grades = ["Schwach", "Mäßig", "Gut", "Sehr gut"];
function identify(state) {
  const a = state.attributes;
  const unit = String(a.unit_of_measurement || "").trim().toLowerCase();
  const name = state.entity_id + " " + (a.friendly_name || "");
  const signal = a.device_class === "signal_strength" ||
    /rssi|signal[_ -]?(strength|stärke|quality|qualität)|link[_ -]?quality|(?:^|[\W_])lqi(?:$|[\W_])/i.test(name);
  if (unit === "dbm" && signal) return "dbm";
  if (unit === "%" && signal) return "percent";
  if (unit === "lqi" || (!unit && /link[_ -]?quality|(?:^|[\W_])lqi(?:$|[\W_])/i.test(name))) return "lqi";
}
function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const style = `
  :host { display:block;color:#ecf4f5;font:14px/1.45 var(--primary-font-family,system-ui,sans-serif); }
  * { box-sizing:border-box; }
  ha-card { display:block;padding:clamp(16px,3vw,28px);color:inherit;border:1px solid #ffffff24;border-radius:24px;
    background:radial-gradient(ellipse at 5% 0%,#2acdb929,transparent 52%),radial-gradient(ellipse at 100% 0%,#6472e229,transparent 55%),linear-gradient(145deg,#17202bef,#090f18f5);
    box-shadow:0 20px 60px #0004;backdrop-filter:blur(18px); }
  header,.row,.metrics { display:flex;align-items:center;gap:12px; }
  .mark { display:grid;place-items:center;background:linear-gradient(145deg,#72f0d9,#49c8c3);color:#062723;border-radius:14px;width:42px;height:42px;flex:none; }
  h2 { margin:0;font-size:clamp(20px,4vw,28px);line-height:1.15;overflow-wrap:anywhere; }
  .metrics { flex-wrap:wrap;margin:15px 0;color:#bacad7;font-size:13px; }
  section { padding:6px 10px;border:1px solid #ffffff20;border-radius:18px;background:linear-gradient(145deg,#ffffff15,#ffffff08); }
  h3 { margin:10px 3px 6px;color:#adcbc9;font-size:13px; }
  button { width:100%;padding:10px;margin:4px 0;background:linear-gradient(145deg,#ffffff17,#ffffff09);border:1px solid #ffffff23;border-radius:11px;box-shadow:inset 0 1px #ffffff10;color:inherit;text-align:left;font:inherit;cursor:pointer; }
  button:hover,button:focus-visible { border-color:#72f0d9; }
  .name { flex:1;min-width:0;overflow-wrap:anywhere; }
  .reading { text-align:right;font-variant-numeric:tabular-nums; }
  small { display:block;color:var(--tone); }
  .bars { display:flex;align-items:flex-end;gap:2px;height:21px;color:var(--tone); }
  .bars i { width:4px;border-radius:2px;background:currentColor; }
  .empty { color:#bacad7; }
`;
class ModernSignalMonitor extends HTMLElement {
  static getStubConfig() { return { title: "Funksignale" }; }
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }
  setConfig(config) {
    if (config.entities !== undefined && (!Array.isArray(config.entities) ||
        config.entities.some(id => typeof id !== "string" || !id.startsWith("sensor.")))) {
      throw new Error("entities muss eine Liste von Sensor-IDs sein.");
    }
    this.config = config;
    this.signature = null;
    this.render();
  }
  set hass(value) { this.home = value; this.render(); }
  getCardSize() { return 2 + (this.count || 0); }
  render() {
    if (!this.home || !this.config) return;
    const hass = this.home;
    const rows = [];
    const ids = this.config.entities || Object.keys(hass.states);
    for (const id of new Set(ids)) {
      if (!id.startsWith("sensor.")) continue;
      const state = hass.states[id];
      if (!state) continue;
      const type = identify(state);
      if (!type && !this.config.entities) continue;
      const profile = profiles[type];
      const raw = String(state.state).trim();
      const n = raw === "" ? NaN : Number(raw);
      const valid = Number.isFinite(n) && profile?.valid(n);
      const rank = valid ? profile.limits.filter(limit => n >= limit).length : -1;
      const entity = hass.entities?.[id];
      const area = entity?.area_id || hass.devices?.[entity?.device_id]?.area_id;
      const unit = profile?.unit || state.attributes.unit_of_measurement || "";
      const reading = Number.isFinite(n) ? [raw, unit].filter(Boolean).join(" ") : "—";
      rows.push({ id, name: state.attributes.friendly_name || id, room: hass.areas?.[area]?.name || "Ohne Raum", rank, reading });
    }
    rows.sort((a,b) => a.room.localeCompare(b.room,"de") || a.rank - b.rank || a.name.localeCompare(b.name,"de"));
    const signature = JSON.stringify(rows);
    if (signature === this.signature) return;
    this.signature = signature;
    this.count = rows.length;
    const css = element("style", "", style);
    const card = element("ha-card", "");
    const header = element("header", "");
    const mark = element("span", "mark");
    const icon = element("ha-icon", "");
    icon.setAttribute("icon","mdi:signal");
    mark.append(icon);
    header.append(mark, element("h2", "", this.config.title || "Funksignale"));
    card.append(header);
    if (!rows.length) {
      card.append(element("p","empty","Keine Funksensoren gefunden. Prüfe die aktivierten Signalstärke- oder Linkquality-Sensoren in Home Assistant."));
    } else {
      const weak = rows.filter(row => row.rank === 0).length;
      card.append(element("div","metrics", rows.length + (rows.length === 1 ? " Messwert" : " Messwerte") + " · " + weak + " schwach"));
      const list = element("section","");
      let previousRoom;
      for (const row of rows) {
        if (previousRoom !== row.room) list.append(element("h3","",row.room));
        previousRoom = row.room;
        const button = element("button","row");
        button.type = "button";
        button.style.setProperty("--tone", ["#ff9696","#ffd580","#83ddbc","#72f0d9"][row.rank] || "#bacad7");
        const bars = element("span","bars");
        bars.setAttribute("aria-hidden","true");
        for (let i = 0; i < 4; i++) {
          const bar = element("i","");
          bar.style.height = (6 + 5*i) + "px";
          bar.style.opacity = i <= row.rank ? "1" : ".2";
          bars.append(bar);
        }
        const reading = element("span","reading",row.reading);
        reading.append(element("small","",grades[row.rank] || "Ohne Bewertung"));
        button.append(bars,element("span","name",row.name),reading);
        button.onclick = () => this.dispatchEvent(new CustomEvent("hass-more-info", {
          bubbles:true, composed:true, detail:{entityId:row.id}
        }));
        list.append(button);
      }
      card.append(list);
    }
    this.shadowRoot.replaceChildren(css,card);
  }
}
if (!customElements.get("modern-signal-monitor")) {
  customElements.define("modern-signal-monitor", ModernSignalMonitor);
  (window.customCards ||= []).push({type:"modern-signal-monitor",name:"Modern Signal Monitor",description:"Funksignale nach Raum mit Messwert und Bewertung.",preview:true});
}
