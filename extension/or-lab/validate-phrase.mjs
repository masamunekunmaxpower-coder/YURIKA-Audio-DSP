import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {align,unpack,measure,wavBytes} from "../or-phrase-metrics.mjs";
import {random} from "./stimuli.mjs";
const sr=48000,rd=random(790051);
function stereo(n){
  const left=new Float32Array(n),right=new Float32Array(n);let lp=0,rp=0;
  for(let i=0;i<n;i++){lp=.72*lp+.12*(rd()*2-1);rp=.76*rp+.10*(rd()*2-1);left[i]=lp;right[i]=rp;}
  return [left,right];
}
function delayed(ch,d,g){return ch.map(c=>Float32Array.from(c,(_,i)=>i>=d?g*c[i-d]:0));}
const n=sr*2,ch=stereo(n),delay=3817,wet=delayed(ch,delay,.73);
const r=measure([...ch,...wet],sr,"full");assert.equal(r.alignment.lag,delay);assert.equal(r.comparisonFrames,n-delay);
assert(r.matchedResidualDb< -125);assert(Math.abs(r.listening.gains[1]/r.listening.gains[0]-1/.73)<.000001);
const same=measure([...ch,...ch],sr,"source");assert.equal(same.matchedResidualDb,-180);
const pure=Float32Array.from({length:n},(_,i)=>.25*Math.sin(i*2*Math.PI/96));
assert.equal(align([pure,pure,pure,pure],sr,"full").valid,false);
const zero=new Float32Array(n);assert.equal(measure([zero,zero,zero,zero],sr,"source").listening.available,false);
assert.equal(align([...ch,...stereo(n)],sr,"full").valid,false);
const changed=wet.map((x,c)=>Float32Array.from(x,(v,i)=>i<n/2?v:(ch[c][i-1892]||0)));
assert.equal(align([...ch,...changed],sr,"full").valid,false);
const inverted=ch.map(a=>a.map(x=>-x));assert.equal(align([...ch,...inverted],sr,"full").valid,false);

const messages=[];
let Proc;const sandbox={sampleRate:sr,currentFrame:0,AudioWorkletProcessor:class { constructor(){this.port={postMessage:m=>messages.push(m)};}},
  registerProcessor:(_,ctor)=>{Proc=ctor;}};
vm.runInNewContext(fs.readFileSync(new URL("../or-phrase-worklet.js",import.meta.url),"utf8"),sandbox);
const obs=new Proc(),total=sr*11+128,cap=sr*10,ii=stereo(total);
const packet=m=>obs.port.onmessage({data:m});
packet({type:"arm",scope:"source",pcm:new Float32Array(cap*4)});packet({type:"freeze"});assert.equal(messages.pop().type,"short");
for(let k=0;k<total;k+=128){
  const size=Math.min(128,total-k),a=ii.map(row=>row.subarray(k,k+size)),b=a.map(row=>row.map(v=>v*.5));
  const silent=new Float32Array(size);sandbox.currentFrame=k;obs.process([a,b],[[silent]]);
  assert(silent.every(v=>v===0));
}
packet({type:"freeze"});const snap=messages.pop();
assert.equal(snap.used,cap);assert.equal(snap.endFrame,total);assert.equal(snap.startFrame,total-cap);
const arr=unpack(snap.pcm,snap.used,snap.pos);
for(let c=0;c<2;c++){
  assert.deepEqual(arr[c],ii[c].subarray(total-cap));
  assert(arr[c+2].every((v,i)=>v===arr[c][i]*.5));
}
const block=wavBytes(arr[0],arr[1],sr);const dv=new DataView(block);
assert.equal(dv.getUint32(24,true),sr);assert.equal(dv.getUint16(20,true),3);
assert.equal(dv.getUint32(52,true),cap*8);
for(const i of [0,1,663,cap-1]){
  assert.equal(dv.getFloat32(56+i*8,true),arr[0][i]);
  assert.equal(dv.getFloat32(60+i*8,true),arr[1][i]);
}
assert(messages.filter(m=>m.type==="meter").length>=40);
console.log("paired capture PASS · 10-second wrap · float WAV · known lag "+delay+" · ambiguous, silence, independent, changing delays rejected");
