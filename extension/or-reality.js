"use strict";
(() => {
  const setGain=(g,v,ctx)=>{try{g.gain.setTargetAtTime(v,ctx.currentTime,.008);}catch{g.gain.value=v;}};
  function sourceConfig(s) {
    const unit=(x,d)=>Math.max(0,Math.min(1,(Number.isFinite(Number(x))?Number(x):d)/100));
    return {enabled:!!s.orRealityEnabled,mode:s.orSourceMode||"off",tone:s.orSourceTone||"neutral",
      strength:unit(s.orRealityAmount,40)*unit(s.orSourceStrength,65),wetness:unit(s.orMouthFilm,0)};
  }
  async function createStage(ctx,input,settings={}) {
    const bypass=ctx.createGain(),wet=ctx.createGain(),base=ctx.createGain(),output=ctx.createGain();
    bypass.gain.value=1;wet.gain.value=0;
    input.connect(bypass);bypass.connect(base);wet.connect(base);base.connect(output);
    const stage={ctx,input,output,base,bypass,wet,node:null,available:false,enabled:false,error:null,runtime:{},
      source:null,sourceError:null,sourceRuntime:null,backend:'bypass'};
    try {
      await ctx.audioWorklet.addModule(chrome.runtime.getURL('or-reality-worklet.js'));
      const node=new AudioWorkletNode(ctx,'yurika-or-reality',{numberOfInputs:1,numberOfOutputs:1,
        channelCount:2,channelCountMode:'explicit',outputChannelCount:[2],
        processorOptions:{enabled:!!settings.orRealityEnabled,amount:(settings.orRealityAmount??40)/100}});
      input.connect(node);node.connect(wet);stage.node=node;stage.available=true;stage.backend='FIX77-split-band-confidence-OR / FIX79 source-resonator';
      node.port.onmessage=e=>{if(e.data?.type==='or-runtime')stage.runtime=e.data;};
      node.onprocessorerror=()=>{
        stage.available=false;stage.enabled=false;stage.error='OR processor failure; dry bypass selected';
        stage.source?.port.postMessage({enabled:false});setGain(wet,0,ctx);setGain(bypass,1,ctx);
      };
      bypass.gain.value=settings.orRealityEnabled?0:1;wet.gain.value=settings.orRealityEnabled?1:0;
      // The new processor outputs only the added component. A failed model cannot cut the dry signal.
      try {
        await ctx.audioWorklet.addModule(chrome.runtime.getURL('or-source-worklet.mjs'));
        const src=new AudioWorkletNode(ctx,'yurika-or-source',{numberOfInputs:1,numberOfOutputs:1,
          channelCount:2,channelCountMode:'explicit',outputChannelCount:[2],processorOptions:sourceConfig(settings)});
        src.port.onmessage=({data})=>{
          if(stage.enabled&&data?.mode===stage.sourceConfig?.mode)stage.sourceRuntime=data;
        };
        src.onprocessorerror=()=>{
          stage.sourceError='再合成を停止。従来ORで再生中';stage.sourceRuntime=null;
          base.disconnect(src);src.disconnect();stage.source=null;
        };
        base.connect(src);src.connect(output);stage.source=src;
      }catch(e){stage.sourceError=String(e?.message||e);}
      apply(stage,settings);
    }catch(e){stage.error=String(e?.message||e);}
    return {output,stage};
  }
  function apply(stage,settings={}){
    if(!stage)return;
    const enabled=Boolean(settings.orRealityEnabled)&&stage.available;
    stage.enabled=enabled;stage.amount=Math.max(0,Math.min(100,Number(settings.orRealityAmount??40)));
    stage.node?.port.postMessage({type:'config',enabled,amount:stage.amount/100});
    const cfg=sourceConfig(settings);cfg.enabled=enabled;
    const previous=stage.sourceConfig;
    if(!previous || cfg.enabled!==previous.enabled || cfg.mode!==previous.mode || cfg.tone!==previous.tone ||
        cfg.strength!==previous.strength || cfg.wetness!==previous.wetness)stage.sourceRuntime=null;
    stage.sourceConfig=cfg;stage.source?.port.postMessage(cfg);
    setGain(stage.wet,enabled?1:0,stage.ctx);setGain(stage.bypass,enabled?0:1,stage.ctx);
  }
  const snapshot=s=>s?{available:s.available,enabled:s.enabled,amount:s.amount,backend:s.backend,error:s.error,runtime:s.runtime,
    source:{available:!!s.source,error:s.sourceError,config:s.sourceConfig||null,runtime:s.enabled && s.sourceConfig?.strength>0 && s.sourceConfig?.mode!=="off"?s.sourceRuntime:null}}:null;
  globalThis.YurikaOrReality=Object.freeze({createStage,apply,snapshot});
})();
