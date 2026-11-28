/* Modern Signal Monitor · Home Assistant · 1.3.1 */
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
  if (!unit && /rssi/i.test(name)) return "dbm";
  if (unit === "%" && signal) return "percent";
  if (unit === "lqi" || (!unit && /link[_ -]?quality|(?:^|[\W_])lqi(?:$|[\W_])/i.test(name))) return "lqi";
}
const connections = [
  ["Matter", /^(matter)$/i], ["Zigbee", /^(zigbee|zigbee2mqtt|zha|deconz)$/i],
  ["WLAN", /^(wi[-_ ]?fi|wlan|wireless lan)$/i], ["Thread", /^(thread|openthread)$/i],
  ["Bluetooth", /^(bluetooth(?:_le)?|ble|bthome)$/i], ["Z-Wave", /^(zwave_js|z[-_ ]?wave)$/i],
  ["Ethernet", /^ethernet$/i]
];

function collectKinds(target, values) {
  for (const value of values) {
    for (const [kind, pattern] of connections) {
      if (typeof value === "string" && pattern.test(value.trim())) target.add(kind);
    }
  }
}

function measure(id, label, raw, type, fallbackUnit = "") {
  const profile = profiles[type];
  const n = Number(raw);
  const numeric = (typeof raw === "number" || (typeof raw === "string" && raw.trim() !== "")) && Number.isFinite(n);
  const rank = numeric && profile?.valid(n) ? profile.limits.filter(limit => n >= limit).length : -1;
  const reading = numeric ? [String(raw), profile?.unit || fallbackUnit].filter(Boolean).join(" ") : "—";
  return {id, label, rank, reading, type};
}

function compactReading(value) {
  if (value.type === "lqi") return "LQI · " + value.reading.replace(/ LQI$/, "");
  let metric = value.type === "dbm" ? "RSSI" : "Signal";
  if (value.type === "dbm") {
    const source = /rssi/i.test(value.label) ? value.label : value.id;
    const direction = source.match(/rssi[\s_·:/()-]*(device|peer|gerät|gegenstelle)\b/i);
    if (direction) metric += /^(peer|gegenstelle)$/i.test(direction[1]) ? " Gegenstelle" : " Gerät";
  }
  return metric + " · " + value.reading;
}

function automationDevices(hass, registry) {
  const installed = new Set();
  const excluded = new Set();
  const personal = /(?:^|[^a-z0-9])(?:iphone\d*|ipad\d*|macbook\w*|imac|desktop|laptop|notebook|smartphone|handy|tablet|pc|pixel [0-9]+|galaxy (?:s\d+|a\d+|tab)|windows|android phone)(?:$|[^a-z0-9])/i;
  for (const [id, entry] of Object.entries(hass.entities || {})) {
    const key = entry.device_id;
    if (!key) continue;
    const d = registry[key] || hass.devices?.[key] || {};
    const name = [d.model,d.name,d.name_by_user].join(" ");
    if (entry.platform === "mobile_app" || d.entry_type === "service" || personal.test(name)) excluded.add(key);
    const domain = id.split(".")[0];
    const kind = hass.states[id]?.attributes.device_class;
    if (/^(climate|light|switch|cover|lock|valve|fan|siren|water_heater|humidifier)$/.test(domain) ||
        /^(zha|zwave_js|deconz|matter|bthome|homematicip_local|homematic|esphome|shelly|tasmota)$/.test(entry.platform) ||
        /^(temperature|humidity|moisture|motion|opening|window|door|occupancy|smoke|illuminance|carbon_dioxide|gas|water|energy|power|vibration|pressure)$/.test(kind) ||
        (d.identifiers || []).some(([domain, v]) => domain === "mqtt" && /^zigbee2mqtt[_:-]/i.test(v))) installed.add(key);
  }
  for (const key of excluded) installed.delete(key);
  return {installed, excluded};
}

function deviceRows(hass, selection, registry = {}, zhaDevices = []) {
  const {installed, excluded} = automationDevices(hass, registry);
  const groups = new Map();
  for (const id of new Set(selection || Object.keys(hass.states))) {
    const state = hass.states[id];
    if (!state) continue;
    const a = state.attributes;
    const entity = hass.entities?.[id];
    const key = entity?.device_id || id;
    if (excluded.has(key) || (!selection && !installed.has(key))) continue;
    const metadata = registry[key];
    const device = hass.devices?.[key] || metadata;
    const kinds = new Set();
    collectKinds(kinds, [entity?.platform, a.connection_type, a.network_type, a.transport, a.protocol,
      ...((metadata || device)?.connections || []).map(pair => pair[0]), ...((metadata || device)?.identifiers || []).map(pair => pair[0])]);
    if (((metadata || device)?.identifiers || []).some(([domain, value]) => domain === 'mqtt' && /^zigbee2mqtt[_:-]/i.test(value))) kinds.add('Zigbee');
    const measures = [];
    const label = a.friendly_name || id;
    if (id.startsWith("sensor.")) {
      const type = identify(state);
      if (type) measures.push(measure(id, label, state.state, type, a.unit_of_measurement));
      if (type && /(?:^|[\W_])(?:wi[_ -]?fi|wlan)(?:$|[\W_])/i.test(id + " " + label)) kinds.add("WLAN");
    }
    for (const [attribute, raw] of Object.entries(a)) {
      const field = attribute.toLowerCase().replace(/[ -]/g, "_");
      let type;
      if (/^(?:(?:wifi|wlan|ble|bluetooth|zigbee)_)?rssi(?:_(?:device|peer|dbm))?$/.test(field) ||
          /^(?:wifi_)?signal_strength_dbm$/.test(field)) type = "dbm";
      if (/^(?:lqi|link_?quality|zigbee_lqi)$/.test(field)) type = "lqi";
      if (/^(?:wifi_)?signal_(?:strength|quality)_(?:pct|percent)$/.test(field)) type = "percent";
      if (!type) continue;
      measures.push(measure(id, attribute, raw, type));
      collectKinds(kinds, [field.split("_")[0]]);
    }
    if (!measures.length && !(entity?.device_id && kinds.size)) continue;
    let group = groups.get(key);
    if (!group) {
      group = {name: device?.name_by_user || device?.name || label, area: device?.area_id,
        kinds: new Set(), values: [], detailId: id, deviceId: entity?.device_id};
      groups.set(key, group);
    }
    group.area ||= entity?.area_id;
    for (const kind of kinds) group.kinds.add(kind);
    group.values.push(...measures);
  }
  for (const device of zhaDevices) {
    if (device.active_coordinator || device.available === false) continue;
    const key = device.device_reg_id || device.device_id ||
      device.entities?.map(e => hass.entities?.[e.entity_id]?.device_id).find(Boolean);
    const group = groups.get(key);
    if (!group) continue;
    for (const [field, type] of [["rssi","dbm"], ["lqi","lqi"]]) {
      if (group.values.some(v => v.type === type && v.rank >= 0)) continue;
      const sample = measure(group.detailId, "ZHA · " + field.toUpperCase(), device[field], type);
      if (sample.rank >= 0) group.values.push(sample);
    }
  }
  return Array.from(groups.values(), group => ({
    deviceId: group.deviceId,
    name: group.name, room: hass.areas?.[group.area]?.name || "Ohne Raum",
    category: Array.from(group.kinds).sort().join(" · ") || "Anbindung unbekannt",
    values: group.values,
    rank: Math.min(4, ...group.values.filter(v => v.rank >= 0).map(v => v.rank))
  })).sort((a,b) => a.room.localeCompare(b.room,"de") || a.rank - b.rank || a.name.localeCompare(b.name,"de"));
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
  .actions { display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px; }
  .actions button, summary { border:1px solid #ffffff30;border-radius:11px;color:inherit;background:linear-gradient(145deg,#ffffff19,#ffffff09);cursor:pointer; }
  .actions button { padding:7px 12px;font:inherit; }
  .actions button:enabled { color:#a6eee3;border-color:#72f0d950; }
  .actions button:disabled { opacity:.45;cursor:default; }
  details { margin:7px 0; }
  summary { display:flex;align-items:center;gap:10px;padding:10px;list-style:none; }
  summary::-webkit-details-marker { display:none; }
  summary::before { content:"▸";color:#a6eee3; }
  details[open] > summary::before { content:"▾"; }
  details[open] > summary { border-color:#72f0d966; }
  summary:focus-visible { outline:2px solid #72f0d9; }
  .room-count { margin-left:auto;font-size:12px;color:#c6d5df; }
  .room-count.weak { color:#ffd580; }
  .devices { margin:4px 0 8px 12px;padding-left:12px;border-left:1px solid #ffffff29; }
  .row { width:100%;padding:10px;margin:4px 0;background:linear-gradient(145deg,#ffffff17,#ffffff09);border:1px solid #ffffff23;border-radius:11px;box-shadow:inset 0 1px #ffffff10;color:inherit;text-align:left;font:inherit;cursor:pointer; }
  button:hover,button:focus-visible { border-color:#72f0d9; }
  .row[data-device] { touch-action:manipulation; user-select:none; -webkit-user-select:none; -webkit-touch-callout:none; }
  .name { flex:1;min-width:0;overflow-wrap:anywhere; }
  .values { display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px;max-width:60%; }
  .value { background:#ffffff0e;border:1px solid #ffffff24;border-radius:8px;padding:5px 7px;color:inherit;font:inherit;cursor:pointer;overflow-wrap:anywhere;max-width:100%; }
  .name small,.label {color:#bacad7;font-size:11px;}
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
    this.closedRooms = new Set();
    const root = this.attachShadow({ mode: "open" });
    root.addEventListener("pointerdown", event => {
      this.cancelPress();
      this.held = false;
      const row = event.target.closest(".row[data-device]");
      if (!row || !event.isPrimary || event.button !== 0) return;
      this.press = {pointer: event.pointerId, x: event.clientX, y: event.clientY};
      this.holdTimer = setTimeout(() => {
        this.held = true;
        this.cancelPress();
        window.location.assign("/config/devices/device/" + encodeURIComponent(row.dataset.device));
      }, 600);
    });
    root.addEventListener("pointermove", event => {
      if (event.pointerId === this.press?.pointer &&
          Math.hypot(event.clientX - this.press.x, event.clientY - this.press.y) > 10) this.cancelPress();
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
      root.host.addEventListener(type, event => {
        if (event.pointerId === this.press?.pointer) this.cancelPress();
      }, true);
    }
    this.addEventListener("pointerleave", () => this.cancelPress());
    root.addEventListener("contextmenu", event => {
      if ((this.press || this.held) && event.target.closest(".row[data-device]")) event.preventDefault();
    });
    root.addEventListener("click", event => {
      if (this.held && event.detail !== 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.held = false;
      }
    }, true);
  }
  cancelPress() {
    clearTimeout(this.holdTimer);
    this.press = null;
  }
  disconnectedCallback() {
    this.cancelPress();
    this.held = false;
  }
  setConfig(config) {
    if (config.entities !== undefined && (!Array.isArray(config.entities) ||
        config.entities.some(id => typeof id !== "string" || !/^\w+\.\w+$/.test(id)))) {
      throw new Error("entities muss eine Liste von Entitäts-IDs sein.");
    }
    this.config = config;
    this.signature = null;
    this.render();
  }
  set hass(value) {
    this.home = value;
    if (value.connection && value.callWS && this.registryConnection !== value.connection) {
      const connection = this.registryConnection = value.connection;
      this.registry = {};
      this.zhaDevices = [];
      this.nextZhaRead = 0;
      value.callWS({type:"config/device_registry/list"}).then(devices => {
        if (this.registryConnection !== connection) return;
        this.registry = Object.fromEntries(devices.map(device => [device.id,device]));
        this.render();
      }).catch(() => { /* The dashboard registry remains available as a fallback. */ });
    }
    if (value.callWS && value.config?.components?.includes("zha") && Date.now() >= (this.nextZhaRead || 0)) {
      const connection = value.connection;
      this.nextZhaRead = Infinity;
      value.callWS({type:"zha/devices"}).then(devices => {
        if (this.home.connection !== connection) return;
        this.zhaDevices = Array.isArray(devices) ? devices : [];
        this.nextZhaRead = Date.now() + 60000;
        this.render();
      }).catch(() => {
        if (this.home.connection !== connection) return;
        this.zhaDevices = [];
        this.nextZhaRead = Date.now() + 300000;
        this.render();
      });
    }
    this.render();
  }
  getCardSize() { return 2 + (this.count || 0); }
  render() {
    if (!this.home || !this.config) return;
    const hass = this.home;
    const rows = deviceRows(hass, this.config.entities, this.registry, this.zhaDevices);
    const signature = JSON.stringify(rows);
    if (signature === this.signature || this.press) return;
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
      card.append(element("div","metrics", rows.length + (rows.length === 1 ? " Gerät" : " Geräte") + " · " + weak + " schwach"));
      const list = element("section","");
      const actions = element("div","actions");
      const expand = element("button","","Alle aufklappen");
      const collapse = element("button","","Alle zuklappen");
      expand.type = collapse.type = "button";
      actions.append(expand,collapse);
      card.append(actions);
      const rooms = new Map();
      const syncButtons = () => {
        const entries = Array.from(rooms.values());
        expand.disabled = entries.every(room => room.details.open);
        collapse.disabled = entries.every(room => !room.details.open);
      };
      const setOpen = (name, open) => {
        if (open) this.closedRooms.delete(name);
        else this.closedRooms.add(name);
        rooms.get(name).details.open = open;
      };
      for (const [control, open] of [[expand,true],[collapse,false]]) {
        control.onclick = () => {
          for (const name of rooms.keys()) setOpen(name,open);
          syncButtons();
        };
      }
      for (const row of rows) {
        let room = rooms.get(row.room);
        if (!room) {
          const details = element("details","");
          const summary = element("summary","",row.room);
          const badge = element("span","room-count");
          const devices = element("div","devices");
          details.open = !this.closedRooms.has(row.room);
          summary.append(badge);
          summary.onclick = event => {
            event.preventDefault();
            setOpen(row.room,!details.open);
            syncButtons();
          };
          details.append(summary,devices);
          list.append(details);
          room = {details,devices,badge,count:0,weak:0};
          rooms.set(row.room,room);
        }
        room.count++;
        if (row.rank === 0) room.weak++;
        const button = element("div","row");
        if (row.deviceId) {
          button.dataset.device = row.deviceId;
          button.title = "Gedrückt halten, um die Geräteinformationen zu öffnen";
        }
        button.style.setProperty("--tone", ["#ff9696","#ffd580","#83ddbc","#72f0d9"][row.rank] || "#bacad7");
        const bars = element("span","bars");
        bars.setAttribute("aria-hidden","true");
        for (let i = 0; i < 4; i++) {
          const bar = element("i","");
          bar.style.height = (6 + 5*i) + "px";
          bar.style.opacity = row.rank < 4 && i <= row.rank ? "1" : ".2";
          bars.append(bar);
        }
        const name = element("span","name",row.name);
        name.append(element("small","",row.category));
        const values = element("div","values");
        for (const value of row.values) {
          const item = element("button","value reading");
          item.type = "button";
          item.title = value.label;
          item.append(element("span","",compactReading(value)),element("small","",grades[value.rank] || "Ohne Bewertung"));
          item.style.setProperty("--tone", ["#ff9696","#ffd580","#83ddbc","#72f0d9"][value.rank] || "#bacad7");
          item.onclick = () => this.dispatchEvent(new CustomEvent("hass-more-info", {
            bubbles:true, composed:true, detail:{entityId:value.id}
          }));
          values.append(item);
        }
        if (!row.values.length) values.append(element("small","","Kein Messwert gemeldet"));
        button.append(bars,name,values);
        room.devices.append(button);
      }
      for (const room of rooms.values()) {
        room.badge.textContent = room.count + (room.count === 1 ? " Gerät" : " Geräte") +
          (room.weak ? " · " + room.weak + " schwach" : "");
        room.badge.classList.toggle("weak",room.weak > 0);
      }
      syncButtons();
      card.append(list);
    }
    this.shadowRoot.replaceChildren(css,card);
  }
}
if (!customElements.get("modern-signal-monitor")) {
  customElements.define("modern-signal-monitor", ModernSignalMonitor);
  (window.customCards ||= []).push({type:"modern-signal-monitor",name:"Modern Signal Monitor",description:"Funksignale nach Raum mit Messwert und Bewertung.",preview:true});
}
