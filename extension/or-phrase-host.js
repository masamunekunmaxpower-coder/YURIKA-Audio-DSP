"use strict";
(() => {
  const busName="yurika-or-phrase-v1";
  function ramp(param,value,t,duration=.009) {
    if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(t);
    else {const current=param.value;param.cancelScheduledValues(t);param.setValueAtTime(current,t);}
    param.linearRampToValueAtTime(value,t+duration);
  }

  // No audio is recorded until an extension comparison page arms a pair.
  // The offscreen document owns the recorder and plays auditions through the same sink.
  function create(ctx,pairs,sink,liveGain,monitorOutput,readState) {
    const bus=new BroadcastChannel(busName);
    let owner=null,phase="idle",scope="source",token=0,alive=true,seen=0;
    let node=null,worker=null,clip=null,preview=null,tabStatus=null,trace=[],meter=null,settingsAtArm=null;
    let signalError=null,readyPromise=null,freezeTimer=null;
    function send(to,type,fields={}) {if(alive)bus.postMessage({to,type,...fields});}
    function status(to) {
      send(to,"status",{busy:!!owner&&owner!==to,phase,scope,seconds:meter?.seconds??0,meter,
        playing:preview?.pick??null,error:signalError,token,rate:ctx.sampleRate});
    }
    function clearRecorder() {
      clearTimeout(freezeTimer);freezeTimer=null;
      if(node){
        for(let i=0;i<2;i++)try{pairs[scope][i].disconnect(node,0,i);}catch{}
        node.port.postMessage({type:"discard"});node.port.onmessage=null;node.onprocessorerror=null;node.port.close();node.disconnect();node=null;
      }
      if(worker){worker.terminate();worker=null;}
    }
    function stopPreview() {
      if(!preview)return;
      const old=preview;preview=null;
      const t=ctx.currentTime;
      ramp(liveGain.gain,1,t);
      for(let j=0;j<old.sources.length;j++) {
        const s=old.sources[j],g=old.gains[j];s.onended=()=>{s.disconnect();g.disconnect();};
        ramp(g.gain,0,t);
        try{s.stop(t+.011);}catch{}
      }
    }
    function clear() {
      token++;clearRecorder();stopPreview();clip=null;meter=null;trace=[];tabStatus=null;
      phase="idle";owner=null;signalError=null;
    }
    function fail(message) {
      clearRecorder();phase="error";signalError=message;if(owner)status(owner);
    }
    function tracePoint(frame,detail) {
      trace.push({frame,...detail});
      const low=frame-Math.ceil(10*ctx.sampleRate);
      // Retain the last state just before the retained PCM, plus changes within it.
      while(trace.length>1 && trace[1].frame<=low){
        const expired=trace.shift();if(expired.kind==="settings")settingsAtArm=expired;
      }
    }
    function noteSettings(currentState,atFrame) {
      if(phase!=="recording"&&phase!=="freezing")return;
      const frame=atFrame??Math.round(ctx.currentTime*ctx.sampleRate),cur=currentState||readState();
      if(!tabStatus||cur.revision!==tabStatus.revision||cur.signature!==tabStatus.signature) {
        tracePoint(frame,{kind:"settings",...readState(true)});tabStatus=cur;
      }
    }
    function analyze(m,ticket) {
      clearRecorder();phase="analyzing";if(meter)meter={...meter,seconds:m.used/ctx.sampleRate};status(owner);
      const rate=ctx.sampleRate;
      const history=trace.filter(x=>x.frame>=m.startFrame && x.frame<m.endFrame);
      const initial=[...trace].reverse().find(x=>x.kind==="settings"&&x.frame<=m.startFrame)||settingsAtArm;
      const meta={build:"3.8.4-FIX79",capturedAt:new Date().toISOString(),startFrame:m.startFrame,endFrame:m.endFrame,
        settingsAtStart:initial,settingsAtEnd:readState(true),timeline:history,invalidSamplesSinceArm:m.bad,
        taps:{source:["OR texture output","OR source-model output"],or:["AI Hi-Res output","OR output"],
          full:["Captured input bus","Playback feed after AV-sync and startup"]}[scope]};
      try{
        worker=new Worker(chrome.runtime.getURL("or-phrase-worker.mjs"),{type:"module"});
        worker.onmessage=({data})=>{
          if(!alive||ticket!==token)return;
          clearRecorder();
          if(data.error){fail(data.error);return;}
          clip={channels:data.channels,report:{...meta,...data.report},buffers:null};
          phase="frozen";send(owner,"clip",{token,channels:clip.channels,report:clip.report});status(owner);
        };
        worker.onerror=e=>{if(alive&&ticket===token)fail(e.message||"比較計算に失敗しました");};
        worker.postMessage({pcm:m.pcm,used:m.used,pos:m.pos,rate,scope},[m.pcm.buffer]);
      }catch(e){fail(String(e?.message||e));}
    }
    async function arm(id,name) {
      if(!Object.hasOwn(pairs,name))throw Error("比較区間が不明です");
      if(!pairs[name].every(Boolean))throw Error("この区間は利用できません");
      if(ctx.state!=="running")throw Error("再生中に開始してください");
      if(readState().settings?.handoff!=="complete")throw Error("再生開始の切替が完了してから記録してください");
      clear();owner=id;seen=Date.now();scope=name;phase="starting";const ticket=token;
      status(id);
      try{
        readyPromise??=ctx.audioWorklet.addModule(chrome.runtime.getURL("or-phrase-worklet.js")).catch(e=>{readyPromise=null;throw e;});
        await readyPromise;
        if(!alive||ticket!==token)return;
        node=new AudioWorkletNode(ctx,"yurika-or-phrase",{numberOfInputs:2,numberOfOutputs:1,
          outputChannelCount:[1],channelCount:2,channelCountMode:"explicit"});
        node.port.onmessage=({data:m})=>{
          if(!alive||ticket!==token)return;
          if(m.type==="meter") {
            const current=readState(),r=current.modelRuntime,s=current.settings;
            noteSettings(current,m.atFrame);
            meter={...m,model:{enabled:!!s.orRealityEnabled,mode:s.orSourceMode,strength:s.orSourceStrength,
              amount:s.orRealityAmount,available:s.sourceAvailable,reason:r?.reason,
              voiceMix:r?.voiceMix??0,pluckMix:r?.pluckMix??0}};
            tracePoint(m.atFrame,{kind:"meter",beforeDb:m.beforeDb,afterDb:m.afterDb,residualDb:m.residualDb,
              beforePeakDb:m.beforePeakDb,afterPeakDb:m.afterPeakDb,
              pitchHz:r?.pitchHz??null,reason:r?.reason??null,voiceMix:r?.voiceMix??0,pluckMix:r?.pluckMix??0,
              oralReleases:r?.oralReleases??0,addedRelativeDb:r?.addedRelativeDb??null});
            status(id);
          }else if(m.type==="short"){clearTimeout(freezeTimer);phase="recording";signalError="0.3秒以上記録してから固定してください";status(id);}
          else if(m.type==="frozen"){analyze(m,ticket);}
        };
        node.onprocessorerror=()=>{if(ticket===token)fail("比較記録が停止しました。再生は継続しています");};
        const pcm=new Float32Array(4*Math.ceil(ctx.sampleRate*10));
        node.port.postMessage({type:"arm",pcm,scope},[pcm.buffer]);
        node.connect(sink);pairs[name][0].connect(node,0,0);pairs[name][1].connect(node,0,1);
        phase="recording";noteSettings();settingsAtArm=trace[0];status(id);
      }catch(e){if(alive&&ticket===token)fail(String(e?.message||e));}
    }
    function listen(pick) {
      if(phase!=="frozen"||!clip?.report.listening.available||![0,1].includes(pick))throw Error("同期・音量が確認できる区間を固定してください");
      if(ctx.state!=="running")throw Error("再生経路が停止しています");
      const p=clip.report.listening, t=ctx.currentTime;
      if(preview) {
        for(let i=0;i<2;i++)ramp(preview.gains[i].gain,i===pick?p.gains[i]:0,t);
        preview.pick=pick;return;
      }
      if(!clip.buffers)clip.buffers=[0,1].map(side=>{
        const buf=ctx.createBuffer(2,p.frames,ctx.sampleRate),offset=p.offsets[side];
        for(let c=0;c<2;c++)buf.copyToChannel(clip.channels[2*side+c].subarray(offset,offset+p.frames),c);
        return buf;
      });
      const session={pick,sources:[],gains:[]};preview=session;
      try{
        const start=t+.013,end=start+p.frames/ctx.sampleRate;
        for(let i=0;i<2;i++){
          const source=ctx.createBufferSource(),gain=ctx.createGain();
          source.buffer=clip.buffers[i];source.connect(gain);gain.connect(monitorOutput);
          gain.gain.value=0;gain.gain.setValueAtTime(0,start);
          gain.gain.linearRampToValueAtTime(i===pick?p.gains[i]:0,start+.008);
          session.sources.push(source);session.gains.push(gain);
          source.onended=()=>{
            source.disconnect();gain.disconnect();
            if(preview===session){preview=null;ramp(liveGain.gain,1,ctx.currentTime);status(owner);}
          };
          source.start(start);
        }
        ramp(liveGain.gain,0,t);
        liveGain.gain.setValueAtTime(0,end-.004);liveGain.gain.linearRampToValueAtTime(1,end+.006);
      }catch(e){stopPreview();throw e;}
    }
    bus.onmessage=({data:m})=>{
      if(!m||typeof m.from!=="string"||!m.cmd)return;
      const id=m.from;
      if(owner===id)seen=Date.now();
      if(m.cmd==="hello"){status(id);return;}
      if(owner&&owner!==id){status(id);return;}
      if(m.cmd==="arm"){arm(id,m.scope).catch(e=>send(id,"error",{error:e.message}));return;}
      if(owner!==id)return;
      try{
        if(m.cmd==="freeze"&&phase==="recording"){
          phase="freezing";signalError=null;
          freezeTimer=setTimeout(()=>{if(phase==="freezing")fail("音声クロックが応答しません。再記録してください");},2500);
          node.port.postMessage({type:"freeze"});
        }else if(m.cmd==="listen" && m.token===token)listen(m.pick);
        else if(m.cmd==="live")stopPreview();
        else if(m.cmd==="clear" || m.cmd==="release")clear();
        status(id);
      }catch(e){send(id,"error",{error:String(e?.message||e)});}
    };
    const timer=setInterval(()=>{if(owner&&Date.now()-seen>95000)clear();},15000);
    return {noteSettings,dispose(){
      if(!alive)return;
      if(owner)send(owner,"offline");clear();alive=false;clearInterval(timer);bus.close();
    }};
  }
  globalThis.YurikaOrPhrase=Object.freeze({create});
})();
