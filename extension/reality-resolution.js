"use strict";
(() => {
  const contexts = new WeakSet();
  async function prepare(ctx){
    if(!ctx?.audioWorklet) throw new Error("AudioWorklet unavailable");
    if(!contexts.has(ctx)){
      await ctx.audioWorklet.addModule(chrome.runtime.getURL("reality-resolution-worklet.js"));
      contexts.add(ctx);
    }
  }
  async function createStage(ctx,input,channels=2,settings={}){
    const bypass=ctx.createGain(),processed=ctx.createGain(),output=ctx.createGain();
    bypass.gain.value=1;processed.gain.value=0;input.connect(bypass);bypass.connect(output);processed.connect(output);
    const stage={available:false,backend:"bypass",error:null,input,output,bypass,processed,node:null,enabled:false,amount:0,mode:"auto",runtime:{},algorithmicLatencyFrames:0,hostProcessorBypass:false,faultBypass:false,nonFiniteInputs:0};
    try{
      await prepare(ctx);
      const count=Math.max(1,Math.min(2,Number(channels)||2));
      const node=new AudioWorkletNode(ctx,"yurika-r5-reality-resolution",{numberOfInputs:1,numberOfOutputs:1,channelCount:count,outputChannelCount:[count],channelCountMode:"explicit",channelInterpretation:"speakers"});
      input.connect(node);node.connect(processed);bypass.gain.value=0;processed.gain.value=1;
      stage.node=node;stage.available=true;stage.backend="audio-worklet-r5";
      node.onprocessorerror=()=>{
        if(stage.hostProcessorBypass)return;
        stage.hostProcessorBypass=true;stage.faultBypass=true;stage.available=false;stage.enabled=false;stage.backend="bypass";stage.error="R5 processor failed; restart required";
        processed.gain.value=0;bypass.gain.value=1;try{node.disconnect(processed);}catch{}
      };
      node.port.onmessage=(event)=>{
        if(stage.hostProcessorBypass)return;
        const d=event?.data||{};
        if(d.type==="r5-fault"){stage.faultBypass=true;stage.enabled=false;stage.backend="bypass";stage.error=String(d.error||"R5 audio fault");}
        else if(d.type==="r5-input-sanitized"){stage.nonFiniteInputs=Number(d.nonFiniteInputs)||0;stage.onInputFault?.(d);}
        else if(d.type==="r5-runtime"&&!stage.faultBypass){stage.runtime={...d};stage.nonFiniteInputs=Number(d.nonFiniteInputs)||stage.nonFiniteInputs;}
      };
      apply(stage,settings); return {output,stage};
    }catch(error){stage.error=String(error?.message||error);stage.available=false;stage.enabled=false;stage.backend="bypass";processed.gain.value=0;bypass.gain.value=1;try{stage.node?.disconnect(processed);}catch{}return {output,stage};}
  }
  function apply(stage,settings={}){
    if(!stage)return;
    stage.enabled=Boolean(settings.r5RealityEnabled)&&stage.available&&!stage.faultBypass;
    stage.amount=Math.max(0,Math.min(100,Number(settings.r5RealityAmount??35)||0))/100;
    stage.mode=["auto","voice","full"].includes(settings.r5RealityMode)?settings.r5RealityMode:"auto";
    stage.node?.port?.postMessage({type:"config",enabled:stage.enabled,amount:stage.amount,mode:stage.mode});
  }
  function snapshot(stage){
    if(!stage)return null; const rt=stage.runtime||{};
    return {...rt,available:Boolean(stage.available),enabled:Boolean(stage.enabled),backend:stage.backend,error:stage.error||null,faultBypass:Boolean(stage.faultBypass),hostProcessorBypass:Boolean(stage.hostProcessorBypass),nonFiniteInputs:Number(stage.nonFiniteInputs)||0,amount:Number(stage.amount||0),mode:stage.mode||"auto",algorithmicLatencyFrames:0,algorithmicLatencyMs:0,formula:"(v+w+x+y+z)^5 bounded feature interaction",frequencyBandFeaturesUsed:false,lostInformationRecoveredGuaranteed:false};
  }
  globalThis.YurikaRealityResolution=Object.freeze({createStage,apply,snapshot});
})();
