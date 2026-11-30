// Exercise production worklet processors, OR routing, the host protocol and
// page actions. Native Web Audio scheduling and Chrome tabCapture require a browser.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {measure,unpack} from "../or-phrase-metrics.mjs";
import {fixture} from "./stimuli.mjs";
const src=file=>fs.readFileSync(new URL("../"+file,import.meta.url),"utf8");
const classes={}, ctorNames=[], records=[];
globalThis.sampleRate=48000;globalThis.currentFrame=0;
globalThis.AudioWorkletProcessor=class {constructor(){this.port={postMessage:()=>{}};}};
globalThis.registerProcessor=(name,ctor)=>classes[name]=ctor;
await import("../or-source-worklet.mjs");
vm.runInThisContext(src("or-phrase-worklet.js"));
vm.runInThisContext(src("or-reality-worklet.js"));
vm.runInThisContext(src("or-reality.js"));vm.runInThisContext(src("or-phrase-host.js"));
globalThis.chrome={runtime:{getURL:x=>x}};
class Wire {
  constructor(){this.edges=[];}
  connect(target,output=0,input=0){assert(target);this.edges.push({target,output,input});return target;}
  disconnect(target,output,input){
    if(!target)this.edges=[];
    else this.edges=this.edges.filter(e=>e.target!==target||(input!==undefined&&e.input!==input)||(output!==undefined&&e.output!==output));
  }
}
class Param {
  constructor(){this.value=1;}
  setValueAtTime(v){this.value=v;}linearRampToValueAtTime(v){this.value=v;}
  setTargetAtTime(v){this.value=v;}cancelAndHoldAtTime(){} cancelScheduledValues(){}
}
globalThis.AudioWorkletNode=class extends Wire {
  constructor(ctx,name,opt){super();this.proc=new classes[name](opt);this.kind=name;ctorNames.push(this);
    this.port={postMessage:data=>this.proc.port.onmessage?.({data}),close:()=>{}};
    this.proc.port.postMessage=data=>this.port.onmessage?.({data});}
};
class W extends Wire {constructor(){super();this.gain=new Param();}}
const ctx={sampleRate:48000,currentTime:0,state:"running",destination:new Wire(),audioWorklet:{addModule:async()=>{}},
  createGain:()=>new W(),createBufferSource:()=>Object.assign(new Wire(),{start(){},stop(){}}),
  createBuffer:(n,frames,rate)=>({numberOfChannels:n,length:frames,sampleRate:rate,copyToChannel(ch){assert.equal(ch.length,frames);}})};
const mix=new W(),opt={orRealityEnabled:true,orRealityAmount:40,orSourceMode:"voice",orSourceStrength:65,orMouthFilm:0};
const {stage,output}=await YurikaOrReality.createStage(ctx,mix,opt);
assert(stage.base.edges.some(e=>e.target===output));assert(stage.base.edges.some(e=>e.target===stage.source));
assert(stage.source.edges.some(e=>e.target===output));assert.equal(stage.sourceConfig.strength,.26);
const voice=fixture("vowel",2395,48000,1,{f0:183}),zeros=()=>[new Float32Array(128),new Float32Array(128)];
const [y,add]=[zeros(),zeros()];let deltaEnergy=0;
for(let k=0;k+128<=voice.length;k+=128){
  const c=voice.subarray(k,k+128);stage.node.proc.process([[c,c]],[y]);stage.source.proc.process([y],[add]);
  deltaEnergy+=add[0].reduce((a,v)=>a+v*v,0);
}
assert(deltaEnergy>.001);assert(YurikaOrReality.snapshot(stage).source.runtime.pitchHz>170);
YurikaOrReality.apply(stage,{...opt,orRealityEnabled:false});
for(let i=0;i<30;i++)stage.source.proc.process([y],[add]);assert(add[0].every(x=>x===0));
YurikaOrReality.apply(stage,{...opt,orSourceMode:"pluck"});
const invalid=[Float32Array.from([NaN,Infinity,.2]),Float32Array.from([0,0,.2])];
const recovered=[new Float32Array(3),new Float32Array(3)];stage.source.proc.process([invalid],[recovered]);assert(recovered[0].every(Number.isFinite));
stage.source.onprocessorerror();assert(!stage.source&&stage.base.edges.length===1);
assert(stage.available);stage.node.onprocessorerror();assert(!stage.available);assert.equal(stage.bypass.gain.value,1);

// Serve the real host using in-memory transports. Message order, cancellation,
// bad clocks, page ownership and monitoring gains are visible to the assertions.
const sessions=new Set();
globalThis.BroadcastChannel=class {constructor(name){this.name=name;sessions.add(this);}
  postMessage(data){for(const c of sessions)if(c!==this&&c.name===this.name)c.onmessage?.({data});}
  close(){sessions.delete(this);}};
globalThis.Worker=class {constructor(url){assert.equal(url,"or-phrase-worker.mjs");}
  postMessage(d){const channels=unpack(d.pcm,d.used,d.pos);this.onmessage?.({data:{channels,report:measure(channels,d.rate,d.scope)}});}
  terminate(){}};
const sink=new W(),live=new W(),mon=new W(),raw=new W(),processed=new W();
let rev=5;
const host=YurikaOrPhrase.create(ctx,{source:[raw,processed],or:[raw,processed],full:[raw,processed]},sink,live,mon,
 ()=>({revision:rev,signature:String(rev),settings:{orSourceMode:"voice",handoff:"complete"},modelRuntime:null}));
let page=new BroadcastChannel("yurika-or-phrase-v1");page.onmessage=({data})=>records.push(data);
const cmd=(id,cmd,more={})=>page.postMessage({from:id,cmd,...more});
const last=()=>records.at(-1);
try{
  cmd("a","hello");assert.equal(last().phase,"idle");
  cmd("a","arm",{scope:"source"});await new Promise(resolve=>setTimeout(resolve,5));assert.equal(last().phase,"recording");
  cmd("other","hello");assert.equal(last().busy,true);cmd("other","clear");assert.equal(last().busy,true);
  const obs=ctorNames.at(-1);assert.equal(obs.kind,"yurika-or-phrase");assert.equal(raw.edges.filter(e=>e.target===obs).length,1);
  for(let k=0;k<48000;k+=128){
    const c=voice.subarray(k,k+128);globalThis.currentFrame=k;ctx.currentTime=k/48000;
    const a=[c,c],b=a.map(ch=>ch.map(x=>.83*x));
    obs.proc.process([a,b],[[new Float32Array(c.length)]]);
    if(k===12800){rev++;host.noteSettings();}
  }
  cmd("a","freeze");assert.equal(last().phase,"frozen");
  const clip=records.find(m=>m.type==="clip");assert(clip&&clip.report.listening.available);
  assert(clip.report.timeline.some(x=>x.kind==="settings"&&x.revision===6));assert.equal(clip.report.settingsAtStart.revision,5);
  assert.equal(clip.report.settingsAtEnd.revision,6);assert.equal(raw.edges.length,0);
  cmd("a","listen",{pick:0,token:clip.token});assert.equal(last().playing,0);
  cmd("a","listen",{pick:1,token:clip.token});assert.equal(last().playing,1);
  cmd("a","live");assert.equal(last().playing,null);assert.equal(live.gain.value,1);
  cmd("a","release");cmd("other","arm",{scope:"or"});await new Promise(r=>setTimeout(r,1));assert.equal(last().phase,"recording");
  cmd("other","freeze"); // too short; observer must remain armed for a retry
  assert(records.some(m=>m.error?.includes("0.3秒")));
  cmd("other","clear");assert.equal(last().phase,"idle");assert.equal(raw.edges.length,0);
  cmd("a","arm",{scope:"full"});cmd("a","release");await new Promise(r=>setTimeout(r,0));assert(raw.edges.length===0);
}finally{host.dispose();page.close();}
console.log("OR host/worklet routing, fault fallback, scope lease, rolling capture, preview switch and restore PASS");
