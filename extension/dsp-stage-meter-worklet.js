"use strict";
// FIX44 diagnostics: both critical and deep scans are anomaly-armed sidechains.
// Audible output is never routed through this processor; normal playback keeps it disconnected.
// Observer-only worklet. Audible output is never routed through this processor.
const DEFAULT_STAGE_NAMES=["Captured input","Virtual Amp input (upstream DSP)","Virtual Amp output","Limiter output","Stereo Recovery output","Atomic Sphere input","Final FIR/IIR output","Final guard input","Final output"];
const metric=()=>({peak:0,sum:0,signed:0,samples:0,clipping:0,nanCount:0,infinityCount:0,abnormalCount:0,zeroFrames:0,maxZeroRunFrames:0,zeroRuns4ms:0,zeroRuns8to12ms:0,currentZeroRun:0,stepSq:0,stepSamples:0,maxStep:0,stepGt005:0,stepGt010:0,prev:[]});
function observe(m,x,ch){m.samples++;const a=Math.abs(x);if(a>m.peak)m.peak=a;m.sum+=x*x;m.signed+=x;if(a>=.9999)m.clipping++;if(a>16)m.abnormalCount++;const p=m.prev[ch];if(Number.isFinite(p)){const d=Math.abs(x-p);m.stepSq+=d*d;m.stepSamples++;if(d>m.maxStep)m.maxStep=d;if(d>.05)m.stepGt005++;if(d>.10)m.stepGt010++;}m.prev[ch]=x;}
function nonfinite(m,x){if(Number.isNaN(x))m.nanCount++;else m.infinityCount++;}
function closeZeroRun(m){if(!m.currentZeroRun)return;if(m.currentZeroRun>=sampleRate*.004)m.zeroRuns4ms++;if(m.currentZeroRun>=sampleRate*.008&&m.currentZeroRun<=sampleRate*.012)m.zeroRuns8to12ms++;m.currentZeroRun=0;}
function result(m){return {finite:m.samples?m.nanCount+m.infinityCount===0:null,peak:m.samples?m.peak:null,rms:m.samples?Math.sqrt(m.sum/m.samples):null,dc:m.samples?m.signed/m.samples:null,samples:m.samples,clipping:m.clipping,nanCount:m.nanCount,infinityCount:m.infinityCount,nonFiniteCount:m.nanCount+m.infinityCount,abnormalCount:m.abnormalCount,abnormalAmplitudeThreshold:16,zeroFrames:m.zeroFrames,maxZeroRunFrames:m.maxZeroRunFrames,maxZeroRunMs:m.maxZeroRunFrames*1000/sampleRate,zeroRuns4ms:m.zeroRuns4ms,zeroRuns8to12ms:m.zeroRuns8to12ms,stepRms:m.stepSamples?Math.sqrt(m.stepSq/m.stepSamples):null,maxStep:m.maxStep,stepGt005:m.stepGt005,stepGt010:m.stepGt010};}
class YurikaDspStageMeter extends AudioWorkletProcessor {
  constructor(options){
    super();const p=options?.processorOptions||{};
    this.names=Array.isArray(p.stageNames)&&p.stageNames.length?p.stageNames.map(String):DEFAULT_STAGE_NAMES;
    this.stride=Math.max(1,Math.min(128,Number(p.sampleStride)||32));this.sparse=p.sparseScan!==false;this.rows=this.names.map(metric);this.frames=0;this.frame=0;this.reported=false;this.healthyFrames=0;this.reportEveryFrames=809*128;
    this.port.onmessage=e=>{const m=e.data||{};if(m.type==="meter-reset"){for(const row of this.rows){const prev=row.prev;Object.assign(row,metric());row.prev=prev;}this.frames=0;this.reported=false;this.healthyFrames=0;}};
  }
  process(inputs,outputs){
    const frames=outputs[0]?.[0]?.length||128,base=typeof currentFrame==="number"?currentFrame:this.frame;
    for(const channel of outputs[0]||[])channel.fill(0);let first=null;
    const step=this.sparse?this.stride:1;
    for(let i=0;i<this.names.length;i++){
      const m=this.rows[i],channels=inputs[i]||[];
      for(let f=0;f<frames;f+=step){
        let allZero=channels.length>0;
        for(let ch=0;ch<channels.length;ch++){
          const x=channels[ch][f];
          if(Number.isFinite(x)&&Math.abs(x)>1e-9)allZero=false;
          if(!Number.isFinite(x)){nonfinite(m,x);if(!first||i<first.stageOrder||i===first.stageOrder&&base+f<first.frame)first={stage:this.names[i],stageOrder:i,frame:base+f,channel:ch,reason:"non-finite sample",nonFiniteCount:1};continue;}
          observe(m,x,ch);
        }
        if(allZero){m.zeroFrames+=step;m.currentZeroRun+=step;if(m.currentZeroRun>m.maxZeroRunFrames)m.maxZeroRunFrames=m.currentZeroRun;}else closeZeroRun(m);
      }
    }
    if(first){this.healthyFrames=0;if(!this.reported){this.reported=true;this.port.postMessage({type:"stage-fault",...first,observation:`sampled FIX44 anomaly boundary / stride ${this.stride}`});}}
    else{this.healthyFrames+=frames;if(this.healthyFrames>=sampleRate*.25)this.reported=false;}
    this.frames+=frames;this.frame+=frames;
    if(this.frames>=this.reportEveryFrames){
      const stages={};let anomalyStage=null,anomalyStats=null;
      for(let i=0;i<this.names.length;i++){
        const r=result(this.rows[i]);stages[this.names[i]]=r;
        if(anomalyStage===null&&(Number(r.nonFiniteCount||0)>0||Number(r.zeroRuns8to12ms||0)>0)){anomalyStage=this.names[i];anomalyStats=r;}
      }
      this.port.postMessage({type:"stage-stats",frame:base+frames,sampleStride:this.stride,sparseScan:this.sparse,stages});
      if(anomalyStage!==null)this.port.postMessage({type:"stage-anomaly",stage:anomalyStage,stats:anomalyStats,reason:Number(anomalyStats.nonFiniteCount||0)>0?"non-finite":"8-12ms-zero"});
      for(let i=0;i<this.rows.length;i++){const row=this.rows[i],zero=row.currentZeroRun,prev=row.prev,fresh=metric();for(const k in fresh)row[k]=fresh[k];row.currentZeroRun=zero;row.prev=prev;}this.frames=0;
    }
    return true;
  }
}
registerProcessor("yurika-dsp-stage-meter",YurikaDspStageMeter);
