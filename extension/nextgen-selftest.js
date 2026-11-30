"use strict";
const runButton=document.getElementById("ngRunTest"),stopButton=document.getElementById("ngStopTest"),saveButton=document.getElementById("ngSaveTest"),label=document.getElementById("ngTestState"),result=document.getElementById("ngTestResult");
let canceled=false,report=null,activeContext=null;
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function counters(stage){const r=stage.runtime||{},w=r.renderWatchdog||{};return {frames:Number(r.audioFrames)||0,deadlineMiss:Number(r.gpuDeadlineMisses)||0,overrun:Number(r.overrunBlocks)||0,renderGap:Number(w.renderGapCount)||0,unexpectedZero:Number(w.unexpectedZeroEvents)||0,audioFault:Number(r.audioFaultCount)||0,monitorFault:Number(r.nextgen?.monitor?.faults)||0,clarityFault:Number(r.nextgen?.clarity?.faults)||0};}
const diff=(a,b)=>Object.fromEntries(Object.keys(b).map(k=>[k,b[k]-a[k]]));
async function waitWindow(ms){const end=performance.now()+ms;while(performance.now()<end){if(canceled)throw Error("ユーザー停止");if(activeContext?.state!=="running")throw Error("AudioContextが停止中のため計測不能");await pause(Math.min(250,end-performance.now()));}}
runButton.addEventListener("click",async()=>{
 runButton.disabled=true;stopButton.disabled=false;saveButton.disabled=true;canceled=false;result.textContent="";report=null;
 let ctx=null,stage=null,src=null;
 try{
  const requested=Number(document.getElementById("ngTestRate").value);ctx=new AudioContext({latencyHint:"interactive",sampleRate:requested});activeContext=ctx;await ctx.resume();const sr=ctx.sampleRate;
  const signal=ctx.createBuffer(2,sr,sr);for(let ch=0;ch<2;ch++){const a=signal.getChannelData(ch);for(let i=0;i<a.length;i++){const t=i/sr,envelope=(t%.25)<.015?1:.45;a[i]=envelope*(.10*Math.sin(2*Math.PI*73*t)+.07*Math.sin(2*Math.PI*(ch?997:1009)*t));}}
  src=ctx.createBufferSource();src.buffer=signal;src.loop=true;const created=await YurikaAtomicSphere.createStage(ctx,src);stage=created.stage;
  const silent=ctx.createGain();silent.gain.value=0;created.output.connect(silent);silent.connect(ctx.destination);
  const base=YurikaAudioCore.sanitizeSettings({...YurikaAudioCore.DEFAULTS,atomicEnabled:true,atomicBackend:"cpu",atomicHrtfSource:"auto",atomicSpeed:1,atomicFirEnabled:false,deviceProfile:"headphone",hrtfEnabled:true,atomicCtcEnabled:false,atomicNgEnabled:false});
  YurikaAtomicSphere.apply(stage,base);src.start();label.textContent="初期化 / HRTF取得…";
  const deadline=performance.now()+10000;while(performance.now()<deadline&&(!stage.workerReady||stage.hrtfStatus==="capturing")){if(canceled)throw Error("ユーザー停止");await pause(100);}
  const windows=[];for(const [name,enabled] of [["baseline-off",false],["nextgen-on",true],["return-off",false]]){
    label.textContent=`${name}: 遷移安定待ち…`;YurikaAtomicSphere.apply(stage,{...base,atomicNgEnabled:enabled});await waitWindow(2500);
    const initial=counters(stage),start=performance.now();label.textContent=`${name}: 18秒の計測…`;await waitWindow(18000);const final=counters(stage),s=YurikaAtomicSphere.snapshot(stage);
    windows.push({name,requestedEnabled:enabled,durationMs:performance.now()-start,delta:diff(initial,final),hrtfSource:s.hrtfSource,nextgen:s.nextgen,workletTiming:s.runtime?.nextgen?.processTiming||null,timingSupported:s.runtime?.timingSupported===true,monitor:s.runtime?.nextgen?.monitor||null,clarity:s.runtime?.nextgen?.clarity||null,audioQuality:s.runtime?.audioQuality||null,gpuAudio:s.gpuAudio});
  }
  const on=windows[1],reference=windows[0],returned=windows[2],fields=["deadlineMiss","overrun","renderGap","unexpectedZero","audioFault","monitorFault","clarityFault"];
  const observations=Object.fromEntries(fields.map(k=>[k,{baseline:reference.delta[k],on:on.delta[k],returned:returned.delta[k],increased:on.delta[k]>Math.max(reference.delta[k],returned.delta[k])}]));
  const sensorsValid=windows.every(w=>w.delta.frames>sr*10),clean=sensorsValid&&fields.every(k=>on.delta[k]===0);
  report={release:"FIX70",date:new Date().toISOString(),requestedSampleRate:requested,actualSampleRate:sr,status:clean?"candidate-pass":"review",sensorsValid,observations,windows,scope:"Real Chrome CPU Atomic / synthetic internal signal / silent sink / OFF-ON-OFF. One run is not reproducibility proof or listening validation. Missing performance clock means timing remains unknown."};
  label.textContent=clean?"この計測では新規fault・gap・zero・予算超過を検出しませんでした。結果を保存できます。":"確認項目があります。結果のobservations / sensorsValidを確認してください。";
  result.textContent=JSON.stringify(report,null,2);saveButton.disabled=false;
 }catch(error){label.textContent=error.message;result.textContent=JSON.stringify({error:error.message,status:"unverified"},null,2);}
 finally{if(stage)YurikaAtomicSphere.dispose(stage);try{src?.stop();}catch{}if(ctx&&ctx.state!=="closed")await ctx.close().catch(()=>{});activeContext=null;runButton.disabled=false;stopButton.disabled=true;}
});
stopButton.addEventListener("click",()=>{canceled=true;label.textContent="停止処理中…";});
saveButton.addEventListener("click",()=>{if(!report)return;const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download=`yurika-nextgen-fix70-${report.actualSampleRate}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
window.addEventListener("pagehide",()=>{canceled=true;activeContext?.close().catch(()=>{});});
