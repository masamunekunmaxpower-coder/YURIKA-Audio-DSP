(() => {
  "use strict";
  const MODES = Object.freeze({
    "reference-shoebox": Object.freeze({rt60:2.05,predelayMs:17,earlyMix:0.43,lateMix:0.57,dampingHz:7200,diffusion:0.88,width:1.08,wetBase:0.205}),
    "vineyard": Object.freeze({rt60:1.88,predelayMs:12,earlyMix:0.50,lateMix:0.50,dampingHz:7600,diffusion:0.91,width:1.13,wetBase:0.195}),
    "chamber": Object.freeze({rt60:1.52,predelayMs:10,earlyMix:0.54,lateMix:0.46,dampingHz:6900,diffusion:0.84,width:1.02,wetBase:0.165}),
    "opera": Object.freeze({rt60:1.46,predelayMs:14,earlyMix:0.47,lateMix:0.53,dampingHz:6500,diffusion:0.87,width:1.04,wetBase:0.175})
  });
  const SEATS = Object.freeze({
    front:Object.freeze({predelayMul:0.76,wetMul:0.76,earlyMul:1.08,lateMul:0.88,widthMul:0.96}),
    center:Object.freeze({predelayMul:1.0,wetMul:1.0,earlyMul:1.0,lateMul:1.0,widthMul:1.0}),
    rear:Object.freeze({predelayMul:1.18,wetMul:1.14,earlyMul:0.94,lateMul:1.10,widthMul:1.04}),
    balcony:Object.freeze({predelayMul:1.28,wetMul:1.18,earlyMul:1.08,lateMul:1.08,widthMul:1.10})
  });
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,Number(v)||0));
  const isHeadphoneType=(t)=>["headphone","iem","earbuds","remote-headphone"].includes(String(t||""));
  function resolveOutputClass(settings={}, resolved=null) {
    const target=String(settings.spatialOutputTarget||"local");
    if(target==="sonobus-mobile-headphones") return "remote-headphone";
    if(target==="sonobus-mobile-speaker") return "remote-speaker";
    const d=String(resolved?.profile?.deviceType || resolved?.deviceType || settings.deviceProfile || "stereo").toLowerCase();
    if(d.includes("iem")) return "iem";
    if(d.includes("earbud")) return "earbuds";
    if(d.includes("headphone")) return "headphone";
    if(d.includes("studio")) return "studio-monitor";
    if(d.includes("laptop")) return "laptop";
    if(d.includes("tv")) return "tv";
    if(d.includes("speaker")) return "speaker";
    return d==="headphone"?"headphone":"speaker";
  }
  function computeParameters(settings={}, resolved=null, aiStrategy=null) {
    const mode=MODES[settings.concertHallMode]?settings.concertHallMode:"reference-shoebox";
    const seat=SEATS[settings.concertHallSeat]?settings.concertHallSeat:"center";
    const p=MODES[mode], s=SEATS[seat];
    const amount=clamp(settings.concertHallAmount,0,100)/100;
    const outputClass=resolveOutputClass(settings,resolved);
    const occupancy=clamp(settings.concertHallOccupancy,0,100)/100;
    // Audience/seat absorption is intentionally bounded. A well-designed hall should
    // not swing wildly between empty and occupied conditions.
    const occupancyDelta=occupancy-0.70;
    const adapt={headphone:0.78,iem:0.72,earbuds:0.68,"remote-headphone":0.70,laptop:0.66,tv:0.76,speaker:1.0,"remote-speaker":0.90,"studio-monitor":0.94}[outputClass] ?? 0.92;
    const hfAdapt=isHeadphoneType(outputClass)?0.93:(outputClass==="laptop"?0.82:1.0);
    const baseWet=clamp(p.wetBase*1.6*s.wetMul*adapt*(0.35+0.95*amount),0,0.45);
    const early=p.earlyMix*s.earlyMul, late=p.lateMix*s.lateMul, norm=Math.max(0.001,early+late);
    const baseEarly=early/norm, baseLate=late/norm;
    const baseWidth=clamp(p.width*s.widthMul,0.8,1.28);

    // AI Concert coupling stays in the control plane. The learned Hi-Res controller does not
    // absorb the FDN itself; it only supplies a bounded harmonic/transient/texture/ambience
    // strategy. This preserves the independently validated Hall DSP and adds virtually no
    // audio-thread cost. Transient-heavy material gets drier/earlier; ambience gets a modest
    // increase in late field and width.
    const ai=aiStrategy && typeof aiStrategy==="object" ? aiStrategy : null;
    const confidence=clamp(ai?.confidence,0,1);
    const harmonic=clamp(ai?.harmonic,0,1), transient=clamp(ai?.transient,0,1);
    const texture=clamp(ai?.texture,0,1), ambience=clamp(ai?.ambience,0,1);
    const aiActive=Boolean(ai && confidence>=0.08);
    const transientDrive=aiActive?transient*confidence:0;
    const ambienceDrive=aiActive?ambience*confidence:0;
    const textureDrive=aiActive?texture*confidence:0;
    const wetMul=clamp(1 + 0.20*ambienceDrive - 0.38*transientDrive - 0.08*textureDrive,0.68,1.16);
    const lateShift=clamp(0.14*ambienceDrive - 0.18*transientDrive,-0.16,0.10);
    const adaptiveEarly=clamp(baseEarly-lateShift,0.25,0.78);
    const adaptiveLate=clamp(baseLate+lateShift,0.22,0.75);
    const adaptiveNorm=Math.max(0.001,adaptiveEarly+adaptiveLate);
    const wet=clamp(baseWet*wetMul,0,0.45);
    // FIX7: keep the direct path at unity. The previous 2-5% dry attenuation stacked
    // with Spatial and static headroom, making Hall engagement sound quieter than bypass.
    // Wet energy remains bounded and final safety handles actual peak excursions.
    const dry=1.0;
    const width=clamp(baseWidth*(1+0.08*ambienceDrive-0.07*transientDrive),0.8,1.28);
    return Object.freeze({
      enabled:Boolean(settings.concertHallEnabled)&&amount>0, mode, seat, outputClass,
      rt60:p.rt60*1.30*(1-0.08*occupancyDelta), predelayMs:p.predelayMs*s.predelayMul,
      earlyMix:adaptiveEarly/adaptiveNorm, lateMix:adaptiveLate/adaptiveNorm,
      dampingHz:p.dampingHz*hfAdapt*(1-0.14*occupancyDelta), diffusion:p.diffusion, occupancy,
      width, wet, dry,
      wetTrim:isHeadphoneType(outputClass)?0.86:0.92,
      aiAdaptive:Object.freeze({active:aiActive,confidence,harmonic,transient,texture,ambience,wetMul,lateShift}),
      serialAddedLatencyMs:0,
      acousticDelayNote:"wet-only predelay/early reflections; dry direct path is not serially delayed"
    });
  }
  async function createStage(ctx,input) {
    const dry=ctx.createGain(), wet=ctx.createGain(), output=ctx.createGain();
    dry.gain.value=1; wet.gain.value=0;
    input.connect(dry); dry.connect(output);
    let node=null, available=false, error=null;
    try {
      await ctx.audioWorklet.addModule(chrome.runtime.getURL("concert-hall-worklet.js"));
      node=new AudioWorkletNode(ctx,"yurika-concert-hall",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:"explicit"});
      input.connect(node); node.connect(wet); wet.connect(output); available=true;
    } catch(e) { error=e?.message||String(e); }
    const stage={ctx,input,dry,wet,output,node,available,error,last:null,lastEnabled:false,audioFaultCount:0,lastAudioFault:null};
    if(node){
      node.port.onmessage=e=>{const m=e.data||{};if(m.type==="hall-audio-fault"){stage.audioFaultCount=m.audioFaultCount;stage.lastAudioFault={atMs:Date.now(),error:m.error,nonFiniteInputs:m.nonFiniteInputs};}};
      node.onprocessorerror=()=>{stage.available=false;stage.error="Hall AudioWorklet processor failed; direct audio retained";smooth(wet.gain,0,ctx.currentTime,.012);};
    }
    return {output,stage};
  }
  function smooth(param,value,now,seconds=0.20){try{
    if(typeof param.cancelAndHoldAtTime==="function")param.cancelAndHoldAtTime(now);
    else{const held=param.value;param.cancelScheduledValues(now);param.setValueAtTime(held,now);}
    param.linearRampToValueAtTime(value,now+seconds);
  }catch{try{param.value=value;}catch{}}}
  function apply(stage,settings={},resolved=null,{initial=false,aiStrategy=null}={}) {
    if(!stage?.ctx) return null;
    const p=computeParameters(settings,resolved,aiStrategy); stage.last=p;
    const now=stage.ctx.currentTime;
    if(stage.node?.port) stage.node.port.postMessage({type:"config",enabled:p.enabled,rt60:p.rt60,predelayMs:p.predelayMs,earlyMix:p.earlyMix,lateMix:p.lateMix,dampingHz:p.dampingHz,diffusion:p.diffusion,width:p.width,wetTrim:p.wetTrim,geometry:p.mode});
    if(initial){stage.dry.gain.value=p.enabled&&stage.available?p.dry:1;stage.wet.gain.value=p.enabled&&stage.available?p.wet:0;}
    else {smooth(stage.dry.gain,p.enabled&&stage.available?p.dry:1,now,0.18);smooth(stage.wet.gain,p.enabled&&stage.available?p.wet:0,now,0.24);}
    stage.lastEnabled=p.enabled;
    return p;
  }
  function snapshot(stage){
    const p=stage?.last;
    return p?{...p,available:Boolean(stage.available),backend:stage.available?(stage.ctx?.sampleRate>=88200?"AudioWorklet 6-line high-rate FDN + early reflections":"AudioWorklet 8-line FDN + early reflections"):"bypass",error:stage.error||null,audioFaultCount:stage.audioFaultCount||0,lastAudioFault:stage.lastAudioFault||null}:null;
  }
  function dispose(stage){try{stage?.node?.port?.postMessage({type:"reset"});}catch{} try{stage?.input?.disconnect(stage?.node);}catch{} try{stage?.node?.disconnect();}catch{}}
  globalThis.YurikaConcertHall=Object.freeze({MODES,SEATS,computeParameters,createStage,apply,snapshot,dispose});
})();
