"use strict";

class YurikaR5RealityResolutionProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = false;
    this.amount = 0.35;
    this.mode = "auto";
    this.prev1 = [0,0];
    this.prev2 = [0,0];
    this.fastEnv = 0;
    this.slowEnv = 0;
    this.featureEnergy = new Float64Array(5);
    this.interactionEnergy = 0;
    this.injectEnergy = 0;
    this.inputEnergy = 0;
    this.confidenceAccum = 0;
    this.framesAccum = 0;
    this.maxInjection = 0;
    this.reportBlocks = 0;
    // FIX44: runtime telemetry is observer-only. Keep audible R5 math sample-accurate,
    // but emit the heavy statistics on a staggered ~1.06 s cadence so object construction/postMessage
    // cannot become a periodic realtime spike.
    this.reportEveryBlocks = 397;
    this.faultBypass = false;
    this.nonFiniteInputs = 0;
    this.inputFrames = 0; this.nextInputWarningFrame = 0;
    this.port.onmessage = (event) => {
      const d = event?.data || {};
      if (d.type !== "config") return;
      const nextEnabled = d.enabled === true;
      if (this.enabled && !nextEnabled) this._resetState();
      this.enabled = nextEnabled;
      this.amount = Math.max(0, Math.min(1, Number(d.amount ?? this.amount) || 0));
      this.mode = ["auto","voice","full"].includes(d.mode) ? d.mode : "auto";
      if (Number.isFinite(Number(d.reportEveryBlocks))) this.reportEveryBlocks = Math.max(16, Math.min(1024, Number(d.reportEveryBlocks)|0));
    };
  }

  _bounded(v, scale=1) {
    // FIX7: cheap bounded softsign for feature normalization. These are confidence
    // features, not direct audio samples, so monotonic boundedness matters more than
    // matching transcendental tanh exactly.
    const x = v * scale;
    return x / (1 + Math.abs(x));
  }

  _resetState() {
    this.prev1[0]=this.prev1[1]=this.prev2[0]=this.prev2[1]=0;
    this.fastEnv=0; this.slowEnv=0;
    this.featureEnergy.fill(0); this.interactionEnergy=0; this.injectEnergy=0; this.inputEnergy=0;
    this.confidenceAccum=0; this.framesAccum=0; this.maxInjection=0; this.reportBlocks=0;
  }

  _cleanCopy(input, output, frames) {
    for (let ch=0;ch<output.length;ch++) {
      const src=input[ch]||input[0], out=output[ch];
      for(let i=0;i<frames;i++) out[i]=Number.isFinite(src?.[i])?src[i]:0;
    }
  }

  _fault(reason) {
    if (!this.faultBypass) this.port.postMessage({type:"r5-fault",error:reason,nonFiniteInputs:this.nonFiniteInputs});
    this.faultBypass=true;
    this._resetState();
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    const inL = input[0], inR = input[1] || input[0];
    const outL = output[0], outR = output[1] || output[0];
    const frames = outL?.length || outR?.length || 128;
    if (!outL && !outR) return true;
    this.inputFrames+=frames;

    // FIX43: finite validation is fused into the audible loop. A bad sample is
    // checked before it can enter recursive state; on detection the whole block
    // is clean-copied and the recursive state is reset, preserving FIX17 safety
    // without a second full pass over every normal stereo block.
    if(input.length>2){
      let extraBad=0;
      for(let ch=2;ch<input.length;ch++){const src=input[ch];if(src)for(let i=0;i<frames;i++)if(!Number.isFinite(src[i]))extraBad++;}
      if(extraBad){
        this.nonFiniteInputs+=extraBad;this._resetState();
        if(this.inputFrames>=this.nextInputWarningFrame){
          this.port.postMessage({type:"r5-input-sanitized",count:extraBad,nonFiniteInputs:this.nonFiniteInputs});
          this.nextInputWarningFrame=this.inputFrames+sampleRate*.25;
        }
        this._cleanCopy(input,output,frames);return true;
      }
    }
    if(!Number.isFinite(this.fastEnv+this.slowEnv+this.prev1[0]+this.prev1[1]+this.prev2[0]+this.prev2[1])) this._fault("R5 nonfinite recursive state");
    if(this.faultBypass) {this._cleanCopy(input,output,frames);return true;}

    // R5 is a serial insert. Disabled/zero amount remains one-pass transparent,
    // but FIX17 sanitization still applies without adding a separate prescan.
    if (!this.enabled || this.amount <= 0) {
      let bad=0;const stereoBypass=!!inR&&inR!==inL;
      for (let i=0;i<frames;i++) {
        let l=inL?inL[i]:0,r=stereoBypass?inR[i]:l;
        if(!Number.isFinite(l)){l=0;bad++;}if(stereoBypass&&!Number.isFinite(r)){r=0;bad++;}
        if (outL) outL[i]=l;if (outR) outR[i]=r;
      }
      if(bad){this.nonFiniteInputs+=bad;this._resetState();if(this.inputFrames>=this.nextInputWarningFrame){this.port.postMessage({type:"r5-input-sanitized",count:bad,nonFiniteInputs:this.nonFiniteInputs});this.nextInputWarningFrame=this.inputFrames+sampleRate*.25;}}
      return true;
    }

    let p1L=this.prev1[0],p1R=this.prev1[1],p2L=this.prev2[0],p2R=this.prev2[1];
    let fastEnv=this.fastEnv,slowEnv=this.slowEnv;
    let fe0=this.featureEnergy[0],fe1=this.featureEnergy[1],fe2=this.featureEnergy[2],fe3=this.featureEnergy[3],fe4=this.featureEnergy[4];
    let interactionEnergy=this.interactionEnergy,injectEnergy=this.injectEnergy,inputEnergy=this.inputEnergy;
    let confidenceAccum=this.confidenceAccum,framesAccum=this.framesAccum,maxInjection=this.maxInjection;
    const amountGain=this.amount*0.085, mode=this.mode;
    const modeBase=mode==="voice"?0.20:mode==="full"?1:0.55;
    const modeVoice=mode==="voice"?0.80:mode==="full"?0:0.45;
    const stereo=!!inR && inR!==inL;
    let telemetryPhase=0;
    for (let i=0;i<frames;i++) {
      const l = inL ? inL[i] : 0;
      const r = stereo ? inR[i] : l;
      if(!Number.isFinite(l)||!Number.isFinite(r)){
        let bad=0;for(const src of input)if(src)for(let j=0;j<frames;j++)if(!Number.isFinite(src[j]))bad++;
        this.nonFiniteInputs+=bad;this._resetState();
        if(this.inputFrames>=this.nextInputWarningFrame){
          this.port.postMessage({type:"r5-input-sanitized",count:bad,nonFiniteInputs:this.nonFiniteInputs});
          this.nextInputWarningFrame=this.inputFrames+sampleRate*.25;
        }
        this._cleanCopy(input,output,frames);return true;
      }
      const mid = 0.5*(l+r), side = 0.5*(l-r), absMid=Math.abs(mid);
      fastEnv += (absMid-fastEnv)*0.22;
      slowEnv += (absMid-slowEnv)*0.012;
      const norm=slowEnv+0.008;
      const p1m=0.5*(p1L+p1R),p2m=0.5*(p2L+p2R);
      const velocity=(mid-p1m)/norm;
      const curvature=(mid-2*p1m+p2m)/norm;
      const predictor=1.72*p1m-0.74*p2m;
      const predResidual=(mid-predictor)/norm;
      const envMicro=(fastEnv-slowEnv)/norm;
      const coherence=(absMid-Math.abs(side))/(absMid+Math.abs(side)+1e-7);
      const bv=velocity*0.75,bw=curvature*0.52,bx=predResidual*0.68,by=envMicro*1.25,bz=coherence;
      const v=bv/(1+Math.abs(bv)),w=bw/(1+Math.abs(bw)),x=bx/(1+Math.abs(bx)),y=by/(1+Math.abs(by)),z=bz/(1+Math.abs(bz));
      let featureSum=(v+w+x+y+z)/2.75;if(featureSum>1)featureSum=1;else if(featureSum<-1)featureSum=-1;
      const fs2=featureSum*featureSum,p5=fs2*fs2*featureSum;
      const interaction=Math.sqrt(Math.abs(p5));
      let activity=(Math.abs(v)+Math.abs(w)+Math.abs(x)+Math.abs(y))*0.28;if(activity>1)activity=1;
      let voiceBias=(z+1)*0.5;if(voiceBias<0)voiceBias=0;else if(voiceBias>1)voiceBias=1;
      const modeGain=modeBase+modeVoice*voiceBias;
      let confidence=interaction*(0.35+0.65*activity)*modeGain;if(confidence>1)confidence=1;
      const predL=1.72*p1L-0.74*p2L,resL=l-predL,rnL=resL/(norm+0.004),injL=(rnL/(1+Math.abs(rnL)))*norm*confidence*amountGain;
      const predR=1.72*p1R-0.74*p2R,resR=r-predR,rnR=resR/(norm+0.004),injR=(rnR/(1+Math.abs(rnR)))*norm*confidence*amountGain;
      const yl=l+injL,yr=r+injR;
      if(!Number.isFinite(yl+yr+confidence+injL+injR)||Math.max(Math.abs(yl),Math.abs(yr))>3.4028234663852886e38){
        this.fastEnv=fastEnv;this.slowEnv=slowEnv;this.prev1[0]=p1L;this.prev1[1]=p1R;this.prev2[0]=p2L;this.prev2[1]=p2R;
        this._fault("R5 nonfinite computed output");this._cleanCopy(input,output,frames);return true;
      }
      if(outL)outL[i]=yl;if(outR)outR[i]=yr;
      // FIX44: telemetry is observer-only. Sample one in 32 frames; the audible path,
      // recursive state and injected signal remain sample-accurate.
      if((telemetryPhase++&31)===0){
        fe0+=v*v;fe1+=w*w;fe2+=x*x;fe3+=y*y;fe4+=z*z;
        interactionEnergy+=p5*p5;injectEnergy+=injL*injL+injR*injR;inputEnergy+=l*l+r*r;confidenceAccum+=confidence;
        const aiL=Math.abs(injL),aiR=Math.abs(injR);if(aiL>maxInjection)maxInjection=aiL;if(aiR>maxInjection)maxInjection=aiR;
        framesAccum++;
      }
      p2L=p1L;p2R=p1R;p1L=l;p1R=r;
    }
    this.prev1[0]=p1L;this.prev1[1]=p1R;this.prev2[0]=p2L;this.prev2[1]=p2R;this.fastEnv=fastEnv;this.slowEnv=slowEnv;
    this.featureEnergy[0]=fe0;this.featureEnergy[1]=fe1;this.featureEnergy[2]=fe2;this.featureEnergy[3]=fe3;this.featureEnergy[4]=fe4;
    this.interactionEnergy=interactionEnergy;this.injectEnergy=injectEnergy;this.inputEnergy=inputEnergy;this.confidenceAccum=confidenceAccum;this.framesAccum=framesAccum;this.maxInjection=maxInjection;

    this.reportBlocks++;
    if (this.reportBlocks >= this.reportEveryBlocks) {
      this.reportBlocks = 0;
      const n = Math.max(1, this.framesAccum);
      const names=["vVelocity","wCurvature","xPredictionResidual","yEnvelopeMicro","zMicroCoherence"];
      const featureRms={};
      for(let k=0;k<5;k++) featureRms[names[k]]=Math.sqrt(this.featureEnergy[k]/n);
      this.port.postMessage({
        type:"r5-runtime", enabled:this.enabled, mode:this.mode, amount:this.amount, nonFiniteInputs:this.nonFiniteInputs,
        formula:"((v+w+x+y+z)/2.75)^5 bounded gate",
        featureRms,
        fifthOrderInteractionRms:Math.sqrt(this.interactionEnergy/n),
        confidenceMean:this.confidenceAccum/n,
        injectedDetailRms:Math.sqrt(this.injectEnergy/Math.max(1,n*2)),
        injectionToInputDb:10*Math.log10((this.injectEnergy+1e-30)/(this.inputEnergy+1e-30)),
        maxInjection:this.maxInjection,
        algorithmicLatencyFrames:0,
        frequencyBandFeaturesUsed:false,
        lostInformationRecoveredGuaranteed:false
      });
      this.featureEnergy.fill(0); this.interactionEnergy=0; this.injectEnergy=0; this.inputEnergy=0;
      this.confidenceAccum=0; this.framesAccum=0; this.maxInjection=0;
    }
    return true;
  }
}
registerProcessor("yurika-r5-reality-resolution", YurikaR5RealityResolutionProcessor);
