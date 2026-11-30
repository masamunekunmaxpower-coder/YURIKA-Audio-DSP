"use strict";

class YurikaNoiseSuppressor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.strength = 0;
    this.envelope = 0;
    this.gainState = 1;
    this.holdFrames = 0;
    this.attackHoldFrames = Math.round(sampleRate * 0.040);
    this.stateResets=0;this.attackOpenCoeff=Math.exp(-1/(sampleRate*0.0005));
    this.threshold=0;this.minGain=1;this.envAttack=0;this.envRelease=0;this.openCoeff=0;this.closeCoeff=0;
    this._recalc();
    this.port.onmessage = (event) => {
      const n = Number(event.data?.strength);
      this.strength = Number.isFinite(n) ? Math.min(100, Math.max(0, n)) : 0;
      this._recalc();
      if(this.strength===0){this.gainState=1;this.envelope=0;this.holdFrames=0;}
    };
  }

  _recalc(){
    const t=this.strength/100;
    const thresholdDb=-62+14*t;
    this.threshold=Math.pow(10,thresholdDb/20);
    this.minGain=Math.pow(10,(-12*t)/20);
    this.envAttack=Math.exp(-1/(sampleRate*0.006));
    this.envRelease=Math.exp(-1/(sampleRate*0.180));
    this.openCoeff=Math.exp(-1/(sampleRate*0.010));
    this.closeCoeff=Math.exp(-1/(sampleRate*0.220));
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input?.length || !output?.length) return true;

    const frames = output[0]?.length || 128;
    if(!Number.isFinite(this.envelope)||!Number.isFinite(this.gainState)||!Number.isFinite(this.holdFrames)) {
      this.envelope=0;this.gainState=1;this.holdFrames=0;this.stateResets++;
      this.port.postMessage({type:"noise-state-reset",stateResets:this.stateResets});
    }
    const t = this.strength / 100;
    if(t===0){
      for(let ch=0;ch<output.length;ch++)for(let i=0;i<output[ch].length;i++){
        const v=(input[ch]||input[0])?.[i]??0;output[ch][i]=Number.isFinite(v)?v:0;
      }
      return true;
    }
    const threshold=this.threshold,minGain=this.minGain,envAttack=this.envAttack,envRelease=this.envRelease,openCoeff=this.openCoeff,closeCoeff=this.closeCoeff;

    const inL=input[0],inR=input[1]||input[0],outL=output[0],outR=output[1]||output[0];
    if(outL&&inL){
      for(let i=0;i<frames;i++){
        const l0=inL[i],r0=inR?.[i]??l0,l=Number.isFinite(l0)?l0:0,r=Number.isFinite(r0)?r0:l;
        const al=Math.abs(l),ar=Math.abs(r),level=al>ar?al:ar;
        const envCoeff=level>this.envelope?envAttack:envRelease;this.envelope=envCoeff*this.envelope+(1-envCoeff)*level;
        if(level>=threshold*4){
          // Preserve full-scale transient attacks. Near the gate threshold a
          // hard unity step modulated quiet notes; reopen them over 0.5 ms.
          if(level>=threshold*8)this.gainState=1;
          this.holdFrames=this.attackHoldFrames;
        }if(this.holdFrames>0)this.holdFrames--;
        let target=1;if(this.holdFrames===0&&this.envelope<threshold){const ratio=Math.max(0,Math.min(1,this.envelope/Math.max(threshold,1e-8)));target=minGain+(1-minGain)*Math.pow(ratio,.75);}
        const gCoeff=target>this.gainState?(this.holdFrames>0?this.attackOpenCoeff:openCoeff):closeCoeff;this.gainState=gCoeff*this.gainState+(1-gCoeff)*target;const g=this.gainState;outL[i]=l*g;if(outR&&outR!==outL)outR[i]=r*g;
      }
      for(let ch=2;ch<output.length;ch++){const src=input[ch],out=output[ch];for(let i=0;i<out.length;i++){const v=src?.[i]??0;out[i]=(Number.isFinite(v)?v:0)*this.gainState;}}
    }
    return true;
  }
}

registerProcessor("yurika-noise-suppressor", YurikaNoiseSuppressor);
