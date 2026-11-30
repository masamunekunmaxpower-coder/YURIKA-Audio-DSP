import {fixture} from "../or-lab/stimuli.mjs";
const $=id=>document.getElementById(id);
async function render(name,mode,signal) {
  const rate=48000,n=signal.length,ctx=new OfflineAudioContext(4,n,rate);
  const src=ctx.createBufferSource(),buf=ctx.createBuffer(2,n,rate);
  buf.copyToChannel(signal,0);buf.copyToChannel(signal,1);src.buffer=buf;
  const {stage,output}=await YurikaOrReality.createStage(ctx,src,{orRealityEnabled:true,orRealityAmount:40,
    orSourceMode:mode,orSourceStrength:65,orMouthFilm:0,orSourceTone:"neutral"});
  if(!stage.available||!stage.source)throw Error(stage.error||stage.sourceError||"AudioWorkletを読み込めません");
  const merger=ctx.createChannelMerger(4);
  for(const [offset,node] of [[0,stage.base],[2,output]]) {
    const split=ctx.createChannelSplitter(2);node.connect(split);
    split.connect(merger,0,offset);split.connect(merger,1,offset+1);
  }
  merger.connect(ctx.destination);src.start();
  const result=await ctx.startRendering(),pcm=new Float32Array(4*n);
  for(let c=0;c<4;c++)pcm.set(result.getChannelData(c),c*n);
  const worker=new Worker(chrome.runtime.getURL("or-phrase-worker.mjs"),{type:"module"});
  let timer;
  try{
    const report=await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error("比較ワーカーの応答待ちがタイムアウトしました")),5000);
      worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data.report);
      worker.onerror=e=>reject(Error(e.message||"ワーカーエラー"));
      worker.postMessage({pcm,used:n,pos:0,rate,scope:"source"},[pcm.buffer]);
    });
    const db=report.matchedResidualDb,active=["voice","pluck"].includes(mode);
    if(!report.listening.available||!Number.isFinite(db)||(active? db < -85 || db > -7 : db > -125))
      throw Error(name+" の前後差が想定範囲外です ("+db+" dB)");
    return {test:name,mode,residualDb:db,correlation:report.waveCorrelation};
  }finally{clearTimeout(timer);worker.terminate();}
}
$("run").onclick=async()=>{
  const rows=[];$("run").disabled=true;$("state").textContent="検証中";$("result").textContent="";
  try{
    const v=fixture("vowel",2395,48000,1,{f0:183}),p=fixture("pluck",1421,48000,.8,{f0:196});
    for(const variant of [["従来のOR","off",v],["歌声","voice",v],["弦と胴の共鳴","pluck",p]])
      rows.push(await render(...variant));
    $("state").textContent="合格 · ORと比較ワーカーでテスト音を処理しました";
  }catch(e){$("state").textContent="要確認 · "+(e?.message||e);}
  finally{$("result").textContent=JSON.stringify(rows,null,2);$("run").disabled=false;}
};
