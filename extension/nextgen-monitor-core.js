/* FIX69 shared reference monitor: one common three-section EQ, no HRTF. */
(() => {
  "use strict";
  const limit=(v,a,b,d=0)=>typeof v==="number"&&Number.isFinite(v)?Math.max(a,Math.min(b,v)):d;
  function coefficients(kind,db,sr){
    if(db===0)return [1,0,0,0,0];
    const hz=kind===0?120:kind===1?1400:6500,w=2*Math.PI*Math.min(hz,sr*.40)/sr,A=10**(db/40),c=Math.cos(w),s=Math.sin(w);
    let b0,b1,b2,a0,a1,a2;
    if(kind===1){const alpha=s/(2*.65);b0=1+alpha*A;b1=-2*c;b2=1-alpha*A;a0=1+alpha/A;a1=-2*c;a2=1-alpha/A;}
    else {const alpha=s/Math.sqrt(2),u=2*Math.sqrt(A)*alpha;
      if(kind===0){b0=A*((A+1)-(A-1)*c+u);b1=2*A*((A-1)-(A+1)*c);b2=A*((A+1)-(A-1)*c-u);a0=(A+1)+(A-1)*c+u;a1=-2*((A-1)+(A+1)*c);a2=(A+1)+(A-1)*c-u;}
      else{b0=A*((A+1)+(A-1)*c+u);b1=-2*A*((A-1)+(A+1)*c);b2=A*((A+1)+(A-1)*c-u);a0=(A+1)-(A-1)*c+u;a1=2*((A-1)-(A+1)*c);a2=(A+1)-(A-1)*c-u;}
    }
    return [b0/a0,b1/a0,b2/a0,a1/a0,a2/a0];
  }
  class ReferenceMonitor{
    constructor(sr){
      this.sr=limit(sr,8000,192000,48000);this.coeffs=new Float64Array(15);this.target=new Float64Array(15);this.states=new Float64Array(12);this.out=new Float64Array(2);
      for(let k=0;k<3;k++){this.coeffs[k*5]=1;this.target[k*5]=1;}
      this.mix=0;this.targetMix=0;this.bass=0;this.targetBass=0;this.lp=0;this.bassPole=Math.exp(-2*Math.PI*80/this.sr);this.targetPole=this.bassPole;
      this.smooth=1-Math.exp(-1/(this.sr*.12));this.colorSmooth=1-Math.exp(-1/(this.sr*.6));this.targetPreamp=1;this.preamp=1;
      this.active=false;this.fault=false;this.faults=0;this.configKey="";this.frames=0;this.configPending=null;this.enabled=false;this.eqFlat=true;
    }
    configure(raw={},on=true){this.configPending={raw,on};}
    activate(){
      if(!this.configPending)return;
      const {on}=this.configPending,raw=this.configPending.raw&&typeof this.configPending.raw==="object"?this.configPending.raw:{};this.configPending=null;
      const G=globalThis.YurikaNextgenSpatial,s=G.sanitize(raw),tier=G.tierFor(this.sr,s.atomicNgTier,raw.atomicNgPressure||0);
      const enabled=on&&s.atomicNgEnabled&&s.atomicNgMonitorEnabled&&tier>0;
      const bass=enabled&&tier>=2?Math.min(.70,s.atomicNgBass/100):0;
      const gains=enabled?[s.atomicNgLowDb,s.atomicNgMidDb,s.atomicNgHighDb]:[0,0,0];
      const key=[enabled,bass,s.atomicNgCrossover,...gains].join("|");if(this.configKey===key)return;this.configKey=key;this.enabled=enabled;
      this.targetMix=enabled&&(bass>0||gains.some(g=>g!==0))?1:0;
      this.targetBass=bass;this.targetPole=Math.exp(-2*Math.PI*s.atomicNgCrossover/this.sr);
      for(let k=0;k<3;k++)this.target.set(coefficients(k,gains[k],this.sr),k*5);
      // Conservative shared preamp; no automatic loudness boost.
      this.targetPreamp=10**(-gains.reduce((v,g)=>v+Math.max(0,g),0)/20);
      this.active=!this.fault&&(this.targetMix>0||this.mix>0);this.eqFlat=gains.every(g=>g===0);
    }
    reset(){this.states.fill(0);this.lp=0;this.mix=0;this.bass=0;this.preamp=1;this.fault=false;this.active=this.targetMix>0;}
    process(l,r){
      this.frames++;
      if(!this.active){this.out[0]=l;this.out[1]=r;return this.out;}
      this.mix+=(this.targetMix-this.mix)*this.smooth;this.bass+=(this.targetBass-this.bass)*this.smooth;this.bassPole+=(this.targetPole-this.bassPole)*this.smooth;this.preamp+=(this.targetPreamp-this.preamp)*this.colorSmooth;
      if(this.targetMix===0&&this.mix<1e-7){this.mix=0;this.active=false;this.states.fill(0);this.lp=0;this.out[0]=l;this.out[1]=r;return this.out;}
      let ll=l,rr=r;
      if(this.bass>1e-8){this.lp=this.bassPole*this.lp+(1-this.bassPole)*(l-r)*.5;ll-=this.lp*this.bass;rr+=this.lp*this.bass;}
      for(let k=0;k<15;k++)this.coeffs[k]+=(this.target[k]-this.coeffs[k])*this.colorSmooth;
      for(let k=0;k<3;k++){
        const b=k*5,z=k*4,b0=this.coeffs[b],b1=this.coeffs[b+1],b2=this.coeffs[b+2],a1=this.coeffs[b+3],a2=this.coeffs[b+4];
        const yl=b0*ll+this.states[z],yr=b0*rr+this.states[z+2];
        this.states[z]=b1*ll-a1*yl+this.states[z+1];this.states[z+1]=b2*ll-a2*yl;
        this.states[z+2]=b1*rr-a1*yr+this.states[z+3];this.states[z+3]=b2*rr-a2*yr;ll=yl;rr=yr;
      }
      ll*=this.preamp;rr*=this.preamp;
      if(!Number.isFinite(ll)||!Number.isFinite(rr)||Math.max(Math.abs(ll),Math.abs(rr))>Math.max(16,8*Math.max(Math.abs(l),Math.abs(r)))){
        this.reset();this.fault=true;this.faults++;this.active=false;this.out[0]=l;this.out[1]=r;return this.out;
      }
      this.out[0]=l+(ll-l)*this.mix;this.out[1]=r+(rr-r)*this.mix;return this.out;
    }
    snapshot(){return {enabled:this.enabled,active:this.active,eqSections:3,flat:this.eqFlat,bassCoherence:this.bass,crossoverHz:-Math.log(this.bassPole)*this.sr/(2*Math.PI),faultBypass:this.fault,faults:this.faults,appliedAt:"Atomic HOP boundary",model:"neutral generic 7.1.4 anchors; not a measured product emulation"};}
  }
  globalThis.YurikaNextgenMonitor=Object.freeze({coefficients,ReferenceMonitor});
})();
