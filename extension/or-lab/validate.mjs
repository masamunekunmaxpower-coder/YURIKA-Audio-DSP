// node or-lab/validate.mjs [directory of 48 kHz stereo .f32 fixtures] [JSON output]
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";
import {fixture} from "./stimuli.mjs";
import {SourceResonator} from "../or-source-model.mjs";

const results={build:"FIX79",scope:"Source-model stage. Benchmarks used during development, with test pitches and phrases distinct from training. Activation time and signal change only.",rates:[],developmentFixtures:[]};
function score(l,r,rate,mode,film=0) {
  const model=new SourceResonator(rate);
  let v=0,p=0,ref=0,diff=0,max=0,lpeak=0,rpeak=0,mouth=0,active=0,af0=[];
  const times=[];
  for(let k=0;k<l.length;k+=128){
    const begin=performance.now(),end=Math.min(k+128,l.length);
    for(let i=k;i<end;i++) {
      model.sample(l[i],r[i],mode,.26,film);
      const dl=model.outL,dr=model.outR;assert(Number.isFinite(dl+dr));
      max=Math.max(max,Math.abs(l[i]+dl),Math.abs(r[i]+dr));lpeak=Math.max(lpeak,Math.abs(dl));rpeak=Math.max(rpeak,Math.abs(dr));
      ref+=l[i]**2+r[i]**2;diff+=dl*dl+dr*dr;v+=model.voice>.05;p+=model.pluck>.05;
      if((i&255)===0 && model.voice>.1)af0.push(model.analysis.hz);
      active+=model.voice>.05 || model.pluck>.05;
    }
    times.push(performance.now()-begin);
  }
  mouth=model.energyMouth;
  times.sort((a,b)=>a-b);af0=af0.sort((a,b)=>a-b);
  return {frames:l.length,voicePercent:100*v/l.length,pluckPercent:100*p/l.length,activePercent:100*active/l.length,
    addedDb:diff>0&&ref>0?10*Math.log10(diff/ref):null,peak:max,lpeak,rpeak,
    pitchMedianHz:af0.length?af0[Math.floor(af0.length/2)]:null,oralEvents:model.oralEvents,oralDriveEnergy:mouth,
    p99ms:times[Math.min(times.length-1,Math.floor(times.length*.99))]};
}

for(const rate of [44100,48000,96000]){
  const voice=fixture("vowel",2395,rate,.8,{f0:183}),pluck=fixture("pluck",1421,rate,.6,{f0:196});
  const v=score(voice,voice,rate,"voice"),g=score(pluck,pluck,rate,"pluck");
  assert(v.voicePercent>22 && v.pluckPercent===0 && Math.abs(v.pitchMedianHz-183)<6,JSON.stringify(v));
  assert(g.pluckPercent>25 && g.voicePercent===0 && g.peak<1,JSON.stringify(g));
  const anti=score(voice,voice.map(x=>-x),rate,"auto"),quiet=score(new Float32Array(rate/2),new Float32Array(rate/2),rate,"auto");
  for(const result of [anti,quiet])assert.equal(result.lpeak,0);
  const sine=Float32Array.from({length:Math.floor(rate*.65)},(_,i)=>.2*Math.sin(2*Math.PI*i*362/rate));
  const tone=score(sine,sine,rate,"auto");assert(tone.lpeak<.002,JSON.stringify(tone));
  const noise=fixture("sibilant",3792,rate,.5);
  const sib=score(noise,noise,rate,"auto",1);assert(sib.lpeak<.001);
  // Short closures in a previously tracked vowel release the optional oral film.
  const gap=voice.slice();
  for(let i=Math.round(.31*rate);i<Math.round(.376*rate);i++)gap[i]=0;
  const wet=score(gap,gap,rate,"voice",1),dry=score(gap,gap,rate,"voice",0);
  assert(wet.oralEvents>=1&&wet.oralDriveEnergy>0,JSON.stringify(wet));assert.equal(dry.oralDriveEnergy,0);
  results.rates.push({rate,vowel:v,pluck:g,sine:tone,sibilant:sib,antiPhaseDeltaPeak:anti.lpeak,oralReleases:wet.oralEvents,oralDriveEnergy:wet.oralDriveEnergy});
}
if(process.argv[2]){
  for(const name of fs.readdirSync(process.argv[2]).filter(x=>x.endsWith(".f32")).sort()){
    const b=fs.readFileSync(path.join(process.argv[2],name)),n=b.length/8;
    const l=new Float32Array(n),r=new Float32Array(n);let pk=1e-6;
    for(let i=0;i<n;i++){l[i]=b.readFloatLE(i*8);r[i]=b.readFloatLE(i*8+4);pk=Math.max(pk,Math.abs(l[i]),Math.abs(r[i]));}
    for(let i=0;i<n;i++){l[i]*=.45/pk;r[i]*=.45/pk;}
    const metrics=score(l,r,48000,"auto");
    results.developmentFixtures.push({name,mode:"auto",...metrics});
  }
}
if(process.argv[3])fs.writeFileSync(process.argv[3],JSON.stringify(results,null,2)+"\n");
console.log(JSON.stringify(results,null,2));
