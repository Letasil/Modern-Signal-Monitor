import "../modern-signal-monitor.js";

const result = document.getElementById("result");
let checks = 0;
function check(ok, label) {
  if (!ok) throw new Error(label);
  checks++;
}
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const data = {
  a: {address:"THERMO", protocol:"HmIP-RF", entry:"one", room:"living"},
  b: {address:"THERMO", protocol:"BidCos-RF", entry:"two", room:"office"},
  c: {address:"CONTACT", protocol:"HmIP-RF", entry:"one"},
  d: {address:"NOENTITY", protocol:"HmIP-RF", entry:"two", room:"living"},
  e: {address:"WIRE", protocol:"BidCos-Wired", entry:"one"},
  f: {address:"THERMO", protocol:"HmIP-RF-1", entry:"one"}
};
function createFixture(options={}) {
  const devices={}, states={}, entities={};
  for(const [id,spec] of Object.entries(data)){
    devices[id]={id,name:id,area_id:spec.room,config_entries:[spec.entry],
      identifiers:[["homematicip_local",spec.address+"@house-"+spec.protocol]]};
    if(["d","e","f"].includes(id))continue;
    const entity="climate."+id;
    entities[entity]={device_id:id,platform:"homematicip_local"};
    states[entity]={entity_id:entity,state:"heat",attributes:{}};
  }
  devices.z={id:"z",name:"Zigbee",area_id:"living",identifiers:[["zha","test"]]};
  entities["light.z"]={device_id:"z",platform:"zha"};
  states["light.z"]={entity_id:"light.z",state:"on",attributes:{}};
  const calls=[];
  const samples={
    one:[{address:"THERMO",rssi_device:-60,rssi_peer:-86},{address:"CONTACT",rssi_device:null,rssi_peer:null}],
    two:[{address:"THERMO",rssi_device:-77,rssi_peer:-75},{address:"NOENTITY",rssi_device:-73}]
  };
  const hass={connection:{connected:true},config:{components:["homematicip_local","zha"]},
    devices,entities,states,areas:{living:{name:"Wohnzimmer"},office:{name:"Büro"}},
    callWS:async msg=>{
      calls.push(msg);
      if(msg.type==="config/device_registry/list")return Object.values(devices);
      if(msg.type==="zha/devices")return [{device_reg_id:"z",rssi:-80,lqi:145}];
      if(msg.type==="config_entries/get")return ["one","two","disabled"].map(entry_id=>({
        entry_id,state:entry_id==="disabled"?"not_loaded":"loaded"}));
      if(msg.type==="homematicip_local/ccu/get_signal_quality"){
        if(options.reject===msg.entry_id)throw Error("not_available");
        return {devices:samples[msg.entry_id]};
      }
      throw Error("Unexpected request "+msg.type);
    }};
  const card=document.createElement("modern-signal-monitor");
  card.setConfig(options.selection?{entities:options.selection}:{});
  const start=async()=>{document.body.append(card);card.hass=hass;await tick();};
  const root=card.shadowRoot;
  const row=id=>root.querySelector('.row[data-device="'+id+'"]');
  const room=id=>row(id)?.closest(".room").querySelector(".room-name").textContent;
  const readings=id=>[...row(id).querySelectorAll(".measurement")].map(n=>n.textContent);
  const tabs=()=>[...root.querySelectorAll(".tabs button")];
  return {card,hass,samples,calls,root,start,row,room,readings,tabs};
}
async function run() {
  const x=createFixture();
  const preview=createFixture();
  const picker=document.createElement("hui-card-picker");
  const host=picker.attachShadow({mode:"open"});
  document.body.append(picker);
  host.append(preview.card);preview.card.hass=preview.hass;await tick();
  for(const width of [180,260,700]){
    picker.style.cssText="display:block;width:"+width+"px";
    const box=preview.card.getBoundingClientRect(),shell=preview.root.querySelector(".shell");
    check(box.width<=Math.min(width,340)+1 && box.width>100 && shell.scrollWidth<=box.width+1, "preview width "+width);
    check(box.height>60 && box.height<250,"preview height "+width+" measured "+box.height);
  }
  check(preview.root.querySelectorAll(".row").length===1 && preview.root.querySelectorAll(".stat").length===3 && !preview.root.querySelector(".toolbar"),"compact catalogue sample");
  document.body.append(preview.card);
  check(preview.root.querySelectorAll(".row").length>1 && preview.root.querySelector(".toolbar"),"dashboard restores all rooms");
  preview.card.preview=true;
  check(preview.root.querySelectorAll(".row").length===1 && preview.card.getCardSize()===4,"explicit preview");
  preview.card.remove();picker.remove();
  const original=JSON.stringify([x.hass.areas,x.hass.devices,x.hass.entities]);
  await x.start();
  check(x.readings("a").join("|")==="RSSI Gerät · -60 dBm|RSSI Gegenstelle · -86 dBm","both directions");
  check(x.readings("b")[0].includes("-77"),"same address, other central");
  check(x.room("d")==="Wohnzimmer" && !x.row("e") && !x.row("f"),"registry-only, wired and child devices");
  check(x.room("c")==="Kein Messwert gemeldet","missing both fields");
  check(x.root.querySelector(".room:last-child .room-name").textContent===x.room("c"),"missing group last");
  check(x.readings("z").some(v=>v==="LQI · 145"),"ZHA still works");
  check(x.calls.filter(m=>m.type.includes("get_signal_quality")).length===2,"one read per loaded central");
  for(let i=0;i<5;i++)x.card.hass={...x.hass};
  check(x.calls.filter(m=>m.type.includes("get_signal_quality")).length===2,"no requests on routine updates");
  x.hass.states["climate.a"].attributes={RSSI_DEVICE:-61,rssi_peer:"unknown"};
  x.card.hass={...x.hass};
  check(x.readings("a").length===2 && x.readings("a")[0].includes("-61") && x.readings("a")[1].includes("-86"),"prefer reported direction, replace missing direction");
  x.hass.states["climate.c"].attributes.rssi="unknown";
  x.card.hass={...x.hass};
  check(x.room("c")==="Kein Messwert gemeldet","unknown is not a reading");
  x.hass.states["climate.c"].attributes.rssi=-70;
  x.card.hass={...x.hass};
  check(x.room("c")==="Ohne Raum","valid reading returns unassigned device to normal group");
  x.hass.states["climate.b"].attributes.linkquality=0;
  x.card.hass={...x.hass};
  check(x.readings("b").includes("LQI · 0") && x.room("b")==="Büro","zero LQI is a reading");
  x.tabs()[1].click();
  check(x.row("a") && x.row("b") && !x.row("z"),"weak filter");
  x.tabs()[2].click();
  check(x.row("c") && !x.row("a"),"unassigned filter uses actual area");
  x.tabs()[0].click();
  x.hass.states["climate.c"].attributes.rssi=null;
  x.card.hass={...x.hass};
  check(x.room("c")==="Kein Messwert gemeldet","moves back on lost measurement");
  const missing=x.row("c").closest("details");
  missing.querySelector("summary").click();
  check(!missing.open,"virtual room can collapse");
  x.hass.states["climate.c"].attributes.rssi=-82;
  x.card.hass={...x.hass};
  check(x.row("c").closest("details").open,"virtual and real collapse state independent");
  check(JSON.stringify([x.hass.areas,x.hass.devices,x.hass.entities])===original,"no registry mutation");
  x.card.remove();

  const y=createFixture({reject:"two"});
  y.samples.one[0].rssi_device=0;
  y.samples.one[0].rssi_peer=-65535;
  await y.start();
  check(y.room("a")==="Kein Messwert gemeldet" && y.room("b")===y.room("a"),"invalid readings and rejected central");
  y.card.remove();
  const selected=createFixture({selection:["climate.a"]});
  await selected.start();
  check(selected.root.querySelectorAll(".row").length===1 && selected.room("a")==="Wohnzimmer","explicit selection");
  selected.card.remove();

  const denied=createFixture();
  const ws=denied.hass.callWS;
  denied.hass.callWS=msg=>msg.type==="config_entries/get"?Promise.reject(Error("unauthorized")):ws(msg);
  denied.hass.states["climate.a"].attributes.rssi_peer=-72;
  await denied.start();
  check(denied.readings("a").some(v=>v.includes("-72")) && denied.room("b")==="Kein Messwert gemeldet","permission failure keeps entities");
  denied.card.remove();
  // Advance only the card's diagnostics timer, not browser event delivery.
  const nativeTimer=window.setTimeout;
  let nextRead;
  window.setTimeout=(fn,ms,...args)=>{
    if(ms===60000){nextRead=fn;return 987654;}
    return nativeTimer(fn,ms,...args);
  };
  try {
    const periodic=createFixture();
    periodic.hass.areas.living.name="Kein Messwert gemeldet";
    await periodic.start();
    check(periodic.row("a").closest("details")!==periodic.row("c").closest("details"),"real room may have same name as display group");
    check(typeof nextRead==="function","poll scheduled");
    periodic.samples.one[1].rssi_peer=-81;
    nextRead();await tick();
    check(periodic.room("c")==="Ohne Raum" && periodic.readings("c")[0].includes("-81"),"poll moves device when first sample arrives");
    periodic.samples.one[1].is_reachable=false;
    nextRead();await tick();
    check(periodic.room("c")==="Kein Messwert gemeldet","unreachable device releases cached diagnostic reading");
    periodic.card.remove();
    const count=periodic.calls.length;
    nextRead();await tick();
    check(periodic.calls.length===count,"detached dashboard stops polling");
  } finally {window.setTimeout=nativeTimer;}
  const stale=createFixture();
  let release;
  const request=stale.hass.callWS;
  stale.hass.callWS=msg=>msg.entry_id==="one"?new Promise(resolve=>{release=resolve;}):request(msg);
  await stale.start();
  stale.hass.connection={connected:true};stale.hass.callWS=request;
  stale.card.hass={...stale.hass};await tick();
  release({devices:[{address:"THERMO",rssi_device:-99}]});await tick();
  check(stale.readings("a").some(v=>v.includes("-60")) && !stale.readings("a").some(v=>v.includes("-99")),"stale connection response ignored");
  stale.hass.config.components=["zha"];stale.card.hass={...stale.hass};
  check(stale.room("a")==="Kein Messwert gemeldet","integration removed clears prior values");
  stale.card.remove();
}
try{await run();result.textContent="PASS "+checks;}
catch(error){result.textContent="FAIL "+checks+" "+error.message;console.error(error);}
