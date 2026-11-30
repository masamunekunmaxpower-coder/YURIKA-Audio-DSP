/* FIX70: reflection-only protection. No direct-path EQ, HRTF, synthesis or gain boost. */
(() => {
  "use strict";
  const clamp=(v,a,b,d)=>typeof v==="number"&&Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
  class ReflectionClarity {
    constructor(sr=48000){
      this.sr=clamp(sr,8000,192000,48000);this.out=new Float64Array(2);
      this.lowPole=Math.exp(-2*Math.PI*140/this.sr);
      this.centerAlpha=1-Math.exp(-1/(this.sr*.030));
      this.fastAlpha=1-Math.exp(-1/(this.sr*.0015));this.slowAlpha=1-Math.exp(-1/(this.sr*.045));
      this.attackAlpha=1-Math.exp(-1/(this.sr*.001));this.releaseAlpha=1-Math.exp(-1/(this.sr*.090));
      this.smooth=1-Math.exp(-1/(this.sr*.060));this.strength=0;this.target=0;this.pending=null;this.faults=0;this.fault=false;this.enabled=false;this.reset();
    }
    configure(raw={},allowed=true){
      const enabled=allowed&&raw?.atomicNgEnabled===true&&String(raw?.atomicNgTier)!=="0"&&raw?.atomicNgClarityEnabled!==false;
      this.pending={enabled,strength:enabled?clamp(raw?.atomicNgClarity,0,100,75)/100:0};
    }
    activate(){if(!this.pending)return;this.enabled=this.pending.enabled;this.target=this.pending.strength;this.pending=null;}
    reset(){this.lowM=0;this.lowS=0;this.centerMid=0;this.centerSide=0;this.fast=0;this.slow=0;this.duck=0;this.energyIn=0;this.energyOut=0;this.measuredFrames=0;this.centerWeight=0;this.maxDuck=0;}
    process(wl,wr,dl,dr){
      this.out[0]=wl;this.out[1]=wr;
      if(this.fault)return this.out;
      this.strength+=(this.target-this.strength)*this.smooth;
      if(this.target===0&&this.strength<1e-7){this.strength=0;return this.out;}
      const mid=(dl+dr)*.5,side=(dl-dr)*.5,m=(wl+wr)*.5,s=(wl-wr)*.5;
      this.centerMid+=(mid*mid-this.centerMid)*this.centerAlpha;this.centerSide+=(side*side-this.centerSide)*this.centerAlpha;
      const total=this.centerMid+this.centerSide;
      const centered=total>1e-10?Math.max(0,Math.min(1,(this.centerMid/total-.60)/.40)):0;
      const peak=Math.max(Math.abs(dl),Math.abs(dr));this.fast+=(peak-this.fast)*this.fastAlpha;this.slow+=(peak-this.slow)*this.slowAlpha;
      const attack=this.fast>.003?Math.max(0,Math.min(1,(this.fast/(this.slow+.001)-1.35)/2.2)):0;
      this.duck+=(attack-this.duck)*(attack>this.duck?this.attackAlpha:this.releaseAlpha);
      this.lowM=this.lowPole*this.lowM+(1-this.lowPole)*m;this.lowS=this.lowPole*this.lowS+(1-this.lowPole)*s;
      const amount=this.strength,transientGain=1-.68*amount*this.duck;
      const mm=(m-.80*amount*this.lowM)*(1-.72*amount*centered)*transientGain;
      const ss=(s-.88*amount*this.lowS)*(1-.82*amount*centered)*transientGain;
      const l=mm+ss,r=mm-ss;
      if(!Number.isFinite(l)||!Number.isFinite(r)||Math.max(Math.abs(l),Math.abs(r))>Math.max(16,8*Math.max(Math.abs(wl),Math.abs(wr)))){
        this.reset();this.fault=true;this.faults++;return this.out;
      }
      this.out[0]=l;this.out[1]=r;this.energyIn+=wl*wl+wr*wr;this.energyOut+=l*l+r*r;this.measuredFrames++;this.centerWeight+=centered;this.maxDuck=Math.max(this.maxDuck,.68*amount*this.duck);return this.out;
    }
    snapshot(clear=false){
      const result={enabled:this.enabled,active:this.strength>1e-7&&!this.fault,strength:this.strength,wetEnergyChangeDb:this.energyIn>1e-20?10*Math.log10(Math.max(1e-30,this.energyOut)/this.energyIn):null,centerWeight:this.measuredFrames?this.centerWeight/this.measuredFrames:null,maxAttackReductionDb:this.maxDuck>0?-20*Math.log10(1-this.maxDuck):0,faults:this.faults,faultBypass:this.fault,frames:this.measuredFrames,scope:"reflection lane only; direct lane unchanged; 140 Hz low reflection damping"};
      if(clear){this.energyIn=0;this.energyOut=0;this.measuredFrames=0;this.centerWeight=0;this.maxDuck=0;}return result;
    }
  }
  globalThis.YurikaReflectionClarity=Object.freeze({ReflectionClarity});
})();
