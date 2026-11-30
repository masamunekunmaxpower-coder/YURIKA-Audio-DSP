"use strict";
const AUDIO_QUANTUM_FRAMES=128,DEADLINE_MS=AUDIO_QUANTUM_FRAMES/sampleRate*1000;
const SR_MIN=44100,SR_MAX=100000,BWE_MIN=88200,BWE_MAX=100000;
const SOFT_BUDGET_MS=Math.min(0.62,DEADLINE_MS*0.58),HARD_BUDGET_MS=Math.min(1.02,DEADLINE_MS*0.80);
class YurikaAiHiResProcessor extends AudioWorkletProcessor{
  constructor(options){
    super();
    this.enabled=false;this.amount=0.4;this.runtimeBypass=false;this.runtimeBypassReason="none";this.faultBypass=false;this.faultCount=0;this.faultReason=null;this.warmupRemaining=128;this.slowBlocks=0;
    this.blocks=0;this.reportEvery=449;this.probeBlock=0;this.probeEvery=17;this.probeElapsedFrames=0;this.detectorEpoch=0;
    this.lastMs=null;this.emaMs=null;this.maxMs=0;this.detectorAgeBlocks=0;this.timingMonitorSupported=Boolean(globalThis.performance&&typeof globalThis.performance.now==="function");this.probePacket=new Float64Array(9);
    this.detector={l1:0.5,l2:0.5,l3:0.5,confidence:0,sequence:0,objects:[{index:1,score:0.5},{index:2,score:0.5},{index:3,score:0.5}],hierarchyWeights:{l1:1/3,l2:1/3,l3:1/3},dominantIndex:2,dominantMargin:0};
    this.wasm=null;this.exp=null;this.memory=null;this.inPtr=0;this.outPtr=0;this.inView=null;this.outView=null;
    try{
      const mod=options?.processorOptions?.wasmModule;
      if(mod){this.wasm=new WebAssembly.Instance(mod,{});this.exp=this.wasm.exports;this.memory=this.exp.memory;this.inPtr=this.exp.yurika_input();this.outPtr=this.exp.yurika_output();this._refreshViews();this.exp.yurika_reset(sampleRate);if(this.exp.yurika_set_branch_mask)this.exp.yurika_set_branch_mask((sampleRate>=BWE_MIN&&sampleRate<=BWE_MAX)?7:3);this.wasmReady=true;}else this.wasmReady=false;
    }catch(_e){this.wasmReady=false;this._fault(String(_e?.message||_e));}
    this.port.onmessage=(event)=>{try{const d=event?.data||{};
      if(d.type==="detector-state"){
        if(d.detectorEpoch!=null&&d.detectorEpoch!==this.detectorEpoch)return;
        const clip=v=>Math.max(0,Math.min(1,Number(v)||0));
        let l1=clip(d.l1),l2=clip(d.l2),l3=clip(d.l3);
        if(Array.isArray(d.objects))for(const o of d.objects){const idx=Number(o?.index),score=clip(o?.score);if(idx===1)l1=score;else if(idx===2)l2=score;else if(idx===3)l3=score;}
        const c=clip(d.confidence),hw=d.hierarchyWeights||{};let w1=clip(hw.l1),w2=clip(hw.l2),w3=clip(hw.l3),ws=w1+w2+w3;if(ws<1e-6){w1=w2=w3=1/3}else{w1/=ws;w2/=ws;w3/=ws;}const softObjects=Array.isArray(d.softObjects)?d.softObjects.slice(0,4):[];this.detector={l1,l2,l3,confidence:c,sequence:Number(d.sequence)||0,objects:d.objects||[{index:1,score:l1},{index:2,score:l2},{index:3,score:l3}],hierarchyWeights:{l1:w1,l2:w2,l3:w3},dominantIndex:Number(d.dominantIndex)||2,dominantMargin:clip(d.dominantMargin),softObjects};
        this.detectorAgeBlocks=0;if(this.exp&&!this.faultBypass){this.exp.yurika_set_detector(l1,l2,l3,c);if(this.exp.yurika_set_hierarchy_weights)this.exp.yurika_set_hierarchy_weights(w1,w2,w3,c);this.exp.yurika_clear_objects();const typeMap={tonal:0,transient:1,texture:2,ambience:3};for(let i=0;i<softObjects.length;i++){const o=softObjects[i]||{},h=o.hierarchy||{};this.exp.yurika_set_object(i,typeMap[o.type]??2,clip(o.energy),clip(o.confidence),clip(h.l1),clip(h.l2),clip(h.l3));}this.exp.yurika_commit_objects(softObjects.length);}return;
      }
      if(d.type!=="config")return;if(Number.isSafeInteger(d.detectorEpoch))this.detectorEpoch=d.detectorEpoch;const was=this.enabled;this.enabled=d.enabled===true;this.amount=Math.max(0,Math.min(1,Number(d.amount??this.amount)||0));
      if(this.exp&&!this.faultBypass)this.exp.yurika_set_amount(this.amount);
      if(Number.isFinite(Number(d.reportEveryBlocks)))this.reportEvery=Math.max(16,Math.min(512,Number(d.reportEveryBlocks)|0));
      if(Number.isFinite(Number(d.probeEveryBlocks)))this.probeEvery=Math.max(2,Math.min(64,Number(d.probeEveryBlocks)|0));
      if((!was&&this.enabled)||d.reset===true)this._resetRuntime();
    }catch(error){this._fault(String(error?.message||error));}};
  }
  _refreshViews(){if(!this.memory)return;this.inView=new Float32Array(this.memory.buffer,this.inPtr,512);this.outView=new Float32Array(this.memory.buffer,this.outPtr,512);}
  _resetRuntime(){this.runtimeBypass=false;this.runtimeBypassReason="none";this.faultBypass=!this.wasmReady;if(this.wasmReady)this.faultReason=null;this.warmupRemaining=128;this.slowBlocks=0;this.lastMs=null;this.emaMs=null;this.maxMs=0;this.detectorAgeBlocks=0;this.probeBlock=0;this.probeElapsedFrames=0;this.timingMonitorSupported=Boolean(globalThis.performance&&typeof globalThis.performance.now==="function");this.detector={l1:0.5,l2:0.5,l3:0.5,confidence:0,sequence:0,objects:[],softObjects:[],hierarchyWeights:{l1:1/3,l2:1/3,l3:1/3},dominantIndex:2,dominantMargin:0};if(this.exp){this.exp.yurika_reset(sampleRate);if(this.exp.yurika_set_branch_mask)this.exp.yurika_set_branch_mask((sampleRate>=BWE_MIN&&sampleRate<=BWE_MAX)?7:3);this.exp.yurika_set_amount(this.amount);}}
  _fault(message){if(this.faultBypass)return;this.faultBypass=true;this.faultCount++;this.faultReason=String(message);this.port.postMessage({type:"ai-hires-fault",detectorEpoch:this.detectorEpoch,error:this.faultReason});}
  _copyBypass(inL,inR,outL,outR,frames){for(let i=0;i<frames;i++){const l=Number.isFinite(inL?.[i])?inL[i]:0,r=Number.isFinite(inR?.[i])?inR[i]:l;if(outL)outL[i]=l;if(outR)outR[i]=r;}}
  _crossfadeToBypass(inL,inR,outL,outR,frames){const n=Math.max(1,frames-1);for(let i=0;i<frames;i++){const a=i/n,l=Number.isFinite(inL?.[i])?inL[i]:0,r=Number.isFinite(inR?.[i])?inR[i]:l;if(outL){const y=Number.isFinite(outL[i])?outL[i]:l;outL[i]=y*(1-a)+l*a;}if(outR){const y=Number.isFinite(outR[i])?outR[i]:r;outR[i]=y*(1-a)+r*a;}}}
  _emitProbe(featureFrames){this.probeElapsedFrames+=Math.max(1,Number(featureFrames)||AUDIO_QUANTUM_FRAMES);this.probeBlock=(this.probeBlock+1)%this.probeEvery;if(this.probeBlock!==0||!this.exp)return;const elapsedFrames=this.probeElapsedFrames;this.probeElapsedFrames=0;const p=this.probePacket;p[0]=this.exp.yurika_probe_rms();p[1]=this.exp.yurika_probe_peak();p[2]=this.exp.yurika_probe_diff_rms();p[3]=this.exp.yurika_probe_zcr();p[4]=this.exp.yurika_probe_side_ratio();p[5]=featureFrames;p[6]=elapsedFrames;p[7]=sampleRate;p[8]=this.detectorEpoch;this.port.postMessage(p);}
  process(inputs,outputs){const input=inputs[0]||[],output=outputs[0]||[];const inL=input[0],inR=input[1]||input[0],outL=output[0],outR=output[1]||output[0];const frames=outL?.length||outR?.length||128;if(!outL&&!outR)return true;
    const srRateSupported=sampleRate>=SR_MIN&&sampleRate<=SR_MAX;
    const bweRateSupported=sampleRate>=BWE_MIN&&sampleRate<=BWE_MAX;
    const rateSupported=srRateSupported;
    const active=this.enabled&&srRateSupported&&this.wasmReady&&!this.runtimeBypass&&!this.faultBypass&&this.amount>0;
    try{this.detectorAgeBlocks++;if(this.detectorAgeBlocks>1500){this.detector.l1+=(0.5-this.detector.l1)*0.01;this.detector.l2+=(0.5-this.detector.l2)*0.01;this.detector.l3+=(0.5-this.detector.l3)*0.01;this.detector.confidence*=0.99;const hw=this.detector.hierarchyWeights||(this.detector.hierarchyWeights={l1:1/3,l2:1/3,l3:1/3});hw.l1+=(1/3-hw.l1)*0.01;hw.l2+=(1/3-hw.l2)*0.01;hw.l3+=(1/3-hw.l3)*0.01;if(this.exp&&!this.faultBypass){this.exp.yurika_set_detector(this.detector.l1,this.detector.l2,this.detector.l3,this.detector.confidence);if(this.exp.yurika_set_hierarchy_weights)this.exp.yurika_set_hierarchy_weights(hw.l1,hw.l2,hw.l3,this.detector.confidence);this.exp.yurika_clear_objects();this.exp.yurika_commit_objects(0);}}
    }catch(error){this._fault(String(error?.message||error));}
    if(!active||this.faultBypass){this._copyBypass(inL,inR,outL,outR,frames);}else{
      const perf=globalThis.performance;let timingSupported=Boolean(perf&&typeof perf.now==="function"),t0=NaN;if(timingSupported){try{t0=perf.now();timingSupported=Number.isFinite(t0);}catch(_e){timingSupported=false;}}this.timingMonitorSupported=timingSupported;if(!timingSupported){this.lastMs=null;this.emaMs=null;this.maxMs=0;this.slowBlocks=0;}
      try{
        if(this.inView.buffer!==this.memory.buffer)this._refreshViews();const channels=input[1]?2:1;
        for(let i=0;i<frames;i++){const l=Number.isFinite(inL?.[i])?inL[i]:0,r=Number.isFinite(inR?.[i])?inR[i]:l;this.inView[i*2]=l;this.inView[i*2+1]=r;}
        this.exp.yurika_process(frames,channels);
        for(let i=0;i<frames;i++){
          const l=this.outView[i*2],r=this.outView[i*2+1];
          if(!Number.isFinite(l)||!Number.isFinite(r))throw Error("Hi-Res WASM produced non-finite audio");
          if(outL)outL[i]=l;if(outR)outR[i]=r;
        }
        if(this.exp.yurika_nonfinite_count()>0)throw Error("Hi-Res WASM reported non-finite state");
        this._emitProbe(frames);
      }catch(_e){this._fault(String(_e?.message||_e));this._copyBypass(inL,inR,outL,outR,frames);}
      if(Number.isFinite(t0)){let t1=NaN;try{t1=perf.now();}catch(_e){}if(Number.isFinite(t1)){const ms=Math.max(0,t1-t0);this.lastMs=ms;this.emaMs=this.emaMs==null?ms:this.emaMs*0.92+ms*0.08;if(ms>this.maxMs)this.maxMs=ms;if(this.warmupRemaining>0){this.warmupRemaining--;this.slowBlocks=0;}else{if(ms>HARD_BUDGET_MS)this.slowBlocks++;else this.slowBlocks=Math.max(0,this.slowBlocks-1);if(this.slowBlocks>=6){this._crossfadeToBypass(inL,inR,outL,outR,frames);this.runtimeBypass=true;this.runtimeBypassReason="deadline-pressure";}}}else{this.timingMonitorSupported=false;this.lastMs=null;this.emaMs=null;this.maxMs=0;this.slowBlocks=0;}}
    }
    this.blocks++;
    if(this.blocks>=this.reportEvery){
      this.blocks=0;
      const e=this.exp;
      const read=(name,args=[])=>{try{return e&&typeof e[name]==="function"?e[name](...args):0;}catch(_err){return 0;}};
      const branchMask=read("yurika_branch_mask");
      const density=e?{
        macro:read("yurika_macro_density"),
        resolution:{measured:read("yurika_resolution_density"),target:read("yurika_resolution_target_density"),deficit:read("yurika_resolution_density_deficit"),boost:read("yurika_resolution_density_boost")},
        bandwidth:{source:read("yurika_bandwidth_source_density"),target:read("yurika_bandwidth_target_density"),generated:read("yurika_bandwidth_generated_density"),deficit:read("yurika_bandwidth_density_deficit"),boost:read("yurika_bandwidth_density_boost"),nativeProtect:read("yurika_native_protect")}
      }:null;
      const branches=e?{
        mask:branchMask,learned:Boolean(branchMask&1),sr:Boolean(branchMask&2),bwe:Boolean(branchMask&4),
        learnedRms:read("yurika_branch_rms",[0]),srRms:read("yurika_branch_rms",[1]),bweRms:read("yurika_branch_rms",[2]),injectionRms:read("yurika_injection_rms")
      }:null;
      this.port.postMessage({
        type:"ai-hires-runtime",detectorEpoch:this.detectorEpoch,enabled:this.enabled,active:active&&!this.runtimeBypass&&!this.faultBypass,
        sampleRate,rateSupported,srRateSupported,bweRateSupported,wasmReady:Boolean(this.wasmReady),certifiedSampleRate:"SR 44.1-100 kHz / BWE 88.2-100 kHz (96 kHz target)",
        model:"cpp-wasm-density-bwe-perceptual-sr-v3.7.3",controller:"augmented-audio-bwe-sr-controller-v6",
        numericDesign:"causal macro/micro density closed-loop SR + source/upper-band density BWE -> C++/Wasm",
        params:697,controllerParams:60,modelBytes:2788,algorithmicLatencyFrames:0,
        deadlineMs:DEADLINE_MS,softBudgetMs:SOFT_BUDGET_MS,hardBudgetMs:HARD_BUDGET_MS,lastProcessMs:this.lastMs,emaProcessMs:this.emaMs,maxProcessMs:this.maxMs,
        loadBypass:this.runtimeBypass,loadBypassReason:this.runtimeBypassReason,faultBypass:this.faultBypass,faultCount:this.faultCount,faultReason:this.faultReason,
        timingMonitorSupported:this.timingMonitorSupported,timingMonitor:this.timingMonitorSupported?"performance.now":"unavailable",
        deadlineGuardActive:Boolean(this.timingMonitorSupported&&this.enabled&&srRateSupported&&this.wasmReady&&!this.runtimeBypass&&!this.faultBypass&&this.amount>0),
        probeEveryBlocks:this.probeEvery,probeElapsedFrames:this.probeElapsedFrames,
        detector:{kind:"dart-soft-object-detector-v2.2",...this.detector,ageBlocks:this.detectorAgeBlocks},
        strategy:e?{harmonic:read("yurika_strategy",[0]),transient:read("yurika_strategy",[1]),texture:read("yurika_strategy",[2]),ambience:read("yurika_strategy",[3]),confidence:read("yurika_strategy_confidence"),bweDrive:read("yurika_bwe_drive"),srDrive:read("yurika_sr_drive"),nativeHfRatio:read("yurika_native_hf_ratio"),objectCount:read("yurika_object_count"),hierarchy:typeof e.yurika_hierarchy_weight==="function"?{l1:read("yurika_hierarchy_weight",[0]),l2:read("yurika_hierarchy_weight",[1]),l3:read("yurika_hierarchy_weight",[2]),confidence:read("yurika_hierarchy_confidence")}:null}:null,
        density,branches,sourceBandwidthRecoveredGuaranteed:false,generatedBandwidthExtension:Boolean(bweRateSupported),bweBypassReason:bweRateSupported?"none":"sample-rate",
        outputRateCaveat:"AudioContext rate is observable; OS/device shared-mode sample rate is outside Web Audio diagnostics."
      });
      this.maxMs=0;
    }
    return true;
  }
}
registerProcessor("yurika-ai-hires",YurikaAiHiResProcessor);
