"use strict";

// A parallel 38–230 Hz path adds weight without raising the entire program.
// The channels share the compression envelope and residual peak margin.
class AmpBody {
  constructor(rate) {
    this.hp = 1 - Math.exp(-2 * Math.PI * 38 / rate);
    this.lp = 1 - Math.exp(-2 * Math.PI * 230 / rate);
    this.attack = 1 - Math.exp(-1 / (0.012 * rate));
    this.release = 1 - Math.exp(-1 / (0.110 * rate));
    this.step = 1 / (0.025 * rate);
    this.reset();
  }
  reset() {
    this.subL = this.subR = this.bandL = this.bandR = this.env = this.amount = 0;
    this.left = this.right = 0;
  }
  process(l, r, target) {
    this.amount += Math.max(-this.step, Math.min(this.step, target - this.amount));
    if (this.amount === 0) { this.reset(); this.left = l; this.right = r; return; }
    this.subL += this.hp * (l - this.subL);
    this.subR += this.hp * (r - this.subR);
    this.bandL += this.lp * (l - this.subL - this.bandL);
    this.bandR += this.lp * (r - this.subR - this.bandR);
    const level = Math.max(Math.abs(this.bandL), Math.abs(this.bandR));
    this.env += (level - this.env) * (level > this.env ? this.attack : this.release);
    const drive = 0.64 * this.amount / (1 + 0.85 * this.env);
    const dl = drive * this.bandL / (1 + this.bandL * this.bandL);
    const dr = drive * this.bandR / (1 + this.bandR * this.bandR);
    const margin = Math.max(0, 1 - Math.max(Math.abs(l), Math.abs(r)));
    const gain = Math.min(1, margin / Math.max(1e-12, Math.abs(dl), Math.abs(dr)));
    this.left = l + gain * dl;
    this.right = r + gain * dr;
  }
}

class YurikaVirtualClassAProcessor extends AudioWorkletProcessor {
  constructor(options = {}) {
    super();
    this.instance = null; this.exports = null; this.buffer = null; this.bufferPtr = 0;
    this.targetMix = 0; this.mix = 0; this.reportCounter = 0; this.runtimeError = null;
    this.reportEveryBlocks=Math.max(64,Math.round(sampleRate/128/2));this.metricStride=8;this.rampStep=1/Math.max(1,sampleRate*.004);
    this.faultBypass = false; this.nonFiniteInputs = 0; this.inputFrames = 0; this.nextInputWarningFrame = 0;
    this.model = { cubic:0.0000600, noise:0, crosstalk:0.00000100 };
    this.preGain = 1; this.postGain = 1; this.headroomExtensionDb = 0;
    this.opAmpEnabled = true; this.opAmpFeedback = 0.42; this.opAmpDcServoHz = 1.5; this.dcAlpha=1-Math.exp(-2*Math.PI*this.opAmpDcServoHz/sampleRate);
    this.dcL = 0; this.dcR = 0;
    this.body = new AmpBody(sampleRate); this.bodyTarget = 0;
    this.ratedPowerW = 8; this.maxPowerW = 12; this.p1dBReferenceDbfs = -0.75;
    this.inputPeak = 0; this.outputPeak = 0; this.inputSq = 0; this.outputSq = 0; this.framesAccum = 0;
    try {
      const module = options?.processorOptions?.wasmModule;
      if (!module) throw new Error("WASM module missing");
      this.instance = new WebAssembly.Instance(module, {});
      this.exports = this.instance.exports;
      this.bufferPtr = Number(this.exports.amp_buffer());
      this.buffer = new Float32Array(this.exports.memory.buffer, this.bufferPtr, 512);
      this.exports.amp_reset(0x6D2B79F5);
      this.exports.amp_set_model(this.model.cubic, this.model.noise, this.model.crosstalk);
      this.port.postMessage({ type:"ready", backend:"cpp-wasm+opamp" });
    } catch (error) {
      this._fault(error);
    }
    this.port.onmessage = (event) => {
      const msg = event?.data || {};
      if (msg.type !== "config") return;
      this.targetMix = msg.enabled && !this.faultBypass ? 1 : 0;
      this.bodyTarget = Number.isFinite(msg.body) ? Math.max(0, Math.min(1, msg.body)) : 0;
      this.preGain = Number.isFinite(Number(msg.preGain)) ? Math.max(0.1, Math.min(1, Number(msg.preGain))) : 1;
      this.postGain = Number.isFinite(Number(msg.postGain)) ? Math.max(1, Math.min(8, Number(msg.postGain))) : 1;
      this.headroomExtensionDb = Number.isFinite(Number(msg.headroomExtensionDb)) ? Math.max(0, Math.min(18, Number(msg.headroomExtensionDb))) : 0;
      this.opAmpEnabled = msg.opAmpEnabled !== false;
      this.opAmpFeedback = Number.isFinite(Number(msg.opAmpFeedback)) ? Math.max(0, Math.min(0.95, Number(msg.opAmpFeedback))) : 0.42;
      this.opAmpDcServoHz = Number.isFinite(Number(msg.opAmpDcServoHz)) ? Math.max(0.1, Math.min(20, Number(msg.opAmpDcServoHz))) : 1.5;
      this.dcAlpha=1-Math.exp(-2*Math.PI*this.opAmpDcServoHz/sampleRate);
      this.ratedPowerW = Number(msg.ratedPowerWPerChannel || 8);
      this.maxPowerW = Number(msg.maxPowerWPerChannel || 12);
      this.p1dBReferenceDbfs = Number(msg.p1dBReferenceDbfs ?? -0.75);
      if (this.exports && !this.faultBypass) {
        const cubic = Number.isFinite(Number(msg.cubic)) ? Number(msg.cubic) : this.model.cubic;
        const noise = Number.isFinite(Number(msg.noise)) ? Number(msg.noise) : this.model.noise;
        const crosstalk = Number.isFinite(Number(msg.crosstalk)) ? Number(msg.crosstalk) : this.model.crosstalk;
        this.model = { cubic, noise, crosstalk };
        try {
          this.exports.amp_set_model(cubic, noise, crosstalk);
          this.exports.amp_set_enabled(msg.enabled ? 1 : 0);
        } catch(error) {this._fault(error);}
      }
    };
  }

  _resetAudioState() {
    this.dcL=this.dcR=0; this.body.reset();
    this.inputPeak=this.outputPeak=this.inputSq=this.outputSq=this.framesAccum=this.reportCounter=0;
  }

  _fault(error) {
    if(!this.faultBypass) {
      this.runtimeError=String(error?.message||error);
      this.port.postMessage({type:"error",error:this.runtimeError,backend:"bypass",faultBypass:true});
    }
    this.faultBypass=true; this.targetMix=this.mix=0; this._resetAudioState();
  }

  _cleanCopy(input, output, frames) {
    for(let ch=0;ch<output.length;ch++) {
      const src=input[ch]||input[0];
      for(let i=0;i<frames;i++) output[ch][i]=Number.isFinite(src?.[i])?src[i]:0;
    }
  }

  process(inputs, outputs) {
    const input = inputs[0] || [], output = outputs[0] || [];
    const frames = output[0]?.length || 128;
    const channels = Math.max(1, Math.min(2, output.length || input.length || 1));
    const inL = input[0], inR = input[1] || input[0], outL = output[0], outR = output[1];
    if (!outL) return true;
    this.inputFrames+=frames;
    if(!Number.isFinite(this.dcL+this.dcR+this.mix+this.targetMix)) this._fault("Virtual Amp nonfinite recursive state");

    if (this.faultBypass || !this.exports || !this.buffer || (this.targetMix === 0 && this.mix === 0)) {
      // Bypass must remain transparent for finite audio, but FIX17 safety accounting still
      // applies. This scan is only paid while the amp is inactive/faulted, never on the hot
      // enabled path optimized by FIX43.
      let bad=0;
      for(let ch=0;ch<input.length;ch++){const src=input[ch];if(src)for(let i=0;i<frames;i++)if(!Number.isFinite(src[i]))bad++;}
      if(bad){this.nonFiniteInputs+=bad;this._resetAudioState();if(this.inputFrames>=this.nextInputWarningFrame){this.port.postMessage({type:"amp-input-sanitized",count:bad,nonFiniteInputs:this.nonFiniteInputs});this.nextInputWarningFrame=this.inputFrames+sampleRate*.25;}}
      if (this.body.amount) this.body.reset();
      this._cleanCopy(input,output,frames);
      return true;
    }

    try {
      let bad=0;const stereo=!!inR&&inR!==inL,stride=this.metricStride;
      for (let i=0;i<frames;i++) {
        let l=inL?inL[i]:0,r=stereo?inR[i]:l;
        if(!Number.isFinite(l)){l=0;bad++;}if(stereo&&!Number.isFinite(r)){r=0;bad++;}
        this.buffer[i*2] = l * this.preGain;this.buffer[i*2+1] = r * this.preGain;
        const ap=Math.max(Math.abs(l),Math.abs(r));if(ap>this.inputPeak)this.inputPeak=ap;
        if((i&(stride-1))===0)this.inputSq += l*l + r*r;
      }
      if(input.length>2)for(let ch=2;ch<input.length;ch++){const src=input[ch];if(src)for(let i=0;i<frames;i++)if(!Number.isFinite(src[i]))bad++;}
      if(bad){this.nonFiniteInputs+=bad;this._resetAudioState();if(this.inputFrames>=this.nextInputWarningFrame){this.port.postMessage({type:"amp-input-sanitized",count:bad,nonFiniteInputs:this.nonFiniteInputs});this.nextInputWarningFrame=this.inputFrames+sampleRate*.25;}this._cleanCopy(input,output,frames);return true;}
      this.exports.amp_process(frames, channels);
      // Check the whole WASM block before it can update either channel's DC servo.
      for(let i=0;i<frames*2;i++) if(!Number.isFinite(this.buffer[i])) throw new Error("Virtual Amp nonfinite WASM output");
      const rampStep=this.rampStep,dcAlpha=this.dcAlpha;
      for (let i=0;i<frames;i++) {
        if (this.mix < this.targetMix) this.mix = Math.min(this.targetMix, this.mix + rampStep);
        else if (this.mix > this.targetMix) this.mix = Math.max(this.targetMix, this.mix - rampStep);
        const dryL=inL?.[i]||0, dryR=inR?.[i]??dryL;
        let wetL=this.buffer[i*2] * this.postGain;
        let wetR=this.buffer[i*2+1] * this.postGain;
        if (this.opAmpEnabled) {
          // Linked op-amp servo: bounded error feedback + sub-audible DC correction.
          // It is a software control model, not a claim about a physical op-amp part number.
          wetL += (dryL - wetL) * this.opAmpFeedback;
          wetR += (dryR - wetR) * this.opAmpFeedback;
          this.dcL += (wetL - this.dcL) * dcAlpha;
          this.dcR += (wetR - this.dcR) * dcAlpha;
          wetL -= this.dcL * 0.08;
          wetR -= this.dcR * 0.08;
        }
        if (this.bodyTarget || this.body.amount) {
          this.body.process(wetL, wetR, this.bodyTarget);
          wetL = this.body.left;
          wetR = this.body.right;
        }
        const l=dryL+(wetL-dryL)*this.mix, r=dryR+(wetR-dryR)*this.mix;
        if(!Number.isFinite(l+r)||Math.max(Math.abs(l),Math.abs(r))>3.4028234663852886e38) throw new Error("Virtual Amp nonfinite computed output");
        outL[i]=l; if(outR)outR[i]=r;
        const op=Math.max(Math.abs(outL[i]),Math.abs(outR?.[i]??outL[i])); if(op>this.outputPeak)this.outputPeak=op;
        if((i&(stride-1))===0)this.outputSq += outL[i]*outL[i] + (outR?.[i]??outL[i])*(outR?.[i]??outL[i]);
      }
      this.framesAccum += Math.ceil(frames/stride);
      this.reportCounter++;
      if (this.reportCounter >= this.reportEveryBlocks) {
        this.reportCounter = 0;
        const denom=Math.max(1,this.framesAccum*2);
        const inputRms=Math.sqrt(this.inputSq/denom), outputRms=Math.sqrt(this.outputSq/denom);
        const signalValid=inputRms>1e-7 && this.inputPeak>1e-7;
        const inputPeakDb=signalValid?20*Math.log10(this.inputPeak):null;
        const p1dBEquivalentInputDbfs=this.p1dBReferenceDbfs+this.headroomExtensionDb;
        const p1dBMarginDb=signalValid?p1dBEquivalentInputDbfs-inputPeakDb:null;
        const refRms=Math.SQRT1_2;
        const estimatedPowerWPerChannel=this.maxPowerW*Math.pow(Math.min(4,outputRms/refRms),2);
        const estimatedPeakPowerWPerChannel=this.maxPowerW*Math.pow(Math.min(4,this.outputPeak),2);
        const effectiveNoise=Math.max(1e-12,this.model.noise*this.postGain*(1-this.opAmpFeedback));
        const runtimeSnrDb=signalValid&&this.model.noise>0?20*Math.log10(Math.max(outputRms,1e-12)/effectiveNoise):null;
        const cubicResidual=Math.max(1e-12,Math.abs(this.model.cubic)*this.preGain*this.preGain*Math.max(this.inputPeak*this.inputPeak,1e-12)*(1-this.opAmpFeedback));
        const runtimeThdnEstimateDb=signalValid && this.body.amount===0?20*Math.log10(cubicResidual+effectiveNoise/Math.max(inputRms,1e-9)):null;
        this.port.postMessage({type:"runtime",mix:this.mix,backend:"cpp-wasm+opamp",opAmpFeedback:this.opAmpFeedback,nonFiniteInputs:this.nonFiniteInputs,
          inputPeak:this.inputPeak,outputPeak:this.outputPeak,inputRms,outputRms,estimatedPowerWPerChannel,estimatedPeakPowerWPerChannel,
          p1dBEquivalentInputDbfs,p1dBMarginDb,runtimeSnrDb,runtimeThdnEstimateDb,modelNoiseInjected:this.model.noise>0,headroomExtensionDb:this.headroomExtensionDb});
        this.inputPeak=0;this.outputPeak=0;this.inputSq=0;this.outputSq=0;this.framesAccum=0;
      }
    } catch (error) {
      this._fault(error); this._cleanCopy(input,output,frames);
    }
    return true;
  }
}

registerProcessor("yurika-virtual-class-a", YurikaVirtualClassAProcessor);
