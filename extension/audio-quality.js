"use strict";
const Q=globalThis.YurikaAudioQuality,C=globalThis.YurikaAtomicCore,$=id=>document.getElementById(id);
let settings={...YurikaAudioCore.DEFAULTS},audioContext=null,rendered=null,report=null,busy=false,source=null,playGain=null,playStart=0,playOffset=0,mapping=null,revealed=false;
const state=t=>{$("qualityState").textContent=t;},num=(v,d=2)=>typeof v==="number"&&Number.isFinite(v)?v.toFixed(d):"--";
async function context(){if(!audioContext||audioContext.state==="closed")audioContext=new AudioContext({sampleRate:48000});await audioContext.resume();return audioContext;}
function disableResults(){for(const id of ["qualityPlayA","qualityPlayB","qualityStop","qualityReveal","qualitySave"])$(id).disabled=true;$("qualityVoice").disabled=true;$("qualityAttack").disabled=true;$("qualitySpace").disabled=true;}
function stop(reset=true){if(source){try{source.stop();}catch{}source.disconnect();source=null;}if(playGain){playGain.disconnect();playGain=null;}if(reset)playOffset=0;}
function demo(sr){const n=sr*8,l=new Float32Array(n),r=new Float32Array(n);let seed=12345;for(let i=0;i<n;i++){const t=i/sr,beat=t%.5,env=Math.exp(-beat*26),voice=.10*Math.sin(2*Math.PI*180*t)+.06*Math.sin(2*Math.PI*720*t);seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=(seed/4294967296-.5)*.04*Math.exp(-beat*80);const x=voice*(.7+.3*Math.sin(2*Math.PI*3*t))+env*.12*Math.sin(2*Math.PI*60*t)+noise;l[i]=x;r[i]=t<4?x:x+.035*Math.sin(2*Math.PI*997*t);}return [l,r];}
async function renderClip(channels,options,bank,module,testOverrides={}){
  const sr=48000,warm=sr*1.2,delay=C.transportDelay(sr),length=warm+channels[0].length+delay;
  const ctx=new OfflineAudioContext(2,length,sr);if(!ctx.audioWorklet)throw Error("このChromeではOffline AudioWorkletを使用できません");
  await ctx.audioWorklet.addModule(chrome.runtime.getURL("atomic-sphere-worklet.js"));
  const composer=new YurikaNextgenSpatial.Composer(sr);let objects;for(let i=0;i<=32;i++)objects=C.objectsAt(0,{...options,atomicSpeed:0},bank.directions,sr,composer,i*.25);
  const kernel=C.buildKernels(bank,objects,C.kernelLength(sr)),spectra=C.compileKernels(kernel.kernels,C.kernelLength(sr)).spectra;
  const config={type:"config",enabled:true,atomicSpeed:0,hrtfSource:bank.source,reflectionBudgetMix:.045,wetBoostDb:4,directGain:.96,crossfeedGain:0,ctcSettings:{atomicCtcEnabled:false},nextgenSettings:options,...testOverrides};
  const node=new AudioWorkletNode(ctx,"yurika-atomic-sphere",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{wasmModule:module,qualityTest:{config,spectra}}});
  const buffer=ctx.createBuffer(2,warm+channels[0].length,sr);buffer.getChannelData(0).set(channels[0],warm);buffer.getChannelData(1).set(channels[1],warm);
  const src=ctx.createBufferSource();src.buffer=buffer;src.connect(node);node.connect(ctx.destination);src.start();const output=await ctx.startRendering();
  const result=[output.getChannelData(0).slice(warm+delay),output.getChannelData(1).slice(warm+delay)];node.disconnect();src.disconnect();return result;
}

// FIX73: identical dry source / isolated OR worklet, no Atomic processing or hidden gain change.
async function renderOrClip(channels,enabled,amount,settings){
  const sr=48000,ctx=new OfflineAudioContext(2,channels[0].length,sr);
  const src=ctx.createBufferSource(),buffer=ctx.createBuffer(2,channels[0].length,sr);
  buffer.copyToChannel(channels[0],0);buffer.copyToChannel(channels[1],1);src.buffer=buffer;
  const or=await YurikaOrReality.createStage(ctx,src,{...settings,orRealityEnabled:enabled,orRealityAmount:amount});
  if(!or.stage.available || (enabled&&settings.orSourceMode!=="off"&&or.stage.sourceError))
    throw Error(or.stage.error||or.stage.sourceError||"ORが利用できません");
  or.output.connect(ctx.destination);src.start();
  const result=await ctx.startRendering();
  return [result.getChannelData(0).slice(),result.getChannelData(1).slice()];
}

async function run(useDemo){
  if(busy)return;busy=true;stop();disableResults();rendered=null;report=null;mapping=null;revealed=false;$("qualityMapping").textContent="対応はまだ表示していません";$("qualityMetrics").replaceChildren();$("qualityJson").textContent="";$("qualityConclusion").textContent="比較処理中";for(const id of ["qualityRender","qualityDemo","qualityFile","qualityMode"])$(id).disabled=true;
  try{
    const mode=$("qualityMode").value,ctx=await context();if(ctx.sampleRate!==48000)throw Error(`48kHzを作成できませんでした（実際 ${ctx.sampleRate} Hz）`);
    const canonical=await chrome.runtime.sendMessage({target:"service-worker",type:"GET_SETTINGS"});if(canonical?.ok)settings=YurikaAudioCore.sanitizeSettings(canonical.settings);
    let channels,name;
    if(useDemo){channels=demo(48000);name="内部mono／stereo・低音・アタック信号";}
    else {const file=$("qualityFile").files[0];if(!file)throw Error("比較する音声ファイルを選択してください");if(file.size>40*1024*1024)throw Error("40 MiB以下の音声を選択してください");state("音声を読み込み中…");const decoded=await ctx.decodeAudioData(await file.arrayBuffer());const n=Math.min(decoded.length,48000*12);if(n<48000*.2)throw Error("0.2秒以上の音声が必要です");channels=[decoded.getChannelData(0).slice(0,n),decoded.getChannelData(decoded.numberOfChannels>1?1:0).slice(0,n)];name=file.name;}
    const clean=Q.compare(channels,channels,48000);if(!clean.available)throw Error("無音または非有限の音声のため比較できません");
    const isOr=mode==='orReality';let bank=null,offAudio,onAudio,offSettings=null,onSettings=null;
    if(isOr){
      state('汎用OR A/Bをオフラインレンダリング中…');
      offAudio=await renderOrClip(channels,false,settings.orRealityAmount,settings);
      onAudio=await renderOrClip(channels,true,settings.orRealityAmount,settings);
      offSettings={orRealityEnabled:false};onSettings={orRealityEnabled:true,orRealityAmount:settings.orRealityAmount,orSourceMode:settings.orSourceMode,orSourceTone:settings.orSourceTone,orSourceStrength:settings.orSourceStrength,orMouthFilm:settings.orMouthFilm};
    }else{
      state("HRTFを準備中…");
      const fallback=()=>C.makeParametricBank(48000,globalThis.YurikaAdaptiveV27?.hrtfProfile(settings.hrtfProfile,settings.hrtfAmount)||{});
      if(settings.atomicHrtfSource==="parametric")bank=fallback();
      else try{bank=await YurikaAtomicSphere.getNativeBank(48000);}catch(error){bank=fallback();bank.captureError=String(error.message||error);}
      const response=await fetch(chrome.runtime.getURL("atomic-convolver-core.wasm"));if(!response.ok)throw Error("CPU音声モジュールを読み込めません");
      const module=await WebAssembly.compile(await response.arrayBuffer());
      const on=YurikaAudioCore.sanitizeSettings({...settings,...(mode==="preset"?Q.CLARITY_PRESET:{}),atomicEnabled:true,atomicNgEnabled:true,atomicSpeed:0});
      if(mode==="clarity")on.atomicNgClarityEnabled=true;
      if(on.atomicNgTier==="0" && mode!=="atomicWetBalance")throw Error("Tier0は追加空間処理を使いません。自動／Tier1以上、または明瞭さ優先プリセットで比較してください");
      const isWetAB=mode==='atomicWetBalance';
      const off={...on,...(isWetAB?{atomicWetBalanceEnabled:false}:(mode==="clarity"?{atomicNgClarityEnabled:false}:{atomicNgEnabled:false}))};
      if(isWetAB){on.atomicWetBalanceEnabled=true;on.atomicWetTargetDb=-40;}
      // FIX76 wet A/B uses identical 79-source bank, direct gain and DSP;
      // ONLY the automatic reflection balance differs between the two lanes.
      const overrides=isWetAB?{reflectionBudgetMix:.004,wetBoostDb:Number(settings.atomicWetBoostDb??4),directGain:10**(Number(settings.atomicDirectBoostDb??1)/20),wetBalanceTargetDb:-40,ctcSettings:{atomicCtcEnabled:false}}:null;
      state("OFFの音声を処理中…");offAudio=await renderClip(channels,off,bank,module,isWetAB?{...overrides,wetBalanceEnabled:false}:{});
      state("ONの音声を処理中…");onAudio=await renderClip(channels,on,bank,module,isWetAB?{...overrides,wetBalanceEnabled:true}:{});
      offSettings=off;onSettings=on;
    }
    const offMetrics=Q.compare(channels,offAudio,48000),onMetrics=Q.compare(channels,onAudio,48000),comparison=Q.compare(offAudio,onAudio,48000);
    if(!offMetrics.available||!onMetrics.available)throw Error("有効な処理音声が得られませんでした");
    const offRms=10**(offMetrics.outputRmsDb/20),onRms=10**(onMetrics.outputRmsDb/20),target=Math.min(offRms,onRms),gains=[target/offRms,target/onRms];
    const maxPeak=Math.max(10**(offMetrics.outputPeakDb/20)*gains[0],10**(onMetrics.outputPeakDb/20)*gains[1]),headroom=Math.min(1,.5/Math.max(1e-12,maxPeak));
    const playback=[offAudio,onAudio].map((ch,index)=>{const b=ctx.createBuffer(2,ch[0].length,48000);for(let k=0;k<2;k++){const dest=b.getChannelData(k);for(let i=0;i<dest.length;i++)dest[i]=ch[k][i]*gains[index]*headroom;}return b;});
    mapping=crypto.getRandomValues(new Uint8Array(1))[0]&1?[0,1]:[1,0];rendered={playback,mapping};
    report={release:"FIX79",date:new Date().toISOString(),source:name,sourceKind:useDemo?"synthetic":"user-file",sampleRate:48000,frames:channels[0].length,mode,hrtfSource:bank?.source||"not-applicable",hrtfCaptureError:bank?.captureError||null,offSettings,onSettings,off:offMetrics,on:onMetrics,comparison,playback:{rmsMatched:true,gains:gains.map(g=>g*headroom),maxSamplePeak:.5},listening:{preference:"未評価",mappingRevealed:false},scope:isOr?"same input, isolated 1-thread OR processing OFF vs ON with level-matched, blind randomized A/B, excludes other DSP and device; no instrument reconstruction claimed":mode==="atomicWetBalance"?"FIX76 isolated Atomic wet-balance OFF vs ON at -40 dB target, same input, same 79-source parametric/native HRTF, reflectionBudgetMix=.004, CTC OFF, identical NextGen on both, level-matched, randomized blind listening; not proof of naturalness or real device localization":"same fixed position, CPU Atomic only; wet mix 4.5%, wet boost 4dB, direct gain .96, CTC OFF; excludes upstream and final DSP and device; band proxies and sample peaks only; subjective improvement remains unverified"};
    for(const [label,key,suffix,d] of [["RMS","outputRmsDb"," dBFS",2],["Sample Peak","outputPeakDb"," dBFS",2],["Crest factor","outputCrestDb"," dB",2],["左右相関","outputCorrelation","",3],["Side / Mid","outputSideMidDb"," dB",2],["入力比・低域変化（簡易）","lowBandChangeDb"," dB",2],["入力比・高域変化（簡易）","highBandChangeDb"," dB",2],["Clip sample","outputClippedSamples","",0],["非有限 frame","nonFiniteFrames","",0]]){
      const row=document.createElement("tr");for(const t of [label,num(offMetrics[key],d)+suffix,num(onMetrics[key],d)+suffix]){const cell=document.createElement("td");cell.textContent=t;row.appendChild(cell);}$("qualityMetrics").appendChild(row);
    }
    $("qualityConclusion").textContent=`音量合わせ後のOFF／ON差分 ${comparison.differenceBelowFloor?"≤ ":""}${num(comparison.levelMatchedDifferenceDb)} dB。${onMetrics.outputClippedSamples>offMetrics.outputClippedSamples?"ONでClipが増えました。要確認。":"この区間ではONでClipの増加なし。"} 聴感の良し悪しは試聴で記録してください。`;
    $("qualityJson").textContent=JSON.stringify(report,null,2);for(const id of ["qualityPlayA","qualityPlayB","qualityStop","qualityReveal","qualitySave"])$(id).disabled=false;for(const id of ["qualityPreference","qualityVoice","qualityAttack","qualitySpace"])$(id).value=id==="qualityPreference"?"unrated":"";
    state(`比較処理完了 / ${bank?.source||"汎用OR"} / ${num(channels[0].length/48000,1)}秒。A／Bで同じ箇所を聴けます。`);
  }catch(error){state(error.message||String(error));$("qualityConclusion").textContent="比較は未完了です";}finally{busy=false;for(const id of ["qualityRender","qualityDemo","qualityFile","qualityMode"])$(id).disabled=false;}
}
async function play(which){if(!rendered)return;try{const ctx=await context();const previous=source,previousGain=playGain;if(previous)playOffset=Math.min(rendered.playback[0].duration,playOffset+ctx.currentTime-playStart);if(playOffset>=rendered.playback[0].duration-.01)playOffset=0;
  if(previous){previousGain.gain.cancelScheduledValues(ctx.currentTime);previousGain.gain.setValueAtTime(previousGain.gain.value,ctx.currentTime);previousGain.gain.linearRampToValueAtTime(0,ctx.currentTime+.010);previous.stop(ctx.currentTime+.012);setTimeout(()=>{previous.disconnect();previousGain.disconnect();},30);}
  source=ctx.createBufferSource();source.buffer=rendered.playback[mapping[which]];playGain=ctx.createGain();playGain.gain.setValueAtTime(0,ctx.currentTime);playGain.gain.linearRampToValueAtTime(1,ctx.currentTime+.010);source.connect(playGain);playGain.connect(ctx.destination);playStart=ctx.currentTime;const current=source;source.onended=()=>{if(source===current){stop();state("再生終了 / 先頭から比較できます");}};source.start(0,playOffset);state(`${which===0?"A":"B"}を再生中`);}catch(error){state(error.message||String(error));}}
$("qualityRender").addEventListener("click",()=>void run(false));$("qualityDemo").addEventListener("click",()=>void run(true));$("qualityPlayA").addEventListener("click",()=>void play(0));$("qualityPlayB").addEventListener("click",()=>void play(1));$("qualityStop").addEventListener("click",()=>{stop();state("停止 / 次は先頭から再生します");});
$("qualityReveal").addEventListener("click",()=>{if(!mapping)return;revealed=true;$("qualityMapping").textContent=`A = ${mapping[0]===0?"OFF":"ON"} / B = ${mapping[1]===0?"OFF":"ON"}`;for(const id of ["qualityVoice","qualityAttack","qualitySpace"])$(id).disabled=false;});
$("qualitySave").addEventListener("click",async()=>{if(!report)return;try{const preference=$("qualityPreference").value;report.listening={preference:preference==="A"||preference==="B"?(mapping[preference==="A"?0:1]===1?"ONが好み":"OFFが好み"):({unrated:"未評価",same:"差を感じない",uncertain:"判断保留"}[preference]),mappingRevealed:revealed,voice:revealed?$("qualityVoice").value||"未評価":"未評価",attack:revealed?$("qualityAttack").value||"未評価":"未評価",space:revealed?$("qualitySpace").value||"未評価":"未評価",method:"single listener preference; no statistical or objective improvement claim"};await chrome.storage.local.set({audioQualityLastReport:report});$("qualityJson").textContent=JSON.stringify(report,null,2);const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),a=document.createElement("a");a.href=url;a.download="YURIKA-FIX76-Audio-Quality.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);state("比較と試聴評価を保存しました");}catch(error){state(error.message||String(error));}});
window.addEventListener("pagehide",()=>{stop();audioContext?.close().catch(()=>{});});disableResults();
