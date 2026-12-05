/* Modern Signal Monitor · Home Assistant · 1.5.1 */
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

const missingRoom = "Kein Messwert gemeldet";

function rssiDirection(value) {
  const text = value.label + " " + value.id;
  const direction = text.match(/rssi[\s_·:/()-]*(device|peer|gerät|gegenstelle)(?![a-zäöü])/i);
  if (direction) return /^(peer|gegenstelle)$/i.test(direction[1]) ? "peer" : "device";
}

function compactReading(value) {
  if (value.type === "lqi") return "LQI · " + value.reading.replace(/ LQI$/, "");
  let metric = value.type === "dbm" ? "RSSI" : "Signal";
  if (value.type === "dbm") {
    const direction = rssiDirection(value);
    if (direction) metric += direction === "peer" ? " Gegenstelle" : " Gerät";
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

function radioIdentity(device) {
  for (const [domain, identifier] of device.identifiers || []) {
    if (domain !== "homematicip_local" || typeof identifier !== "string") continue;
    // Match the physical radio device. Channels, schedule devices and wired interfaces have other suffixes.
    const match = /^([^@]+)@(?:.*[-:])?(HmIP-RF|BidCos-RF)$/i.exec(identifier);
    if (match) return {address:match[1], protocol:match[2]};
  }
}

function deviceRows(hass, selection, registry = {}, zhaDevices = [], ccuSignals = new Map()) {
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
    const radio = radioIdentity(metadata || device || {});
    if (radio) kinds.add(radio.protocol);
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
  for (const [key, device] of Object.entries({...hass.devices, ...registry})) {
    if (excluded.has(key) || (selection && !groups.has(key))) continue;
    const radio = radioIdentity(device);
    if (!radio) continue;
    let group = groups.get(key);
    if (!group) {
      group = {name:device.name_by_user || device.name || radio.address, area:device.area_id,
        deviceId:key, kinds:new Set(), values:[]};
      groups.set(key, group);
    }
    group.kinds.add(radio.protocol);
    for (const entryId of device.config_entries || []) {
      const sample = ccuSignals.get(entryId)?.get(radio.address);
      if (!sample || sample.is_reachable === false) continue;
      for (const direction of ["device","peer"]) {
        const field = "rssi_" + direction;
        const value = measure(group.detailId, field, sample[field], "dbm");
        if (value.rank < 0 || Number(sample[field]) < -127) continue;
        const sameDirection = v => v.type === "dbm" && rssiDirection(v) === direction;
        if (group.values.some(v => sameDirection(v) && v.rank >= 0)) continue;
        group.values = group.values.filter(v => !sameDirection(v));
        group.values.push(value);
      }
    }
  }
  return Array.from(groups.values(), group => ({
    deviceId: group.deviceId,
    hasReading: group.values.some(value => value.reading !== "—"),
    roomIcon: hass.areas?.[group.area]?.icon,
    deviceIcon: hass.states[group.detailId]?.attributes.icon || (/thermostat|heizkörper/i.test(group.name) ? "mdi:thermostat" : /fenster|window/i.test(group.name) ? "mdi:window-closed-variant" : "mdi:signal"),
    name: group.name, room: hass.areas?.[group.area]?.name || "Ohne Raum",
    category: Array.from(group.kinds).sort().join(" · ") || "Anbindung unbekannt",
    values: group.values,
    rank: Math.min(4, ...group.values.filter(v => v.rank >= 0).map(v => v.rank))
  })).sort((a,b) => Number(b.hasReading) - Number(a.hasReading) || a.room.localeCompare(b.room,"de") || a.rank - b.rank || a.name.localeCompare(b.name,"de"));
}

function iconBadge(className, icon) {
  const badge = element("span",className);
  const glyph = element("ha-icon","");
  glyph.setAttribute("icon",icon);
  badge.setAttribute("aria-hidden","true");
  badge.append(glyph);
  return badge;
}

function roomGlyph(room) {
  if (/bad|bath/i.test(room)) return "mdi:bathtub-outline";
  if (/küche|kitchen/i.test(room)) return "mdi:stove";
  if (/wohn|living/i.test(room)) return "mdi:sofa-outline";
  if (/schlaf|bedroom/i.test(room)) return "mdi:bed-outline";
  if (/büro|arbeitszimmer/i.test(room)) return "mdi:desk";
  return "mdi:home-outline";
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const style = `
  :host { display:block; color:var(--primary-text-color,#f3f7fb); }
  * { box-sizing:border-box; }
  button,input,select,textarea { font:inherit; }
  :host { --ink:var(--primary-text-color,#f3f7fb); --muted:var(--secondary-text-color,#a7b4c1); --line:rgba(255,255,255,.11); --teal:#50e0d1; } 
  .shell { color:var(--ink); padding:clamp(16px,3vw,28px); border:1px solid rgba(255,255,255,.12); border-radius:24px; background:radial-gradient(700px 300px at 10% 0%,rgba(42,205,185,.16),transparent 65%),radial-gradient(620px 320px at 100% 0%,rgba(100,114,226,.16),transparent 64%),linear-gradient(145deg,rgba(23,32,43,.94),rgba(9,15,24,.96)); box-shadow:0 20px 60px rgba(0,0,0,.24); backdrop-filter:blur(18px); }
  .topbar { margin-bottom:26px; }
  .brand { display:flex; align-items:center; gap:11px; min-width:0; }
  .mark { display:grid; place-items:center; width:40px; height:40px; flex:0 0 auto; border-radius:14px; color:#062723; font-size:12px; font-weight:850; background:linear-gradient(145deg,#72f0d9,#49c8c3); box-shadow:0 7px 24px rgba(55,211,192,.2); }
  .button { position:relative; overflow:hidden; display:inline-flex; align-items:center; justify-content:center; gap:8px; min-height:38px; padding:8px 12px; border:1px solid rgba(255,255,255,.22); border-radius:11px; background:linear-gradient(145deg,rgba(255,255,255,.14),rgba(255,255,255,.045)); color:var(--muted); font-weight:400; font-size:12px; cursor:pointer; transition:all 150ms; backdrop-filter:blur(14px) saturate(135%); -webkit-backdrop-filter:blur(14px) saturate(135%); box-shadow:inset 0 1px 0 rgba(255,255,255,.1),0 5px 16px rgba(0,0,0,.12); }
  .button::before { content:""; position:absolute; inset:1px 9px auto; height:44%; border-radius:inherit; background:linear-gradient(180deg,rgba(255,255,255,.23),rgba(255,255,255,0)); opacity:.58; pointer-events:none; }
  .button:hover,.tab:hover,.button.primary:hover { background:linear-gradient(145deg,rgba(255,255,255,.2),rgba(255,255,255,.07)); border-color:rgba(255,255,255,.38); transform:translateY(-1px); }
  .button.state-active,.button.state-active:hover { color:#fff; border-color:rgba(70,223,155,.88); }
  .button:active,.tab:active { transform:scale(.97); }
  .stats { display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:16px; }
  .stat { position:relative; min-height:100px; padding:16px 18px; overflow:hidden; border:1px solid var(--line); border-radius:21px; background:linear-gradient(140deg,rgba(255,255,255,.09),rgba(255,255,255,.045)); }
  .stat:after { content:""; position:absolute; width:130px; height:100px; right:-42px; top:-48px; border-radius:50%; background:var(--glow,rgba(80,224,209,.15)); filter:blur(22px); pointer-events:none; }
  .stat-label { color:var(--muted); font-size:11px; }
  .stat-value { margin-top:7px; font-size:25px; font-weight:760; line-height:1; }
  .stat-value small { margin-left:4px; color:var(--muted); font-size:11px; font-weight:550; }
  .stat-note { margin-top:7px; color:var(--muted); font-size:10px; }
  .toolbar { gap:12px; justify-content:space-between; margin-bottom:16px; padding:10px; border:1px solid var(--line); border-radius:18px; background:rgba(255,255,255,.045); }
  .tabs { display:flex; gap:4px; align-items:center; flex-wrap:wrap; }
  .tab { position:relative; overflow:hidden; border:1px solid rgba(255,255,255,.17); border-radius:11px; padding:9px 12px; background:linear-gradient(145deg,rgba(255,255,255,.11),rgba(255,255,255,.035)); color:var(--muted); font-size:11px; font-weight:400; cursor:pointer; transition:all 150ms; backdrop-filter:blur(12px) saturate(130%); -webkit-backdrop-filter:blur(12px) saturate(130%); box-shadow:inset 0 1px 0 rgba(255,255,255,.09),0 4px 12px rgba(0,0,0,.1); }
  .tab::before { content:""; position:absolute; inset:1px 8px auto; height:42%; border-radius:inherit; background:linear-gradient(180deg,rgba(255,255,255,.2),transparent); pointer-events:none; }
  .button,.tab { min-height:38px; border-color:rgba(255,255,255,.17); background:linear-gradient(145deg,rgba(255,255,255,.11),rgba(255,255,255,.035)); color:var(--muted); font-weight:400; transition:all 150ms; backdrop-filter:blur(12px) saturate(130%); -webkit-backdrop-filter:blur(12px) saturate(130%); box-shadow:inset 0 1px 0 rgba(255,255,255,.09),0 4px 12px rgba(0,0,0,.1); }
  .button::before,.tab::before { inset:1px 8px auto; height:42%; background:linear-gradient(180deg,rgba(255,255,255,.2),transparent); opacity:1; }
  .tab.active { color:#fff; border-color:rgba(70,223,155,.88); background:linear-gradient(145deg,rgba(255,255,255,.11),rgba(255,255,255,.035)); }
  .tab.active:hover { color:#fff; border-color:rgba(70,223,155,.88); background:linear-gradient(145deg,rgba(255,255,255,.2),rgba(255,255,255,.07)); }
  .search::placeholder { color:#8292a1; }
  .section-head { margin:0 2px 10px; }
  .section-head strong { font-size:14px; }
  .section-head span { color:var(--muted); font-size:11px; }
  .tree-actions { display:flex; gap:7px; flex-wrap:wrap; justify-content:flex-end; }
  .tree { margin-top:15px; padding:5px 18px 12px; overflow:hidden; border:1px solid var(--line); border-radius:20px; background:linear-gradient(145deg,rgba(255,255,255,.085),rgba(255,255,255,.04)); box-shadow:0 16px 38px rgba(0,0,0,.16); backdrop-filter:blur(22px); -webkit-backdrop-filter:blur(22px); }
  .room { position:relative; margin:0; overflow:visible; border:0; border-radius:0; background:transparent; }
  .room + .room { border-top:1px solid rgba(255,255,255,.065); }
  .room summary { list-style:none; cursor:pointer; }
  .room summary::-webkit-details-marker { display:none; }
  .room-title { justify-content:flex-start; min-height:62px; margin:3px 0; padding:10px 9px; border:1px solid rgba(255,255,255,.17); border-radius:12px; color:var(--muted); background:linear-gradient(145deg,rgba(255,255,255,.095),rgba(255,255,255,.035)); box-shadow:inset 0 1px 0 rgba(255,255,255,.08); cursor:pointer; user-select:none; transition:all 150ms; font-weight:400; }
  .room-title:hover,.device-node summary:hover { border-color:rgba(255,255,255,.34); }
  .room[open] > .room-title { color:#e8f0f4; border-color:rgba(255,255,255,.28); background:linear-gradient(145deg,rgba(255,255,255,.13),rgba(255,255,255,.055)); }
  .room:not([open]) > .room-title { color:var(--muted); border-color:rgba(255,255,255,.16); background:linear-gradient(145deg,rgba(255,255,255,.08),rgba(255,255,255,.03)); }
  .room-name { display:block; color:inherit; font-size:13px; font-weight:400; }
  .room-copy { min-width:0; flex:1; }
  .room-meta { display:block; margin-top:3px; color:#82929f; font-size:10px; }
  .room-icon { width:36px; height:36px; flex:0 0 auto; display:grid; place-items:center; color:#b9f5eb; border:1px solid rgba(80,224,209,.12); border-radius:12px; background:rgba(80,224,209,.12); }
  .room-icon ha-icon,.device-icon ha-icon { --mdc-icon-size:18px; }
  .room-icon svg { width:18px; height:18px; }
  .room-count { margin-left:auto; padding:5px 8px; border-radius:999px; color:#9aa9b7; background:rgba(255,255,255,.055); font-size:11px; white-space:nowrap; }
  .room:not([open]) .room-count[data-warning="true"] { color:#ffe7a7; background:rgba(255,199,71,.28); box-shadow:inset 0 1px 0 rgba(255,245,195,.18),0 0 14px rgba(255,199,71,.12); }
  .chev { color:inherit; transition:transform .16s ease; }
  details[open] .chev { transform:rotate(90deg); }
  .room-list { position:relative; margin:0 0 10px 14px; padding:0 10px 9px 25px; border-left:1px solid rgba(255,255,255,.13); }
  .room-list::before { content:""; position:absolute; top:-8px; left:-1px; height:18px; border-left:1px solid rgba(255,255,255,.13); }
  .room-list .device { min-height:76px; padding:11px 8px; border-bottom:1px solid rgba(255,255,255,.065); }
  .room-list .device::before { content:"";position:absolute;left:-25px;top:50%;width:17px;border-top:1px solid rgba(255,255,255,.13); }
  .room-list .device:last-child { border-bottom:0; }
  .device { position:relative; display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:center; gap:12px; min-height:76px; padding:11px 8px; }
  .device-main { min-width:0; gap:11px; }
  .device-icon { display:grid; place-items:center; flex:0 0 auto; width:37px; height:37px; color:#c6d5dc; border:1px solid rgba(255,255,255,.07); border-radius:13px; background:rgba(9,18,27,.3); }
  .device-icon svg { width:18px; height:18px; }
  :host { font-family:var(--primary-font-family,system-ui,sans-serif); }
  .shell { --ink:#e8f0f4; --muted:#a7b4c1; }
  header,.toolbar,.section-head,.room-title,.device-main { display:flex;align-items:center;gap:11px; }
  header { margin-bottom:20px; }
  h2 { margin:0;font-size:clamp(28px,5vw,44px);line-height:1.1; }
  .section-head { justify-content:space-between;flex-wrap:wrap; }
  .device-main { min-width:0; }
  .name { min-width:0;overflow-wrap:anywhere;color:#dffcf7;font-size:13px; }
  .name small { display:block;color:#8496a5;font-size:10px;margin-top:4px; }
  .row[data-device] { user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:manipulation; }
  .values { display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end; }
  .device { grid-template-columns:minmax(0,1fr) minmax(0,auto); }
  .value { flex-direction:column;gap:2px;color:#e8f0f4; }
  .measurement,.signal-bars { display:inline-flex;align-items:center;gap:5px; }
  .signal-bars { align-items:flex-end;gap:1px;color:var(--tone); }
  .signal-bars i { width:3px;background:currentColor;border-radius:1px; }
  .value small { color:var(--tone);font-size:10px; }
  .empty { padding:12px;color:var(--muted); }
  .button:focus-visible,.tab:focus-visible,summary:focus-visible { outline:2px solid var(--teal);outline-offset:2px; }
  @media(max-width:520px) {
    .shell { padding:15px;border-radius:19px; }
    .stats { grid-template-columns:1fr;gap:8px; }
    .stat { min-height:64px;padding:10px 14px; }
    .tree { padding:4px 11px 10px; }
    .room-list { margin-left:10px;padding:0 0 6px 12px; }
    .room-list .device::before { left:-12px;width:8px; }
    .device { column-gap:5px;grid-template-columns:minmax(0,1fr) minmax(0,48%); }
    .room-title { gap:7px; }
  }
  :host([data-card-preview]) { container-type:inline-size;width:100%;max-width:340px;min-width:0;margin-inline:auto;box-sizing:border-box; }
  :host([data-card-preview]) .shell { display:block;width:100%;min-width:0;box-sizing:border-box;padding:12px;border-radius:16px; }
  :host([data-card-preview]) header { gap:8px;margin-bottom:10px; }
  :host([data-card-preview]) h2 { min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:18px; }
  :host([data-card-preview]) .mark { width:30px;height:30px;border-radius:10px; }
  :host([data-card-preview]) .stats { grid-template-columns:repeat(3,minmax(0,1fr));gap:4px;margin-bottom:8px; }
  :host([data-card-preview]) .stat { min-height:0;padding:7px 5px;border-radius:9px; }
  :host([data-card-preview]) .stat-label { font-size:10px;overflow-wrap:anywhere; }
  :host([data-card-preview]) .stat-value { font-size:16px;margin-top:3px; }
  :host([data-card-preview]) .room-title { min-height:24px;padding:4px 6px;gap:4px; }
  :host([data-card-preview]) .room-icon,:host([data-card-preview]) .room-meta,:host([data-card-preview]) .room-count,:host([data-card-preview]) .chev { display:none; }
  :host([data-card-preview]) .room-name { overflow:hidden;text-overflow:ellipsis;white-space:nowrap; }
  :host([data-card-preview]) .room-list { margin:0;padding:0 2px;border:0; }
  :host([data-card-preview]) .device { min-height:0;padding:5px 0;gap:4px;grid-template-columns:minmax(0,1fr) minmax(0,48%); }
  :host([data-card-preview]) .device::before,:host([data-card-preview]) .device-icon { display:none; }
  :host([data-card-preview]) .value { min-width:0;max-width:100%;min-height:0;padding:3px 4px;white-space:normal;overflow-wrap:anywhere; }
  :host([data-card-preview]) .values { min-width:0; }

  :host([data-card-preview]) .tree { margin:0;padding:4px 6px;border-radius:10px; }
  @container(max-width:230px) {
    :host([data-card-preview]) .stats { grid-template-columns:1fr;gap:2px; }
    :host([data-card-preview]) .stat { display:flex;align-items:center;justify-content:space-between;gap:4px;padding:3px 6px; }
    :host([data-card-preview]) .stat-value { margin:0;font-size:13px; }
    :host([data-card-preview]) .device { grid-template-columns:minmax(0,1fr);gap:2px; }
    :host([data-card-preview]) .values { justify-content:flex-start; }
    :host([data-card-preview]) .value { flex-direction:row;align-items:center;gap:3px; }
    :host([data-card-preview]) .name small { display:none; }
  }

`;
class ModernSignalMonitor extends HTMLElement {
  static getStubConfig() { return { title: "Funksignale" }; }
  constructor() {
    super();
    this.closedRooms = new Set();
    this.filter = "all";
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
  set preview(value) {
    this.previewRequested = Boolean(value);
    this.updatePreview();
  }
  updatePreview() {
    let preview = this.previewRequested || this.hasAttribute("preview");
    for (let node=this.parentNode; node && !preview; node=node.parentNode || node.host) {
      preview = ["hui-card-preview","hui-card-picker","hui-card-type-picker"].includes(node.localName);
    }
    this.toggleAttribute("data-card-preview", Boolean(preview));
    this.render();
  }
  connectedCallback() {
    this.updatePreview();
    this.refreshCcu();
  }
  stopCcu() {
    this.ccuRequest = undefined;
    clearTimeout(this.ccuTimer);
    this.ccuTimer = undefined;
    this.ccuSignals = new Map();
  }
  async refreshCcu() {
    const hass = this.home;
    if (!this.isConnected || !hass?.callWS || !hass.connection ||
        hass.connection.connected === false || !hass.config?.components?.includes("homematicip_local") ||
        this.ccuRequest || this.ccuTimer !== undefined) return;
    const request = this.ccuRequest = {};
    const signals = new Map();
    let delay = 60000;
    try {
      const entries = await hass.callWS({type:"config_entries/get", domain:"homematicip_local"});
      if (this.ccuRequest !== request) return;
      const loaded = entries.filter(entry => entry.state === "loaded");
      await Promise.all(loaded.map(async entry => {
        try {
          const reply = await hass.callWS({type:"homematicip_local/ccu/get_signal_quality", entry_id:entry.entry_id});
          const devices = new Map();
          for (const device of reply.devices) {
            if (device?.address) devices.set(device.address, device);
          }
          signals.set(entry.entry_id, devices);
        } catch { /* Continue displaying available entities and other OpenCCUs. */ }
      }));
    } catch {
      delay = 300000;
    }
    if (this.ccuRequest !== request) return;
    this.ccuRequest = undefined;
    this.ccuSignals = signals;
    this.ccuTimer = setTimeout(() => {
      this.ccuTimer = undefined;
      this.refreshCcu();
    }, delay);
    this.render();
  }
  disconnectedCallback() {
    this.stopCcu();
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
    if (this.registryConnection !== value.connection || value.connection?.connected === false ||
        !value.config?.components?.includes("homematicip_local")) {
      if (this.ccuSignals?.size || this.ccuRequest || this.ccuTimer !== undefined) this.stopCcu();
    }
    this.home = value;
    this.refreshCcu();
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
  getCardSize() { return this.hasAttribute("data-card-preview") ? 4 : 2 + (this.count || 0); }
  render() {
    if (!this.home || !this.config) return;
    const hass = this.home;
    const rows = deviceRows(hass, this.config.entities, this.registry, this.zhaDevices, this.ccuSignals);
    const preview = this.hasAttribute("data-card-preview");
    const signature = JSON.stringify([preview,this.filter,rows]);
    if (signature === this.signature || this.press) return;
    this.signature = signature;
    this.count = rows.length;
    const css = element("style", "", style);
    const card = element("ha-card", "shell");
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
      const stats = element("div","stats");
      for (const [label,value,glow] of [
        ["Erkannte Geräte",rows.length,"rgba(80,224,209,.2)"],
        ["Schwaches Signal",weak,"rgba(255,126,83,.21)"],
        ["Räume mit Geräten",new Set(rows.map(row => row.room).filter(room => room !== "Ohne Raum")).size,"rgba(120,136,255,.2)"]
      ]) {
        const stat = element("div","stat");
        stat.style.setProperty("--glow",glow);
        stat.append(element("div","stat-label",label),element("div","stat-value",value));
        stats.append(stat);
      }
      const toolbar = element("div","toolbar");
      const tabs = element("div","tabs");
      for (const [key,label] of [["all","Alle Geräte"],["weak","Schwaches Signal"],["unassigned","Ohne Raum"]]) {
        const tab = element("button",key === this.filter ? "tab active" : "tab",label);
        tab.type = "button";
        tab.setAttribute("aria-pressed",String(key === this.filter));
        tab.onclick = () => { this.filter = key; this.render(); };
        tabs.append(tab);
      }
      toolbar.append(tabs);
      const visible = preview ? rows.slice(0,1) : rows.filter(row => this.filter === "all" ||
        (this.filter === "weak" ? row.rank === 0 : row.room === "Ohne Raum"));
      const list = element("section","tree");
      const actions = element("div","tree-actions");
      const expand = element("button","button","Alle aufklappen");
      const collapse = element("button","button","Alle zuklappen");
      expand.type = collapse.type = "button";
      actions.append(expand,collapse);
      const sectionHead = element("div","section-head");
      sectionHead.append(element("strong","","Geräte nach Raum · " + visible.length + (visible.length === 1 ? " Gerät" : " Geräte")),actions);
      card.append(stats);
      if (!preview) card.append(toolbar,sectionHead);
      if (!visible.length) list.append(element("div","empty","Keine Geräte für diesen Filter."));
      const rooms = new Map();
      const syncButtons = () => {
        const entries = Array.from(rooms.values());
        expand.disabled = collapse.disabled = !entries.length;
        expand.classList.toggle("state-active",entries.length > 0 && entries.every(room => room.details.open));
        collapse.classList.toggle("state-active",entries.length > 0 && entries.every(room => !room.details.open));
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
      for (const row of visible) {
        const roomKey = row.hasReading ? row.room : null;
        const title = row.hasReading ? row.room : missingRoom;
        let room = rooms.get(roomKey);
        if (!room) {
          const details = element("details","room");
          const summary = element("summary","room-title");
          const copy = element("span","room-copy");
          copy.append(element("span","room-name",title),element("span","room-meta",row.hasReading ? "Funkgeräte in diesem Raum" : "Geräte ohne gemeldete Signalwerte"));
          const arrow = element("span","chev","›");
          arrow.setAttribute("aria-hidden","true");
          summary.append(arrow,iconBadge("room-icon",row.hasReading ? row.roomIcon || roomGlyph(row.room) : "mdi:signal-off"),copy);
          const badge = element("span","room-count");
          const devices = element("div","room-list");
          details.open = preview || !this.closedRooms.has(roomKey);
          summary.append(badge);
          summary.onclick = event => {
            event.preventDefault();
            setOpen(roomKey,!details.open);
            syncButtons();
          };
          details.append(summary,devices);
          list.append(details);
          room = {details,devices,badge,count:0,weak:0};
          rooms.set(roomKey,room);
        }
        room.count++;
        if (row.rank === 0) room.weak++;
        const button = element("div","row device");
        if (row.deviceId) {
          button.dataset.device = row.deviceId;
          button.title = "Gedrückt halten, um die Geräteinformationen zu öffnen";
        }
        button.style.setProperty("--tone", ["#ff9696","#ffd580","#83ddbc","#72f0d9"][row.rank] || "#bacad7");
        const name = element("span","name",row.name);
        name.append(element("small","",row.category));
        const values = element("div","values");
        for (const value of (preview ? row.values.slice(0,1) : row.values)) {
          const item = element(value.id ? "button" : "span","button value");
          if (value.id) item.type = "button";
          item.title = value.label;
          const level = element("span","signal-bars");
          level.setAttribute("aria-hidden","true");
          for (let i = 0; i < 4; i++) {
            const bar = element("i","");
            bar.style.height = (4 + i * 2) + "px";
            bar.style.opacity = i <= value.rank ? "1" : ".2";
            level.append(bar);
          }
          const meter = element("span","measurement");
          meter.append(level,element("span","",compactReading(value)));
          item.append(meter,element("small","",grades[value.rank] || "Ohne Bewertung"));
          item.style.setProperty("--tone", ["#ff9696","#ffd580","#83ddbc","#72f0d9"][value.rank] || "#bacad7");
          if (value.id) item.onclick = () => this.dispatchEvent(new CustomEvent("hass-more-info", {
            bubbles:true, composed:true, detail:{entityId:value.id}
          }));
          values.append(item);
        }
        if (!row.values.length) values.append(element("small","","Kein Messwert gemeldet"));
        const deviceMain = element("div","device-main");
        deviceMain.append(iconBadge("device-icon",row.deviceIcon),name);
        button.append(deviceMain,values);
        room.devices.append(button);
      }
      for (const room of rooms.values()) {
        room.badge.textContent = room.count + (room.count === 1 ? " Gerät" : " Geräte") +
          (room.weak ? " · " + room.weak + " schwach" : "");
        room.badge.dataset.warning = String(room.weak > 0);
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
