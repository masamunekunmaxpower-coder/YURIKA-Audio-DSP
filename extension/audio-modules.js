(() => {
  "use strict";
  const M = globalThis.YurikaModularCore;
  const C = globalThis.YurikaAudioCore;
  if (!M || !C) throw new Error("YURIKA modular/audio core missing");

  // FIX18: every native Biquad owned by AudioModules participates in the same
  // reset/automation safety plane as offscreen/spatial filters. FIX17 left these
  // filters unregistered, so one malformed sample could poison recursive native
  // state that resetContext() never reached.
  const filter = (ctx,type,freq,gain=0,q=0.707) => {
    const n=ctx.createBiquadFilter();
    n.type=type; n.frequency.value=freq; n.gain.value=gain;
    n.Q.value=(type==="lowpass"||type==="highpass")?C.webAudioResonanceDb(q):q;
    globalThis.YurikaFilterSafety?.register(n,ctx);
    return n;
  };
  const smooth = (param,value,now,seconds=0.08) => {
    const target=Number(value);
    if(!Number.isFinite(target)||!param)return;
    if(globalThis.YurikaFilterSafety?.smooth(param,target,now,seconds))return;
    try {
      if(typeof param.cancelAndHoldAtTime==="function")param.cancelAndHoldAtTime(now);
      else{const held=Number.isFinite(Number(param.value))?param.value:target;param.cancelScheduledValues(now);param.setValueAtTime(held,now);}
      param.linearRampToValueAtTime(target,now+Math.max(0.001,seconds));
    } catch { try { param.value=target; } catch {} }
  };

  function createDacMatrixStage(ctx,input) {
    const bypass=ctx.createGain(), processed=ctx.createGain(), out=ctx.createGain();
    const pre=ctx.createGain(), low=filter(ctx,"lowshelf",120), presence=filter(ctx,"peaking",3200,0,0.8), high=filter(ctx,"highshelf",11000);
    const direct=ctx.createGain(), shaper=ctx.createWaveShaper(), harm=ctx.createGain(), sum=ctx.createGain(), lowpass=filter(ctx,"lowpass",21000,0,0.707);
    bypass.gain.value=1; processed.gain.value=0; harm.gain.value=0; shaper.curve=C.makeSoftSaturationCurve(4096,1.03);
    input.connect(bypass); bypass.connect(out);
    input.connect(pre); pre.connect(low); low.connect(presence); presence.connect(high); high.connect(direct); direct.connect(sum); high.connect(shaper); shaper.connect(harm); harm.connect(sum); sum.connect(lowpass); lowpass.connect(processed); processed.connect(out);
    return { output:out, stage:{bypass,processed,out,pre,low,presence,high,direct,shaper,harm,sum,lowpass} };
  }
  function applyDacMatrixStage(stage,settings,ctx,initial=false,runtimeHint={}) {
    if (!stage) return;
    const p=M.dacMatrixProfile(settings.dacMatrixMode,settings.dacMatrixStrength,settings.dacAkmWeight,settings.dacEssWeight,settings.dacTiWeight), now=ctx.currentTime, enabled=p.mode!=="off" && p.strength>0.000001;
    smooth(stage.bypass.gain,enabled?0:1,now,0.08); smooth(stage.processed.gain,enabled?1:0,now,0.08);
    smooth(stage.pre.gain,C.dbToGain(p.preDb),now,0.12); smooth(stage.low.gain,p.lowDb,now,0.14); smooth(stage.presence.gain,p.presenceDb,now,0.14); smooth(stage.high.gain,p.highDb,now,0.14);
    smooth(stage.direct.gain,Math.max(0.90,1-p.harmonic),now,0.12); smooth(stage.harm.gain,p.harmonic,now,0.12);
    // FIX9: use the live AI stage state as the authoritative hint. FIX8 used only the
    // canonical setting bit, which could be stale across a context re-arm / deferred patch.
    // If DAC Matrix itself is bypassed, there is no audible DAC low-pass at all.
    const aiHiResRuntimeEnabled=runtimeHint?.aiHiResEnabled==null?Boolean(settings.aiHiResEnabled):Boolean(runtimeHint.aiHiResEnabled);
    const highRateEligible=aiHiResRuntimeEnabled && ctx.sampleRate>=88200 && ctx.sampleRate<=100000;
    const bwePass=enabled && highRateEligible;
    const hiResFloor=Math.min(40000,ctx.sampleRate*0.43);
    const targetCutoff=bwePass?Math.max(p.cutoffHz,hiResFloor):p.cutoffHz;
    const appliedCutoff=Math.min(targetCutoff,ctx.sampleRate*0.47);
    smooth(stage.lowpass.frequency,appliedCutoff,now,0.18); smooth(stage.lowpass.Q,C.webAudioResonanceDb(p.q),now,0.18);
    stage._dacEnabled=enabled;
    stage._bwePassEligible=highRateEligible;
    stage._bwePassThrough=Boolean(highRateEligible && (!enabled || bwePass));
    stage._bwePassMode=!enabled?(highRateEligible?"dac-bypass":"dac-bypass-ai-off"):(bwePass?"high-rate-pass":"profile");
    stage._profileCutoffHz=p.cutoffHz;
    stage._targetCutoffHz=targetCutoff;
    stage._effectiveCutoffHz=enabled?appliedCutoff:0;
    const weightSig=p.weights?`${p.weights.akm.toFixed(6)}:${p.weights.ess.toFixed(6)}:${p.weights.ti.toFixed(6)}`:"none";
    if (initial || stage._mode!==p.mode || Math.abs((stage._strength??-1)-p.strength)>1e-6 || stage._weightSig!==weightSig) {
      stage.shaper.curve=C.makeSoftSaturationCurve(4096,p.drive); stage.shaper.oversample=settings.hiResMode?"4x":"2x";
      stage._mode=p.mode; stage._strength=p.strength; stage._weightSig=weightSig;
    }
  }

  function createRoomIR(ctx,decaySeconds=0.035) {
    const decay=Math.max(0.012,Math.min(0.080,Number(decaySeconds)||0.035));
    const len=Math.max(1,Math.floor(ctx.sampleRate*0.075)); const b=ctx.createBuffer(2,len,ctx.sampleRate);
    const taps=[[[11,0.24],[18,-0.12],[29,0.08],[43,-0.05],[61,0.025]],[[13,0.22],[21,-0.11],[32,0.075],[47,-0.045],[65,0.022]]];
    for(let ch=0;ch<2;ch++){
      const d=b.getChannelData(ch);
      for(const [ms,a] of taps[ch]){
        const i=Math.min(d.length-1,Math.round(ctx.sampleRate*ms/1000));
        const envelope=Math.exp(-(ms/1000)/decay);
        d[i]+=a*envelope;
      }
    }
    return b;
  }
  function createRoomStage(ctx,input) {
    const bypass=ctx.createGain(), processed=ctx.createGain(), out=ctx.createGain();
    const direct=ctx.createGain(), low=filter(ctx,"lowshelf",120), high=filter(ctx,"highshelf",7000), hp=filter(ctx,"highpass",120), lp=filter(ctx,"lowpass",15500), delay=ctx.createDelay(0.08), conv=ctx.createConvolver(), wet=ctx.createGain(), sum=ctx.createGain();
    bypass.gain.value=1; processed.gain.value=0; conv.normalize=false; conv.buffer=createRoomIR(ctx,0.035); wet.gain.value=0;
    input.connect(bypass); bypass.connect(out);
    input.connect(direct); direct.connect(low); low.connect(high); high.connect(sum); input.connect(hp); hp.connect(lp); lp.connect(delay); delay.connect(conv); conv.connect(wet); wet.connect(sum); sum.connect(processed); processed.connect(out);
    return {output:out,stage:{bypass,processed,out,direct,low,high,hp,lp,delay,conv,wet,sum,_decaySeconds:0.035}};
  }
  function applyRoomStage(stage,settings,ctx) {
    if(!stage)return; const p=M.roomProfile(settings.roomEnabled?settings.roomMode:"off",settings.roomAmount),now=ctx.currentTime,enabled=settings.roomEnabled && p.mode!=="off" && p.amount>0.000001;
    smooth(stage.bypass.gain,enabled?0:1,now,0.10); smooth(stage.processed.gain,enabled?1:0,now,0.10);
    smooth(stage.direct.gain,C.dbToGain(p.directDb),now,0.20); smooth(stage.low.gain,p.lowDb,now,0.20); smooth(stage.high.gain,p.highDb,now,0.20); smooth(stage.delay.delayTime,p.predelaySeconds,now,0.20); smooth(stage.wet.gain,p.wet,now,0.25);
    const lp=15000-(p.diffusion*3500); smooth(stage.lp.frequency,Math.min(lp,ctx.sampleRate*0.44),now,0.22);
    if(enabled && Math.abs((stage._decaySeconds||0)-p.decaySeconds)>0.0005){
      stage.conv.buffer=createRoomIR(ctx,p.decaySeconds); stage._decaySeconds=p.decaySeconds;
    }
    stage._profile={...p,effectiveDecaySeconds:stage._decaySeconds||p.decaySeconds};
  }

  // FIX18: the previous native IIRFilter DC blocker could retain NaN forever because
  // Web Audio exposes no reset for IIRFilter recursive state. Move the identical
  // first-order topology into a resettable AudioWorklet with explicit input/state
  // sanitization. The dry/processed strength blend remains mathematically equivalent.
  const integrityWorkletContexts = new WeakSet();
  async function createIntegrityStage(ctx,input) {
    const bypass=ctx.createGain(), processed=ctx.createGain(), sum=ctx.createGain();
    bypass.gain.value=1; processed.gain.value=0;
    input.connect(bypass); bypass.connect(sum); processed.connect(sum);
    const stage={ctx,input,bypass,processed,sum,node:null,available:false,error:null,_profile:null,nonFiniteInputs:0,nonFiniteStateResets:0,lastContainedFault:null};
    try {
      if(!integrityWorkletContexts.has(ctx)){
        await ctx.audioWorklet.addModule(chrome.runtime.getURL("integrity-dc-worklet.js"));
        integrityWorkletContexts.add(ctx);
      }
      const node=new AudioWorkletNode(ctx,"yurika-integrity-dc",{numberOfInputs:1,numberOfOutputs:1,channelCount:2,channelCountMode:"explicit",outputChannelCount:[2]});
      stage.node=node;stage.available=true;input.connect(node);node.connect(processed);bypass.gain.value=0;processed.gain.value=1;
      node.port.onmessage=e=>{
        const m=e.data||{};
        if(m.type==="integrity-fault-contained"){
          stage.nonFiniteInputs=Number(m.nonFiniteInputs)||0;stage.nonFiniteStateResets=Number(m.nonFiniteStateResets)||0;
          stage.lastContainedFault={atMs:Date.now(),count:Number(m.count)||0,stateResets:Number(m.stateResets)||0};
          stage.onContainedFault?.(m);
        } else if(m.type==="integrity-runtime"){
          stage.nonFiniteInputs=Number(m.nonFiniteInputs)||stage.nonFiniteInputs;
          stage.nonFiniteStateResets=Number(m.nonFiniteStateResets)||stage.nonFiniteStateResets;
        }
      };
      node.onprocessorerror=()=>{stage.available=false;stage.error="Integrity AudioWorklet failed; native recursive state removed, dry bypass retained";processed.gain.value=0;bypass.gain.value=1;};
    } catch(error){stage.error=String(error?.message||error);stage.available=false;processed.gain.value=0;bypass.gain.value=1;}
    return {output:sum,stage};
  }
  function applyIntegrityStage(stage,settings,ctx) {
    if(!stage)return;
    const mode=settings.integrityEnabled?settings.integrityMode:"off",p=M.integrityProfile(mode,settings.integrityStrength);
    const use35=p.enabled&&p.dcBlockHz>0&&p.dcBlockHz<4.25,use5=p.enabled&&p.dcBlockHz>=4.25;
    const mix=(use35||use5)?Math.max(0,Math.min(1,Number(p.strength)||0)):0;
    const cutoffHz=use35?3.5:(use5?5:0);
    if(stage.node?.port&&stage.available)stage.node.port.postMessage({type:"config",mix,cutoffHz});
    stage._profile={...p,implementation:"resettable-worklet-first-order-iir-strength-blend",effectiveDcBlockHz:cutoffHz,effectiveMix:mix,available:Boolean(stage.available),error:stage.error||null};
  }

  function createCartridgeBranch(ctx,input) {
    const shelf=filter(ctx,"highshelf",9000),res=filter(ctx,"peaking",10000,0,0.72),trim=ctx.createGain(); input.connect(shelf); shelf.connect(res); res.connect(trim); return {output:trim,shelf,res,trim};
  }
  function createCartridgeStage(ctx,input) {
    const direct=ctx.createGain(), sum=ctx.createGain(), mixSum=ctx.createGain(), mixOut=ctx.createGain(), splitOut=ctx.createGain(); direct.gain.value=1; mixOut.gain.value=0; splitOut.gain.value=0; input.connect(direct); direct.connect(sum);
    const A=createCartridgeBranch(ctx,input),B=createCartridgeBranch(ctx,input),Cbr=createCartridgeBranch(ctx,input); const ag=ctx.createGain(),bg=ctx.createGain(),cg=ctx.createGain(); ag.gain.value=0;bg.gain.value=0;cg.gain.value=0; A.output.connect(ag);B.output.connect(bg);Cbr.output.connect(cg);ag.connect(mixSum);bg.connect(mixSum);cg.connect(mixSum);mixSum.connect(mixOut);mixOut.connect(sum);
    const as=ctx.createChannelSplitter(2),bs=ctx.createChannelSplitter(2),merger=ctx.createChannelMerger(2);A.output.connect(as);B.output.connect(bs);as.connect(merger,0,0);bs.connect(merger,1,1);merger.connect(splitOut);splitOut.connect(sum);
    return {output:sum,stage:{direct,sum,A,B,C:Cbr,ag,bg,cg,mixSum,mixOut,splitOut,as,bs,merger}};
  }
  function applyCartridgeStage(stage,settings,ctx) {
    if(!stage)return; const now=ctx.currentTime; const specs=[
      [stage.A,M.cartridgeProfile(settings.cartridgeAResistance,settings.cartridgeACapacitance,settings.cartridgeAGainDb)],
      [stage.B,M.cartridgeProfile(settings.cartridgeBResistance,settings.cartridgeBCapacitance,settings.cartridgeBGainDb)],
      [stage.C,M.cartridgeProfile(settings.cartridgeCResistance,settings.cartridgeCCapacitance,settings.cartridgeCGainDb)]
    ];
    for(const [b,p] of specs){smooth(b.shelf.gain,p.highShelfDb,now,0.20);smooth(b.res.frequency,p.resonanceHz,now,0.20);smooth(b.res.gain,p.resonanceDb,now,0.20);smooth(b.res.Q,p.q,now,0.20);smooth(b.trim.gain,C.dbToGain(p.gainDb),now,0.15);}
    const enabled=settings.cartridgeEnabled && settings.cartridgeMode!=="off",mode=enabled?settings.cartridgeMode:"off"; let ga=0,gb=0,gc=0,split=0,mix=0,direct=1;
    if(mode==="a"){ga=1;mix=1;direct=0;} else if(mode==="b"){gb=1;mix=1;direct=0;} else if(mode==="c"){gc=1;mix=1;direct=0;} else if(mode==="mix"){const g=M.cartridgeMixGains(settings.cartridgeMixA,settings.cartridgeMixB,settings.cartridgeMixC);ga=g.a;gb=g.b;gc=g.c;mix=1;direct=0;} else if(mode==="ab-split"){split=1;direct=0;}
    smooth(stage.direct.gain,direct,now,0.10);smooth(stage.ag.gain,ga,now,0.12);smooth(stage.bg.gain,gb,now,0.12);smooth(stage.cg.gain,gc,now,0.12);smooth(stage.mixOut.gain,mix,now,0.10);smooth(stage.splitOut.gain,split,now,0.10);stage._mode=mode;
  }


  function createSessionBranch(ctx,source,inputBus) {
    const gate=ctx.createGain(); gate.gain.value=1; source.connect(gate); gate.connect(inputBus); return {source,gate};
  }
  function createDeckBranch(ctx,source,inputBus) {
    const low=filter(ctx,"lowshelf",120),mid=filter(ctx,"peaking",1200,0,0.75),high=filter(ctx,"highshelf",8000),trim=ctx.createGain(),xfade=ctx.createGain();
    xfade.gain.value=0; // transactional arm: never enter the live mix at full gain before settings are applied.
    source.connect(low);low.connect(mid);mid.connect(high);high.connect(trim);trim.connect(xfade);xfade.connect(inputBus); return {source,low,mid,high,trim,xfade};
  }
  function applyDecks(deckNodes,settings,ctx) {
    const now=ctx.currentTime,xf=M.equalPowerCrossfade(settings.djCrossfader); for(const name of ["A","B"]){const n=deckNodes?.[name];if(!n)continue;const pre=name==="A"?"deckA":"deckB"; const activeGain=settings.djEnabled?(name==="A"?xf.a:xf.b):(name==="A"?1:0); smooth(n.trim.gain,C.dbToGain(settings[pre+"GainDb"]),now,0.08);smooth(n.xfade.gain,activeGain,now,0.06);smooth(n.low.gain,settings[pre+"LowDb"],now,0.10);smooth(n.mid.gain,settings[pre+"MidDb"],now,0.10);smooth(n.high.gain,settings[pre+"HighDb"],now,0.10);}
  }

  globalThis.YurikaAudioModules=Object.freeze({createDacMatrixStage,applyDacMatrixStage,createRoomStage,applyRoomStage,createIntegrityStage,applyIntegrityStage,createCartridgeStage,applyCartridgeStage,createSessionBranch,createDeckBranch,applyDecks});
})();
