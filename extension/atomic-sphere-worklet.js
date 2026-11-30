import "./atomic-sphere-core.js"; import "./nextgen-spatial-core.js"; import "./nextgen-monitor-core.js"; import "./nextgen-clarity-core.js"; import "./audio-quality-core.js";
const AtomicCore=globalThis.YurikaAtomicCore;
const stageMetric=()=>({samples:0,peak:0,sum:0,clipping:0,nanCount:0,infinityCount:0,abnormalCount:0});
function observeStage(m,x){m.samples++;if(!Number.isFinite(x)){if(Number.isNaN(x))m.nanCount++;else m.infinityCount++;return;}m.peak=Math.max(m.peak,Math.abs(x));m.sum+=x*x;if(Math.abs(x)>=.9999)m.clipping++;if(Math.abs(x)>16)m.abnormalCount++;}
function readStage(m){return {finite:m.samples?m.nanCount+m.infinityCount===0:null,peak:m.samples?m.peak:null,rms:m.samples?Math.sqrt(m.sum/m.samples):null,clipping:m.clipping,nanCount:m.nanCount,infinityCount:m.infinityCount,nonFiniteCount:m.nanCount+m.infinityCount,abnormalCount:m.abnormalCount,samples:m.samples};}
class WasmMatrixConvolver {
  constructor(length,module){
    this.length=length;this.hop=AtomicCore.HOP;this.parts=Math.ceil(length/this.hop);this.stride=this.hop*4;
    this.instance=new WebAssembly.Instance(module,{});this.exp=this.instance.exports;
    if(!this.exp.atomic_init(length))throw Error("Atomic CPU WASM init failed");
    const mem=this.exp.memory.buffer;
    this.upload=new Float32Array(mem,Number(this.exp.atomic_upload_ptr()),4*this.parts*this.stride);
    this.input=new Float32Array(mem,Number(this.exp.atomic_input_ptr()),2*this.hop);
    const op=Number(this.exp.atomic_output_ptr());this.output=[new Float32Array(mem,op,this.hop),new Float32Array(mem,op+this.hop*4,this.hop)];
    this.current=null;this.target=null;this.blend=1;this.fadeBlocks=1;this.version=0;this.prepared=false;this.preparedBlend=1;
  }
  reset(){this.exp.atomic_reset();this.prepared=false;}
  validateSpectra(spectra){
    if(!(spectra instanceof Float32Array)||spectra.length!==4*this.parts*this.stride)throw Error("Invalid atomic FIR spectrum size");
    for(let i=0;i<spectra.length;i++)if(!Number.isFinite(spectra[i]))throw Error("Non-finite atomic FIR spectrum");
  }
  setSpectra(spectra,version=0,fadeBlocks=1,validated=false){
    if(!validated)this.validateSpectra(spectra);
    this.upload.set(spectra);
    this.exp.atomic_commit_spectra(Math.max(1,fadeBlocks|0));
    const had=Boolean(this.target);this.current=this.target||spectra;this.target=spectra;this.blend=had?0:1;this.fadeBlocks=Math.max(1,fadeBlocks|0);this.version=version;this.prepared=false;
  }
  prepare(){
    if(this.prepared)return;
    this.preparedBlend=Math.min(1,this.blend+1/this.fadeBlocks);this.exp.atomic_prepare();this.prepared=true;
  }
  finish(l,r){
    if(!this.prepared)this.prepare();
    this.input.set(l,0);this.input.set(r,this.hop);this.exp.atomic_finish();
    this.blend=this.preparedBlend;if(this.blend===1)this.current=this.target;this.prepared=false;return this.output;
  }
  process(l,r){this.prepare();return this.finish(l,r);}
}
class YurikaAtomicSphereProcessor extends AudioWorkletProcessor {
  constructor(options={}){
    super();const C=AtomicCore;
    this.length=C.kernelLength(sampleRate);
    const wasmModule=options?.processorOptions?.wasmModule;
    try{this.conv=wasmModule?new WasmMatrixConvolver(this.length,wasmModule):new C.MatrixConvolver(this.length);this.cpuConvolverBackend=wasmModule?"wasm-simd-f64-accum":"js-f64";}
    catch(error){this.conv=new C.MatrixConvolver(this.length);this.cpuConvolverBackend="js-f64-fallback";this.port?.postMessage?.({type:"atomic-cpu-backend-warning",error:String(error?.message||error)});}
    this.hop=[new Float32Array(C.HOP),new Float32Array(C.HOP)];this.hopOffset=0;
    this.transportDelay=C.transportDelay?C.transportDelay(sampleRate):C.WET_DELAY;
    this.capacity=C.pow2(this.length+C.GPU_BATCH+this.transportDelay+1);this.mask=this.capacity-1;
    this.inputHistory=[new Float32Array(this.capacity),new Float32Array(this.capacity)];
    // FIX24: keep an unfiltered direct lane at the same transport latency as the FIR field.
    // Atomic ON is therefore one processed wet lane: direct + bounded reflection + crossfeed.
    this.directHistory=[new Float32Array(this.capacity),new Float32Array(this.capacity)];
    this.cpu=[new Float32Array(this.capacity),new Float32Array(this.capacity)];
    this.gpu=[new Float32Array(this.capacity),new Float32Array(this.capacity)];
    this.stamps=new Float64Array(this.capacity);this.stamps.fill(-1);
    this.frame=0;this.runGeneration=0;this.mix=0;this.targetMix=0;this.desiredMix=0;this.gpuEnabled=false;this.enabled=false;this.disposed=false;
    this.nextgenMonitor=globalThis.YurikaNextgenMonitor?new globalThis.YurikaNextgenMonitor.ReferenceMonitor(sampleRate):null;this.nextgenEnabled=false;this.nextgenTransientHold=0;this.nextgenTransientDefers=0;this.nextgenTransientAge=0;
    this.ctc=new C.CrosstalkCancel(sampleRate);this.wetGain=1;this.targetWetGain=1;this.wetEnergy=0;
    // FIX75: bounded, slow RMS Wet/Dry servo, AFTER reflection clarity (not raw FIR).
    this.wetBalanceEnabled=false;this.wetBalanceTargetDb=-40;this.wetBalanceGain=1;this.wetBalanceGoal=1;
    this.wetBalanceMax=10**(18/20);this.wetBalanceSlew=1-Math.exp(-1/(sampleRate*.16));
    this.wetBalanceDryPower=0;this.wetBalanceRawPower=0;this.wetBalanceRawEnergy=0;this.wetBalanceDryEnergy=0;
    this.wetBalanceMeasuredDb=null;this.wetBalanceValidBlocks=0;this.ctcFaultReported=false;this.consecutiveLateGpu=0;
    this.directGain=1;this.targetDirectGain=1;this.crossfeedGain=0;this.targetCrossfeedGain=0;
    this.crossfeedState=[0,0];this.crossfeedAlpha=1-Math.exp(-2*Math.PI*1150/sampleRate);
    // FIX19: CPU/GPU wet lanes are numerically close but not bit-identical.
    // A deadline demotion must not turn that tiny delta into an audible step.
    this.lastWetSourceGpu=false;this.lastCpuWet=[0,0];this.lastGpuWet=[0,0];this.lastGpuAvailable=false;
    this.handoffOffset=[0,0];this.handoffDecay=Math.exp(-1/(.003*sampleRate));
    this.pendingKernels=null;this.audioFaultLatched=false;this.gpuFaultLatched=false;
    this.bootstrapNext=true;this.expectedGpu=new Map();this.deadlineWindow=[];this.deadlineDemotions=0;this.gpuAdoptionIndex=null;this.gpuAdoptionSamples=0;this.gpuAssistState="inactive";this.safetyBypass=false;this.ctcRevision=0;this.settledHops=0;
    // FIX41: benchmark success is only phase 1. Live GPU audio is admitted only after
    // a tiny Worklet<->Worker transport probe proves the real message path fits inside
    // the remaining audio lead. This avoids copying a full FIR history merely to discover
    // that MessagePort delivery takes 16-40 ms on the target browser.
    this.gpuCandidate=false;this.gpuTransportQualified=false;this.gpuProbeSeq=0;this.gpuProbeSent=new Map();this.gpuProbeRows=[];this.gpuProbeCountdown=0;this.gpuProbeRequired=16;this.gpuProbeRejects=0;this.gpuBenchmarkP95Ms=null;this.gpuTransportLeadMs=(this.transportDelay-C.GPU_BATCH)*1000/sampleRate;
    this.stageMetrics={input:stageMetric(),cpu:stageMetric(),gpu:stageMetric()};this.stageFaultsReported=new Set();
    this.hpX=[0,0];this.hpY=[0,0];this.hpPole=Math.exp(-2*Math.PI*180/sampleRate);
    this.smoothing=1-Math.exp(-1/(.035*sampleRate));
    this.pool=[];this.poolAllocated=false;this.pending=new Set();this.lastSentEnd=0;
    this.stats={gpuBlocksUsed:0,cpuBlocksUsed:0,gpuDeadlineMisses:0,lateGpuBlocks:0,invalidGpuBlocks:0,staleGpuBlocks:0,duplicateGpuBlocks:0,gpuQueueDrops:0,nonFiniteInputs:0,overrunBlocks:0,audioFaultCount:0,coalescedKernelUpdates:0,laneSwitches:0,softGpuDemotions:0};
    this.reportFrames=0;this.reportEveryFrames=653*128;this.reportGpuBlocks=0;this.reportCpuBlocks=0;this.inputPeak=0;this.outputPeak=0;this.outputEnergy=0;this.lastProcessMs=null;this.emaProcessMs=null;this.maxProcessMs=null;
    this.lastKernelCommitMs=null;this.maxKernelCommitMs=0;this.kernelCommitCount=0;this.hostValidatedKernelCount=0;
    this.timingSupported=typeof performance!=="undefined"&&typeof performance.now==="function";
    this.reflectionClarity=globalThis.YurikaReflectionClarity?new globalThis.YurikaReflectionClarity.ReflectionClarity(sampleRate):null;this.qualityMeter=globalThis.YurikaAudioQuality?new globalThis.YurikaAudioQuality.PairedMeter(sampleRate):null;this.qualityEpoch=0;this.qualitySkipFrames=0;
    this.nextgenProcessTimes=new Float64Array(256);this.nextgenTimeCount=0;this.nextgenTimeCursor=0;
    this.transportClockMs=()=>this.timingSupported?performance.now():(typeof currentFrame==="number"?currentFrame*1000/sampleRate:Date.now());
    // FIX29: optional direct MessagePort to the GPU worker. This bypasses the
    // offscreen main-thread relay for per-batch audio traffic while keeping
    // control/status on the normal AudioWorkletNode port.
    this.gpuDirectPort=null;this.gpuDirectSentAt=new Map();this.gpuDirectRows=[];
    // FIX35: shared audio ring. MessagePort event delivery can take 15-40 ms on some
    // Windows/Chrome builds even when WebGPU itself finishes in ~4 ms. Keep the direct
    // port as fallback, but prefer a SharedArrayBuffer mailbox polled by the Worklet.
    this.gpuShared=null;this.gpuSharedSeq=1;
    // FIX25: the WAV artifact is packet-like silence, not merely spectral coloration.
    // Track render-callback wall gaps separately from DSP math so a browser/OS underrun
    // can be distinguished from an Atomic-generated zero block. Date.now is coarse but
    // sufficient for multi-ms gaps and is only one call per render quantum.
    this.wallClockSupported=typeof Date!=="undefined"&&typeof Date.now==="function";
    this.lastWallMs=null;this.maxWallGapMs=0;this.lastWallGapMs=0;this.renderGapCount=0;this.wallGap10msCount=0;this.estimatedMissedQuanta=0;
    this.unexpectedZeroQuanta=0;this.unexpectedZeroEvents=0;this.unexpectedZeroRun=0;this.maxUnexpectedZeroRun=0;this.lastUnexpectedZeroFrame=null;this.motionSpeed=0;this.kernelFadeBlocks=sampleRate>=96000?8:Math.max(1,Math.round(sampleRate*.080/AtomicCore.HOP));
    // FIX46: bass-safe FIR transition guard. Strong low-frequency attacks can make a
    // perfectly finite spectral morph audible even when the RT deadline is met. Track
    // a cheap 180 Hz low-pass energy proxy and defer only coefficient commits while
    // the attack is hot; audio continues through the current settled FIR.
    this.bassGuardAlpha=Math.exp(-2*Math.PI*180/sampleRate);this.bassGuardLp=[0,0];
    this.bassGuardLowEnergy=0;this.bassGuardTotalEnergy=0;this.bassGuardPeak=0;this.bassGuardSamples=0;
    this.bassGuardActive=false;this.bassGuardHoldHops=0;this.bassGuardMaxHoldHops=Math.max(1,Math.round(sampleRate*.240/AtomicCore.HOP));
    // FIX47: once the original 240 ms hold is exhausted, do not immediately force a
    // morph into an attack/release. Search a bounded extra window for a stable bass
    // envelope, then fall back to one deliberately slower forced morph.
    this.bassGuardSafeSearchHops=Math.max(1,Math.round(sampleRate*.120/AtomicCore.HOP));
    // FIX48: kernel generation may be faster than an audible morph. Never restart a
    // morph in flight; coalesce intermediate updates and commit only the latest FIR
    // after the previous morph has settled and a minimum 180 ms audible-commit gap.
    this.kernelCommitMinGapHops=Math.max(1,Math.round(sampleRate*.180/AtomicCore.HOP));this.hrtfSource="";
    this.lastKernelCommitFrame=-Infinity;this.kernelMorphWaitHops=0;this.kernelMinGapWaitHops=0;this.transitionEvents=[];this.lastMorphEventVersion=0;
    this.hostTransitionHoldHops=0;this.hostTransitionWaitHops=0;this.hostTransitionGuardEvents=0;this.lastHostTransitionSource="none";this.pendingHostWaitHops=0;
    this.bassGuardReleaseHops=Math.max(1,Math.round(sampleRate*.090/AtomicCore.HOP));this.bassGuardHeldUpdates=0;this.bassGuardForcedCommits=0;this.bassGuardSafeCommits=0;this.bassGuardDeferredForceHops=0;this.bassGuardPendingAgeHops=0;this.bassGuardEligibleAgeHops=0;this.bassGuardLastRatio=0;this.bassGuardLastRms=0;this.bassGuardLastCrest=0;this.bassGuardEnvelope=0;this.bassGuardLastSlopeDb=0;this.bassGuardCommitMode="normal";this.bassGuardLastCommitMode="normal";this.bassGuardLastForcedReason="none";this.bassGuardLastCommitReason="normal";this.lastCommitHostWaitHops=0;this.lastCommitBassEligibleAgeHops=0;
    this.port.onmessage=e=>{const m=e.data||{};
      if(m.type==="config"){
        const wasSafety=this.safetyBypass;this.safetyBypass=Boolean(m.safetyBypass);this.ctcRevision=m.ctcRevision??this.ctcRevision;
        const on=Boolean(m.enabled);this.reflectionClarity?.configure(m.nextgenSettings||{},on&&!this.safetyBypass);this.qualityMeter?.clear();this.qualityEpoch++;this.qualitySkipFrames=Math.round(sampleRate*.5);if(this.hopOffset===0)this.reflectionClarity?.activate();this.nextgenEnabled=on&&m.nextgenSettings?.atomicNgEnabled===true;this.nextgenMonitor?.configure(m.nextgenSettings||{},on&&!this.safetyBypass);if(this.hopOffset===0)this.nextgenMonitor?.activate();this.motionSpeed=Math.max(0,Math.min(6,Number(m.atomicSpeed)||0));this.hrtfSource=String(m.hrtfSource||this.hrtfSource||"");
        // FIX49: leave legacy/parametric FIR cadence alone. Native HRTF at high
        // motion receives a wider settled interval between audible commits so the
        // 80-160 ms spectral morph cannot occupy most of the listening time.
        const nativeHrtf=this.hrtfSource==="browser-native-hrtf";
        const commitGapSeconds=nativeHrtf?(this.motionSpeed>3.5?.240:this.motionSpeed>2.5?.280:this.motionSpeed>1.5?.220:.180):.180;
        this.kernelCommitMinGapHops=Math.max(1,Math.round(sampleRate*commitGapSeconds/AtomicCore.HOP));
        // FIX24: `mix` is now reflection-field budget, not a dry/wet crossfade.
        // Direct sound remains unity-ish in the processed lane and shares WET_DELAY.
        this.desiredMix=on?C.clamp(m.reflectionBudgetMix,0,.08,.02):0;this.targetMix=this.conv.target?this.desiredMix:0;
        this.targetWetGain=10**(C.clamp(m.wetBoostDb,0,6,4)/20);
        this.wetBalanceEnabled=on&&m.wetBalanceEnabled===true;
        this.wetBalanceTargetDb=C.clamp(m.wetBalanceTargetDb,-48,-32,-40);
        if(!this.wetBalanceEnabled)this.wetBalanceGoal=1;
        // FIX74: bounded +2 dB direct lift; downstream output protection is still required.
        this.targetDirectGain=on?C.clamp(m.directGain,.88,10**(2/20),1):1;
        this.targetCrossfeedGain=on?C.clamp(m.crossfeedGain,0,.045,0):0;
        this.ctc.configure({...m.ctcSettings,atomicCtcEnabled:on&&m.ctcSettings?.atomicCtcEnabled===true});
        if(on&&!this.enabled){this.audioFaultLatched=false;if(!wasSafety)this.gpuFaultLatched=false;this.ctcFaultReported=false;this.reset();}this.enabled=on;
        if(!on){this.gpuEnabled=false;this.pending.clear();this.pool=[];this.poolAllocated=false;}
      }else if(m.type==="host-transition-guard"){
        const holdMs=Math.max(0,Math.min(400,Number(m.holdMs)||0));
        const hops=holdMs>0?Math.max(1,Math.ceil(sampleRate*holdMs/1000/AtomicCore.HOP)):0;
        if(hops>0){this.hostTransitionHoldHops=Math.max(this.hostTransitionHoldHops,hops);this.hostTransitionGuardEvents++;this.lastHostTransitionSource=String(m.source||"host");}
      }else if(m.type==="kernels"){
        if(this.audioFaultLatched)return;
        try{
          // FIX39 RT: atomic-sphere.js already performs a complete finite-value scan
          // before transferring production kernels. Repeating the ~512 KiB scan on the
          // AudioWorklet thread can steal a render deadline. Keep full validation for
          // direct/tests/legacy senders that do not carry the hostValidated marker.
          const expected=4*this.conv.parts*this.conv.stride;
          if(!(m.spectra instanceof Float32Array)||m.spectra.length!==expected)throw Error("Invalid atomic FIR spectrum size");
          if(m.hostValidated===true)this.hostValidatedKernelCount++;
          else this.conv.validateSpectra(m.spectra);
          // A coefficient update must not split the two halves of one input hop.
          // FIX46 also keeps a validated update pending during a strong bass attack.
          // Only the newest kernel is retained, so motion cannot build an unbounded queue.
          if(!this.conv.target&&this.hopOffset===0)this.applyKernels(m);
          else{if(this.pendingKernels)this.stats.coalescedKernelUpdates++;else{this.bassGuardPendingAgeHops=0;this.bassGuardEligibleAgeHops=0;this.pendingHostWaitHops=0;}this.pendingKernels=m;}
        }catch(error){this.audioFault(error.message);}
      }else if(m.type==="gpu-shared-ring"&&m.control&&m.input&&m.output){
        try{
          this.gpuShared={control:new Int32Array(m.control),input:new Float32Array(m.input),output:new Float32Array(m.output),slots:m.slots|0,maxInputFrames:m.maxInputFrames|0,header:m.header|0,stride:m.stride|0};
          if(this.gpuShared.slots<2||this.gpuShared.maxInputFrames<this.length+AtomicCore.GPU_BATCH-1)throw Error("invalid shared GPU ring geometry");
          this.port.postMessage({type:"atomic-gpu-shared-status",active:true,slots:this.gpuShared.slots});
        }catch(error){this.gpuShared=null;this.port.postMessage({type:"atomic-gpu-shared-status",active:false,error:String(error?.message||error)});}
      }else if(m.type==="gpu-direct-port"&&m.port){
        try{
          if(this.gpuDirectPort)try{this.gpuDirectPort.close();}catch{}
          this.gpuDirectPort=m.port;
          this.gpuDirectPort.onmessage=e=>{const x=e.data||{};if(x.type==="gpu-transport-probe-reply")this.receiveGpuProbe(x);else this.receiveGPU(x);};
          this.gpuDirectPort.onmessageerror=()=>{try{this.gpuDirectPort?.close();}catch{}this.gpuDirectPort=null;};
          this.gpuDirectPort.start?.();
          this.port.postMessage({type:"atomic-gpu-direct-status",active:true});
        }catch(error){this.gpuDirectPort=null;this.port.postMessage({type:"atomic-gpu-direct-status",active:false,error:String(error?.message||error)});}
      }else if(m.type==="atomic-audio")this.receiveGPU(m);
      else if(m.type==="gpu-transport-probe-reply")this.receiveGpuProbe(m);
      else if(m.type==="gpu-disable"){
        this.gpuEnabled=false;this.gpuCandidate=false;this.gpuTransportQualified=false;if(m.resetFault===true)this.gpuFaultLatched=false;
        this.gpuAdoptionIndex=null;this.gpuAdoptionSamples=0;this.gpuAssistState="inactive";
        this.bootstrapNext=true;this.expectedGpu.clear();this.gpuDirectSentAt.clear();this.gpuProbeSent.clear();
        if(m.resetLive===true||m.reason==="user-disabled"){this.deadlineWindow=[];this.gpuDirectRows=[];this.gpuProbeRows=[];this.deadlineDemotions=0;this.stats.gpuDeadlineMisses=0;this.stats.lateGpuBlocks=0;this.stats.gpuQueueDrops=0;this.gpuProbeRejects=0;}
        if(this.pendingKernels)this.pendingKernels={...this.pendingKernels,gpuAudio:false};
        this.pending.clear();this.pool=[];this.poolAllocated=false;
        // FIX19: on deadline pressure, already validated/timely GPU samples may
        // drain naturally. Hard faults/reconfiguration still invalidate them.
        if(m.soft===true)this.stats.softGpuDemotions++;else this.stamps.fill(-1);
      }
      else if(m.type==="gpu-enable"){
        if(this.gpuFaultLatched||!this.enabled||this.safetyBypass)return;
        // FIX41: enter transport calibration first. No live GPU samples are scheduled
        // and no 8k-tap bootstrap history is copied until the tiny probe path qualifies.
        if(m.version===this.conv.version||m.version===this.pendingKernels?.version){this.gpuCandidate=true;this.gpuEnabled=false;this.gpuTransportQualified=false;}
        this.gpuBenchmarkP95Ms=Number.isFinite(Number(m.benchmarkP95Ms))?Number(m.benchmarkP95Ms):null;
        this.gpuTransportLeadMs=Number.isFinite(Number(m.gpuLeadMs))?Number(m.gpuLeadMs):this.gpuTransportLeadMs;
        this.gpuProbeRows=[];this.gpuProbeSent.clear();this.gpuProbeCountdown=0;this.gpuAdoptionIndex=null;this.gpuAdoptionSamples=0;this.gpuAssistState="calibrating";
        this.bootstrapNext=true;if(m.resetDeadline){this.deadlineWindow=[];this.expectedGpu.clear();}
      }
      else if(m.type==="dispose"){this.disposed=true;this.targetMix=0;this.mix=0;this.pool=[];this.pending.clear();try{this.gpuDirectPort?.close();}catch{}this.gpuDirectPort=null;this.gpuShared=null;}
    };
    const offline=options?.processorOptions?.qualityTest;if(offline?.config&&offline?.spectra instanceof Float32Array){this.port.onmessage({data:offline.config});this.port.onmessage({data:{type:"kernels",version:1,spectra:offline.spectra,gpuAudio:false}});}
  }
  gpuFault(message){
    this.stats.invalidGpuBlocks++;this.gpuEnabled=false;this.gpuFaultLatched=true;
    this.stamps.fill(-1);this.port.postMessage({type:"atomic-gpu-fault",error:message});
  }
  reportStageFault(stage,reason){if(this.stageFaultsReported.has(stage))return;this.stageFaultsReported.add(stage);const frame=typeof currentFrame==="number"?currentFrame+Math.max(0,this.frame-(this.renderStart??this.frame)):this.frame;this.port.postMessage({type:"atomic-stage-fault",stage,reason,frame,stageOrder:stage==="Atomic Sphere input"?5:5.5,kind:stage==="Atomic Sphere GPU output"?"gpu-fault":"safety-fault"});}
  checkDeadlines(){
    if(!this.gpuEnabled&&this.expectedGpu.size===0&&this.deadlineWindow.length===0){this.gpuAssistState="inactive";return;}
    for(const [start,m] of this.expectedGpu){
      if(start+this.transportDelay>this.frame)continue;
      this.expectedGpu.delete(start);
      const late=!m.timely;
      if(late)this.stats.gpuDeadlineMisses++;
      this.deadlineWindow.push(late);if(this.deadlineWindow.length>64)this.deadlineWindow.shift();
      // FIX31: exponentially-smoothed adoption index. A late GPU result merely loses
      // this block because the CPU lane is already hot; it does not immediately exile
      // the device. Invalid/parity faults still use the hard GPU fault path.
      const target=late?0:100;
      this.gpuAdoptionIndex=this.gpuAdoptionSamples===0||!Number.isFinite(this.gpuAdoptionIndex)?target:this.gpuAdoptionIndex*.90+target*.10;
      this.gpuAdoptionSamples++;
    }
    const misses=this.deadlineWindow.filter(Boolean).length,blocks=this.deadlineWindow.length;
    const ratio=blocks?misses/blocks:0;
    this.gpuAssistState=!this.gpuEnabled?"inactive":this.gpuAdoptionSamples===0?"warming":this.gpuAdoptionIndex>=65?"preferred":this.gpuAdoptionIndex>=30?"assist":"shadow";
    // CPU fallback is sample-aligned, so tolerate sporadic misses. Demote only when
    // sustained live timing is genuinely unusable, not after six unlucky batches.
    if(this.gpuEnabled&&blocks>=32&&ratio>.75&&Number.isFinite(this.gpuAdoptionIndex)&&this.gpuAdoptionIndex<25){
      this.gpuEnabled=false;this.deadlineDemotions++;this.stats.softGpuDemotions++;this.bootstrapNext=true;
      this.port.postMessage({type:"atomic-gpu-pressure",window:{blocks,misses,capacity:64,adoptionIndex:this.gpuAdoptionIndex},error:"GPU sustained deadline pressure; temporary CPU audio, device remains healthy"});
    }
  }
  updateBassGuard(left,right){
    const a=this.bassGuardAlpha;
    this.bassGuardLp[0]=a*this.bassGuardLp[0]+(1-a)*left;
    this.bassGuardLp[1]=a*this.bassGuardLp[1]+(1-a)*right;
    const loL=this.bassGuardLp[0],loR=this.bassGuardLp[1];
    this.bassGuardLowEnergy+=loL*loL+loR*loR;
    this.bassGuardTotalEnergy+=left*left+right*right;
    this.bassGuardPeak=Math.max(this.bassGuardPeak,Math.abs(left),Math.abs(right));this.bassGuardSamples+=2;
  }
  recordTransitionEvent(type,details={}){
    const event={frame:this.frame,type,...details};
    this.transitionEvents.push(event);
    if(this.transitionEvents.length>24)this.transitionEvents.shift();
    // FIX61: transition events are rare (~a few/s). Forward immediately so the host
    // arbiter can avoid starting another audible spectral/room transition on top of it.
    try{this.port.postMessage({type:"atomic-transition-event",event});}catch{}
  }
  finishBassGuardHop(){
    const n=Math.max(1,this.bassGuardSamples),total=Math.max(1e-20,this.bassGuardTotalEnergy),ratio=this.bassGuardLowEnergy/total;
    const rms=Math.sqrt(total/n),peak=this.bassGuardPeak,crest=peak/Math.max(1e-9,rms);
    // FIX47 uses a smoothed full-band RMS envelope only to decide *when* an already
    // validated FIR may begin morphing. It does not alter bass gain, EQ, wet mix, or FIR.
    const prevEnv=this.bassGuardEnvelope;
    const env=prevEnv>0?prevEnv*.72+rms*.28:rms;
    const slopeDb=prevEnv>1e-7?Math.abs(20*Math.log10(Math.max(1e-7,env)/Math.max(1e-7,prevEnv))):0;
    this.bassGuardEnvelope=env;this.bassGuardLastSlopeDb=Number.isFinite(slopeDb)?slopeDb:99;this.bassGuardLastCrest=crest;
    // Require both substantial bass dominance and real signal energy. The crest gate
    // catches kick/bass attacks while sustained bass still receives a bounded hold.
    const hot=rms>0.035&&ratio>0.42&&(peak>0.14||crest>3.0);
    if(hot){this.bassGuardActive=true;this.bassGuardHoldHops=this.bassGuardReleaseHops;}
    else if(this.bassGuardHoldHops>0)this.bassGuardHoldHops--;
    else this.bassGuardActive=false;
    if(this.nextgenEnabled&&rms>.01&&(crest>4||slopeDb>3))this.nextgenTransientHold=Math.max(1,Math.ceil(sampleRate*.035/AtomicCore.HOP));
    else if(this.nextgenTransientHold>0)this.nextgenTransientHold--;
    this.bassGuardLastRatio=ratio;this.bassGuardLastRms=rms;
    this.bassGuardLowEnergy=0;this.bassGuardTotalEnergy=0;this.bassGuardPeak=0;this.bassGuardSamples=0;
  }
  mayCommitPendingKernel(){
    if(!this.pendingKernels||this.hopOffset!==0)return;
    this.bassGuardPendingAgeHops++;
    // FIX48 latest-wins scheduler remains intact.
    // FIX63 keeps the original bounded-wait behavior for morph/gap scheduling, but
    // excludes only Cross-DSP host arbitration from the BassGuard force clock.
    // This prevents FIX61 host guards from making a later commit look artificially old.
    if(this.conv.target&&this.conv.blend<1){this.bassGuardEligibleAgeHops++;this.kernelMorphWaitHops++;return;}
    const sinceFrames=this.frame-this.lastKernelCommitFrame;
    const sinceHops=Number.isFinite(sinceFrames)?sinceFrames/AtomicCore.HOP:Infinity;
    if(this.conv.target&&sinceHops<this.kernelCommitMinGapHops){this.bassGuardEligibleAgeHops++;this.kernelMinGapWaitHops++;return;}
    if(this.hostTransitionHoldHops>0&&this.conv.target){this.hostTransitionWaitHops++;this.pendingHostWaitHops++;return;}
    if(this.nextgenEnabled&&this.nextgenTransientHold>0&&this.conv.target&&this.nextgenTransientAge<Math.ceil(sampleRate*.060/AtomicCore.HOP)){this.nextgenTransientAge++;this.nextgenTransientDefers++;return;}
    this.nextgenTransientAge=0;
    const guarded=this.bassGuardHoldHops>0&&this.conv.target;
    if(guarded){
      this.bassGuardEligibleAgeHops++;
      if(this.bassGuardEligibleAgeHops<this.bassGuardMaxHoldHops){this.bassGuardHeldUpdates++;return;}
      const hardLimit=this.bassGuardMaxHoldHops+this.bassGuardSafeSearchHops;
      const stable=this.bassGuardLastRms>0.035&&this.bassGuardLastRatio>0.36&&this.bassGuardLastSlopeDb<=0.55&&this.bassGuardLastCrest<=2.8;
      if(stable){this.bassGuardSafeCommits++;this.bassGuardCommitMode="safe-window";this.bassGuardLastCommitReason="bass-stable-window";}
      else if(this.bassGuardEligibleAgeHops<hardLimit){this.bassGuardHeldUpdates++;this.bassGuardDeferredForceHops++;return;}
      else{
        this.bassGuardForcedCommits++;this.bassGuardCommitMode="forced";
        this.bassGuardLastForcedReason=this.pendingHostWaitHops>0?"bass-hard-limit-after-host-wait":"bass-hard-limit";
        this.bassGuardLastCommitReason=this.bassGuardLastForcedReason;
      }
    }else{this.bassGuardCommitMode="normal";this.bassGuardLastCommitReason=this.pendingHostWaitHops>0?"normal-after-host-wait":"normal";}
    const m=this.pendingKernels;this.pendingKernels=null;
    this.lastCommitHostWaitHops=this.pendingHostWaitHops;this.lastCommitBassEligibleAgeHops=this.bassGuardEligibleAgeHops;
    this.bassGuardPendingAgeHops=0;this.bassGuardEligibleAgeHops=0;this.pendingHostWaitHops=0;
    this.applyKernels(m);
  }
  applyKernels(m){
    // Scheduled GPU samples belong to the old coefficient version. Use the
    // continuously blended CPU lane until the new FIR has finished its fade.
    this.stamps.fill(-1);
    // Input spectra do not depend on the FIR. Keep the resident ring advancing
    // during the CPU coefficient crossfade; discard its wet output until settled.
    this.expectedGpu.clear();
    this.settledHops=0;
    // FIX26: 96 kHz previously swapped the entire 79-source HRTF spectrum in one hop.
    // The nearest-three HRTF membership can change for many sources on the same 250 ms
    // motion tick, producing a >10% FIR jump. Eight hops (~21.3 ms at 96 kHz) keeps the
    // transition below the real-time budget while smoothing that cell-boundary change.
    // FIX27: high orbital speed crosses many HRTF cells per 250 ms update. Keep the
    // fast 21 ms morph at normal speed, but lengthen it at high motion so a speed=3.4
    // field cannot present a 10%+ coefficient step as an audible rough edge.
    const recentBass=this.bassGuardLastRms>0.035&&this.bassGuardLastRatio>0.36;
    const bassMode=this.bassGuardCommitMode;
    // FIX55: FIX54 shortened only the BassGuard-idle morph, but field logs show the
    // remaining grit during bass-heavy material lands in the safe-window path itself
    // (last safe-window, ~139 ms at 48 kHz). Keep recent-bass and forced timing intact;
    // only shorten a high-motion browser-native HRTF safe-window after the guard has
    // already declared the envelope stable. 112 ms becomes 21 hops ~=112.0 ms at 48 kHz.
    const nativeHrtf=this.hrtfSource==="browser-native-hrtf";
    const normalFadeSeconds=nativeHrtf&&this.motionSpeed>3.5?.056:nativeHrtf&&this.motionSpeed>2.5?.064:.080;
    const safeWindowFadeSeconds=nativeHrtf&&this.motionSpeed>3.5?.112:.140;
    const fadeSeconds=bassMode==="forced"?.160:bassMode==="safe-window"?safeWindowFadeSeconds:recentBass?.120:normalFadeSeconds;
    const fadeBlocks=sampleRate>=96000?(this.motionSpeed>2.5?16:this.motionSpeed>1.5?12:8):Math.max(1,Math.round(sampleRate*fadeSeconds/AtomicCore.HOP));
    this.kernelFadeBlocks=fadeBlocks;this.bassGuardLastCommitMode=bassMode;this.bassGuardCommitMode="normal";
    this.lastKernelCommitFrame=this.frame;
    const commitStarted=this.timingSupported?performance.now():null;
    const th=m.temporalHrtf||{};
    this.recordTransitionEvent("atomic-commit",{version:m.version,mode:bassMode,reason:this.bassGuardLastCommitReason,forcedReason:bassMode==="forced"?this.bassGuardLastForcedReason:null,hostWaitHops:this.lastCommitHostWaitHops,bassEligibleAgeHops:this.lastCommitBassEligibleAgeHops,fadeBlocks,fadeMs:fadeBlocks*AtomicCore.HOP*1000/sampleRate,lowRatio:this.bassGuardLastRatio,rms:this.bassGuardLastRms,slopeDbPerHop:this.bassGuardLastSlopeDb,crest:this.bassGuardLastCrest,alpha:Number.isFinite(Number(th.alpha))?Number(th.alpha):null,baseAlpha:Number.isFinite(Number(th.baseAlpha))?Number(th.baseAlpha):null,rawDeltaPercent:Number.isFinite(Number(th.rawDeltaPercent))?Number(th.rawDeltaPercent):null,stableDeltaPercent:Number.isFinite(Number(th.stableDeltaPercent))?Number(th.stableDeltaPercent):null});
    this.conv.setSpectra(m.spectra,m.version,fadeBlocks,true);
    if(commitStarted!==null){const ms=performance.now()-commitStarted;if(Number.isFinite(ms)&&ms>=0){this.lastKernelCommitMs=ms;this.maxKernelCommitMs=Math.max(this.maxKernelCommitMs,ms);this.kernelCommitCount++;}}
    this.targetMix=this.desiredMix;this.gpuEnabled=Boolean(m.gpuAudio&&this.gpuTransportQualified)&&this.enabled&&!this.gpuFaultLatched;
  }
  audioFault(message){
    if(this.audioFaultLatched)return;
    this.audioFaultLatched=true;this.stats.audioFaultCount++;this.enabled=false;
    this.mix=0;this.targetMix=0;this.desiredMix=0;this.gpuEnabled=false;this.pendingKernels=null;
    this.pending.clear();this.pool=[];this.poolAllocated=false;this.stamps.fill(-1);
    this.conv.reset();this.hpX.fill(0);this.hpY.fill(0);this.hopOffset=0;
    this.bassGuardLp[0]=this.bassGuardLp[1]=0;this.bassGuardLowEnergy=0;this.bassGuardTotalEnergy=0;this.bassGuardPeak=0;this.bassGuardSamples=0;this.bassGuardHoldHops=0;this.bassGuardPendingAgeHops=0;this.bassGuardEligibleAgeHops=0;this.bassGuardActive=false;this.bassGuardEnvelope=0;this.bassGuardLastSlopeDb=0;this.bassGuardLastCrest=0;this.bassGuardCommitMode="normal";this.bassGuardLastCommitMode="normal";this.bassGuardLastCommitReason="normal";this.lastKernelCommitFrame=-Infinity;this.kernelMorphWaitHops=0;this.kernelMinGapWaitHops=0;this.hostTransitionHoldHops=0;this.pendingHostWaitHops=0;
    this.port.postMessage({type:"atomic-fault",error:`Atomic audio state rejected: ${message}`});
  }
  reset(){
    this.nextgenMonitor?.reset();this.reflectionClarity?.reset();this.qualityMeter?.clear();this.nextgenTransientHold=0;this.nextgenTransientAge=0;
    this.runGeneration++;this.ctc.reset();this.wetGain=1;this.wetBalanceGain=1;this.wetBalanceGoal=1;this.wetBalanceDryPower=0;this.wetBalanceRawPower=0;this.wetBalanceMeasuredDb=null;this.wetBalanceValidBlocks=0;this.directGain=1;this.crossfeedGain=0;this.crossfeedState[0]=this.crossfeedState[1]=0;this.consecutiveLateGpu=0;
    this.lastWetSourceGpu=false;this.lastCpuWet[0]=this.lastCpuWet[1]=0;this.lastGpuWet[0]=this.lastGpuWet[1]=0;this.lastGpuAvailable=false;this.handoffOffset[0]=this.handoffOffset[1]=0;
    this.bootstrapNext=true;this.expectedGpu.clear();this.deadlineWindow=[];this.gpuDirectSentAt.clear();this.gpuDirectRows=[];this.gpuProbeSent.clear();this.gpuProbeRows=[];this.gpuCandidate=false;this.gpuTransportQualified=false;this.stageFaultsReported.clear();this.settledHops=0;this.lastKernelCommitFrame=-Infinity;this.kernelMorphWaitHops=0;this.kernelMinGapWaitHops=0;this.hostTransitionHoldHops=0;this.pendingHostWaitHops=0;this.bassGuardEligibleAgeHops=0;
    // Do not free shared slots here: the Worker may still own a processing slot.
    // runGeneration/version checks make late results stale; freeing an in-flight slot
    // would allow reuse and let an old GPU job overwrite a new request.
    if(this.gpuShared){Atomics.add(this.gpuShared.control,0,1);Atomics.notify(this.gpuShared.control,0);}
    this.conv.reset();for(const a of [...this.inputHistory,...this.directHistory,...this.cpu,...this.gpu])a.fill(0);
    this.stamps.fill(-1);this.hpX.fill(0);this.hpY.fill(0);this.hopOffset=0;this.pendingKernels=null;
    this.bassGuardLp[0]=this.bassGuardLp[1]=0;this.bassGuardLowEnergy=0;this.bassGuardTotalEnergy=0;this.bassGuardPeak=0;this.bassGuardSamples=0;this.bassGuardHoldHops=0;this.bassGuardPendingAgeHops=0;this.bassGuardActive=false;this.bassGuardEnvelope=0;this.bassGuardLastSlopeDb=0;this.bassGuardLastCrest=0;this.bassGuardCommitMode="normal";this.bassGuardLastCommitMode="normal";
    // Absolute frame numbers are never reset: old worker replies cannot alias a new run.
    this.lastSentEnd=this.frame;
  }
  receiveGPU(m){
    if(this.gpuDirectSentAt.has(m.start)){
      const sent=this.gpuDirectSentAt.get(m.start);this.gpuDirectSentAt.delete(m.start);
      const ms=this.transportClockMs()-sent;if(Number.isFinite(ms)&&ms>=0){this.gpuDirectRows.push(ms);if(this.gpuDirectRows.length>64)this.gpuDirectRows.shift();}
    }
    const shared=m.shared===true;
    const validWindow=shared||(m.window instanceof Float32Array&&m.window.length===2*(this.length+AtomicCore.GPU_BATCH-1));
    // Only the legacy loan buffers are recycled. Shared-ring slots stay permanently mapped.
    if(!this.pending.delete(m.start)){this.stats.duplicateGpuBlocks++;return;}
    if(!validWindow){this.gpuFault("GPU returned an invalid loan buffer");return;}
    if(!shared&&this.pool.length<2)this.pool.push(m.window);
    if(m.runGeneration!==this.runGeneration||m.version!==this.conv.version){this.stats.staleGpuBlocks++;return;}
    // FIX41: a live stream desync/queue-full is a scheduling failure, not a reason to
    // copy ~17k history samples on the AudioWorklet thread. Demote and let CPU stay hot.
    if(m.needsBootstrap||m.queueFull){this.rejectGpuTransport(m.queueFull?"queue-pressure":"stream-desync");return;}
    if(!this.gpuEnabled||!m.output)return;
    if(!(m.output instanceof Float32Array)||m.output.length!==2*AtomicCore.GPU_BATCH){this.gpuFault("GPU returned an invalid audio block length");return;}
    for(const v of m.output)observeStage(this.stageMetrics.gpu,v);
    if(m.output.some(v=>!Number.isFinite(v))){this.reportStageFault("Atomic Sphere GPU output","non-finite sample");this.gpuFault("GPU returned non-finite audio");return;}
    if(m.adopt===false)return;
    if(m.start+this.transportDelay<=this.frame){this.stats.lateGpuBlocks++;this.consecutiveLateGpu++;return;}
    this.consecutiveLateGpu=0;
    // Keep the CPU lane hot and reject any GPU block that differs audibly from it.
    for(let ear=0;ear<2;ear++)for(let f=0;f<AtomicCore.GPU_BATCH;f++){
      const expected=this.cpu[ear][(m.start+f)&this.mask],actual=m.output[ear*AtomicCore.GPU_BATCH+f];
      if(Math.abs(actual-expected)>2e-4*(1+Math.abs(expected))){this.gpuFault("GPU / CPU audio parity check failed");return;}
    }
    const expected=this.expectedGpu.get(m.start);if(expected)expected.timely=true;
    for(let f=0;f<AtomicCore.GPU_BATCH;f++){
      const time=m.start+f;
      if(time+this.transportDelay<this.frame)continue;
      const i=time&this.mask;this.gpu[0][i]=m.output[f];this.gpu[1][i]=m.output[AtomicCore.GPU_BATCH+f];this.stamps[i]=time;
    }
  }
  gpuProbeStats(){
    const rows=this.gpuProbeRows;if(!rows.length)return {samples:0,p50Ms:null,p95Ms:null,benchmarkP95Ms:this.gpuBenchmarkP95Ms,combinedP50Ms:null,combinedP95Ms:null,leadMs:this.gpuTransportLeadMs};
    const x=rows.slice().sort((a,b)=>a-b),q=p=>x[Math.min(x.length-1,Math.max(0,Math.ceil(p*x.length)-1))],p50=q(.5),p95=q(.95),b=Number.isFinite(this.gpuBenchmarkP95Ms)?this.gpuBenchmarkP95Ms:0;
    return {samples:x.length,p50Ms:p50,p95Ms:p95,benchmarkP95Ms:this.gpuBenchmarkP95Ms,combinedP50Ms:p50+b,combinedP95Ms:p95+b,leadMs:this.gpuTransportLeadMs};
  }
  rejectGpuTransport(reason="transport-too-slow"){
    if(!this.gpuCandidate&&!this.gpuEnabled)return;
    const stats=this.gpuProbeStats();this.gpuCandidate=false;this.gpuEnabled=false;this.gpuTransportQualified=false;this.gpuAssistState="inactive";this.gpuProbeRejects++;this.stats.softGpuDemotions++;
    this.expectedGpu.clear();this.gpuProbeSent.clear();
    this.port.postMessage({type:"atomic-gpu-transport-reject",reason,transport:stats,window:{blocks:this.deadlineWindow.length,misses:this.deadlineWindow.filter(Boolean).length,capacity:64,adoptionIndex:Number.isFinite(this.gpuAdoptionIndex)?this.gpuAdoptionIndex:null}});
  }
  receiveGpuProbe(m){
    const sent=this.gpuProbeSent.get(m.seq);if(!Number.isFinite(sent))return;this.gpuProbeSent.delete(m.seq);const ms=this.transportClockMs()-sent;if(!Number.isFinite(ms)||ms<0)return;
    this.gpuProbeRows.push(ms);if(this.gpuProbeRows.length>32)this.gpuProbeRows.shift();const st=this.gpuProbeStats();
    // Eight samples are enough for an early hard reject when even the median cannot fit.
    if(st.samples>=8&&Number.isFinite(st.combinedP50Ms)&&st.combinedP50Ms>=st.leadMs){this.rejectGpuTransport("transport-too-slow");return;}
    if(st.samples>=this.gpuProbeRequired){
      if(Number.isFinite(st.combinedP95Ms)&&st.combinedP95Ms<st.leadMs){this.gpuTransportQualified=true;this.gpuCandidate=true;this.gpuEnabled=true;this.gpuAssistState="warming";this.bootstrapNext=true;this.deadlineWindow=[];this.expectedGpu.clear();this.port.postMessage({type:"atomic-gpu-qualified",transport:st});}
      else this.rejectGpuTransport("transport-too-slow");
    }
  }
  maybeProbeGpuTransport(){
    if(!this.gpuCandidate||this.gpuTransportQualified||this.gpuProbeRows.length>=this.gpuProbeRequired||this.gpuProbeSent.size>=2)return;
    if(this.gpuProbeCountdown>0){this.gpuProbeCountdown--;return;}this.gpuProbeCountdown=3;const seq=++this.gpuProbeSeq;this.gpuProbeSent.set(seq,this.transportClockMs());const msg={type:"gpu-transport-probe",seq};
    try{if(this.gpuDirectPort)this.gpuDirectPort.postMessage(msg);else this.port.postMessage(msg);}catch{this.gpuProbeSent.delete(seq);this.rejectGpuTransport("transport-unavailable");}
  }
  pollSharedGPU(){
    const sh=this.gpuShared;if(!sh)return;
    for(let slot=0;slot<sh.slots;slot++){
      const b=sh.header+slot*sh.stride,state=Atomics.load(sh.control,b);if(state!==3)continue;
      const low=Atomics.load(sh.control,b+2)>>>0,high=Atomics.load(sh.control,b+3)>>>0;
      const start=Number((BigInt(high)<<32n)|BigInt(low));
      const flags=Atomics.load(sh.control,b+9),outputValid=(flags&1)!==0;
      const out=outputValid?sh.output.subarray(slot*2*AtomicCore.GPU_BATCH,(slot+1)*2*AtomicCore.GPU_BATCH):null;
      this.receiveGPU({type:"atomic-audio",shared:true,start,runGeneration:Atomics.load(sh.control,b+4),version:Atomics.load(sh.control,b+5),adopt:Atomics.load(sh.control,b+6)!==0,output:out,needsBootstrap:(flags&2)!==0,queueFull:(flags&4)!==0,error:(flags&8)!==0?"shared GPU audio job failed":null});
      Atomics.store(sh.control,b,0);Atomics.notify(sh.control,b,1);
    }
  }
  sendGPUShared(end){
    const C=AtomicCore,sh=this.gpuShared;if(!sh||!this.gpuEnabled||!this.gpuTransportQualified||end-this.lastSentEnd<C.GPU_BATCH)return false;
    this.lastSentEnd=end;const start=end-C.GPU_BATCH,adopt=this.gpuTransportQualified&&this.settledHops>=2;if(adopt)this.expectedGpu.set(start,{timely:false});
    if(this.pending.size>=sh.slots-1){this.stats.gpuQueueDrops++;this.rejectGpuTransport("queue-pressure");return true;}
    let slot=-1;for(let i=0;i<sh.slots;i++){const b=sh.header+i*sh.stride;if(Atomics.compareExchange(sh.control,b,0,4)===0){slot=i;break;}}
    if(slot<0){this.stats.gpuQueueDrops++;this.rejectGpuTransport("queue-pressure");return true;}
    const b=sh.header+slot*sh.stride,bootstrap=this.bootstrapNext,historyFrames=bootstrap?this.length+C.GPU_BATCH-1:C.HOP+C.GPU_BATCH;
    const base=slot*2*sh.maxInputFrames;
    for(let ch=0;ch<2;ch++){const dst=base+ch*sh.maxInputFrames;for(let k=0;k<historyFrames;k++){const time=start-(bootstrap?this.length-1:C.HOP)+k;sh.input[dst+k]=time<0?0:this.inputHistory[ch][time&this.mask];}}
    const n=BigInt(Math.max(0,Math.floor(start)));Atomics.store(sh.control,b+1,this.gpuSharedSeq++|0);Atomics.store(sh.control,b+2,Number(n&0xffffffffn)|0);Atomics.store(sh.control,b+3,Number((n>>32n)&0xffffffffn)|0);
    Atomics.store(sh.control,b+4,this.runGeneration|0);Atomics.store(sh.control,b+5,this.conv.version|0);Atomics.store(sh.control,b+6,adopt?1:0);Atomics.store(sh.control,b+7,bootstrap?1:0);Atomics.store(sh.control,b+8,historyFrames|0);Atomics.store(sh.control,b+9,0);
    this.bootstrapNext=false;this.pending.add(start);this.gpuDirectSentAt.set(start,this.transportClockMs());
    Atomics.store(sh.control,b,1);Atomics.add(sh.control,0,1);Atomics.notify(sh.control,0,1);return true;
  }
  sendGPU(end){
    const C=AtomicCore;
    if(this.gpuShared&&this.sendGPUShared(end))return;
    if(!this.gpuEnabled||!this.gpuTransportQualified||end-this.lastSentEnd<C.GPU_BATCH)return;
    this.lastSentEnd=end;
    if(!this.poolAllocated){this.poolAllocated=true;for(let i=0;i<2;i++)this.pool.push(new Float32Array(2*(this.length+C.GPU_BATCH-1)));}
    const start=end-C.GPU_BATCH,adopt=this.gpuTransportQualified&&this.settledHops>=2;if(adopt)this.expectedGpu.set(start,{timely:false});
    if(this.pending.size>=2||!this.pool.length){this.stats.gpuQueueDrops++;this.rejectGpuTransport("queue-pressure");return;}
    const window=this.pool.pop(),bootstrap=this.bootstrapNext,historyFrames=bootstrap?this.length+C.GPU_BATCH-1:C.HOP+C.GPU_BATCH;
    for(let ch=0;ch<2;ch++)for(let k=0;k<historyFrames;k++){
      const time=start-(bootstrap?this.length-1:C.HOP)+k;window[ch*historyFrames+k]=time<0?0:this.inputHistory[ch][time&this.mask];
    }
    this.bootstrapNext=false;this.pending.add(start);
    const message={type:"atomic-audio",start,runGeneration:this.runGeneration,version:this.conv.version,adopt,format:bootstrap?"fdl-bootstrap":"fdl-stream",window};
    if(this.gpuDirectPort){
      this.gpuDirectSentAt.set(start,this.transportClockMs());
      try{this.gpuDirectPort.postMessage(message,[window.buffer]);}
      catch{this.gpuDirectSentAt.delete(start);this.gpuDirectPort=null;this.port.postMessage(message,[window.buffer]);}
    }else this.port.postMessage(message,[window.buffer]);
  }
  directTransportStats(){
    const rows=this.gpuDirectRows,mode=this.gpuShared?"shared-ring":this.gpuDirectPort?"direct-messageport":"relay";if(!rows.length)return {active:Boolean(this.gpuShared||this.gpuDirectPort),mode,samples:0,p50Ms:null,p95Ms:null};
    const x=rows.slice().sort((a,b)=>a-b),q=p=>x[Math.min(x.length-1,Math.max(0,Math.ceil(p*x.length)-1))];
    return {active:Boolean(this.gpuShared||this.gpuDirectPort),mode,samples:x.length,p50Ms:q(.5),p95Ms:q(.95)};
  }
  process(inputs,outputs){
    this.renderStart=this.frame;
    const started=this.timingSupported?performance.now():null;
    const out=outputs[0],directTap=outputs[1],wetTap=outputs[2],input=inputs[0]||[],l=input[0],r=input[1]||l;
    if(!out||!out.length)return !this.disposed;
    this.maybeProbeGpuTransport();this.pollSharedGPU();
    const frames=out[0].length,C=AtomicCore;
    const quantumBudgetMs=frames*1000/sampleRate;
    if(this.wallClockSupported){
      const wall=Date.now();
      if(this.lastWallMs!==null){
        const gap=wall-this.lastWallMs;this.maxWallGapMs=Math.max(this.maxWallGapMs,gap);
        // Allow timer quantization and normal scheduling jitter. A >2.5 quantum gap is
        // suspicious at 96 kHz (1.333 ms quantum) without flagging ordinary 1 ms clock noise.
        const threshold=Math.max(12,quantumBudgetMs*6);
        if(gap>=8&&gap<=12)this.wallGap10msCount++;
        if(gap>threshold){this.renderGapCount++;this.lastWallGapMs=gap;this.estimatedMissedQuanta+=Math.max(1,Math.floor(gap/Math.max(.25,quantumBudgetMs))-1);}
      }
      this.lastWallMs=wall;
    }
    let quantumDelayedInputEnergy=0,quantumOutputEnergy=0,quantumOutputPeak=0,quantumHadDelayedInput=false;
    let balanceBlockDry=0,balanceBlockRaw=0,balanceBlockCount=0;
    // Finite inputs cannot overflow this double-precision one-pole state.
    // Check once per quantum, then reject any non-finite convolution block below.
    if((this.enabled||this.mix>0)&&(!Number.isFinite(this.hpX[0])||!Number.isFinite(this.hpX[1])||!Number.isFinite(this.hpY[0])||!Number.isFinite(this.hpY[1])))this.audioFault("non-finite high-pass state");
    let usedGPU=false,usedCPU=false;const ctcRunning=this.ctc.target>0||this.ctc.feedback!==0;
    for(let f=0;f<frames;f++,this.frame++){
      let left=l?.[f]??0,right=r?.[f]??0,qualityL=left,qualityR=right,qualityValid=true;
      let diagnosticDryL=left,diagnosticDryR=right,diagnosticWetL=0,diagnosticWetR=0;
      const finiteLeft=Number.isFinite(left),finiteRight=Number.isFinite(right);
      if(!finiteLeft||(this.frame&63)===0)observeStage(this.stageMetrics.input,left);if(!finiteRight||(this.frame&63)===0)observeStage(this.stageMetrics.input,right);
      if(!finiteLeft||!finiteRight)this.reportStageFault("Atomic Sphere input","non-finite sample");
      if(!Number.isFinite(left)){left=0;this.stats.nonFiniteInputs++;}
      if(!Number.isFinite(right)){right=0;this.stats.nonFiniteInputs++;}
      this.inputPeak=Math.max(this.inputPeak,Math.abs(left),Math.abs(right));
      this.wetGain+=(this.targetWetGain-this.wetGain)*this.smoothing;
      this.mix+=(this.targetMix-this.mix)*this.smoothing;if(Math.abs(this.mix-this.targetMix)<1e-7)this.mix=this.targetMix;
      const running=this.enabled||this.mix>0;
      if(running){
        const index=this.frame&this.mask;
        this.directHistory[0][index]=left;this.directHistory[1][index]=right;
        this.directGain+=(this.targetDirectGain-this.directGain)*this.smoothing;
        this.crossfeedGain+=(this.targetCrossfeedGain-this.crossfeedGain)*this.smoothing;
        this.updateBassGuard(left,right);
        for(let ch=0;ch<2;ch++){
          const x=ch?right:left;
          // Normalization is applied to the input delta only; do not alter the feedback pole.
          const corrected=(x-this.hpX[ch])*(1+this.hpPole)/2+this.hpPole*this.hpY[ch];
          this.hpX[ch]=x;this.hpY[ch]=corrected;this.inputHistory[ch][index]=corrected;this.hop[ch][this.hopOffset]=corrected;
        }
        if(!this.audioFaultLatched)try{
          this.hopOffset++;
          if(this.hopOffset===C.HOP/2)this.conv.prepare();
          if(this.hopOffset===C.HOP){
            const wasMorphing=this.conv.blend<1;
            const wet=this.conv.finish(this.hop[0],this.hop[1]),start=this.frame-C.HOP+1;
            if(wasMorphing&&this.conv.blend>=1&&this.conv.version!==this.lastMorphEventVersion){
              this.lastMorphEventVersion=this.conv.version;
              this.recordTransitionEvent("atomic-morph-end",{version:this.conv.version,mode:this.bassGuardLastCommitMode,fadeBlocks:this.kernelFadeBlocks});
            }
            this.settledHops=this.conv.blend>=1?Math.min(2,this.settledHops+1):0;
            for(let k=0;k<C.HOP;k++){
              const fa=Number.isFinite(wet[0][k]),fb=Number.isFinite(wet[1][k]);if(!fa||(k&63)===0)observeStage(this.stageMetrics.cpu,wet[0][k]);if(!fb||(k&63)===0)observeStage(this.stageMetrics.cpu,wet[1][k]);
              if(!fa||!fb){this.reportStageFault("Atomic Sphere CPU output","non-finite sample");this.audioFault("non-finite CPU convolution");break;}
              const i=(start+k)&this.mask;this.cpu[0][i]=wet[0][k];this.cpu[1][i]=wet[1][k];
            }
            this.hopOffset=0;this.nextgenMonitor?.activate();this.reflectionClarity?.activate();this.finishBassGuardHop();if(this.hostTransitionHoldHops>0)this.hostTransitionHoldHops--;this.mayCommitPendingKernel();if(!this.audioFaultLatched)this.sendGPU(this.frame+1);
          }
        }catch(error){this.audioFault(error.message);}
        if(this.audioFaultLatched){out[0][f]=left;if(out[1])out[1][f]=right;}
        else{
          const wetTime=this.frame-this.transportDelay,i=wetTime&this.mask,isGPU=wetTime>=0&&this.stamps[i]===wetTime;
          if(isGPU)usedGPU=true;else usedCPU=true;
          const cpuA=wetTime>=0?this.cpu[0][i]:0,cpuB=wetTime>=0?this.cpu[1][i]:0;
          const gpuA=isGPU?this.gpu[0][i]:0,gpuB=isGPU?this.gpu[1][i]:0;
          if(wetTime>=0&&isGPU!==this.lastWetSourceGpu){
            // Match the outgoing lane at the hand-off boundary, then decay the
            // correction over ~3 ms. CPU is always hot; on GPU->CPU use the
            // previous-sample lane delta because the missed GPU sample is absent.
            if(isGPU){this.handoffOffset[0]=cpuA-gpuA;this.handoffOffset[1]=cpuB-gpuB;}
            else if(this.lastGpuAvailable){this.handoffOffset[0]=this.lastGpuWet[0]-this.lastCpuWet[0];this.handoffOffset[1]=this.lastGpuWet[1]-this.lastCpuWet[1];}
            else{this.handoffOffset[0]=0;this.handoffOffset[1]=0;}
            this.lastWetSourceGpu=isGPU;this.stats.laneSwitches++;
          }
          const baseA=isGPU?gpuA:cpuA,baseB=isGPU?gpuB:cpuB;
          const a=baseA+this.handoffOffset[0],b=baseB+this.handoffOffset[1];
          this.handoffOffset[0]*=this.handoffDecay;this.handoffOffset[1]*=this.handoffDecay;
          this.lastCpuWet[0]=cpuA;this.lastCpuWet[1]=cpuB;
          if(isGPU){this.lastGpuWet[0]=gpuA;this.lastGpuWet[1]=gpuB;this.lastGpuAvailable=true;}else this.lastGpuAvailable=false;
          let wa=a*this.mix*this.wetGain,wb=b*this.mix*this.wetGain;
          // FIX24: direct and reflection are reconstructed at one common transport latency.
          // This removes the old live-direct + delayed-field comb structure.
          const directL=wetTime>=0?this.directHistory[0][i]:0,directR=wetTime>=0?this.directHistory[1][i]:0;
          qualityL=directL;qualityR=directR;qualityValid=wetTime>=0;
          if(this.reflectionClarity){const protectedWet=this.reflectionClarity.process(wa,wb,directL,directR);wa=protectedWet[0];wb=protectedWet[1];}
          // Observe post-Clarity reflection BEFORE the new balance correction.
          // No transient-by-transient gain chasing: control updates once per quantum
          // on smoothed power, with a further 160 ms per-sample gain slew.
          if(wetTime>=0){
            balanceBlockDry+=(directL*directL+directR*directR)*this.directGain*this.directGain;
            balanceBlockRaw+=wa*wa+wb*wb;balanceBlockCount++;
          }
          this.wetBalanceGain+=(this.wetBalanceGoal-this.wetBalanceGain)*this.wetBalanceSlew;
          if(this.wetBalanceEnabled){wa*=this.wetBalanceGain;wb*=this.wetBalanceGain;}
          
          this.wetEnergy+=wa*wa+wb*wb;
          if(wetTime>=0){quantumDelayedInputEnergy+=directL*directL+directR*directR;quantumHadDelayedInput=true;}
          this.crossfeedState[0]+=this.crossfeedAlpha*(directL-this.crossfeedState[0]);
          this.crossfeedState[1]+=this.crossfeedAlpha*(directR-this.crossfeedState[1]);
          const cfL=this.crossfeedState[1]*this.crossfeedGain,cfR=this.crossfeedState[0]*this.crossfeedGain;
          diagnosticDryL=directL*this.directGain;diagnosticDryR=directR*this.directGain;diagnosticWetL=wa;diagnosticWetR=wb;
          const dl=diagnosticDryL+diagnosticWetL+cfL,dr=diagnosticDryR+diagnosticWetR+cfR;
          if(ctcRunning){const y=this.ctc.process(dl,dr);out[0][f]=y[0];if(out[1])out[1][f]=y[1];}
          else{out[0][f]=dl;if(out[1])out[1][f]=dr;}
        }
      }else{
        out[0][f]=left;if(out[1])out[1][f]=right;
      }
      if(this.enabled&&!this.safetyBypass&&this.nextgenMonitor?.active){const y=this.nextgenMonitor.process(out[0][f],out[1]?.[f]??out[0][f]);out[0][f]=y[0];if(out[1])out[1][f]=y[1];}
      if(directTap?.[0])directTap[0][f]=diagnosticDryL;
      if(directTap?.[1])directTap[1][f]=diagnosticDryR;
      if(wetTap?.[0])wetTap[0][f]=diagnosticWetL;
      if(wetTap?.[1])wetTap[1][f]=diagnosticWetR;
      for(let ch=2;ch<out.length;ch++)out[ch][f]=0;
      const ol=out[0][f],or=out[1]?.[f]??ol;
      if(this.qualitySkipFrames>0)this.qualitySkipFrames--;else if(qualityValid)this.qualityMeter?.observe(qualityL,qualityR,ol,or);
      this.outputPeak=Math.max(this.outputPeak,Math.abs(ol),Math.abs(or));this.outputEnergy+=ol*ol+or*or;
      quantumOutputEnergy+=ol*ol+or*or;quantumOutputPeak=Math.max(quantumOutputPeak,Math.abs(ol),Math.abs(or));
    }
    if(quantumHadDelayedInput){
      const inRms=Math.sqrt(quantumDelayedInputEnergy/Math.max(1,2*frames));
      const outRms=Math.sqrt(quantumOutputEnergy/Math.max(1,2*frames));
      // Exact/near-exact silence while a delayed direct block is clearly active is not
      // expected from normal HRTF cancellation. It points to an internal zero block.
      const unexpectedZero=inRms>1e-4&&outRms<1e-9&&quantumOutputPeak<1e-8;
      if(unexpectedZero){this.unexpectedZeroQuanta++;if(this.unexpectedZeroRun===0)this.unexpectedZeroEvents++;this.unexpectedZeroRun++;this.maxUnexpectedZeroRun=Math.max(this.maxUnexpectedZeroRun,this.unexpectedZeroRun);this.lastUnexpectedZeroFrame=this.frame;}
      else this.unexpectedZeroRun=0;
    }else this.unexpectedZeroRun=0;
    this.checkDeadlines();
    if(this.ctc.fault&&!this.ctcFaultReported){this.ctcFaultReported=true;this.port.postMessage({type:"atomic-ctc-fault",error:"Non-finite CTC state rejected; CTC bypass retained until restart"});}
    if(usedGPU)this.stats.gpuBlocksUsed++;if(usedCPU)this.stats.cpuBlocksUsed++;
    if(usedGPU)this.reportGpuBlocks++;if(usedCPU)this.reportCpuBlocks++;
    if(started!==null){const ms=performance.now()-started;if(Number.isFinite(ms)&&ms>=0){this.lastProcessMs=ms;this.emaProcessMs=this.emaProcessMs===null?ms:this.emaProcessMs*.95+ms*.05;this.maxProcessMs=Math.max(this.maxProcessMs||0,ms);if(this.nextgenEnabled){this.nextgenProcessTimes[this.nextgenTimeCursor++&255]=ms;this.nextgenTimeCount=Math.min(256,this.nextgenTimeCount+1);}if(ms>frames*1000/sampleRate)this.stats.overrunBlocks++;}}
    this.reportFrames+=frames;
    // Wet/Dry balancing is based on actual post-Clarity wet energy and delayed
    // direct energy.  The low-level gate prevents unstable noise-floor pumping.
    if(balanceBlockCount>0){
      const inv=1/(2*balanceBlockCount),a=1-Math.exp(-balanceBlockCount/(sampleRate*.250));
      this.wetBalanceDryPower+=(balanceBlockDry*inv-this.wetBalanceDryPower)*a;
      this.wetBalanceRawPower+=(balanceBlockRaw*inv-this.wetBalanceRawPower)*a;
      this.wetBalanceDryEnergy+=balanceBlockDry;this.wetBalanceRawEnergy+=balanceBlockRaw;
      if(this.wetBalanceDryPower>1e-6&&this.wetBalanceRawPower>1e-14){
        this.wetBalanceMeasuredDb=10*Math.log10(this.wetBalanceRawPower/this.wetBalanceDryPower);
        const targetLinear=10**(this.wetBalanceTargetDb/20);
        this.wetBalanceGoal=this.wetBalanceEnabled?Math.max(1,Math.min(this.wetBalanceMax,targetLinear*Math.sqrt(this.wetBalanceDryPower/this.wetBalanceRawPower))):1;
        this.wetBalanceValidBlocks++;
      } else if(this.wetBalanceDryPower<=1e-7){
        // Never amplify a nearly silent wet tail to a full-scale noise floor.
        this.wetBalanceGoal=1;
      }
    }
    if(this.reportFrames>=this.reportEveryFrames){
      this.port.postMessage({type:"atomic-runtime",...this.stats,enabled:this.enabled,mix:this.mix,version:this.conv.version,kernelReady:Boolean(this.conv.target),coefficientsChanging:this.conv.blend<1,
        wetGainDb:20*Math.log10(this.wetGain),wetBalance:{enabled:this.wetBalanceEnabled,targetDb:this.wetBalanceTargetDb,preBalanceWetToDryDb:this.wetBalanceDryEnergy>0&&this.wetBalanceRawEnergy>0?10*Math.log10(this.wetBalanceRawEnergy/this.wetBalanceDryEnergy):null,smoothedPreBalanceDb:this.wetBalanceMeasuredDb,correctionDb:20*Math.log10(Math.max(1e-10,this.wetBalanceGain)),maxCorrectionDb:18,validBlocks:this.wetBalanceValidBlocks,postBalanceWetToDryDb:this.wetBalanceDryEnergy>0&&this.wetEnergy>0?10*Math.log10(this.wetEnergy/this.wetBalanceDryEnergy):null},wetRms:Math.sqrt(this.wetEnergy/(2*this.reportFrames)),reflectionBudgetMix:this.mix,effectiveReflectionGain:this.mix*this.wetGain,directReconstructionGain:this.directGain,crossfeedGain:this.crossfeedGain,ctcRevision:this.ctcRevision,ctc:{...this.ctc.params,appliedFeedback:this.ctc.feedback,appliedDelayMs:this.ctc.delay*1000/sampleRate,faultBypass:this.ctc.fault,backend:"CPU recursive IIR / whole atomic stereo mix"},stageDiagnostics:{atomicInput:readStage(this.stageMetrics.input),atomicCpuOutput:readStage(this.stageMetrics.cpu),atomicGpuOutput:readStage(this.stageMetrics.gpu)},deadlineWindow:{blocks:this.deadlineWindow.length,misses:this.deadlineWindow.filter(Boolean).length,capacity:64},deadlineDemotions:this.deadlineDemotions,gpuAdoptionIndex:this.gpuAdoptionSamples>0?this.gpuAdoptionIndex:null,gpuAdoptionSamples:this.gpuAdoptionSamples,gpuAssistState:this.gpuAssistState,
        audioFaultLatched:this.audioFaultLatched,gpuFaultLatched:this.gpuFaultLatched,kernelUpdatePending:Boolean(this.pendingKernels),cpuScheduling:"two-quantum-partitioned",
        gpuAudio:this.gpuEnabled,gpuCandidate:this.gpuCandidate,gpuTransportQualified:this.gpuTransportQualified,gpuTransportProbe:this.gpuProbeStats(),gpuProbeRejects:this.gpuProbeRejects,inFlight:this.pending.size,poolAvailable:this.pool.length,kernelLength:this.length,sampleRate,quantumFrames:frames,runGeneration:this.runGeneration,audioFrames:this.frame,cpuConvolverBackend:this.cpuConvolverBackend,gpuDirectTransport:this.directTransportStats(),
        inputPeak:this.inputPeak,outputPeak:this.outputPeak,outputRms:Math.sqrt(this.outputEnergy/(2*this.reportFrames)),reportGpuBlocks:this.reportGpuBlocks,reportCpuBlocks:this.reportCpuBlocks,
        timingSupported:this.timingSupported,lastProcessMs:this.lastProcessMs,emaProcessMs:this.emaProcessMs,maxProcessMs:this.maxProcessMs,quantumBudgetMs,
        audioQuality:this.qualityMeter?.snapshot()||null,qualityEpoch:this.qualityEpoch,
        nextgen:{clarity:this.reflectionClarity?.snapshot(true)||null,monitor:this.nextgenMonitor?.snapshot()||null,processTimeSamples:this.nextgenEnabled&&this.timingSupported?this.nextgenProcessTimes.slice(0,this.nextgenTimeCount):null,hopAlignedPublish:true,transientDefers:this.nextgenTransientDefers,transientHoldHops:this.nextgenTransientHold,transientMaxExtraWaitMs:60},
        kernelCommitTiming:{lastMs:this.lastKernelCommitMs,maxMs:this.maxKernelCommitMs,count:this.kernelCommitCount,hostValidated:this.hostValidatedKernelCount},
        bassTransitionGuard:{active:this.bassGuardHoldHops>0,holdHops:this.bassGuardHoldHops,maxHoldHops:this.bassGuardMaxHoldHops,safeSearchHops:this.bassGuardSafeSearchHops,pendingAgeHops:this.bassGuardPendingAgeHops,eligibleAgeHops:this.bassGuardEligibleAgeHops,pendingHostWaitHops:this.pendingHostWaitHops,lastCommitHostWaitHops:this.lastCommitHostWaitHops,lastCommitBassEligibleAgeHops:this.lastCommitBassEligibleAgeHops,lowRatio:this.bassGuardLastRatio,rms:this.bassGuardLastRms,crest:this.bassGuardLastCrest,slopeDbPerHop:this.bassGuardLastSlopeDb,heldUpdates:this.bassGuardHeldUpdates,safeCommits:this.bassGuardSafeCommits,deferredForceHops:this.bassGuardDeferredForceHops,forcedCommits:this.bassGuardForcedCommits,lastCommitMode:this.bassGuardLastCommitMode,lastCommitReason:this.bassGuardLastCommitReason,lastForcedReason:this.bassGuardLastForcedReason},
        kernelScheduler:{mode:"latest-wins-native-hrtf-degrit",hrtfSource:this.hrtfSource,minCommitGapHops:this.kernelCommitMinGapHops,minCommitGapMs:this.kernelCommitMinGapHops*AtomicCore.HOP*1000/sampleRate,morphWaitHops:this.kernelMorphWaitHops,minGapWaitHops:this.kernelMinGapWaitHops,coalescedUpdates:this.stats.coalescedKernelUpdates,lastCommitAgeHops:Number.isFinite(this.lastKernelCommitFrame)?Math.max(0,(this.frame-this.lastKernelCommitFrame)/AtomicCore.HOP):null},
        crossDspArbiter:{hostHoldHops:this.hostTransitionHoldHops,hostWaitHops:this.hostTransitionWaitHops,hostGuardEvents:this.hostTransitionGuardEvents,lastHostSource:this.lastHostTransitionSource},
        recentTransitionEvents:this.transitionEvents.slice(-16).map(e=>({...e,ageMs:Math.max(0,(this.frame-e.frame)*1000/sampleRate)})),
        // FIX59 adds read-only event correlation only; audible DSP is identical to FIX58.
        realtimeCoreFix:"FIX63-transient-arbiter-forced-causality",
        renderWatchdog:{wallClockSupported:this.wallClockSupported,renderGapCount:this.renderGapCount,wallGap10msCount:this.wallGap10msCount,estimatedMissedQuanta:this.estimatedMissedQuanta,maxWallGapMs:this.maxWallGapMs,lastWallGapMs:this.lastWallGapMs,unexpectedZeroQuanta:this.unexpectedZeroQuanta,unexpectedZeroEvents:this.unexpectedZeroEvents,maxUnexpectedZeroRun:this.maxUnexpectedZeroRun,maxUnexpectedZeroMs:this.maxUnexpectedZeroRun*quantumBudgetMs,lastUnexpectedZeroFrame:this.lastUnexpectedZeroFrame,wallGapThresholdMs:Math.max(12,quantumBudgetMs*6)},
        wetTransportLatencyMs:this.transportDelay*1000/sampleRate,directLatencyFrames:this.transportDelay,directLatencyMs:this.transportDelay*1000/sampleRate,gpuLeadMs:(this.transportDelay-C.GPU_BATCH)*1000/sampleRate,composition:"unified-common-latency-direct-reflection-crossfeed",motionSpeed:this.motionSpeed,kernelFadeBlocks:this.kernelFadeBlocks,kernelTransition:sampleRate>=96000?`${this.kernelFadeBlocks}-hop-${(this.kernelFadeBlocks*AtomicCore.HOP*1000/sampleRate).toFixed(1)}ms-adaptive-smootherstep-spectral-morph`:`${Math.round(this.kernelFadeBlocks*AtomicCore.HOP*1000/sampleRate)}ms-bass-safe-window-latest-wins-smootherstep-spectral-morph`});
      this.reportFrames=0;this.reportGpuBlocks=0;this.reportCpuBlocks=0;this.inputPeak=0;this.outputPeak=0;this.outputEnergy=0;this.wetEnergy=0;this.wetBalanceRawEnergy=0;this.wetBalanceDryEnergy=0;
      this.qualityMeter?.clear();this.stageMetrics={input:stageMetric(),cpu:stageMetric(),gpu:stageMetric()};
    }
    return !this.disposed;
  }
}
registerProcessor("yurika-atomic-sphere",YurikaAtomicSphereProcessor);
