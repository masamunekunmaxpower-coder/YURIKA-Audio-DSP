"use strict";
(() => {
  async function createStage(ctx,input,onStateChange=()=>{}) {
    const output=ctx.createGain();
    const stage={available:false,backend:"hard-ceiling-fallback",error:null,node:null,
      algorithmicLatencyFrames:0,ceilingDb:-0.3,runtime:{}};
    let fallbackConnected=false;
    function connectFallback(error) {
      if(fallbackConnected)return;
      fallbackConnected=true;
      if(stage.node){stage.node.onprocessorerror=null;try{input.disconnect(stage.node);}catch{}try{stage.node.disconnect();}catch{}}
      const shaper=ctx.createWaveShaper(),curve=new Float32Array(4097),ceiling=Math.pow(10,-0.3/20);
      for(let i=0;i<curve.length;i++){const x=2*i/(curve.length-1)-1;curve[i]=Math.max(-ceiling,Math.min(ceiling,x));}
      shaper.curve=curve;shaper.oversample="none";
      input.connect(shaper);shaper.connect(output);
      stage.available=false;stage.backend="hard-ceiling-fallback";stage.error=String(error?.message||error);
      stage.algorithmicLatencyFrames=0;onStateChange();
      stage.runtime={};
    }
    try {
      await ctx.audioWorklet.addModule(chrome.runtime.getURL("output-guard-worklet.js"));
      const node=new AudioWorkletNode(ctx,"yurika-output-guard",{numberOfInputs:1,numberOfOutputs:1,
        channelCount:2,outputChannelCount:[2],channelCountMode:"explicit",channelInterpretation:"speakers"});
      stage.node=node;stage.available=true;stage.backend="stereo-linked-lookahead-sample-peak";
      stage.algorithmicLatencyFrames=Math.max(1,Math.round(ctx.sampleRate*0.002));
      node.port.onmessage=e=>{if(e.data?.type==="output-guard-runtime")stage.runtime={...e.data};};
      node.onprocessorerror=()=>{node.onprocessorerror=null;connectFallback(new Error("Output guard processor error"));};
      input.connect(node);node.connect(output);
    } catch(error) {connectFallback(error);}
    return {output,stage};
  }
  function snapshot(stage,sampleRate=48000) {
    if(!stage)return null;
    return {...stage.runtime,available:stage.available,backend:stage.backend,error:stage.error,ceilingDb:stage.ceilingDb,
      algorithmicLatencyFrames:stage.algorithmicLatencyFrames,algorithmicLatencyMs:stage.algorithmicLatencyFrames*1000/sampleRate,
      truePeakGuaranteed:false};
  }
  globalThis.YurikaOutputGuard=Object.freeze({createStage,snapshot});
})();
