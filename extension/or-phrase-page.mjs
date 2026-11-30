import {wavBytes} from "./or-phrase-metrics.mjs";
const $=id=>document.getElementById(id);
const bus=new BroadcastChannel("yurika-or-phrase-v1"),id=crypto.randomUUID();
const command=(cmd,extra={})=>bus.postMessage({from:id,cmd,...extra});
const db=v=>Number.isFinite(v)?v.toFixed(2)+" dBFS":"—";
let last=0,s=null,clip=null,shown=false,reverse=0,pending=false,waitingSince=0;
const heard=new Set();
function controls() {
  const online=!!s && Date.now()-last<4500, free=online&&!s.busy&&!pending;
  const recording=s?.phase==="recording", working=["starting","recording","freezing","analyzing"].includes(s?.phase);
  const available=free&&s.phase==="frozen"&&clip?.token===s.token&&clip?.report.listening.available;
  $("scope").disabled=!!working||pending;
  $("arm").disabled=!free||working; $("arm").textContent=clip?"新しく記録":"記録開始";
  $("freeze").disabled=!free||!recording||!(s?.seconds>=.3);
  $("clear").disabled=!clip&&(!free||s?.phase==="idle");$("live").disabled=!free||s?.playing==null;
  for(const k of ["a","b"])$(k).disabled=!available;
  for(const k of ["before","after","json"])$(k).disabled=!clip;
  $("vote").disabled=!clip?.report.listening.available || shown || heard.size<2;
  $("reveal").disabled=!clip?.report.listening.available || shown;
}
function showLevels(a,b,p,q){
  $("rmsA").textContent=db(a);$("rmsB").textContent=db(b);$("pkA").textContent=db(p);$("pkB").textContent=db(q);
}
function resetClip(){
  clip=null;shown=false;heard.clear();$("vote").value="";$("mapping").textContent="";
  $("alignment").textContent="区間を固定すると同期状態を表示します。";
  $("material").textContent="";
  $("measure").textContent="記録中は約0.25秒ごとに更新します。";showLevels(null,null,null,null);
}
function status(data){
  s=data;last=Date.now();
  if(!data.busy && clip?.token===data.token && data.playing!=null)heard.add(data.playing===reverse?"A":"B");
  const states={idle:"記録待機中",starting:"記録準備中",recording:"記録中",freezing:"区間を固定中",
    analyzing:"同期と音量を計算中",frozen:"フレーズを固定しました",error:"記録を開始し直してください"};
  $("state").textContent=data.busy?"別の比較ページで使用中":(data.error||states[data.phase]||"待機中")+
    (["recording","frozen"].includes(data.phase)?" · "+data.seconds.toFixed(1)+"秒":"")+
    (data.playing!=null?" · "+(data.playing===(reverse^0)?"A":"B")+"を試聴中":"");
  if(!data.busy&&data.phase==="recording"&&data.meter){
    const m=data.meter;showLevels(m.beforeDb,m.afterDb,m.beforePeakDb,m.afterPeakDb);
    const t=m.model;
    if(t)$("material").textContent=!t.enabled?"ORはOFFです":t.mode==="off"?"従来のORで再生中":
      t.available===false?"再合成を利用できません":!t.strength||!t.amount?"再合成の適用量 0%":
      `${t.reason||"対象音を解析中"} · 作動量 母音 ${Math.round(t.voiceMix*100)}% / 撥弦 ${Math.round(t.pluckMix*100)}%`;
    $("measure").textContent=Number.isFinite(m.residualDb)?`音量一致後の差分 ${m.residualDb.toFixed(1)} dB（入力比）`:
      data.scope==="full"?"全体経路の時間差は固定後に波形から推定します。":"比較できる信号を待っています。";
  }
  controls();
}
bus.onmessage=({data})=>{
  if(data.to!==id)return;
  if(data.type==="status"){if(data.phase!=="idle"||!pending)pending=false;status(data);}
  if(data.type==="clip"){
    resetClip();clip=data;reverse=crypto.getRandomValues(new Uint8Array(1))[0]&1;
    const r=clip.report, a=r.alignment;
    $("alignment").textContent=a.valid?(a.method==="same-render-frame"?"同じ音声フレームで同期":
       `波形から測定した遅延 ${a.lag} サンプル（${a.lagMs.toFixed(2)} ms）`)+` · 比較区間 ${(r.comparisonFrames/r.sampleRate).toFixed(2)}秒`
      :"時間差を一意に確認できません。WAVと統計を保存できます。";
    showLevels(r.beforeRmsDb,r.afterRmsDb,r.beforePeakDb,r.afterPeakDb);
    $("measure").textContent=Number.isFinite(r.matchedResidualDb)?`音量一致後の差分 ${r.matchedResidualDb.toFixed(2)} dB（入力比） · 波形相関 ${r.waveCorrelation.toFixed(4)}`:"同期差分は評価できません。";
    controls();
  }
  if(data.type==="offline"){pending=false;s=null;last=0;$("state").textContent="YURIKAの再生が停止しました。";controls();}
  if(data.type==="error"){pending=false;$("state").textContent=data.error;controls();}
};
$("arm").onclick=()=>{resetClip();pending=true;waitingSince=Date.now();controls();command("arm",{scope:$("scope").value});};
$("freeze").onclick=()=>command("freeze");
$("clear").onclick=()=>{resetClip();command("clear");controls();};
$("a").onclick=()=>command("listen",{pick:reverse,token:clip.token});
$("b").onclick=()=>command("listen",{pick:1-reverse,token:clip.token});
$("live").onclick=()=>command("live");
$("reveal").onclick=()=>{shown=true;$("mapping").textContent=reverse?"A＝処理後、B＝処理前":"A＝処理前、B＝処理後";controls();};
function save(blob,suffix){
  const a=document.createElement("a"),url=URL.createObjectURL(blob);
  a.href=url;a.download="YURIKA-OR-"+clip.report.scope+"-"+clip.report.capturedAt.replace(/[:.]/g,"-")+"-"+suffix;
  a.click();setTimeout(()=>URL.revokeObjectURL(url),4000);
}
for(const [k,c] of [["before",0],["after",2]])$(k).onclick=()=>{
  const ch=clip.channels;save(new Blob([wavBytes(ch[c],ch[c+1],clip.report.sampleRate)],{type:"audio/wav"}),k+".wav");
};
$("json").onclick=()=>{
  const vote=$("vote").value;
  const report={...clip.report,blindListening:{vote:vote||null,auditioned:[...heard],A:reverse?"after":"before",B:reverse?"before":"after",
    preferred:vote==="A"?(reverse?"after":"before"):vote==="B"?(reverse?"before":"after"):vote||null,revealed:shown}};
  save(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}),"comparison.json");
};
function heartbeat(){
  command("hello");
  if(pending&&Date.now()-waitingSince>4500)pending=false;
  if(!last||Date.now()-last>4500){s=null;$("state").textContent="YURIKAの音声処理を開始すると接続します。";controls();}
}
const timer=setInterval(heartbeat,1000);heartbeat();
window.addEventListener("pagehide",()=>{clearInterval(timer);command("release");bus.close();},{once:true});
