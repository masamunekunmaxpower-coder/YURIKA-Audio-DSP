import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";
import {createThermalSensor} from "../thermal-sensor.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = name => fs.readFileSync(path.join(root, name));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "yurika-analog-"));
const registry = {};
globalThis.AudioWorkletProcessor = class { constructor() { this.port = {postMessage() {}}; } };
globalThis.registerProcessor = (name, ctor) => { registry[name] = ctor; };
await import("../analog-cut-worklet.mjs");
vm.runInThisContext(read("virtual-amp-worklet.js").toString());
const wasmModule = new WebAssembly.Module(read("virtual-amp-core.wasm"));
for (const script of ["modular-core.js","dsp-core.js","virtual-amp.js","analog-cut.js"])
  vm.runInThisContext(read(script).toString());
const core = globalThis.YurikaAudioCore;
const cfg = core.migrateStoredSettings({settingsSchemaVersion:28, cartridgeMode:"ab-split", cartridgeAGainDb:-3});
assert.equal(cfg.cartridgeMode,"ab-split"); assert.equal(cfg.cartridgeAGainDb,-3);
assert.equal(cfg.thermalEnabled,false); assert.equal(cfg.virtualAmpBody,55);
assert.deepEqual(core.sanitizeSettingsPatch({thermalEnabled:true,thermalDepth:140,cartridgeGroove:-9,virtualAmpBody:0}),
  {thermalEnabled:true,thermalDepth:100,cartridgeGroove:0,virtualAmpBody:0});
const flat = {available:true,node:{port:{postMessage(){}}}};
YurikaVirtualAmp.apply(flat,{...cfg,preset:"flat"}); assert.equal(flat.effectiveEnabled,false);
const stub = {node:{port:{postMessage(msg){stub.msg=msg;}}}};
YurikaAnalogCut.apply(stub,{...cfg,thermalEnabled:true,cartridgeEnabled:true,cartridgeMode:"off"});
assert.equal(stub.msg.depth,.65); assert.equal(stub.msg.cut,0);
const analog = () => new registry["yurika-analog-cut"]();
const amp = body => {
  const a = new registry["yurika-virtual-class-a"]({processorOptions:{wasmModule}});
  a.port.onmessage({data:{type:"config",enabled:true,body,preGain:.25,postGain:4}});
  return a;
};
function render(node, rate, seconds, signal, rightScale=1, change=undefined) {
  const n = Math.round(rate*seconds), out = new Float32Array(n);
  let inSq=0, outSq=0, peak=0, err=0;
  for(let k=0;k<n;k+=128) {
    const frames=Math.min(128,n-k), l=new Float32Array(frames),r=new Float32Array(frames);
    for(let i=0;i<frames;i++) {l[i]=signal(k+i);r[i]=l[i]*rightScale;}
    if(change) change(node,k);
    const L=new Float32Array(frames),R=new Float32Array(frames);
    node.process([[l,r]],[[L,R]]);
    for(let i=0;i<frames;i++){
      assert(Number.isFinite(L[i])&&Number.isFinite(R[i]));
      if (rightScale===-1) assert(Math.abs(L[i]+R[i])<2e-6);
      if (rightScale===1) assert(Math.abs(L[i]-R[i])<2e-6);
      peak=Math.max(peak,Math.abs(L[i]),Math.abs(R[i]));
      err=Math.max(err,Math.abs(L[i]-l[i]));
      if(k+i>n*.65){inSq+=l[i]*l[i];outSq+=L[i]*L[i];}
    }
    out.set(L,k);
  }
  return {gain:10*Math.log10(outSq/inSq),peak,err,out};
}
const results = [];
try {
  execFileSync("java",["-m","jdk.compiler/com.sun.tools.javac.Main","-d",tmp,
    ...["ThermalSensor","BuildSensor","CheckSensor"].map(s=>path.join(root,"analog-java",s+".java"))]);
  for (const rate of [44100,48000,96000]) {
    globalThis.sampleRate=rate;
    const sine=(hz,a=.24)=>i=>a*Math.sin(i*2*Math.PI*hz/rate);
    const config=(node,cut,depth)=>node.port.onmessage({data:{type:"config",cut,depth}});
    const block=analog();
    assert.equal(render(block,rate,.1,sine(3200)).err,0);
    config(block,0,.65);
    render(block,rate,1.2,sine(100),-1);
    const warm=block.sensor.temperature; assert(warm>.82);
    render(block,rate,1.2,sine(8500),-1);
    const cool=block.sensor.temperature; assert(cool<-.82);
    render(block,rate,1.5,()=>0,-1);
    assert(Math.abs(block.sensor.temperature)<.002);
    config(block,0,0); render(block,rate,.1,sine(140)); assert.equal(render(block,rate,.1,sine(700)).err,0);
    // A mono stream feeds both outputs. One invalid input must not poison later audio.
    const mono=analog(); config(mono,1,1);
    const bad=Float32Array.from([.2,NaN,.4,Infinity,-.6]), goodL=new Float32Array(5), goodR=new Float32Array(5);
    mono.process([[bad]],[[goodL,goodR]]);
    assert([...goodL].every(Number.isFinite)); assert.deepEqual(goodL,goodR);
    config(mono,0,0); render(mono,rate,.10,()=>0);
    const recovered=render(mono,rate,.1,sine(310)); assert.equal(recovered.err,0);
    const single=analog(), stereoSource=new Float32Array(512).fill(.05), silentChannel=new Float32Array(512);
    const onlyLeft=new Float32Array(512),onlyRight=new Float32Array(512);
    config(single,0,1);
    single.process([[stereoSource,silentChannel]],[[onlyLeft,onlyRight]]);
    assert(onlyRight.every(v=>v===0));
    const grooveGain = hz => {
      const g=analog();config(g,.65,0);return render(g,rate,.5,sine(hz,.65)).gain;
    };
    const grooveBass=grooveGain(100), grooveAir=grooveGain(12000);
    assert(Math.abs(grooveBass)<.35 && grooveAir<grooveBass-.20);
    const bodyGain = hz => render(amp(.55),rate,.6,sine(hz)).gain-render(amp(0),rate,.6,sine(hz)).gain;
    const ampBass=bodyGain(90),ampMid=bodyGain(1000);assert(ampBass>1 && ampBass<3 && ampMid<.35);
    const full=analog(); config(full,1,1);
    const loud=render(full,rate,.8,i=>.95*Math.sin(2*Math.PI*i*300/rate)+.05*Math.sin(2*Math.PI*i*11000/rate));
    assert(loud.peak<=1);
    const hotAmp=amp(1);
    const hot=render(hotAmp,rate,.6,sine(100,.98));
    assert(hot.peak<=1);
    hotAmp.port.onmessage({data:{type:"config",enabled:false,body:0}});
    render(hotAmp,rate,.1,sine(137));
    assert.equal(render(hotAmp,rate,.1,sine(137)).err,0);
    // One complete JVM/JS differential run at each rate; the stereo input is identical by construction.
    const n=rate, input=Buffer.alloc(n*8);
    for(let i=0;i<n;i++){
      const value=i<n*.35?sine(140)(i):i<n*.70?sine(7600)(i):0;
      input.writeFloatBE(value,i*8);input.writeFloatBE(-.4*value+.02*sine(1350)(i),i*8+4);
    }
    fs.writeFileSync(path.join(tmp,"in"),input);
    execFileSync("java",["-cp",tmp,"CheckSensor",String(rate),path.join(tmp,"in"),path.join(tmp,"out")]);
    const jvm=fs.readFileSync(path.join(tmp,"out")), js=createThermalSensor(rate);
    assert.equal(jvm.length,n*24);let maxDiff=0;
    for(let i=0;i<n;i++){
      js.process(input.readFloatBE(i*8),input.readFloatBE(i*8+4),.65);
      [js.left,js.right,js.temperature].forEach((v,j)=>{maxDiff=Math.max(maxDiff,Math.abs(v-jvm.readDoubleBE(i*24+j*8)));});
    }
    assert(maxDiff<1e-10);
    results.push({rate, warm,cool,grooveBass,grooveAir,ampBass,ampMid,loudPeak:loud.peak,jvmMaxError:maxDiff});
  }
  console.log(JSON.stringify(results,null,2));
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
