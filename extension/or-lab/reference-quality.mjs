// Compare the added OR branch against a known clean reference, with and without
// accompaniment. All variants derive from the same performance and sample clock.
import fs from "node:fs";
import assert from "node:assert/strict";
import {SourceResonator,toneAmount} from "../or-source-model.mjs";
import {fixture} from "./stimuli.mjs";

const rate=48000, duration=.82, perClass=12;
const median=values=>{const a=[...values].sort((x,y)=>x-y);return (a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2;};
function referenceMetrics(ref,test) {
  let rr=0,xx=0,rx=0;
  for(let i=0;i<ref.length;i++){rr+=ref[i]**2;xx+=test[i]**2;rx+=ref[i]*test[i];}
  const alpha=rx/rr;
  let error=0;
  for(let i=0;i<ref.length;i++)error+=(test[i]-alpha*ref[i])**2;
  return 10*Math.log10(Math.max(1e-18,alpha*alpha*rr)/Math.max(1e-18,error));
}
function run(kind,withBacking,condition,tone) {
  const scores=[];
  for(let j=0;j<perClass;j++) {
    const seed=(condition==="dull"?730567:584293)+j*1879,f0=(condition==="dull"?129:154)+j*14.6;
    const ref=fixture(kind,seed,rate,duration,{f0});
    const dry=new Float32Array(ref.length),wet=new Float32Array(ref.length);
    const pl=fixture("pluck",seed+91,rate,duration,{f0:118.7}),pad=fixture("chord",seed+51,rate,duration,{f0:97.3});
    const model=new SourceResonator(rate),lp=1-Math.exp(-2*Math.PI*(1200+j*57)/rate);
    const color=toneAmount(tone);
    let low=0,used=0;
    for(let i=0;i<ref.length;i++){
      const clean=ref[i];low+=lp*(clean-low);
      // Test opposite colorations. Upper partials were attenuated on one set of
      // notes and already boosted on the second set, which uses different seeds.
      const backing=withBacking?.28*pl[i]+.18*pad[i]:0;
      dry[i]=clean+(condition==="dull"?-.65:.35)*(clean-low)+backing;ref[i]=clean+backing;
      model.sample(dry[i],dry[i],kind==="vowel"?"voice":"pluck",.26,0,color);
      wet[i]=dry[i]+model.outL;used+=Math.abs(model.outL)>1e-5;
    }
    const before=referenceMetrics(ref,dry),after=referenceMetrics(ref,wet);
    assert(Number.isFinite(before+after));
    scores.push({seed,f0,beforeSiSdrDb:before,afterSiSdrDb:after,deltaDb:after-before,addedFraction:used/ref.length});
  }
  const delta=scores.map(v=>v.deltaDb);
  return {kind,withBacking,condition,tone,clips:scores.length,medianDeltaDb:median(delta),
    abovePointOne:delta.filter(v=>v>.1).length,belowMinusPointOne:delta.filter(v=>v<-.1).length,
    withinPointOne:delta.filter(v=>Math.abs(v)<=.1).length,examples:scores};
}
const rows=[];
for(const condition of ["dull","bright"])for(const kind of ["vowel","pluck"])
  for(const mix of [false,true])for(const tone of ["neutral","clear","soft"])rows.push(run(kind,mix,condition,tone));
const report={build:"FIX79",metric:"SI-SDR in dB against the clean reference, higher is closer",
  condition:"48 kHz; 12 notes per condition and class; optional additive accompaniment; known dull/bright shelf coloration; isolated added OR stage, OR 40% × model 65%; no mouth film; manual target class and tone setting",
  scope:"Controlled synthetic signals. No listener panel, no assertion of perceived quality.",rows};
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+"\n");
console.table(rows.map(({condition,tone,kind,withBacking,medianDeltaDb,abovePointOne,withinPointOne,belowMinusPointOne})=>
  ({condition,tone,kind,withBacking,medianDb:+medianDeltaDb.toFixed(3),abovePointOne,withinPointOne,belowMinusPointOne})));
