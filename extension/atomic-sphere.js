(() => {
  "use strict";
  const C=globalThis.YurikaAtomicCore;
  const nativeBanks=new Map();
  let cpuConvolverModulePromise=null;
  function issue(stage,scope,message){
    const value=message?String(message):null;if(stage.errors[scope]===value)return;
    stage.errors[scope]=value;
    if(value){stage.events.push({atMs:Date.now(),scope,message:value});if(stage.events.length>12)stage.events.shift();}
    stage.error=stage.errors.module||stage.errors.fir||stage.errors.worker||stage.errors.gpu||stage.errors.ctc||null;
    stage.hrtfError=stage.errors.hrtf||null;
  }
  const url=file=>globalThis.chrome?.runtime?.getURL?.(file)||file;
  const transportClock=()=>globalThis.performance?.now?.()??Date.now();
  async function getCpuConvolverModule(){
    if(!cpuConvolverModulePromise)cpuConvolverModulePromise=(async()=>{
      const response=await fetch(url("atomic-convolver-core.wasm"),{cache:"no-store"});
      if(!response.ok)throw Error(`Atomic CPU WASM HTTP ${response.status}`);
      return await WebAssembly.compile(await response.arrayBuffer());
    })().catch(error=>{cpuConvolverModulePromise=null;throw error;});
    return await cpuConvolverModulePromise;
  }
  function ramp(param,value,ctx,seconds=.080){
    try{
      if(typeof param.cancelAndHoldAtTime==="function")param.cancelAndHoldAtTime(ctx.currentTime);
      else{const held=param.value;param.cancelScheduledValues(ctx.currentTime);param.setValueAtTime(held,ctx.currentTime);}
      param.linearRampToValueAtTime(value,ctx.currentTime+seconds);
    }catch{param.value=value;}
  }
  function timeout(promise,ms){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Native HRTF capture timeout")),ms);})]).finally(()=>clearTimeout(timer));}
  async function captureNativeBank(sr){
    const Offline=globalThis.OfflineAudioContext||globalThis.webkitOfflineAudioContext;
    if(!Offline)throw Error("OfflineAudioContext unavailable");
    const dirs=C.directions(),hl=C.hrirLength(sr),stride=C.pow2(Math.ceil(sr*.035)),lead=256;
    const ctx=new Offline(2,dirs.length*stride+stride,sr),impulse=ctx.createBuffer(1,1,sr);impulse.getChannelData(0)[0]=1;
    for(let i=0;i<dirs.length;i++){
      const src=ctx.createBufferSource(),p=ctx.createPanner(),d=dirs[i];
      src.buffer=impulse;p.panningModel="HRTF";p.distanceModel="inverse";p.refDistance=1;p.rolloffFactor=0;p.coneOuterGain=1;
      p.positionX.value=d.x;p.positionY.value=d.y;p.positionZ.value=d.z;
      src.connect(p);p.connect(ctx.destination);src.start((i*stride+lead)/sr);
    }
    const rendered=await timeout(ctx.startRendering(),6000),channels=[rendered.getChannelData(0),rendered.getChannelData(1)];
    const records=[];let commonLead=stride;
    for(let i=0;i<dirs.length;i++)for(let ear=0;ear<2;ear++){
      const a=channels[ear].subarray(i*stride+lead,(i+1)*stride+lead),peak=Math.max(...a.map(Math.abs));
      if(!Number.isFinite(peak)||peak<1e-7)throw Error("Native HRTF returned an empty direction");
      let first=0;while(first<a.length&&Math.abs(a[first])<peak*1e-5)first++;
      commonLead=Math.min(commonLead,first);records.push(a);
    }
    const data=new Float32Array(dirs.length*2*hl);let tailEnergy=0,totalEnergy=0,lateEnergy=0;
    records.forEach((a,i)=>{data.set(a.subarray(commonLead,commonLead+hl),i*hl);
      for(let t=commonLead;t<a.length;t++){const e=a[t]*a[t];totalEnergy+=e;if(t>=commonLead+hl)tailEnergy+=e;if(t>=commonLead+8)lateEnergy+=e;}
    });
    if(tailEnergy/Math.max(totalEnergy,1e-20)>.005)throw Error("Native HRTF tail exceeds the FIR budget");
    if(lateEnergy/Math.max(totalEnergy,1e-20)<.0001)throw Error("Native HRTF appears to be amplitude-only panning");
    return {data,length:hl,directions:dirs,source:"browser-native-hrtf",personalized:false,commonLatencyRemovedFrames:commonLead,discardedTailEnergyRatio:tailEnergy/totalEnergy};
  }
  function getNativeBank(sr){
    if(!nativeBanks.has(sr))nativeBanks.set(sr,captureNativeBank(sr).catch(e=>{nativeBanks.delete(sr);throw e;}));
    return nativeBanks.get(sr);
  }
  function createFir(ctx,input){
    const output=ctx.createGain(),dry=ctx.createGain();dry.gain.value=1;input.connect(dry);dry.connect(output);
    const branches=[];
    for(let i=0;i<2;i++){
      const node=ctx.createConvolver(),gain=ctx.createGain();node.normalize=false;gain.gain.value=0;node.connect(gain);gain.connect(output);
      branches.push({node,gain,connected:false});
    }
    return {ctx,input,output,dry,branches,active:-1,key:null,enabled:false,timer:null,pendingTimer:null,readyAt:0,groupDelayFrames:0,params:null,error:null,onChange:()=>{}};
  }
  function applyFir(stage,settings,on){
    if(!stage)return;
    const enabled=Boolean(on&&settings.atomicFirEnabled),key=JSON.stringify([settings.atomicFirBassDb,settings.atomicFirMidDb,settings.atomicFirAirDb]);
    if(stage.pendingTimer){clearTimeout(stage.pendingTimer);stage.pendingTimer=null;}
    if(!enabled&&!stage.enabled&&stage.active<0)return;
    if(enabled&&stage.enabled&&stage.key===key)return;
    // Do not replace an impulse on a branch that is still fading out.
    // Slider bursts are coalesced into one update after the current fade.
    if(enabled&&stage.key!==key&&stage.active>=0&&stage.ctx.state==="running"&&stage.ctx.currentTime<stage.readyAt){
      stage.pendingTimer=setTimeout(()=>{stage.pendingTimer=null;applyFir(stage,settings,true);stage.onChange();},Math.ceil((stage.readyAt-stage.ctx.currentTime)*1000)+1);return;
    }
    if(stage.timer){clearTimeout(stage.timer);stage.timer=null;}
    if(!enabled){
      ramp(stage.dry.gain,1,stage.ctx);for(const b of stage.branches)ramp(b.gain.gain,0,stage.ctx);
      if(stage.enabled)stage.readyAt=Math.max(stage.readyAt,stage.ctx.currentTime+.100);
      stage.enabled=false;stage.groupDelayFrames=0;
      stage.timer=setTimeout(()=>{stage.timer=null;if(stage.enabled)return;for(const b of stage.branches)if(b.connected){try{stage.input.disconnect(b.node);}catch{}b.connected=false;}},120);
      return;
    }
    const reuse=stage.key===key&&stage.active>=0,next=reuse?stage.active:(stage.active+1)%2,b=stage.branches[next],params=reuse?stage.params:C.correctionFIR(stage.ctx.sampleRate,settings);
    if(!reuse){const buffer=stage.ctx.createBuffer(1,params.data.length,stage.ctx.sampleRate);buffer.getChannelData(0).set(params.data);b.node.buffer=buffer;}
    if(!b.connected){stage.input.connect(b.node);b.connected=true;}
    ramp(stage.dry.gain,0,stage.ctx);ramp(b.gain.gain,1,stage.ctx);
    if(stage.active>=0&&stage.active!==next)ramp(stage.branches[stage.active].gain.gain,0,stage.ctx);
    stage.active=next;stage.key=key;stage.enabled=true;stage.groupDelayFrames=params.groupDelayFrames;stage.params=params;
    stage.readyAt=stage.ctx.currentTime+.100;
    stage.timer=setTimeout(()=>{stage.timer=null;for(let i=0;i<2;i++)if(i!==stage.active&&stage.branches[i].connected){try{stage.input.disconnect(stage.branches[i].node);}catch{}stage.branches[i].connected=false;}},120);
  }
  async function createStage(ctx,input,onStateChange=()=>{}){
    const raw=ctx.createGain(),dry=ctx.createGain(),processed=ctx.createGain();dry.gain.value=1;processed.gain.value=0;
    input.connect(dry);dry.connect(raw);processed.connect(raw);
    const stage={ctx,input,dry,processed,raw,output:raw,node:null,available:false,enabled:false,disposed:false,
      bank:null,nextgenComposer:globalThis.YurikaNextgenSpatial?new globalThis.YurikaNextgenSpatial.Composer(ctx.sampleRate):null,nextgenState:null,nextgenResetEpoch:0,motionClock:new C.MotionClock(),activeHrtfSource:"pending",hrtfError:null,worker:null,workerKey:null,workerReady:false,busy:false,
      version:0,activeVersion:0,backend:"cpu",gpuAudio:false,error:null,runtime:{},lastRuntimeAtMs:0,timer:null,motionTimerIntervalMs:0,settings:{},onStateChange,fir:null,positions:[],gpuInfo:{},nativeRequested:false,lastStableKernels:null,temporalHrtf:null,fieldDiagnostics:null,
      errors:{},events:[],workerGeneration:0,buildJob:null,buildTimer:null,pendingBuild:false,resumeBuildPending:false,workerStatus:"stopped",nativeGeneration:0,hrtfStatus:"idle",safetyBypass:false,ctcRevision:0,ctcKey:null,transportJobs:new Map(),transportRows:[],gpuOutputMetrics:null,gpuDirectTransport:false,gpuDirectTransportError:null,gpuSharedTransport:false,gpuSharedTransportError:null,
      realtimePressure:0,realtimePressureHold:0,lastOverrunBlocks:0,lastRenderGapCount:0,motionThrottleCount:0,gpuTransportQualified:false,gpuTransportCalibration:null,onTransitionEvent:null,lastTransitionEvent:null,hostTransitionEvents:[]};
    try{stage.fir=createFir(ctx,raw);stage.fir.onChange=onStateChange;stage.output=stage.fir.output;}catch(error){stage.firUnavailableReason=`FIR unavailable: ${error.message}`;issue(stage,"fir",stage.firUnavailableReason);}
    try{
      if(ctx.sampleRate<8000||ctx.sampleRate>192000)throw Error(`Atomic spatial rate unsupported: ${ctx.sampleRate} Hz`);
      const cpuConvolverModule=await getCpuConvolverModule().catch(error=>{stage.cpuConvolverError=String(error?.message||error);return null;});
      await ctx.audioWorklet.addModule(url("atomic-sphere-worklet.js"));
      const node=new AudioWorkletNode(ctx,"yurika-atomic-sphere",{numberOfInputs:1,numberOfOutputs:3,channelCount:2,outputChannelCount:[2,2,2],channelCountMode:"explicit",channelInterpretation:"speakers",processorOptions:cpuConvolverModule?{wasmModule:cpuConvolverModule}:{}});
      stage.node=node;stage.available=true;input.connect(node);node.connect(processed);
      node.port.onmessage=e=>{
        const m=e.data||{};
        if(stage.disposed)return;
        if(m.type==="atomic-runtime"){
          stage.runtime={...m};stage.lastRuntimeAtMs=Date.now();
          if(m.nextgen?.processTimeSamples?.length){const a=Array.from(m.nextgen.processTimeSamples).filter(Number.isFinite).sort((x,y)=>x-y),at=p=>a[Math.min(a.length-1,Math.ceil(p*a.length)-1)]??null;stage.runtime.nextgen={...m.nextgen,processTiming:{samples:a.length,p50Ms:at(.5),p95Ms:at(.95),p99Ms:at(.99),maxMs:a.length?a[a.length-1]:null,scope:"Atomic AudioWorklet quantum inclusive of all Atomic processing"}};delete stage.runtime.nextgen.processTimeSamples;}
          // FIX39 RT: react to fresh render pressure, not a historical max. A new
          // overrun/render-gap temporarily slows only HRTF rebuild cadence; audio DSP
          // and its current FIR remain fully active.
          const overrun=Number(m.overrunBlocks)||0,gaps=Number(m.renderWatchdog?.renderGapCount)||0,budget=Math.max(.1,Number(m.quantumBudgetMs)||1);
          const freshHard=overrun>stage.lastOverrunBlocks||gaps>stage.lastRenderGapCount;
          const soft=Number.isFinite(m.emaProcessMs)&&m.emaProcessMs>budget*.62;
          stage.lastOverrunBlocks=overrun;stage.lastRenderGapCount=gaps;
          const before=stage.realtimePressure;
          if(freshHard){stage.realtimePressure=2;stage.realtimePressureHold=8;}
          else if(soft){stage.realtimePressure=Math.max(stage.realtimePressure,1);stage.realtimePressureHold=Math.max(stage.realtimePressureHold,4);}
          else if(stage.realtimePressureHold>0)stage.realtimePressureHold--;
          else stage.realtimePressure=Math.max(0,stage.realtimePressure-1);
          if(stage.realtimePressure!==before){if(stage.realtimePressure>before)stage.motionThrottleCount++;armMotionTimer(stage);if(stage.settings.atomicNgEnabled){sendConfig(stage);requestBuild(stage,true);}}
        }
        else if(m.type==="atomic-transition-event"){
          // FIX64 diagnostics only: stamp the event on receipt with the same host wall clock
          // used by Hall/Scene/Valley/Edge event logging. Keep the original Worklet frame so
          // audio-frame chronology remains available for audits without mixing the clocks.
          const hostAtMs=Date.now();
          stage.lastTransitionEvent={...(m.event||{}),atMs:hostAtMs,clockSource:"host-receive"};
          stage.hostTransitionEvents.push(stage.lastTransitionEvent);
          if(stage.hostTransitionEvents.length>24)stage.hostTransitionEvents.shift();
          try{stage.onTransitionEvent?.(stage.lastTransitionEvent);}catch{}
        }
        else if(m.type==="atomic-gpu-direct-status"){stage.gpuDirectTransport=Boolean(m.active);stage.gpuDirectTransportError=m.error||null;onStateChange();}
        else if(m.type==="atomic-cpu-backend-warning"){stage.cpuConvolverError=String(m.error||"Atomic CPU WASM unavailable; JS fallback");stage.events.push({atMs:Date.now(),scope:"cpu",message:stage.cpuConvolverError});if(stage.events.length>12)stage.events.shift();onStateChange();}
        else if(m.type==="gpu-transport-probe"){if(stage.worker)stage.worker.postMessage(m);}
        else if(m.type==="atomic-gpu-qualified"){stage.gpuTransportQualified=true;stage.gpuTransportCalibration=m.transport||null;stage.gpuAudio=Boolean(stage.enabled&&!stage.safetyBypass&&!stage.gpuAudioFault);stage.gpuInfo={...stage.gpuInfo,gpuAudio:stage.gpuAudio,audioEligibilityReason:"fft-parity-and-live-transport-passed",liveTransport:m.transport||null};issue(stage,"gpu",null);onStateChange();}
        else if(m.type==="atomic-gpu-transport-reject"){stage.gpuTransportQualified=false;stage.gpuTransportCalibration=m.transport||null;stage.gpuAudio=false;stage.gpuInfo={...stage.gpuInfo,gpuAudio:false,audioEligibilityReason:m.reason||"transport-too-slow",liveTransport:m.transport||null};stage.worker?.postMessage({type:"transport-pressure",reason:m.reason||"transport-too-slow",transport:m.transport||null,window:m.window||null});node.port.postMessage({type:"gpu-disable",soft:true,reason:m.reason||"transport-too-slow"});onStateChange();}
        else if(m.type==="atomic-audio"){
          // FIX29 fallback relay. Normal GPU audio uses a direct MessageChannel between
          // AudioWorklet and Worker; keep this path for browsers that reject port transfer.
          if(stage.worker&&stage.gpuAudio&&!stage.safetyBypass){stage.transportJobs.set(m.start,transportClock());stage.worker.postMessage(m,[m.window.buffer]);}
          else node.port.postMessage({...m,output:null},[m.window.buffer]);
        }else if(m.type==="atomic-gpu-fault"){stage.gpuAudio=false;stage.gpuAudioFault=true;issue(stage,"gpu",m.error);stage.worker?.postMessage({type:"gpu-fault",reason:"validation-failure",error:m.error});node.port.postMessage({type:"gpu-disable"});onStateChange();}
        else if(m.type==="atomic-gpu-pressure"){stage.gpuAudio=false;stage.gpuTransportQualified=false;stage.gpuInfo={...stage.gpuInfo,gpuDeadlineMiss:true,audioEligibilityReason:"deadline-miss"};stage.worker?.postMessage({type:"deadline-pressure",window:m.window});node.port.postMessage({type:"gpu-disable",soft:true,reason:"deadline-miss"});onStateChange();}
        else if(m.type==="atomic-stage-fault")stage.onDiagnosticFault?.(m);
        else if(m.type==="atomic-ctc-fault"){issue(stage,"ctc",m.error);onStateChange();}
        else if(m.type==="atomic-fault")fallback(stage,m.error,true);
      };
      node.onprocessorerror=()=>fallback(stage,"Atomic AudioWorklet processor failed");
    }catch(error){issue(stage,"module",error.message);stage.available=false;}
    return {output:stage.output,stage};
  }
  function fallback(stage,error,recoverable=false){
    if(stage.disposed)return;stage.available=false;stage.enabled=false;stage.gpuAudio=false;issue(stage,"module",error);
    if(recoverable&&stage.onDiagnosticFault){
      // The processor is alive and its config/reset handler can clear CPU state.
      // Let the supervisor hold dry audio and validate recovery without killing GPU.
      stage.available=true;stage.onDiagnosticFault({stage:"Atomic Sphere CPU state",stageOrder:5.5,reason:error,kind:"safety-fault"});stage.onStateChange();return;
    }
    ramp(stage.dry.gain,1,stage.ctx,.012);ramp(stage.processed.gain,0,stage.ctx,.012);applyFir(stage.fir,stage.settings,false);
    if(stage.timer){clearInterval(stage.timer);stage.timer=null;}
    if(stage.worker&&stage.settings.atomicEnabled){stage.worker.postMessage({type:"safety-bypass",active:true});stage.node?.port.postMessage({type:"gpu-disable"});}
    else stopWorker(stage,"audio-processor-fault");
    stage.onStateChange();
  }
  function acceptKernels(stage,m){
    if(stage.disposed||!stage.enabled&&!stage.safetyBypass||m.version<stage.activeVersion)return;
    const size=4*Math.ceil(C.kernelLength(stage.ctx.sampleRate)/C.HOP)*C.HOP*4;
    if(!(m.spectra instanceof Float32Array)||m.spectra.length!==size||!Number.isSafeInteger(m.version)||m.spectra.some(v=>!Number.isFinite(v))){
      if(stage.worker)workerFailure(stage,"Invalid worker FIR spectrum; CPU field retained");else fallback(stage,"Invalid atomic FIR spectrum");return;
    }
    stage.nextgenState=m.nextgen||null;stage.activeVersion=m.version;stage.backend=m.backend;stage.gpuAudio=Boolean(m.gpuAudio&&stage.gpuTransportQualified&&!stage.gpuAudioFault&&!stage.safetyBypass);stage.activeHrtfSource=m.hrtfSource;
    stage.positions=m.positions;stage.fieldDiagnostics=m.fieldDiagnostics||null;stage.spread=m.spread||C.fieldSpread(m.positions||[]);stage.temporalHrtf=m.temporalHrtf||stage.temporalHrtf;stage.stereoEnabled=m.stereoEnabled;stage.stereoSideGain=m.stereoSideGain;stage.l1Bound=m.l1Bound;stage.normalization=m.normalization;
    // Full finite scan was completed above on the host/worker side. Mark the
    // transfer so the real-time AudioWorklet can skip a duplicate O(N) scan.
    stage.node.port.postMessage({type:"kernels",version:m.version,spectra:m.spectra,gpuAudio:stage.gpuAudio,hostValidated:true,temporalHrtf:m.temporalHrtf||null},[m.spectra.buffer]);
  }
  function advanceMotion(stage){
    return stage.motionClock.sample(stage.ctx.currentTime,stage.enabled?C.acousticMotionSpeed(stage.settings,stage.bank?.source||""):0);
  }
  function mainBuild(stage){
    const length=C.kernelLength(stage.ctx.sampleRate),requestedMotion=C.clamp(stage.settings.atomicSpeed,0,6,1),effectiveMotion=C.acousticMotionSpeed(stage.settings,stage.bank.source);
    const acousticSettings={...stage.settings,atomicSpeed:effectiveMotion},objects=C.objectsAt(advanceMotion(stage),{...acousticSettings,atomicSpeed:1},stage.bank.directions,stage.ctx.sampleRate,stage.nextgenComposer,stage.ctx.currentTime,stage.realtimePressure||0);
    stage.nextgenState=stage.nextgenComposer?.snapshot()||null;
    if(objects.propagation&&stage.activeVersion&&!stage.nextgenState?.publishRequested)return;
    let k=C.buildKernels(stage.bank,objects,length);k=C.stabilizeKernels(stage.lastStableKernels,k,length,{...stage.settings,atomicSpeed:requestedMotion},stage.bank.source);stage.lastStableKernels=k.kernels.slice();
    const compiled=C.compileKernels(k.kernels,length);
    acceptKernels(stage,{type:"atomic-kernels",version:++stage.version,spectra:compiled.spectra,fieldDiagnostics:C.measureReflectionField(objects,k.kernels,length),positions:objects.positions,spread:objects.spread,stereoEnabled:k.stereoEnabled,stereoSideGain:k.stereoSideGain,l1Bound:k.l1Bound,normalization:k.normalization,backend:"cpu",gpuAudio:false,hrtfSource:stage.bank.source,nextgen:stage.nextgenState,temporalHrtf:k.temporal||null});
  }
  function stopWorker(stage,reason="user-disabled"){
    if(stage.buildTimer){clearTimeout(stage.buildTimer);stage.buildTimer=null;}
    if(stage.worker){stage.worker.terminate();stage.worker=null;}
    stage.workerKey=null;stage.fieldDiagnostics=null;stage.busy=false;stage.buildJob=null;stage.pendingBuild=false;stage.workerReady=false;stage.workerStatus="stopped";stage.gpuAudio=false;stage.gpuTransportQualified=false;stage.gpuTransportCalibration=null;stage.backend="cpu";
    stage.node?.port.postMessage({type:"gpu-disable",reason,resetLive:reason==="user-disabled"});stage.transportJobs.clear();if(reason==="user-disabled")stage.transportRows=[];stage.gpuDirectTransport=false;stage.gpuSharedTransport=false;stage.lastStableKernels=null;stage.temporalHrtf=null;
    stage.gpuInfo={...stage.gpuInfo,gpuAudio:false,workerState:"stopped",deviceState:"released",audioEligibilityReason:reason,gpuFault:reason==="user-disabled"?null:stage.gpuInfo.gpuFault};
  }
  function workerFailure(stage,error){
    issue(stage,"worker",error);stopWorker(stage,"worker-fault");stage.workerFailed=true;stage.workerStatus="failed";stage.node?.port.postMessage({type:"gpu-disable"});
    if(stage.enabled&&!stage.disposed)try{mainBuild(stage);}catch(e){fallback(stage,e.message);}
    stage.onStateChange();
  }
  function ensureWorker(stage){
    if(stage.worker||typeof Worker==="undefined")return;
    try{
      const worker=stage.worker=new Worker(url("atomic-sphere-worker.js"));
      // FIX29: per-batch audio traffic should not bounce through offscreen.js twice.
      // MessagePort is transferable; establish a direct Worklet<->Worker channel and
      // retain the old relay as a compatibility fallback.
      try{
        // FIX35: Prefer a SharedArrayBuffer mailbox for real-time GPU audio. MessagePort
        // delivery measured 17-40 ms on the target Windows Chrome build even though
        // WebGPU completed in ~4 ms. The shared ring removes result-event delivery from
        // the AudioWorklet critical path. Direct MessagePort remains the fallback.
        if(globalThis.crossOriginIsolated===true&&typeof SharedArrayBuffer!=="undefined"&&typeof Atomics!=="undefined"){
          const slots=3,maxInputFrames=C.kernelLength(stage.ctx.sampleRate)+C.GPU_BATCH-1,header=4,stride=12;
          const ring={control:new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT*(header+slots*stride)),input:new SharedArrayBuffer(Float32Array.BYTES_PER_ELEMENT*slots*2*maxInputFrames),output:new SharedArrayBuffer(Float32Array.BYTES_PER_ELEMENT*slots*2*C.GPU_BATCH),slots,maxInputFrames,header,stride};
          stage.node.port.postMessage({type:"gpu-shared-ring",...ring});worker.postMessage({type:"gpu-shared-ring",...ring});
          stage.gpuSharedTransport=true;stage.gpuSharedTransportError=null;
        }else{stage.gpuSharedTransport=false;stage.gpuSharedTransportError=globalThis.crossOriginIsolated===true?"SharedArrayBuffer unavailable":"cross-origin isolation disabled for tabCapture compatibility";}
        const channel=new MessageChannel();
        stage.node.port.postMessage({type:"gpu-direct-port",port:channel.port1},[channel.port1]);
        worker.postMessage({type:"gpu-direct-port",port:channel.port2},[channel.port2]);
        stage.gpuDirectTransport=true;stage.gpuDirectTransportError=null;
      }catch(error){stage.gpuDirectTransport=false;stage.gpuSharedTransport=false;stage.gpuDirectTransportError=String(error?.message||error);}
      worker.onmessage=e=>{
        if(stage.disposed||stage.worker!==worker)return;const m=e.data||{};
        if(m.type==="atomic-backend"){
          if(m.generation!==stage.workerGeneration)return;
          stage.gpuInfo={...stage.gpuInfo,...m};
          if(m.gpuOutputMetrics)stage.gpuOutputMetrics={...m.gpuOutputMetrics,measuredAtMs:Date.now()};
          if(m.gpuFault){stage.gpuAudioFault=true;stage.gpuAudio=false;}
          if(m.error)issue(stage,"gpu",m.error);if(m.ready){stage.workerReady=true;stage.workerStatus="ready";}
          if(!m.gpuAudio){stage.gpuAudio=false;stage.gpuTransportQualified=false;stage.node.port.postMessage({type:"gpu-disable",soft:["deadline-miss","transport-too-slow","queue-pressure","stream-desync"].includes(m.audioEligibilityReason),reason:m.audioEligibilityReason||null});}
          else if(m.ready&&m.version===stage.activeVersion&&stage.enabled&&!stage.safetyBypass&&!stage.gpuAudioFault){stage.gpuAudio=false;stage.gpuTransportQualified=false;stage.gpuInfo={...stage.gpuInfo,gpuAudio:false,audioEligibilityReason:"transport-calibrating"};issue(stage,"gpu",null);stage.node.port.postMessage({type:"gpu-enable",version:stage.activeVersion,resetDeadline:true,benchmarkP95Ms:m.totalP95Ms,gpuLeadMs:m.gpuLeadMs});}
          if(m.backend==="cpu")stage.backend="cpu";
          if(m.failedJob)workerFailure(stage,m.error||"Atomic worker job failed");
        }else if(m.type==="gpu-transport-probe-reply"){stage.node.port.postMessage(m);}
        else if(m.type==="atomic-nextgen-idle"){
          if(m.generation!==stage.workerGeneration||m.version!==stage.buildJob?.version)return;
          if(stage.buildTimer){clearTimeout(stage.buildTimer);stage.buildTimer=null;}stage.busy=false;stage.buildJob=null;stage.nextgenState=m.nextgen||stage.nextgenState;
          if(stage.pendingBuild){stage.pendingBuild=false;requestBuild(stage,true);}
        }
        else if(m.type==="atomic-kernels"){
          if(m.generation!==stage.workerGeneration||m.version!==stage.buildJob?.version)return;
          if(stage.buildTimer){clearTimeout(stage.buildTimer);stage.buildTimer=null;}stage.busy=false;stage.buildJob=null;
          if(stage.pendingBuild){stage.pendingBuild=false;requestBuild(stage,true);}else acceptKernels(stage,m);
        }
        else if(m.type==="atomic-audio"){
          if(m.gpuMetrics)stage.gpuOutputMetrics={...m.gpuMetrics,measuredAtMs:Date.now()};
          const sent=stage.transportJobs.get(m.start);stage.transportJobs.delete(m.start);
          if(Number.isFinite(sent)&&Number.isFinite(m.timing?.totalMs)){const roundTrip=transportClock()-sent;stage.transportRows.push({roundTripMs:roundTrip,communicationMs:Math.max(0,roundTrip-m.timing.totalMs)});if(stage.transportRows.length>64)stage.transportRows.shift();}
          const transfers=[m.window.buffer];if(m.output)transfers.push(m.output.buffer);stage.node.port.postMessage(m,transfers);
        }
      };
      worker.onerror=e=>{
        if(stage.worker===worker&&!stage.disposed)workerFailure(stage,e.message||"Atomic worker failed");
      };
    }catch(error){workerFailure(stage,error.message);}
  }
  function requestBuild(stage,force=false){
    if(!stage.enabled||!stage.available||stage.disposed||stage.ctx.state==="closed")return;
    if(!force&&stage.settings.atomicSpeed===0&&stage.activeVersion&&!stage.settings.atomicNgEnabled)return;
    if(!stage.bank)stage.bank=C.makeParametricBank(stage.ctx.sampleRate,globalThis.YurikaAdaptiveV27?.hrtfProfile(stage.settings.hrtfProfile,stage.settings.hrtfAmount));
    if(!stage.workerFailed)ensureWorker(stage);
    if(stage.worker){
      if(stage.busy){if(force)stage.pendingBuild=true;return;}
      const key=JSON.stringify([stage.bank.source,stage.settings.atomicBackend,stage.settings.atomicGpuPreference,stage.bank.source==="legacy-parametric-directional"?stage.settings.hrtfProfile:null,stage.bank.source==="legacy-parametric-directional"?stage.settings.hrtfAmount:null]);
      if(key!==stage.workerKey){stage.workerKey=key;stage.workerReady=false;stage.workerStatus="initializing";stage.gpuAudio=false;stage.gpuTransportQualified=false;stage.gpuTransportCalibration=null;stage.gpuAudioFault=false;stage.gpuInfo={};issue(stage,"gpu",null);issue(stage,"worker",null);stage.node.port.postMessage({type:"gpu-disable",resetFault:true});stage.worker.postMessage({type:"configure",generation:++stage.workerGeneration,bank:stage.bank,length:C.kernelLength(stage.ctx.sampleRate),backend:stage.settings.atomicBackend,preference:stage.settings.atomicGpuPreference,sampleRate:stage.ctx.sampleRate,settings:stage.settings});}
      stage.busy=true;stage.buildJob={version:++stage.version,generation:stage.workerGeneration};
      const worker=stage.worker,job=stage.buildJob;
      stage.buildTimer=setTimeout(()=>{if(stage.worker===worker&&stage.buildJob===job&&!stage.disposed)workerFailure(stage,"Atomic worker response timed out; CPU field retained");},stage.workerReady?2500:15000);
      stage.worker.postMessage({type:"build",seconds:stage.ctx.currentTime,motionSeconds:advanceMotion(stage),settings:stage.settings,sampleRate:stage.ctx.sampleRate,realtimePressure:stage.realtimePressure||0,nextgenResetEpoch:stage.nextgenResetEpoch,...job});
    }else mainBuild(stage);
  }

  function motionUpdateIntervalMs(settings={},pressure=0,bankSource=""){
    const speed=C.clamp(settings.atomicSpeed,0,6,1);
    // FIX49: browser-native HRTF already carries direction-dependent phase/ITD.
    // Rebuilding that 4096-tap field every 125-167 ms at high motion made the
    // otherwise finite spectral morph audible as a fine "grit" texture. Keep
    // parametric behavior unchanged and deliberately lower only native-HRTF churn.
    const nativeHrtf=bankSource==="browser-native-hrtf";
    let interval=nativeHrtf?(speed>2.5?320:speed>1.5?280:250):(speed>2.5?125:speed>1.5?167:250);
    // FIX39 RT: preserve motion while healthy. Under measured render pressure,
    // reduce coefficient churn instead of bypassing/attenuating the spatial field.
    if(pressure>=2)interval=Math.max(interval,333);
    else if(pressure>=1)interval=Math.max(interval,250);
    return interval;
  }
  function armMotionTimer(stage){
    const interval=motionUpdateIntervalMs(stage.settings,stage.realtimePressure||0,stage.bank?.source||stage.activeHrtfSource||"");
    if(stage.timer&&stage.motionTimerIntervalMs===interval)return;
    if(stage.timer){clearInterval(stage.timer);stage.timer=null;}
    stage.motionTimerIntervalMs=interval;
    stage.timer=setInterval(()=>requestBuild(stage),interval);
  }
  function requestNative(stage){
    const generation=++stage.nativeGeneration;stage.nativeRequested=true;stage.hrtfStatus="capturing";issue(stage,"hrtf",null);
    getNativeBank(stage.ctx.sampleRate).then(bank=>{
      if(stage.disposed||generation!==stage.nativeGeneration||stage.settings.atomicHrtfSource==="parametric")return;
      advanceMotion(stage);stage.bank=bank;advanceMotion(stage);stage.hrtfStatus="native-ready";issue(stage,"hrtf",null);if(stage.safetyBypass)stage.resumeBuildPending=true;
      // FIX49: the timer may have been armed while the temporary parametric bank
      // was active. Re-arm it now so native-HRTF motion immediately gets the
      // anti-grit cadence, and refresh the Worklet's source-aware commit policy.
      sendConfig(stage);armMotionTimer(stage);requestBuild(stage,true);stage.onStateChange();
    }).catch(error=>{
      if(stage.disposed||generation!==stage.nativeGeneration||stage.settings.atomicHrtfSource==="parametric")return;
      stage.hrtfStatus="fallback";issue(stage,"hrtf",error.message);stage.onStateChange();
    });
  }
  function outputSettings(settings,options={}){
    const resolved=options.resolved||globalThis.YurikaSpatialDeviceProfiles?.resolve({requestedProfile:settings.spatialDeviceProfile,outputTarget:settings.spatialOutputTarget,label:options.outputLabel||settings.spatialOutputLabel||settings.headphoneOutputLabel,legacyDeviceProfile:settings.deviceProfile,headphoneIntent:Boolean(settings.hrtfEnabled||settings.headphoneCorrectionEnabled||settings.deviceProfile==="headphone")});
    const inferredUnknown=resolved?.reason?.startsWith("legacy-fallback")&&(!settings.deviceProfile||settings.deviceProfile==="stereo");
    const profile=resolved?.profile||{};
    return {...settings,
      atomicOutputClass:resolved&&!inferredUnknown?profile.deviceType:settings.hrtfEnabled||settings.headphoneCorrectionEnabled?"headphone":"unknown",
      atomicOutputProfile:resolved?.profileId||null,
      atomicProfileSpatialStrength:Number(profile.spatialStrength??.5),
      atomicProfileDistanceStrength:Number(profile.distanceStrength??.3),
      atomicProfileEarlyReflection:Number(profile.earlyReflectionAmount??.02),
      atomicProfileCrossfeed:Number(profile.crossfeedAmount??0),
      atomicProfileOutputGainCompensationDb:Number(profile.outputGainCompensation??0),
      atomicProfileSafeHeadroomDb:Number(profile.safeHeadroom??1.2)
    };
  }
  function sendConfig(stage){
    const s=stage.settings,key=JSON.stringify([stage.enabled,s.atomicOutputClass,s.atomicOutputProfile,s.atomicCtcEnabled,s.atomicCtcAmount,s.atomicSpeakerAngle,s.atomicSpeakerDistance,s.atomicAmount,s.atomicDepth,s.atomicWetBoostDb]);
    if(key!==stage.ctcKey){stage.ctcKey=key;stage.ctcRevision++;}
    const kind=String(s.atomicOutputClass||"unknown"),headphoneLike=["headphone","iem","earbuds","remote-binaural"].includes(kind);
    const strength=C.clamp(s.atomicProfileSpatialStrength,0,.8,.5),distance=C.clamp(s.atomicProfileDistanceStrength,0,1,.3);
    const legacyDepth=C.clamp(strength*(.74+.52*distance),0,.72);
    const baseReflection=C.clamp(C.clamp(s.atomicProfileEarlyReflection,0,.08,.02)*( .55+legacyDepth )*(headphoneLike?.68:1),0,headphoneLike?.055:.065,.02);
    const amountScale=C.clamp(C.clamp(s.atomicAmount,0,100,35)/35,0,2.2,1);
    const depth=C.clamp(s.atomicDepth,0,100,85)/100,depthScale=C.clamp((.55+.45*depth)/(.55+.45*.85),.55,1.15,1);
    const reflectionBudgetMix=C.clamp(baseReflection*amountScale*depthScale,0,.08,.02);
    const crossfeedGain=headphoneLike?C.clamp(C.clamp(s.atomicProfileCrossfeed,0,.06,0)*(.72+.28*strength)*.45,0,.045,0):0;
    const width=C.clamp(strength,0,headphoneLike?.72:.62,.5),safeHeadroom=C.clamp(C.clamp(s.atomicProfileSafeHeadroomDb,.8,2.2,1.2)+.35*width,.8,2.2,1.2);
    const profileComp=C.clamp(s.atomicProfileOutputGainCompensationDb,-3,1,0)*.48;
    const directCompDb=C.clamp(profileComp-.16*width-.12*baseReflection*10-.06*Math.max(0,safeHeadroom-1.2),-1,0,0);
    // FIX74: keep prior compensation while allowing bounded, user-controlled direct lift.
    const directBoostDb=C.clamp(s.atomicDirectBoostDb,0,2,1);
    const directEffectiveDb=C.clamp(directCompDb+directBoostDb,-1,2,0);
    const hrtfSource=s.atomicHrtfSource==="parametric"?"legacy-parametric-directional":stage.bank?.source||stage.activeHrtfSource||"";
    stage.node?.port.postMessage({type:"config",enabled:stage.enabled,safetyBypass:stage.safetyBypass,amount:s.atomicAmount,atomicSpeed:Number(s.atomicSpeed)||0,hrtfSource,wetBoostDb:s.atomicWetBoostDb,wetBalanceEnabled:s.atomicWetBalanceEnabled!==false,wetBalanceTargetDb:C.clamp(s.atomicWetTargetDb,-48,-32,-40),reflectionBudgetMix,crossfeedGain,directGain:10**(directEffectiveDb/20),directBoostDb,ctcSettings:s,ctcRevision:stage.ctcRevision,nextgenSettings:{...s,atomicNgPressure:stage.realtimePressure||0}});
  }
  function updateOutput(stage,options={}){if(!stage||stage.disposed)return;stage.settings=outputSettings(stage.settings,options);sendConfig(stage);}
  function retryGPU(stage){
    if(!stage||stage.disposed||!stage.available||!stage.settings.atomicEnabled||stage.safetyBypass)return false;
    if(stage.worker&&!stage.gpuInfo.gpuFault&&!stage.workerFailed){stage.worker.postMessage({type:"retest"});return true;}
    stage.workerFailed=false;stage.workerKey=null;stage.gpuAudioFault=false;requestBuild(stage,true);return true;
  }
  function apply(stage,settings={},options={}){
    if(!stage||stage.disposed)return;
    advanceMotion(stage);
    const previous=stage.settings,wasEnabled=stage.enabled,wasSafety=stage.safetyBypass;stage.settings=outputSettings(settings,options);
    if(Boolean(previous.atomicNgEnabled)!==Boolean(settings.atomicNgEnabled))stage.lastStableKernels=null;
    const enabled=Boolean(settings.atomicEnabled&&stage.available&&!options.safetyBypass);
    stage.safetyBypass=Boolean(options.safetyBypass);
    const shapeKeys=["atomicEnabled","atomicSpeed","atomicRadius","atomicElevation","atomicDepth","atomicStereoEnabled","atomicStereoWidth","atomicBackend","atomicGpuPreference","atomicHrtfSource","hrtfProfile","hrtfAmount"];
    shapeKeys.push(...Object.keys(settings).filter(k=>k.startsWith("atomicNg")&&!k.startsWith("atomicNgClarity")));
    if(previous.hrtfProfile!==settings.hrtfProfile||previous.atomicHrtfSource!==settings.atomicHrtfSource){stage.nextgenComposer?.reset("profile-change");stage.nextgenResetEpoch++;}
    const changed=shapeKeys.some(key=>previous[key]!==settings[key]);if(stage.safetyBypass&&changed)stage.resumeBuildPending=true;
    if(!wasEnabled||previous.atomicBackend!==settings.atomicBackend||previous.atomicGpuPreference!==settings.atomicGpuPreference)stage.workerFailed=false;
    stage.enabled=enabled;advanceMotion(stage);if(enabled&&!wasEnabled)issue(stage,"ctc",null);
    if(enabled&&!wasEnabled&&wasSafety)issue(stage,"module",null);
    sendConfig(stage);
    if(stage.worker&&wasSafety!==stage.safetyBypass)stage.worker.postMessage({type:"safety-bypass",active:stage.safetyBypass});
    ramp(stage.dry.gain,enabled?0:1,stage.ctx);ramp(stage.processed.gain,enabled?1:0,stage.ctx);
    try{applyFir(stage.fir,settings,enabled);issue(stage,"fir",!stage.fir&&enabled&&settings.atomicFirEnabled?stage.firUnavailableReason||"FIR correction unavailable":null);}catch(error){issue(stage,"fir",`FIR correction failed: ${error.message}`);applyFir(stage.fir,settings,false);}
    if(enabled){
      if(!stage.bank||stage.bank.source==="legacy-parametric-directional"&&(stage.resumeBuildPending||previous.hrtfProfile!==settings.hrtfProfile||previous.hrtfAmount!==settings.hrtfAmount))
        stage.bank=C.makeParametricBank(stage.ctx.sampleRate,globalThis.YurikaAdaptiveV27?.hrtfProfile(settings.hrtfProfile,settings.hrtfAmount));
      if(!stage.activeVersion)mainBuild(stage);
      const shapeChanged=(!wasEnabled&&!wasSafety)||changed;
      if(shapeChanged||stage.resumeBuildPending||!stage.worker&&stage.workerKey){stage.resumeBuildPending=false;requestBuild(stage,true);}
      if(wasSafety&&stage.workerReady&&stage.gpuInfo.gpuAudio&&!stage.gpuAudioFault){stage.gpuAudio=false;stage.gpuTransportQualified=false;stage.node?.port.postMessage({type:"gpu-enable",version:stage.activeVersion,resetDeadline:true,benchmarkP95Ms:stage.gpuInfo.totalP95Ms,gpuLeadMs:stage.gpuInfo.gpuLeadMs});}
      armMotionTimer(stage);
      if(settings.atomicHrtfSource==="parametric"){
        if(stage.nativeRequested){stage.nativeGeneration++;stage.nativeRequested=false;}
        stage.hrtfStatus="parametric";issue(stage,"hrtf",null);
        if(stage.bank.source!=="legacy-parametric-directional"){advanceMotion(stage);stage.bank=C.makeParametricBank(stage.ctx.sampleRate,globalThis.YurikaAdaptiveV27?.hrtfProfile(settings.hrtfProfile,settings.hrtfAmount));advanceMotion(stage);sendConfig(stage);armMotionTimer(stage);requestBuild(stage,true);}
      }else if(!stage.nativeRequested||previous.atomicHrtfSource==="parametric")requestNative(stage);
    }else{
      if(stage.timer){clearInterval(stage.timer);stage.timer=null;}stage.motionTimerIntervalMs=0;
      if(!settings.atomicEnabled||stage.ctx.state==="closed"||stage.available&&!stage.safetyBypass){stopWorker(stage);stage.nativeGeneration++;stage.nativeRequested=false;}
      else{stage.gpuAudio=false;stage.node?.port.postMessage({type:"gpu-disable"});}
    }
  }
  function snapshot(stage){
    if(!stage)return null;const sr=stage.ctx.sampleRate,age=stage.lastRuntimeAtMs?Math.max(0,Date.now()-stage.lastRuntimeAtMs):null;
    return {available:stage.available,enabled:stage.enabled,requestedEnabled:Boolean(stage.settings.atomicEnabled),nuclearCharge:79,electronCount:79,shells:C.SHELLS.map(s=>({name:s.name,count:s.count})),
      sampleRate:sr,contextState:stage.ctx.state,safetyBypass:stage.safetyBypass,backend:stage.backend,gpuAudio:stage.gpuAudio,gpuFaultLatched:Boolean(stage.gpuAudioFault),gpuInfo:stage.gpuInfo,gpuTransportQualified:stage.gpuTransportQualified,gpuTransportCalibration:stage.gpuTransportCalibration,workerStatus:stage.workerStatus,workerBusy:stage.busy,pendingBuild:stage.pendingBuild,cpuConvolverError:stage.cpuConvolverError||null,
      hrtfSource:stage.activeHrtfSource,hrtfRequested:stage.settings.atomicHrtfSource,hrtfStatus:stage.hrtfStatus,hrtfError:stage.hrtfError,personalized:false,error:stage.error,errors:{...stage.errors},events:stage.events.slice(),
      firAvailable:Boolean(stage.fir),firRequestedEnabled:Boolean(stage.enabled&&stage.settings.atomicFirEnabled),firEnabled:Boolean(stage.fir?.enabled),firGroupDelayFrames:stage.fir?.groupDelayFrames||0,firGroupDelayMs:(stage.fir?.groupDelayFrames||0)*1000/sr,firGainsDb:stage.fir?.params?.gainsDb||[0,0,0],
      iirCorrection:"existing headphone model / measurement profiles relocated to final processed stage",wetTransportLatencyMs:(C.transportDelay?C.transportDelay(sr):C.WET_DELAY)*1000/sr,
      firPending:Boolean(stage.fir?.pendingTimer),firRequestedGainsDb:[stage.settings.atomicFirBassDb||0,stage.settings.atomicFirMidDb||0,stage.settings.atomicFirAirDb||0],
      nextgen:stage.nextgenState||stage.nextgenComposer?.snapshot()||null,temporalHrtf:stage.temporalHrtf,directSpatialLatencyFrames:stage.enabled?(C.transportDelay?C.transportDelay(sr):C.WET_DELAY):0,kernelLength:C.kernelLength(sr),l1Bound:stage.l1Bound??null,normalization:stage.normalization??null,activeVersion:stage.activeVersion,positions:stage.positions,fieldDiagnostics:stage.fieldDiagnostics||null,spread:stage.spread||null,stereoEnabled:stage.stereoEnabled??null,stereoSideGain:stage.stereoSideGain??null,directBoostDb:C.clamp(stage.settings.atomicDirectBoostDb,0,2,1),wetBalanceEnabled:stage.settings.atomicWetBalanceEnabled!==false,wetBalanceTargetDb:C.clamp(stage.settings.atomicWetTargetDb,-48,-32,-40),wetBoostDb:C.clamp(stage.settings.atomicWetBoostDb,0,6,4),ctc:{...C.ctcParameters(stage.settings,sr),requestedEnabled:stage.settings.atomicCtcEnabled===true,profile:stage.settings.atomicOutputProfile},ctcRevision:stage.ctcRevision,gpuOutputMetrics:stage.gpuOutputMetrics,transportRows:stage.transportRows.slice(),runtime:{...stage.runtime,recentTransitionEventsHostClock:(stage.hostTransitionEvents||[]).slice(-16).map(e=>({...e,ageMs:Math.max(0,Date.now()-Number(e.atMs||Date.now())),clockSource:"host-receive"}))},
      motionUpdateIntervalMs:stage.motionTimerIntervalMs||motionUpdateIntervalMs(stage.settings,stage.realtimePressure||0,stage.bank?.source||stage.activeHrtfSource||""),realtimePressure:stage.realtimePressure||0,realtimePressureHold:stage.realtimePressureHold||0,motionThrottleCount:stage.motionThrottleCount||0,runtimeAgeMs:age,runtimeFresh:age!==null&&age<4500,runtimeReceived:stage.lastRuntimeAtMs>0,ai:false};
  }
  function resetNextgen(stage,reason="seek"){if(!stage||stage.disposed)return;stage.nextgenComposer?.reset(reason);stage.nextgenResetEpoch++;stage.pendingBuild=Boolean(stage.busy);if(stage.enabled)requestBuild(stage,true);}
  function dispose(stage){
    if(!stage||stage.disposed)return;stage.disposed=true;if(stage.timer)clearInterval(stage.timer);if(stage.fir?.timer)clearTimeout(stage.fir.timer);if(stage.fir?.pendingTimer)clearTimeout(stage.fir.pendingTimer);
    stage.nativeGeneration++;stopWorker(stage);if(stage.node){stage.node.onprocessorerror=null;stage.node.port.onmessage=null;try{stage.node.port.postMessage({type:"dispose"});}catch{}}
  }
  globalThis.YurikaAtomicSphere=Object.freeze({createStage,apply,updateOutput,retryGPU,snapshot,resetNextgen,dispose,captureNativeBank,getNativeBank});
})();
