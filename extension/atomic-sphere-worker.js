"use strict";
importScripts("atomic-sphere-core.js","nextgen-spatial-core.js");
let nextgenComposer=null,nextgenResetEpoch=-1,lastNextgenEnabled=false;
const C=globalThis.YurikaAtomicCore;
let gpu=null,bank=null,length=0,version=0,backend="cpu",gpuAudio=false,disposed=false,generation=0,reconfiguring=false;
let pendingConfigurations=0,settings={},retryTimer=null,testing=false,safetyBypass=false,gpuFault=null;
let directAudioPort=null,sharedAudio=null,sharedPumpRunning=false;
let deadlinePressureCount=0,lastDeadlineMissRatio=0,lastStableKernels=null;
let queue=Promise.resolve(),audioQueue=Promise.resolve();
const audioPending=new Set();
const now=()=>performance.now();
function status(extra={}){postMessage({type:"atomic-backend",backend,gpuAudio,generation,version,safetyBypass,gpuFault,workerState:disposed?"stopped":reconfiguring?"initializing":"ready",deviceState:gpu?"healthy":gpuFault==="device-lost"?"lost":"unavailable",...extra});}
function withTimeout(promise,ms){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("GPU operation timed out")),ms);})]).finally(()=>clearTimeout(timer));}

function readSharedStart(ctrl,b){const low=Atomics.load(ctrl,b+2)>>>0,high=Atomics.load(ctrl,b+3)>>>0;return Number((BigInt(high)<<32n)|BigInt(low));}
async function sharedAudioJob(slot){
  const sh=sharedAudio;if(!sh)return;const b=sh.header+slot*sh.stride;
  const start=readSharedStart(sh.control,b),runGeneration=Atomics.load(sh.control,b+4),jobVersion=Atomics.load(sh.control,b+5),adopt=Atomics.load(sh.control,b+6)!==0,bootstrap=Atomics.load(sh.control,b+7)!==0,historyFrames=Atomics.load(sh.control,b+8);
  let result={output:null},error=null;
  try{
    const scratch=sh.scratch[slot],window=scratch.subarray(0,2*historyFrames),base=slot*2*sh.maxInputFrames;
    window.set(sh.input.subarray(base,base+historyFrames),0);window.set(sh.input.subarray(base+sh.maxInputFrames,base+sh.maxInputFrames+historyFrames),historyFrames);
    const outputTarget=sh.output.subarray(slot*2*C.GPU_BATCH,(slot+1)*2*C.GPU_BATCH);
    const g=gpu,m={start,runGeneration,version:jobVersion,adopt,format:bootstrap?"fdl-bootstrap":"fdl-stream",window,outputTarget};
    if(!reconfiguring&&!testing&&!safetyBypass&&g&&gpuAudio&&version===jobVersion)try{result=await runGPU(g,"audio",null,window,m);if(gpu!==g)result={output:null};}
    catch(e){error=e.message;if(!e.inputFault)faultGPU(e.gpuReason||"validation-failure",e);else status({inputFault:true,error,audioEligibilityReason:"invalid-upstream-input"});}
    if(result.timing&&g&&gpu===g){g.liveBlocks++;g.liveRows.push(result.timing);if(g.liveRows.length>64)g.liveRows.shift();if(g.liveBlocks%64===0)status({liveTiming:{compute:summary(g.liveRows,"computeMs"),readback:summary(g.liveRows,"readbackOverheadMs"),total:summary(g.liveRows,"totalMs")},liveGpuBatches:g.liveBlocks,gpuOutputMetrics:result.metrics||null});}
    if(sharedAudio!==sh)return;
    let flags=0;if(result.output){if(result.output!==outputTarget)outputTarget.set(result.output);flags|=1;}if(result.needsBootstrap)flags|=2;if(result.queueFull)flags|=4;if(error)flags|=8;
    Atomics.store(sh.control,b+9,flags);Atomics.store(sh.control,b,3);Atomics.notify(sh.control,b,1);
  }catch(e){if(sharedAudio===sh){Atomics.store(sh.control,b+9,8);Atomics.store(sh.control,b,3);Atomics.notify(sh.control,b,1);}status({error:String(e?.message||e),sharedAudioError:true});}
}
function claimSharedAudio(){
  const sh=sharedAudio;if(!sh||disposed)return 0;
  // Slots are recycled independently after asynchronous readback. Physical slot
  // order is not time order; the resident input FDL requires chronological jobs.
  const ready=[];
  for(let slot=0;slot<sh.slots;slot++) {
    const b=sh.header+slot*sh.stride;
    if(Atomics.load(sh.control,b)===1)ready.push({slot,start:readSharedStart(sh.control,b)});
  }
  ready.sort((a,b)=>a.start-b.start);
  let claimed=0;
  for(const {slot} of ready) {
    const b=sh.header+slot*sh.stride;if(Atomics.compareExchange(sh.control,b,1,2)!==1)continue;
    claimed++;const job=sharedAudioJob(slot);audioPending.add(job);
    job.finally(()=>audioPending.delete(job)).catch(()=>{});
  }
  if(claimed)audioQueue=Promise.allSettled([...audioPending]);
  return claimed;
}
async function sharedPumpLoop(){
  if(sharedPumpRunning)return;sharedPumpRunning=true;
  try {
    while(sharedAudio&&!disposed) {
      const sh=sharedAudio;
      // Snapshot the notification token BEFORE scanning. A publish between the
      // scan and wait now returns "not-equal" instead of sleeping for 25 ms.
      const token=Atomics.load(sh.control,0),claimed=claimSharedAudio();
      if(claimed){await Promise.resolve();continue;}
      if(typeof Atomics.waitAsync==="function") {
        const w=Atomics.waitAsync(sh.control,0,token,25);
        if(w.async)await w.value;else await Promise.resolve();
      } else await new Promise(r=>setTimeout(r,1));
    }
  } finally {sharedPumpRunning=false;}
}
function installSharedAudio(m){
  sharedAudio={control:new Int32Array(m.control),input:new Float32Array(m.input),output:new Float32Array(m.output),slots:m.slots|0,maxInputFrames:m.maxInputFrames|0,header:m.header|0,stride:m.stride|0};
  sharedAudio.scratch=Array.from({length:sharedAudio.slots},()=>new Float32Array(2*sharedAudio.maxInputFrames));
  if(sharedAudio.slots<2||sharedAudio.maxInputFrames<length+C.GPU_BATCH-1){sharedAudio=null;throw Error("invalid shared GPU ring geometry");}
  for(let slot=0;slot<sharedAudio.slots;slot++)Atomics.store(sharedAudio.control,sharedAudio.header+slot*sharedAudio.stride,0);
  status({sharedAudioRing:true,sharedAudioSlots:sharedAudio.slots});sharedPumpLoop();
}
function metrics(data){let peak=0,sum=0,nanCount=0,infinityCount=0,clipping=0,abnormalCount=0;for(const x of data){if(!Number.isFinite(x)){if(Number.isNaN(x))nanCount++;else infinityCount++;continue;}peak=Math.max(peak,Math.abs(x));sum+=x*x;if(Math.abs(x)>=.9999)clipping++;if(Math.abs(x)>16)abnormalCount++;}return {finite:nanCount+infinityCount===0,peak,rms:Math.sqrt(sum/Math.max(1,data.length)),clipping,nanCount,infinityCount,nonFiniteCount:nanCount+infinityCount,abnormalCount,samples:data.length};}
function quantile(a,p){if(!a.length)return null;const x=a.slice().sort((a,b)=>a-b);return x[Math.min(x.length-1,Math.ceil(p*x.length)-1)];}
function summary(rows,key){const a=rows.map(x=>x[key]).filter(x=>Number.isFinite(x));return {medianMs:quantile(a,.5),p95Ms:quantile(a,.95)};}
function cancelRetry(){if(retryTimer)clearTimeout(retryTimer);retryTimer=null;}
function scheduleRetry(ms=30000){cancelRetry();if(disposed||!gpu||gpuFault||settings.atomicBackend==="cpu")return;retryTimer=setTimeout(()=>{retryTimer=null;queue=queue.then(()=>retest("automatic")).catch(e=>status({error:e.message}));},ms);retryTimer.unref?.();}
function faultGPU(reason,error){const old=gpu;gpu=null;gpuAudio=false;gpuFault=reason;backend="cpu";cancelRetry();try{old?.device.destroy();}catch{}status({error:String(error?.message||error),audioEligibilityReason:reason,gpuFault:reason,deviceState:reason==="device-lost"?"lost":"fault"});}
async function makeCandidate(device,layout,code,name){
  let result,error;device.pushErrorScope?.("validation");
  try{const module=device.createShaderModule({code,label:name});
    if(module.getCompilationInfo){const info=await module.getCompilationInfo();const errors=info.messages.filter(m=>m.type==="error");if(errors.length)throw Error(errors.map(m=>m.message).join("; "));}
    const make=entryPoint=>device.createComputePipelineAsync({layout,compute:{module,entryPoint}});
    result={name,seed:await make("seedFDL"),input:await make("inputStreamFFT"),audio:await make("convolveFDL"),build:await make("buildSphere")};
  }catch(e){error=e;}
  const scoped=await device.popErrorScope?.();if(!error&&scoped)error=Error(scoped.message||"Shader validation failed");if(error)throw error;return result;
}
async function initGPU(preference){
  if(!navigator.gpu)throw Object.assign(Error("WebGPU unavailable"),{gpuReason:"webgpu-unavailable"});
  const requestedPreference=preference==="low-power"?"low-power":"high-performance";
  const windows=/Windows|Win32|Win64/i.test([navigator.userAgentData?.platform,navigator.platform,navigator.userAgent].filter(Boolean).join(" "));
  const adapter=await withTimeout(navigator.gpu.requestAdapter(windows?{}:{powerPreference:requestedPreference}),2500);
  if(!adapter)throw Object.assign(Error("No WebGPU adapter"),{gpuReason:"adapter-unavailable"});
  const info=adapter.info||(adapter.requestAdapterInfo?await adapter.requestAdapterInfo():{}),features=adapter.features||new Set();
  const adapterInfo={vendor:info.vendor||null,architecture:info.architecture||null,device:info.device||null,description:info.description||null,isFallbackAdapter:info.isFallbackAdapter===true||adapter.isFallbackAdapter===true};
  const supported={timestampQuery:features.has("timestamp-query"),subgroups:features.has("subgroups")||features.has("subgroup-size-control"),subgroupSizeControl:features.has("subgroup-size-control"),shaderF16:features.has("shader-f16")};
  status({webgpuAvailable:true,adapterInfo,features:supported,requestedPreference,powerPreferenceSubmitted:!windows,powerPreferenceStatus:windows?"windows-browser-selected":"hint-submitted",adapter:info.description||info.device||"WebGPU adapter",precision:"f32 (FIR / FFT / accumulation)",adapterSelection:"browser-selected"});
  if(adapterInfo.isFallbackAdapter)throw Object.assign(Error("Software WebGPU adapter; CPU convolution selected"),{gpuReason:"software-adapter"});
  const requiredFeatures=[...(supported.timestampQuery?["timestamp-query"]:[]),...(features.has("subgroups")?["subgroups"]:[]),...(supported.subgroupSizeControl?["subgroup-size-control"]:[])];
  const device=await withTimeout(adapter.requestDevice({requiredFeatures}),2500);
  try{
    const layout=device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.COMPUTE,buffer:{type:"uniform"}},...[1,2,3,6].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:"read-only-storage"}})),...[4,5,7].map(binding=>({binding,visibility:GPUShaderStage.COMPUTE,buffer:{type:"storage"}}))]});
    const pipelineLayout=device.createPipelineLayout({bindGroupLayouts:[layout]});
    const response=await fetch(new URL("atomic-sphere-gpu.wgsl",self.location.href));if(response.ok===false)throw Error("WebGPU shader fetch failed");
    const legacy=await makeCandidate(device,pipelineLayout,await response.text(),"legacy-f32-FDL"),candidates=[legacy],candidateErrors=[];
    if(supported.subgroups)try{
      const response=await fetch(new URL("atomic-sphere-gpu-subgroup.wgsl",self.location.href));if(response.ok===false)throw Error("Subgroup shader fetch failed");let code=await response.text();
      const sizes=supported.subgroupSizeControl?[32,64].filter(n=>n>=(info.subgroupMinSize||4)&&n<=(info.subgroupMaxSize||128)):[null];
      for(const size of sizes)try{let source=code;if(size)source="enable subgroup_size_control;\n"+source.replaceAll("@compute @workgroup_size(256)","@compute @workgroup_size(256) @subgroup_size("+size+")");candidates.push(await makeCandidate(device,pipelineLayout,source,"subgroup-f32-FDL"+(size?"-"+size:"")));}catch(e){candidateErrors.push({name:"subgroup-"+size,error:e.message});}
    }catch(e){candidateErrors.push({name:"subgroup",error:e.message});}
    const hist=length+C.GPU_BATCH-1,ringSlots=length/C.HOP+2,spectrumBytes=4*(length/C.HOP)*(2*C.HOP)*8;
    const sizes=[32,bank.data.byteLength,79*16*4,2*hist*4,4*length*4,2*C.GPU_BATCH*4,spectrumBytes,2*ringSlots*512*8];
    const buffers=sizes.map((size,i)=>device.createBuffer({size:Math.max(32,size),usage:(i===0?GPUBufferUsage.UNIFORM:GPUBufferUsage.STORAGE)|GPUBufferUsage.COPY_DST|GPUBufferUsage.COPY_SRC}));
    const group=device.createBindGroup({layout,entries:buffers.map((buffer,binding)=>({binding,resource:{buffer}}))});
    const readKernel=device.createBuffer({size:sizes[4],usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ});
    const timestamp=supported.timestampQuery?device.createQuerySet({type:"timestamp",count:6}):null;
    const slots=Array.from({length:3},(_,i)=>({busy:false,index:i,read:device.createBuffer({size:sizes[5],usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}),queryResolve:timestamp?device.createBuffer({size:256,usage:GPUBufferUsage.QUERY_RESOLVE|GPUBufferUsage.COPY_SRC}):null,queryRead:timestamp?device.createBuffer({size:16,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ}):null}));
    device.queue.writeBuffer(buffers[1],0,bank.data);
    const g={device,buffers,group,readKernel,candidates,candidate:legacy,candidateErrors,timestamp,slots,historyFrames:hist,ringSlots,lastEnd:null,run:null,activeSpectra:null,liveRows:[],liveBlocks:0,testing:false};
    device.lost.then(info=>{if(gpu===g&&!disposed)faultGPU("device-lost",Error(info.message||info.reason));});
    device.onuncapturederror=e=>{if(gpu===g){e.preventDefault?.();faultGPU("validation-failure",e.error?.message||"WebGPU error");}};
    return g;
  }catch(e){try{device.destroy();}catch{}throw Object.assign(e,{gpuReason:e.gpuReason||"shader-error"});}
}
async function runGPU(g,kind,entries=null,window=null,job={}){
  const {device,buffers}=g,start=now();
  const slot=kind==="audio"?g.slots.find(x=>!x.busy):null;
  if(kind==="audio"&&!slot)return {output:null,timing:null,queueFull:true};
  if(slot)slot.busy=true;
  let audioMapped=false,queryMapped=false;
  try{
    const firstHop=Math.floor((job.start||0)/C.HOP),latestSlot=(firstHop+1)%g.ringSlots;
    const bootstrap=kind==="audio"&&(job.format!=="fdl-stream"||g.lastEnd!==job.start||g.run!==job.runGeneration);
    if(kind==="audio"&&bootstrap&&job.format==="fdl-stream")return {output:null,timing:null,needsBootstrap:true};
    const historyFrames=kind==="audio"&&!bootstrap?C.HOP+C.GPU_BATCH:g.historyFrames;
    device.queue.writeBuffer(buffers[0],0,new Uint32Array([length,bank.length,79,C.GPU_BATCH,historyFrames,latestSlot,g.ringSlots,0]));
    if(entries)device.queue.writeBuffer(buffers[2],0,entries);
    if(window){const payload=bootstrap?window:window.subarray(0,2*historyFrames);if(payload.some(v=>!Number.isFinite(v)))throw Object.assign(Error("Invalid input to GPU; not a GPU-generated fault"),{inputFault:true});device.queue.writeBuffer(buffers[3],0,payload);}
    const encoder=device.createCommandEncoder();
    const descriptor=slot&&g.timestamp?{timestampWrites:{querySet:g.timestamp,beginningOfPassWriteIndex:slot.index*2,endOfPassWriteIndex:slot.index*2+1}}:{};
    const pass=encoder.beginComputePass(descriptor);pass.setBindGroup(0,g.group);
    if(kind==="build"){pass.setPipeline(g.candidate.build);pass.dispatchWorkgroups(Math.ceil(4*length/64));}
    else{
      if(bootstrap){pass.setPipeline(g.candidate.seed);pass.dispatchWorkgroups(length/C.HOP+1,2,1);}
      else{pass.setPipeline(g.candidate.input);pass.dispatchWorkgroups(2,2,1);}
      pass.setPipeline(g.candidate.audio);pass.dispatchWorkgroups(2,2,1);
      g.lastEnd=job.start+C.GPU_BATCH;g.run=job.runGeneration;
    }
    pass.end();const read=slot?slot.read:g.readKernel,index=slot?5:4;
    encoder.copyBufferToBuffer(buffers[index],0,read,0,read.size);
    if(slot&&g.timestamp){encoder.resolveQuerySet(g.timestamp,slot.index*2,2,slot.queryResolve,0);encoder.copyBufferToBuffer(slot.queryResolve,0,slot.queryRead,0,16);}
    const submitAt=now();device.queue.submit([encoder.finish()]);const mapAt=now();
    // Each slot owns its mapping; another message may submit the next batch immediately.
    await withTimeout(Promise.all([read.mapAsync(GPUMapMode.READ),...(slot&&g.timestamp?[slot.queryRead.mapAsync(GPUMapMode.READ)]:[])]),1500);
    audioMapped=true;queryMapped=Boolean(slot&&g.timestamp);const readyAt=now();
    let computeMs=null;if(queryMapped){const q=new BigUint64Array(slot.queryRead.getMappedRange());if(q[1]>=q[0])computeMs=Number(q[1]-q[0])/1e6;}
    const copyAt=now(),mapped=new Float32Array(read.getMappedRange()),data=job.outputTarget instanceof Float32Array&&job.outputTarget.length===mapped.length?(job.outputTarget.set(mapped),job.outputTarget):mapped.slice(),copyEnd=now(),m=metrics(data),end=now();
    const timing={computeMs,readbackWaitMs:readyAt-mapAt,readbackOverheadMs:computeMs===null?null:Math.max(0,end-submitAt-computeMs),jsCopyMs:copyEnd-copyAt,validationMs:end-copyEnd,submitPreparationMs:submitAt-start,totalMs:end-start,bootstrap,timingSource:computeMs===null?"wall-clock-total; GPU compute unavailable":"gpu-timestamp-query; residual includes queue / copy / mapping / JS / validation"};
    if(!m.finite){status({gpuOutputMetrics:m});throw Object.assign(Error("Non-finite WebGPU result"),{gpuReason:"validation-failure"});}
    return {output:data,timing,metrics:m};
  }finally{if(audioMapped)try{(slot?slot.read:g.readKernel).unmap();}catch{}if(queryMapped)try{slot.queryRead.unmap();}catch{}if(slot)slot.busy=false;}
}
async function compile(kernels,cooperative=false){
  if(!cooperative)return C.compileKernels(kernels,length);
  const n=C.HOP*2,parts=length/C.HOP,fft=new C.FFT(n),a=new Float64Array(2*n),spectra=new Float32Array(4*parts*2*n);let jobs=0;
  for(let row=0;row<4;row++)for(let p=0;p<parts;p++){a.fill(0);for(let j=0;j<C.HOP;j++)a[j*2]=kernels[row*length+p*C.HOP+j]||0;fft.transform(a);spectra.set(a,(row*parts+p)*2*n);if(++jobs%4===0)await new Promise(resolve=>setTimeout(resolve,0));}
  return {spectra,parts,hop:C.HOP,length};
}
function testWindow(g,start,bootstrap){
  const hist=bootstrap?g.historyFrames:C.HOP+C.GPU_BATCH,window=new Float32Array(2*g.historyFrames),base=start-(bootstrap?length-1:C.HOP);
  for(let ch=0;ch<2;ch++)for(let i=0;i<hist;i++){const t=base+i;if(t<0)continue;const h=(Math.imul(t+ch*131071,1664525)+1013904223)>>>0;window[ch*hist+i]=Math.sin(t*.031+ch)*.09+Math.cos(t*.081-ch)*.03+(h/4294967296-.5)*.04+(t%991===0?(ch?-.2:.25):0);}
  return window;
}
function expectedAudio(kernels,g,start){const w=testWindow(g,start,true),expected=new Float32Array(2*C.GPU_BATCH);for(let ear=0;ear<2;ear++)for(let f=0;f<C.GPU_BATCH;f++){let y=0;for(let ch=0;ch<2;ch++)for(let k=0;k<length;k++)y+=w[ch*g.historyFrames+length-1+f-k]*kernels[(ear*2+ch)*length+k];expected[ear*C.GPU_BATCH+f]=y;}return expected;}
async function benchmarkCandidate(g,candidate,kernels,samples){
  g.candidate=candidate;g.lastEnd=null;g.run=null;
  let error=0,rows=[];
  const targets=[0,5*C.GPU_BATCH],expected=targets.map(start=>expectedAudio(kernels,g,start));
  for(let i=0;i<4+samples;i++){
    const start=i*C.GPU_BATCH,bootstrap=i===0,job={start,runGeneration:-1,format:bootstrap?"fdl-bootstrap":"fdl-stream"};
    const result=await runGPU(g,"audio",null,testWindow(g,start,bootstrap),job);
    if(!result.output)throw Error("Benchmark readback unavailable");
    const ti=targets.indexOf(start);if(ti>=0)for(let j=0;j<result.output.length;j++)error=Math.max(error,Math.abs(result.output[j]-expected[ti][j]));
    if(i>=4)rows.push(result.timing);
  }
  if(error>2e-4)throw Object.assign(Error("GPU FDL audio mismatch: "+error),{gpuReason:"validation-failure"});
  return {name:candidate.name,error,compute:summary(rows,"computeMs"),readback:summary(rows,"readbackOverheadMs"),mapWait:summary(rows,"readbackWaitMs"),total:summary(rows,"totalMs"),rows};
}
async function selfTest(g,config){
  const objects=C.objectsAt(0,config,bank.directions,config.sampleRate),cpu=C.buildKernels(bank,objects,length),raw=(await runGPU(g,"build",objects.entries)).output,made=C.finishKernels(raw,length,config);
  let kernelError=0;for(let i=0;i<raw.length;i++)kernelError=Math.max(kernelError,Math.abs(raw[i]-cpu.kernels[i]));
  if(kernelError>2e-4)throw Object.assign(Error("GPU spatial kernel mismatch: "+kernelError),{gpuReason:"validation-failure"});
  g.device.queue.writeBuffer(g.buffers[6],0,C.compileKernels(made.kernels,length).spectra);
  const candidates=[];
  for(const c of g.candidates)try{candidates.push(await benchmarkCandidate(g,c,made.kernels,24));}catch(e){if(c.name==="legacy-f32-FDL")throw e;g.candidateErrors.push({name:c.name,error:e.message});}
  candidates.sort((a,b)=>a.total.p95Ms-b.total.p95Ms||(a.compute.p95Ms??Infinity)-(b.compute.p95Ms??Infinity));
  const selected=candidates[0];g.candidate=g.candidates.find(c=>c.name===selected.name);
  const official=selected;
  const transportDelayFrames=C.transportDelay?C.transportDelay(config.sampleRate):C.WET_DELAY;
  const jobIntervalMs=C.GPU_BATCH*1000/config.sampleRate,remainingDeadlineMs=(transportDelayFrames-C.GPU_BATCH)*1000/config.sampleRate;
  const communicationReserveMs=jobIntervalMs*.10,workletReserveMs=jobIntervalMs*.05;
  // FIX32: throughput and return-deadline are different constraints. Historical live
  // misses may reduce the return-deadline budget, but must not incorrectly shrink the
  // per-batch throughput budget after transport lead was increased in FIX31.
  const deadlinePenaltyMs=deadlinePressureCount?Math.min(jobIntervalMs*.20,lastDeadlineMissRatio*jobIntervalMs):0;
  const throughputBudgetMs=Math.max(.25,jobIntervalMs-communicationReserveMs-workletReserveMs);
  const returnBudgetMs=Math.max(.25,remainingDeadlineMs-communicationReserveMs-workletReserveMs-deadlinePenaltyMs);
  const admissionBudgetMs=Math.min(throughputBudgetMs,returnBudgetMs);
  gpuAudio=Number.isFinite(official.total.p95Ms)&&official.total.p95Ms<admissionBudgetMs;
  const throughputHeadroom=Number.isFinite(official.total.p95Ms)?Math.max(0,Math.min(1,(jobIntervalMs-official.total.p95Ms)/Math.max(.001,jobIntervalMs))):0;
  const deadlineHeadroom=Number.isFinite(official.total.p95Ms)?Math.max(0,Math.min(1,(remainingDeadlineMs-official.total.p95Ms)/Math.max(.001,remainingDeadlineMs))):0;
  const readbackJitter=Number.isFinite(official.readback.p95Ms)&&Number.isFinite(official.readback.medianMs)?Math.max(0,official.readback.p95Ms-official.readback.medianMs):jobIntervalMs;
  const readbackStability=Math.max(0,Math.min(1,1-readbackJitter/Math.max(.001,jobIntervalMs)));
  const computeHeadroom=Number.isFinite(official.compute.p95Ms)?Math.max(0,Math.min(1,1-official.compute.p95Ms/Math.max(.001,jobIntervalMs))):0;
  const gpuAdoptionIndex=Math.round(100*(.25*throughputHeadroom+.30*deadlineHeadroom+.25*readbackStability+.20*computeHeadroom));
  const reason=gpuAudio?"fft-parity-and-throughput-passed":official.compute.p95Ms!==null&&official.compute.p95Ms>=admissionBudgetMs?"compute-too-slow":official.compute.p95Ms!==null?"readback-too-slow":"total-too-slow";
  return {kernelError,audioError:official.error,audioBenchmarkMs:official.total.p95Ms,audioBenchmarkP50Ms:official.total.medianMs,audioBenchmarkP95Ms:official.total.p95Ms,computeMedianMs:official.compute.medianMs,computeP95Ms:official.compute.p95Ms,readbackMedianMs:official.readback.medianMs,readbackP95Ms:official.readback.p95Ms,mapWaitMedianMs:official.mapWait.medianMs,mapWaitP95Ms:official.mapWait.p95Ms,totalMedianMs:official.total.medianMs,totalP95Ms:official.total.p95Ms,timestampSupported:Boolean(g.timestamp),timingSource:official.rows[0]?.timingSource,benchmarkSamples:24,warmupSamples:4,fftCandidates:candidates.map(({rows,...x})=>x),candidateErrors:g.candidateErrors,selectedFFT:g.candidate.name,
    deadlineMs:transportDelayFrames*1000/config.sampleRate,transportDelayFrames,gpuLeadMs:remainingDeadlineMs,jobIntervalMs,remainingDeadlineMs,admissionBudgetMs,throughputBudgetMs,returnBudgetMs,gpuAdoptionIndex,communicationReserveMs,workletReserveMs,deadlinePenaltyMs,deadlinePressureCount,lastDeadlineMissRatio,audioEligibilityReason:reason,audioAlgorithm:"GPU-resident FDL / FFT512 / 2x2 f32 FIR",inputFftsPerSteadyBatch:4,inputFftsOnBootstrap:2*(length/C.HOP+1),readbackSlots:3,workerScheduling:"asynchronous triple readback / no AudioWorklet GPU wait",gpuAudio};
}
async function drainAudio(){await audioQueue;await Promise.allSettled([...audioPending]);}
async function configure(m){
  cancelRetry();await drainAudio();if(gpu){const old=gpu;gpu=null;try{old.device.destroy();}catch{}}
  generation=m.generation||0;bank=m.bank;length=m.length;settings={...m.settings,atomicBackend:m.backend,sampleRate:m.sampleRate};lastStableKernels=null;gpuAudio=false;gpuFault=null;backend="cpu";version=0;deadlinePressureCount=0;lastDeadlineMissRatio=0;
  status({webgpuAvailable:Boolean(navigator.gpu),audioEligibilityReason:m.backend==="cpu"?"user-disabled":"benchmarking"});
  if(m.backend!=="cpu")try{gpu=await initGPU(m.preference);backend="webgpu";const report=await selfTest(gpu,settings);status(report);if(!gpuAudio)scheduleRetry(report.audioEligibilityReason==="readback-too-slow"?120000:30000);}
  catch(e){faultGPU(e.gpuReason||"initialization-or-self-test-failed",e);}
  else status({audioEligibilityReason:"user-disabled",audioAlgorithm:"CPU partitioned stereo FIR"});
  nextgenComposer=globalThis.YurikaNextgenSpatial?new globalThis.YurikaNextgenSpatial.Composer(m.sampleRate):null;nextgenResetEpoch=-1;lastNextgenEnabled=Boolean(m.settings?.atomicNgEnabled);
  pendingConfigurations--;reconfiguring=pendingConfigurations>0;status({ready:true});
}
async function build(m){
  if(!bank||disposed||(m.generation||0)!==generation)return;
  const nextgenEnabled=Boolean(m.settings?.atomicNgEnabled);if(lastNextgenEnabled!==nextgenEnabled){lastStableKernels=null;lastNextgenEnabled=nextgenEnabled;}
  const requestedMotion=C.clamp(m.settings.atomicSpeed,0,6,1),effectiveMotion=C.acousticMotionSpeed(m.settings,bank.source);
  const acousticSettings={...m.settings,atomicSpeed:effectiveMotion};
  // FIX33: the host owns a continuous phase across speed/source/worker changes.
  // Legacy standalone callers may still provide only seconds and a speed.
  const integrated=Number.isFinite(m.motionSeconds);
  if(nextgenComposer&&nextgenResetEpoch!==m.nextgenResetEpoch){nextgenComposer.reset("host-reset");nextgenResetEpoch=m.nextgenResetEpoch;}
  const objects=C.objectsAt(integrated?m.motionSeconds:m.seconds,integrated?{...acousticSettings,atomicSpeed:1}:acousticSettings,bank.directions,m.sampleRate,nextgenComposer,m.seconds,m.realtimePressure||0);let result;
  const nextgen=nextgenComposer?.snapshot()||null;
  if(objects.propagation&&lastStableKernels&&!nextgen?.publishRequested){postMessage({type:"atomic-nextgen-idle",version:m.version,generation,nextgen});return;}
  // Propagation filters are compiled on the CPU; GPU audio consumes this same FIR.
  if(gpu&&!objects.propagation)try{result=C.finishKernels((await runGPU(gpu,"build",objects.entries)).output,length,acousticSettings);}catch(e){faultGPU(e.gpuReason||"shader-error",e);}
  if(!result)result=C.buildKernels(bank,objects,length);
  result=C.stabilizeKernels(lastStableKernels,result,length,{...m.settings,atomicSpeed:requestedMotion},bank.source);
  lastStableKernels=result.kernels.slice();
  const compiled=await compile(result.kernels,Boolean(gpu&&gpuAudio));if(disposed)return;
  if(gpu){gpu.device.queue.writeBuffer(gpu.buffers[6],0,compiled.spectra);gpu.activeSpectra=compiled.spectra.slice();}
  const fieldDiagnostics=C.measureReflectionField(objects,result.kernels,length);
  version=m.version;
  postMessage({type:"atomic-kernels",version,generation,spectra:compiled.spectra,fieldDiagnostics,l1Bound:result.l1Bound,normalization:result.normalization,stereoEnabled:result.stereoEnabled,stereoSideGain:result.stereoSideGain,spread:objects.spread,gpuAudio:Boolean(gpu&&gpuAudio&&!safetyBypass),backend,positions:objects.positions,hrtfSource:bank.source,nextgen,temporalHrtf:result.temporal||null},[compiled.spectra.buffer]);
}
async function retest(reason="manual"){
  if(disposed||testing||reconfiguring)return;
  if(!gpu){status({audioEligibilityReason:gpuFault||"user-disabled",retryRequiresRestart:Boolean(gpuFault)});return;}
  if(safetyBypass){status({audioEligibilityReason:"safety-bypass",retryPending:true});scheduleRetry(10000);return;}
  testing=true;gpuAudio=false;status({audioEligibilityReason:"benchmarking",retestReason:reason});
  const g=gpu;try{await drainAudio();const report=await selfTest(g,settings);if(gpu!==g)return;if(g.activeSpectra)g.device.queue.writeBuffer(g.buffers[6],0,g.activeSpectra);g.lastEnd=null;g.run=null;status({...report,ready:true,retestReason:reason,retestedAtMs:Date.now()});if(!gpuAudio)scheduleRetry(report.audioEligibilityReason==="readback-too-slow"?120000:30000);}
  catch(e){faultGPU(e.gpuReason||"validation-failure",e);}finally{testing=false;}
}
async function audio(m){
  let result={output:null},error=null;const g=gpu;
  if(!reconfiguring&&!testing&&!safetyBypass&&g&&gpuAudio&&version===m.version)try{result=await runGPU(g,"audio",null,m.window,m);if(gpu!==g)result={output:null};}
  catch(e){error=e.message;if(!e.inputFault)faultGPU(e.gpuReason||"validation-failure",e);else status({inputFault:true,error,audioEligibilityReason:"invalid-upstream-input"});}
  if(result.timing&&g&&gpu===g){g.liveBlocks++;g.liveRows.push(result.timing);if(g.liveRows.length>64)g.liveRows.shift();if(g.liveBlocks%64===0)status({liveTiming:{compute:summary(g.liveRows,"computeMs"),readback:summary(g.liveRows,"readbackOverheadMs"),total:summary(g.liveRows,"totalMs")},liveGpuBatches:g.liveBlocks});}
  const transfers=[m.window.buffer];if(result.output)transfers.push(result.output.buffer);
  const reply={type:"atomic-audio",start:m.start,runGeneration:m.runGeneration,version:m.version,adopt:m.adopt,window:m.window,output:result.output,error,timing:result.timing||null,gpuMetrics:result.metrics||null,needsBootstrap:Boolean(result.needsBootstrap),bootstrap:Boolean(result.timing?.bootstrap),queueFull:Boolean(result.queueFull)};
  if(directAudioPort)directAudioPort.postMessage(reply,transfers);else postMessage(reply,transfers);
}
self.onmessage=e=>{
  const m=e.data||{};
  if(m.type==="gpu-shared-ring"&&m.control&&m.input&&m.output){try{installSharedAudio(m);}catch(error){sharedAudio=null;status({sharedAudioRing:false,error:String(error?.message||error)});}return;}
  if(m.type==="gpu-direct-port"&&m.port){
    try{if(directAudioPort)directAudioPort.close();}catch{}
    directAudioPort=m.port;directAudioPort.onmessage=e=>{const x=e.data||{};if(x.type==="gpu-transport-probe"){directAudioPort.postMessage({type:"gpu-transport-probe-reply",seq:x.seq});return;}if(x.type==="atomic-audio"){const job=audio(x);audioPending.add(job);job.finally(()=>audioPending.delete(job)).catch(()=>{});audioQueue=Promise.allSettled([...audioPending]);}};
    directAudioPort.start?.();status({directAudioPortReady:true});return;
  }
  if(m.type==="dispose"){disposed=true;cancelRetry();if(sharedAudio){Atomics.add(sharedAudio.control,0,1);Atomics.notify(sharedAudio.control,0);}sharedAudio=null;try{directAudioPort?.close();}catch{}directAudioPort=null;if(gpu){const old=gpu;gpu=null;old.device.destroy();}close();return;}
  if(m.type==="gpu-transport-probe"){postMessage({type:"gpu-transport-probe-reply",seq:m.seq});return;}
  if(m.type==="atomic-audio"){
    const job=audio(m);audioPending.add(job);job.finally(()=>audioPending.delete(job)).catch(()=>{});audioQueue=Promise.allSettled([...audioPending]);return;
  }
  if(m.type==="gpu-fault"){faultGPU(m.reason||"validation-failure",m.error||"GPU validation failed in AudioWorklet");return;}
  if(m.type==="safety-bypass"){safetyBypass=Boolean(m.active);if(gpu&&!testing&&!reconfiguring){gpu.lastEnd=null;gpu.run=null;}status({audioEligibilityReason:gpuFault||(safetyBypass?"safety-bypass":gpuAudio?"fft-parity-and-throughput-passed":"standby"),ready:!reconfiguring});return;}
  if(m.type==="deadline-pressure"){gpuAudio=false;deadlinePressureCount++;const blocks=Math.max(1,Number(m.window?.blocks)||1),misses=Math.max(0,Number(m.window?.misses)||0);lastDeadlineMissRatio=Math.min(1,misses/blocks);status({gpuDeadlineMiss:true,deadlineWindow:m.window,deadlinePressureCount,lastDeadlineMissRatio,audioEligibilityReason:"deadline-miss",ready:true});scheduleRetry(Math.min(120000,10000*(2**Math.min(3,deadlinePressureCount))));return;}
  if(m.type==="transport-pressure"){gpuAudio=false;deadlinePressureCount++;status({gpuDeadlineMiss:false,transportRejected:true,transport:m.transport||null,deadlinePressureCount,audioEligibilityReason:m.reason||"transport-too-slow",ready:true});scheduleRetry(120000);return;}
  if(m.type==="configure"){pendingConfigurations++;reconfiguring=true;}
  queue=queue.then(async()=>{if(disposed)return;if(m.type==="configure")await configure(m);else if(m.type==="build")await build(m);else if(m.type==="retest")await retest();}).catch(error=>status({error:error.message,failedJob:m.type}));
};
