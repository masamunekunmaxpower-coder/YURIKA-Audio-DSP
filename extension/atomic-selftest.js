"use strict";
const button=document.getElementById("runAtomicTest"),save=document.getElementById("saveAtomicTest"),result=document.getElementById("testResult"),stateLabel=document.getElementById("testState");
let testReport=null;
const rateControl=document.getElementById("atomicTestRate");
chrome.storage.local.get(["hiResMode"]).then(s=>{if(rateControl&&!button.disabled)rateControl.value=s.hiResMode?"96000":"48000";}).catch(()=>{});
async function waitForStage(stage){
  const limit=performance.now()+8500;
  while(performance.now()<limit){
    const backendReady=!stage.worker||stage.workerReady&&!stage.busy;
    const hrtfReady=stage.activeHrtfSource==="browser-native-hrtf"||Boolean(stage.hrtfError);
    if(stage.activeVersion&&backendReady&&hrtfReady)return true;
    await new Promise(r=>setTimeout(r,30));
  }
  return false;
}
async function runAtomicBrowserSelfTest(){
  const requested=Number(rateControl?.value||48000),sr=[48000,96000,192000].includes(requested)?requested:48000,ctx=new OfflineAudioContext(2,Math.ceil(sr*.8),sr),signal=ctx.createBuffer(2,Math.ceil(sr*.7),sr),src=ctx.createBufferSource();
  for(let ch=0;ch<2;ch++){
    const a=signal.getChannelData(ch);for(let i=0;i<a.length;i++)a[i]=.20*Math.sin(2*Math.PI*(ch?1237:997)*i/sr)+.10*Math.sin(2*Math.PI*150*i/sr);
    a[Math.round(sr*.3)]=ch?-1.6:2.2;
  }
  src.buffer=signal;let atomic=null;
  try{
    atomic=await YurikaAtomicSphere.createStage(ctx,src);
    const stored=await chrome.storage.local.get(["atomicBackend","atomicGpuPreference"]);
    const settings=YurikaAudioCore.sanitizeSettings({...YurikaAudioCore.DEFAULTS,...stored,atomicEnabled:true,atomicAmount:65,atomicSpeed:0,atomicHrtfSource:"auto",atomicFirEnabled:true,atomicFirBassDb:1,atomicFirMidDb:0,atomicFirAirDb:-1,aiHiResEnabled:false});
    YurikaAtomicSphere.apply(atomic.stage,settings);const initializationReady=await waitForStage(atomic.stage);
    const guard=await YurikaOutputGuard.createStage(ctx,atomic.output);guard.output.connect(ctx.destination);src.start(0);
    const audio=await ctx.startRendering();let peak=0,energy=0,nonfinite=0;
    for(let ch=0;ch<audio.numberOfChannels;ch++)for(const x of audio.getChannelData(ch)){if(!Number.isFinite(x))nonfinite++;else{peak=Math.max(peak,Math.abs(x));energy+=x*x;}}
    const rms=Math.sqrt(energy/(audio.length*audio.numberOfChannels)),a=YurikaAtomicSphere.snapshot(atomic.stage),g=YurikaOutputGuard.snapshot(guard.stage,sr);
    // Offline rendering can outrun the GPU worker. GPU arrival counts are not a
    // real-time throughput verdict here; the initialization benchmark is separate.
    return {passed:Boolean(a.available&&a.enabled&&g.available&&nonfinite===0&&rms>1e-4&&peak<=10**(-.3/20)+1e-7),
      version:chrome.runtime.getManifest().version,date:new Date().toISOString(),sampleRate:sr,initializationReady,
      output:{peak,rms,nonfinite,samplePeakCeilingDb:-.3},hrtf:{source:a.hrtfSource,error:a.hrtfError,personalized:false},
      gpu:{backend:a.backend,audioEligible:a.gpuAudio,initialization:a.gpuInfo,error:a.error},
      spatial:{nuclearCharge:79,electronCount:79,shells:a.shells,spread:a.spread,stereoSideGain:a.stereoSideGain,ctc:a.ctc,directSpatialDelayFrames:a.directSpatialLatencyFrames,firGroupDelayMs:a.firGroupDelayMs,wetTransportLatencyMs:a.wetTransportLatencyMs},
      scope:"Actual browser OfflineAudioContext / AudioWorklet / FIR / output guard; GPU setup and shader self-test. No listening, IIR model calibration measurement, physical output or long-run dropout test."};
  }finally{if(atomic)YurikaAtomicSphere.dispose(atomic.stage);}
}
button.addEventListener("click",async()=>{
  button.disabled=true;save.disabled=true;stateLabel.textContent="確認中…";result.textContent="";
  try{
    testReport=await runAtomicBrowserSelfTest();result.textContent=JSON.stringify(testReport,null,2);
    stateLabel.textContent=testReport.passed?`音声処理: PASS / HRTF: ${testReport.hrtf.source} / 処理: ${testReport.gpu.backend}${testReport.initializationReady===false?" / 初期化は未完了":""}`:"音声処理: FAIL。結果のerrorと出力値を確認してください。";
  }catch(error){testReport={passed:false,error:error.message,date:new Date().toISOString()};result.textContent=JSON.stringify(testReport,null,2);stateLabel.textContent="確認に失敗しました。";}
  finally{button.disabled=false;save.disabled=false;}
});
save.addEventListener("click",()=>{
  if(!testReport)return;const url=URL.createObjectURL(new Blob([JSON.stringify(testReport,null,2)],{type:"application/json"})),a=document.createElement("a");
  a.href=url;a.download="YURIKA-Atomic-Sphere-Browser-Check.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
