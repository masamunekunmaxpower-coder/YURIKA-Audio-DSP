"use strict";

class YurikaFiveStemSeparatorProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.enabled = true;
    this.analysisStride = sampleRate >= 48000 ? 32 : (sampleRate >= 24000 ? 16 : 1);
    const analysisRate = sampleRate / this.analysisStride;
    this.alphaBass = Math.exp(-2 * Math.PI * 180 / analysisRate);
    this.alphaVoiceLow = Math.exp(-2 * Math.PI * 160 / analysisRate);
    this.alphaVoiceHigh = Math.exp(-2 * Math.PI * Math.min(4600, analysisRate * 0.40) / analysisRate);
    this.fastEnvK = 1 - Math.pow(1 - .18, this.analysisStride);
    this.slowEnvK = 1 - Math.pow(1 - .012, this.analysisStride);
    this.bassL = 0; this.bassR = 0;
    this.voiceLow = 0; this.voiceHigh = 0;
    this.fastEnv = 0; this.slowEnv = 0;
    this.reportBlocks = 0;
    this.analysisPhase = 0;
    this.reportEveryBlocks = 347;
    this.energy = new Float64Array(5);
    this.totalEnergy = 0;
    this.reconstructionError = 0;
    this.framesAccum = 0;
    this.faultBypass = false;
    this.nonFiniteInputs = 0;
    this.inputFrames = 0; this.nextInputWarningFrame = 0;
    this.passthroughFrames=0; this.analyzedFrames=0;
    this.port.onmessage = (event) => {
      const d = event?.data || {};
      if (d.type === "config") {
        const nextEnabled = d.enabled !== false;
        if (this.enabled && !nextEnabled) this._resetState();
        this.enabled = nextEnabled;
      }
      if (Number.isFinite(Number(d.reportEveryBlocks))) this.reportEveryBlocks = Math.max(8, Math.min(256, Number(d.reportEveryBlocks)|0));
    };
  }

  _resetState() {
    this.bassL = 0; this.bassR = 0; this.voiceLow = 0; this.voiceHigh = 0;
    this.fastEnv = 0; this.slowEnv = 0; this.energy.fill(0); this.totalEnergy = 0;
    this.reconstructionError = 0; this.framesAccum = 0; this.reportBlocks = 0; this.analysisPhase = 0;
  }

  _fault(reason) {
    if(!this.faultBypass) this.port.postMessage({type:"stem-fault",error:reason,nonFiniteInputs:this.nonFiniteInputs});
    this.faultBypass=true; this._resetState();
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const inL = input[0], inR = input[1] || input[0];
    const outL = outputs[0]?.[0], outR = outputs[0]?.[1] || outputs[0]?.[0];
    const frames = outL?.length || outR?.length || 128;
    this.inputFrames += frames;

    let bad=0;
    for(let i=0;i<frames;i++){
      const l=Number(inL?.[i]); const r=Number(inR?.[i] ?? l);
      const cleanL=Number.isFinite(l)?l:0, cleanR=Number.isFinite(r)?r:cleanL;
      if(!Number.isFinite(l))bad++; if(!Number.isFinite(r))bad++;
      if(outL)outL[i]=cleanL; if(outR && outR!==outL)outR[i]=cleanR;
    }
    this.passthroughFrames += frames;
    if(bad){
      this.nonFiniteInputs+=bad; this._resetState();
      if(this.inputFrames>=this.nextInputWarningFrame){
        this.port.postMessage({type:"stem-input-sanitized",count:bad,nonFiniteInputs:this.nonFiniteInputs});
        this.nextInputWarningFrame=this.inputFrames+sampleRate*.25;
      }
      return true;
    }

    if(!Number.isFinite(this.bassL+this.bassR+this.voiceLow+this.voiceHigh+this.fastEnv+this.slowEnv)) this._fault("5-Stem nonfinite recursive state");
    // FIX36: fault or disabled affects analysis only. Audible output above remains transparent.
    if(this.faultBypass || !this.enabled) return true;

    for(let i=0;i<frames;i++){
      const l=inL?.[i]||0, r=inR?.[i]??l;
      const analyze=this.analysisPhase===0;
      this.analysisPhase++; if(this.analysisPhase>=this.analysisStride)this.analysisPhase=0;
      if(!analyze)continue;

      this.bassL=this.alphaBass*this.bassL+(1-this.alphaBass)*l;
      this.bassR=this.alphaBass*this.bassR+(1-this.alphaBass)*r;
      const bassL=this.bassL,bassR=this.bassR;
      const rem1L=l-bassL,rem1R=r-bassR;
      const mid=.5*(rem1L+rem1R),side=.5*(rem1L-rem1R);
      this.voiceLow=this.alphaVoiceLow*this.voiceLow+(1-this.alphaVoiceLow)*mid;
      this.voiceHigh=this.alphaVoiceHigh*this.voiceHigh+(1-this.alphaVoiceHigh)*mid;
      const voiceBand=this.voiceHigh-this.voiceLow;
      const absMid=Math.abs(mid),absSide=Math.abs(side),absWide=.5*(Math.abs(rem1L)+Math.abs(rem1R));
      const centerDominance=absMid/(absMid+absSide+1e-9);
      this.fastEnv+=(absWide-this.fastEnv)*this.fastEnvK; this.slowEnv+=(absWide-this.slowEnv)*this.slowEnvK;
      const transient=Math.max(0,Math.min(1,(this.fastEnv-this.slowEnv)/(this.slowEnv+.008)*1.45));
      const voiceWeight=Math.max(0,Math.min(.92,centerDominance*(1-.72*transient)));
      const voiceMono=voiceBand*voiceWeight,voiceL=voiceMono,voiceR=voiceMono;
      const rem2L=rem1L-voiceL,rem2R=rem1R-voiceR;
      const drumWeight=Math.max(0,Math.min(.88,transient*(.62+.38*(1-centerDominance))));
      const drumsL=rem2L*drumWeight,drumsR=rem2R*drumWeight;
      const rem3L=rem2L-drumsL,rem3R=rem2R-drumsR;
      const rem3Side=.5*(rem3L-rem3R),rem3Mid=.5*(rem3L+rem3R);
      const ambienceWeight=Math.max(0,Math.min(.82,(Math.abs(rem3Side)/(Math.abs(rem3Side)+Math.abs(rem3Mid)+1e-9))*(1-.55*transient)));
      const ambientL=rem3Side*ambienceWeight,ambientR=-ambientL;
      const effectsL=rem3L-ambientL,effectsR=rem3R-ambientR;
      if(!Number.isFinite(bassL+bassR+drumsL+drumsR+voiceL+voiceR+effectsL+effectsR+ambientL+ambientR)){
        this._fault("5-Stem nonfinite analysis state"); return true;
      }
      this.energy[0]+=bassL*bassL+bassR*bassR; this.energy[1]+=drumsL*drumsL+drumsR*drumsR;
      this.energy[2]+=voiceL*voiceL+voiceR*voiceR; this.energy[3]+=effectsL*effectsL+effectsR*effectsR;
      this.energy[4]+=ambientL*ambientL+ambientR*ambientR; this.totalEnergy+=l*l+r*r;
      const sumL=bassL+drumsL+voiceL+effectsL+ambientL,sumR=bassR+drumsR+voiceR+effectsR+ambientR;
      this.reconstructionError=Math.max(this.reconstructionError,Math.abs(sumL-l),Math.abs(sumR-r));
      this.framesAccum++; this.analyzedFrames++;
    }

    this.reportBlocks++;
    if(this.reportBlocks>=this.reportEveryBlocks){
      this.reportBlocks=0; const totalStem=Math.max(1e-18,this.energy.reduce((a,b)=>a+b,0));
      const names=["bass","drums","voice","effects","ambient"],ratios={},rms={};
      for(let s=0;s<5;s++){ratios[names[s]]=this.energy[s]/totalStem;rms[names[s]]=Math.sqrt(this.energy[s]/Math.max(1,this.framesAccum*2));}
      this.port.postMessage({type:"stem-runtime",enabled:this.enabled,ratios,rms,nonFiniteInputs:this.nonFiniteInputs,
        reconstructionError:this.reconstructionError,algorithmicLatencyFrames:0,
        analysisKind:"deterministic-low-latency-soft-separation",semanticSeparationGuaranteed:false,
        audibleMode:"transparent-analysis-passthrough",analysisStride:this.analysisStride,
        passthroughFrames:this.passthroughFrames,analyzedFrames:this.analyzedFrames});
      this.energy.fill(0);this.totalEnergy=0;this.reconstructionError=0;this.framesAccum=0;
    }
    return true;
  }
}
registerProcessor("yurika-five-stem-separator",YurikaFiveStemSeparatorProcessor);
