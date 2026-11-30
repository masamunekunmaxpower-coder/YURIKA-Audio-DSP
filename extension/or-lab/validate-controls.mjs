// Exercise the normal service-worker message API and the comparison UI's actual
// event handlers (without a Chrome tab). Check exported audio and blinded metadata.
import fs from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";
import {webcrypto} from "node:crypto";
import {measure,wavBytes} from "../or-phrase-metrics.mjs";
const read=name=>fs.readFileSync(new URL("../"+name,import.meta.url),"utf8");
const old={settingsSchemaVersion:29,cartridgeBGainDb:-4,thermalDepth:71,orRealityAmount:37};
function boot(){
  let handler;
  const chrome={runtime:{getContexts:async()=>[],getURL:x=>x,onMessage:{addListener(fn){handler=fn;}}},
    tabCapture:{getCapturedTabs:async()=>[]},storage:{local:{get:async()=>({...old}),set:async v=>Object.assign(old,v)}}};
  const ctx=vm.createContext({chrome,URL,console,setTimeout});
  ctx.importScripts=(...files)=>files.forEach(name=>vm.runInContext(read(name),ctx));
  ctx.importScripts("service-worker.js");
  return (type,patch)=>new Promise(done=>handler({type,target:"service-worker",patch},{},done));
}
let rpc=boot(),s=await rpc("GET_SETTINGS");
assert(s.ok);assert.equal(s.settings.orSourceMode,"off");assert.equal(s.settings.orSourceTone,"neutral");
assert.equal(s.settings.orMouthFilm,0);assert.equal(s.settings.thermalDepth,71);
const settings={orRealityEnabled:true,orSourceMode:"voice",orSourceTone:"soft",orSourceStrength:68,orMouthFilm:12};
s=await rpc("APPLY_PATCH",settings);assert(s.ok);rpc=boot();s=await rpc("GET_SETTINGS");
for(const [k,v] of Object.entries(settings))assert.equal(s.settings[k],v);
assert.equal(old.settingsSchemaVersion,30);assert.equal(s.settings.cartridgeBGainDb,-4);
s=await rpc("APPLY_PATCH",{orSourceStrength:999,orSourceMode:"invalid",orMouthFilm:-12,orSourceTone:"invalid"});
assert.equal(s.settings.orSourceStrength,100);assert.equal(s.settings.orMouthFilm,0);
assert.equal(s.settings.orSourceMode,"off");assert.equal(s.settings.orSourceTone,"neutral");

const elements=new Map(),requests=[],downloads=[],blobs=new Map();
for(const m of read("or-phrase.html").matchAll(/\bid="([^"]+)"/g))elements.set(m[1],{disabled:true,value:"",textContent:""});
elements.get("scope").value="source";
let client,onLeave,objectIds=0;
const doc={getElementById:id=>elements.get(id),createElement:()=>({click(){downloads.push([this.download,blobs.get(this.href)]);}})};
const box=vm.createContext({document:doc,crypto:webcrypto,Blob,Date,Uint8Array,console,wavBytes,
  URL:{createObjectURL:b=>{const id="blob:"+ ++objectIds;blobs.set(id,b);return id;},revokeObjectURL:()=>{}},
  setInterval:()=>1,clearInterval(){},setTimeout:()=>1,window:{addEventListener:(name,fn)=>onLeave=fn},
  BroadcastChannel:class{constructor(){client=this;}postMessage(m){requests.push(m);}close(){}}});
vm.runInContext(read("or-phrase-page.mjs").replace(/^import[^\n]+\n/,""),box);
const id=requests[0].from,receive=d=>client.onmessage({data:{to:id,...d}}),item=id=>elements.get(id);
const status=(phase,playing=null)=>receive({type:"status",busy:false,token:1,scope:"source",phase,seconds:1,playing});
const click=id=>{assert(!item(id).disabled,id+" disabled");item(id).onclick();};
status("idle");click("arm");assert.equal(requests.at(-1).scope,"source");status("recording");click("freeze");
const as=Float32Array.from({length:48000},(_,i)=>.12*Math.sin(i*.017));
const channels=[as,as,as.map(v=>.9*v),as.map(v=>.91*v)];
const report={capturedAt:"2026-11-30T00:00:00.000Z",...measure(channels,48000,"source")};
receive({type:"clip",token:1,channels,report});status("frozen");
assert(item("vote").disabled);click("a");const a=requests.at(-1).pick;status("frozen",a);
assert(item("vote").disabled);click("b");const b=requests.at(-1).pick;assert.notEqual(a,b);
status("frozen",b);assert(!item("vote").disabled);item("vote").value="B";click("reveal");assert(item("vote").disabled);
click("before");click("after");click("json");
assert.equal(downloads.length,3);
for(const [k,side] of [[0,0],[1,2]]){
  const [name,blob]=downloads[k],buffer=await blob.arrayBuffer(),d=new DataView(buffer);
  assert(name.endsWith(k?"after.wav":"before.wav"));assert.equal(d.getUint32(24,true),48000);
  assert.equal(d.getFloat32(56+750*8,true),channels[side][750]);assert.equal(d.getFloat32(60+750*8,true),channels[side+1][750]);
}
const j=JSON.parse(await downloads[2][1].text());assert.deepEqual(j.blindListening.auditioned,["A","B"]);
assert.equal(j.blindListening.preferred,b?"after":"before");assert.equal(j.blindListening.revealed,true);
onLeave();assert.equal(requests.at(-1).cmd,"release");
console.log("settings migration/restart, UI capture/freeze, blinded switch/vote, two WAVs and JSON PASS");
