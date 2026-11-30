"use strict";
(() => {
  const contexts=new WeakMap();
  const hostNow=()=>{const p=globalThis.performance;return p&&typeof p.now==="function"?p.now():Date.now();};
  async function prepare(ctx){
    if(!ctx?.audioWorklet)throw new Error("AudioWorklet unavailable");
    if(contexts.has(ctx))return contexts.get(ctx);
    const task=(async()=>{await ctx.audioWorklet.addModule(chrome.runtime.getURL("ai-hires-worklet.js"));const res=await fetch(chrome.runtime.getURL("hires-hybrid-core.wasm"));if(!res.ok)throw new Error("AI WASM fetch failed");const bytes=await res.arrayBuffer();const wasmModule=await WebAssembly.compile(bytes);return {wasmModule,wasmBytes:bytes.byteLength};})();
    contexts.set(ctx,task);try{return await task;}catch(e){contexts.delete(ctx);throw e;}
  }
  function fade(param,value,ctx){try{if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(ctx.currentTime);else{const held=param.value;param.cancelScheduledValues(ctx.currentTime);param.setValueAtTime(held,ctx.currentTime);}param.linearRampToValueAtTime(value,ctx.currentTime+.012);}catch{param.value=value;}}
  async function createStage(ctx,input,channels=2,settings={}){
    const bypass=ctx.createGain(),output=ctx.createGain(),processed=ctx.createGain();bypass.gain.value=1;processed.gain.value=0;input.connect(bypass);bypass.connect(output);processed.connect(output);const stage={ctx,bypass,processed,processorFailed:false,available:false,backend:"bypass",error:null,input,output,node:null,enabled:false,enabledSinceMs:null,amount:0,runtime:{},algorithmicLatencyFrames:0,lastRuntimeMessageMs:null,lastProbeMessageMs:null,detectorEpoch:0,detectorError:null};
    try{const prepared=await prepare(ctx);const wasmModule=prepared?.wasmModule||prepared;stage.wasmBytes=Number(prepared?.wasmBytes)||null;const count=Math.max(1,Math.min(2,Number(channels)||2));const node=new AudioWorkletNode(ctx,"yurika-ai-hires",{numberOfInputs:1,numberOfOutputs:1,channelCount:count,outputChannelCount:[count],channelCountMode:"explicit",channelInterpretation:"speakers",processorOptions:{wasmModule}});
      input.connect(node);node.connect(processed);bypass.gain.value=0;processed.gain.value=1;stage.node=node;stage.available=true;stage.backend="density-control+cpp-wasm-ai+dart-hierarchy-v2.2+augmented-controller-v6";stage.detector=globalThis.YurikaDartDetectorRuntime?.create?.()||null;stage.detectorState={l1:0.5,l2:0.5,l3:0.5,objects:[{index:1,score:0.5,weight:1/3,role:"micro"},{index:2,score:0.5,weight:1/3,role:"local"},{index:3,score:0.5,weight:1/3,role:"context"}],hierarchyWeights:{l1:1/3,l2:1/3,l3:1/3},dominantIndex:2,dominantMargin:0,confidence:0,sequence:0,source:"fallback"};
      node.onprocessorerror=()=>{if(stage.processorFailed)return;stage.processorFailed=true;stage.available=false;stage.enabled=false;stage.detectorEpoch++;stage.error="Hi-Res AudioWorklet processor failed; clean audio retained";stage.runtime={active:false,faultBypass:true,hostProcessorBypass:true,faultReason:stage.error};fade(processed.gain,0,ctx);fade(bypass.gain,1,ctx);};
      node.port.onmessage=(event)=>{if(stage.processorFailed)return;let d=event?.data||{};if(ArrayBuffer.isView(d)&&d.length>=9)d={type:"ai-hires-probe",rms:d[0],peak:d[1],diffRms:d[2],zeroCrossRate:d[3],sideRatio:d[4],frames:d[5],featureFrames:d[5],elapsedFrames:d[6],sampleRate:d[7],detectorEpoch:d[8]};if(d.type==="ai-hires-fault"){if(d.detectorEpoch!=null&&d.detectorEpoch!==stage.detectorEpoch)return;stage.error=String(d.error||"Hi-Res audio fault");stage.runtime={...stage.runtime,active:false,faultBypass:true,faultReason:stage.error};return;}if(d.type==="ai-hires-runtime"){if(d.detectorEpoch!=null&&d.detectorEpoch!==stage.detectorEpoch)return;stage.runtime={...d};stage.lastRuntimeMessageMs=hostNow();return;}if(d.type==="ai-hires-probe"&&stage.detector){if(d.detectorEpoch!=null&&d.detectorEpoch!==stage.detectorEpoch)return;stage.lastProbeMessageMs=hostNow();try{const packet=stage.detector.process(d)||null;if(packet){stage.detectorError=null;stage.detectorState={...packet};node.port.postMessage({type:"detector-state",...packet,detectorEpoch:stage.detectorEpoch});}}catch(e){stage.detectorError=String(e?.message||e);}}};
      apply(stage,settings,true);return {output,stage};
    }catch(error){stage.error=String(error?.message||error);bypass.gain.value=1;processed.gain.value=0;return {output,stage};}
  }
  function apply(stage,settings={},reset=false){
    if(!stage)return;
    const nextEnabled=Boolean(settings.aiHiResEnabled)&&stage.available;
    const nextAmount=Math.max(0,Math.min(100,Number(settings.aiHiResAmount??40)||0))/100;
    const restartDetector=Boolean(reset||nextEnabled!==stage.enabled||((nextAmount>0)!==(stage.amount>0)));
    if(restartDetector){
      stage.detectorEpoch=(Number(stage.detectorEpoch)||0)+1;
      try{stage.detector?.reset?.();stage.detectorError=null;}catch(e){stage.detectorError=String(e?.message||e);}stage.detectorState=null;
      stage.enabledSinceMs=nextEnabled?hostNow():null;
      stage.lastRuntimeMessageMs=null;stage.lastProbeMessageMs=null;stage.runtime={};
      if(stage.available)stage.error=null;
    }
    stage.enabled=nextEnabled;stage.amount=nextAmount;
    stage.node?.port?.postMessage({type:"config",enabled:stage.enabled,amount:stage.amount,reset:restartDetector,detectorEpoch:stage.detectorEpoch,probeEveryBlocks:17});
  }
  function ctxRate(stage){return Number(stage?.ctx?.sampleRate||stage?.node?.context?.sampleRate||96000)||96000;}
  function snapshot(stage){if(!stage)return null;const rt=stage.runtime||{},now=hostNow(),last=Math.max(Number(stage.lastRuntimeMessageMs)||0,Number(stage.lastProbeMessageMs)||0),heartbeatBase=last>0?last:(Number(stage.enabledSinceMs)||0),hostHeartbeatAgeMs=heartbeatBase>0?Math.max(0,now-heartbeatBase):null,hostHeartbeatStale=Boolean(stage.enabled&&heartbeatBase>0&&hostHeartbeatAgeMs>1500);return {available:Boolean(stage.available),enabled:Boolean(stage.enabled),backend:stage.backend,error:stage.error||null,amount:Number(stage.amount||0),algorithmicLatencyFrames:0,algorithmicLatencyMs:0,hostHeartbeatMonitor:"message-liveness-only",hostHeartbeatAgeMs,hostHeartbeatStale,hostProbeAgeMs:stage.lastProbeMessageMs!=null?Math.max(0,now-stage.lastProbeMessageMs):(stage.enabledSinceMs!=null?Math.max(0,now-stage.enabledSinceMs):null),hostProbeStale:Boolean(stage.enabled&&stage.amount>0&&rt.active!==false&&now-(stage.lastProbeMessageMs??stage.enabledSinceMs??now)>1500),detectorError:stage.detectorError||null,detectorEpoch:stage.detectorEpoch||0,model:"cpp-wasm-density-bwe-perceptual-sr-v3.7.3",numericDesign:"density closed-loop + MATLAB coefficients -> C++/Wasm",wasmBytes:stage.wasmBytes||null,contextSampleRate:ctxRate(stage),hierarchy:"Dart v2.2 L1/L2/L3 temporal detector -> runtime-aligned Soft Sound Objects -> 60-coefficient controller -> C++/Wasm SR+BWE",params:697,controllerParams:60,modelBytes:2788,receptiveFieldFrames:11,receptiveFieldMs:1000*11/Math.max(1,ctxRate(stage)),detectorSource:"Dart v2.2 rate-aware rule detector (separate feature/elapsed frames; no AI); controller learned from runtime-aligned and original synthetic TXT corpora",detector:stage.detectorState||null,sourceBandwidthRecoveredGuaranteed:false,generatedBandwidthExtension:Boolean((rt?.bweRateSupported) ?? (ctxRate(stage)>=88200&&ctxRate(stage)<=100000)),...rt};}
  globalThis.YurikaAiHiRes=Object.freeze({createStage,apply,snapshot});
})();
