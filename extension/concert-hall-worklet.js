"use strict";

class YurikaConcertHallProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cfg = {
      enabled:false, rt60:2.05, predelayMs:17, earlyMix:0.42, lateMix:0.58,
      dampingHz:7200, diffusion:0.86, width:1.0, wetTrim:0.92, geometry:"reference-shoebox"
    };
    // FIX67: AI Hall control values used to step at message boundaries. Keep structural
    // parameters in cfg, but sample-ramp the cheap wet-field controls across quanta.
    this.control={earlyMix:this.cfg.earlyMix,lateMix:this.cfg.lateMix,width:this.cfg.width,wetTrim:this.cfg.wetTrim};
    this.controlTarget={...this.control};
    this.controlTauSec=0.080;
    this.audioFaultCount=0;this.nonFiniteInputs=0;
    this.preLen = Math.max(1024, Math.ceil(sampleRate * 0.14));
    this.preL = new Float32Array(this.preLen);
    this.preR = new Float32Array(this.preLen);
    this.prePos = 0;
    this.lineMs = [29.7,34.9,41.3,47.9,54.7,61.9,69.1,77.3];
    this.lineDelaySamples = new Float32Array(this.lineMs.map(ms => sampleRate * ms / 1000));
    this.lineLen = this.lineMs.map(ms => Math.max(64, Math.ceil(sampleRate * ms / 1000) + 32));
    this.lines = this.lineLen.map(n => new Float32Array(n));
    this.linePos = new Int32Array(8);
    this.damp = new Float32Array(8);
    this.phase = new Float64Array([0,0.7,1.4,2.1,2.8,3.5,4.2,4.9]);
    this.dcL = 0; this.dcR = 0; this.prevOutL = 0; this.prevOutR = 0;
    // A fixed 0.995 pole moved the wet high-pass from ~38 Hz at 48 kHz to
    // ~77 Hz at 96 kHz. Keep a gentle 5 Hz corner independent of sample rate.
    this.dcPole = Math.exp(-2*Math.PI*5/sampleRate);
    this.dcGain = (1+this.dcPole)*0.5;
    this.feedback = new Float32Array(8);
    this.reads = new Float32Array(8);
    this.modRates = [0.071,0.083,0.097,0.109,0.121,0.137,0.149,0.163];
    // Static mix signs: never allocate arrays inside the realtime sample loop.
    this.signL = new Int8Array([1,-1,1,1,-1,1,-1,-1]);
    this.signR = new Int8Array([1,1,-1,1,1,-1,-1,1]);
    // FIX7: six active FDN lines at 88.2/96 kHz. The wet path is bandwidth-limited
    // and does not need eight full-rate feedback lines to preserve the perceived hall.
    // At <=48 kHz keep all eight. This saves audio-thread time where quanta are shortest.
    this.activeLines = sampleRate >= 88200 ? 6 : 8;
    this.modDepthSamples = new Float32Array(this.lineMs.map((_,i)=>sampleRate * ((0.055 + i*0.006)/1000)));
    this.modStart = new Float32Array(8);
    this.modStep = new Float32Array(8);
    this.earlySamples = new Float32Array(6);
    this.earlyDelayScratch = new Float32Array(6);
    this._recalc();
    this.port.onmessage = (event) => {
      const m = event.data || {};
      if (m.type === "config") {
        const wasEnabled = this.cfg.enabled !== false;
        const prevRt60=this.cfg.rt60, prevDampingHz=this.cfg.dampingHz, prevGeometry=this.cfg.geometry;
        this.cfg = { ...this.cfg, ...m };
        this.cfg.rt60 = Math.max(0.8, Math.min(4.5, Number(this.cfg.rt60)||2.05));
        const predelay=Number(this.cfg.predelayMs);
        this.cfg.predelayMs = Math.max(0, Math.min(45, Number.isFinite(predelay)?predelay:17));
        this.cfg.earlyMix = Math.max(0, Math.min(1, Number(this.cfg.earlyMix)||0));
        this.cfg.lateMix = Math.max(0, Math.min(1, Number(this.cfg.lateMix)||0));
        this.cfg.dampingHz = Math.max(1800, Math.min(sampleRate*0.42, Number(this.cfg.dampingHz)||7200));
        this.cfg.diffusion = Math.max(0.25, Math.min(0.98, Number(this.cfg.diffusion)||0.86));
        this.cfg.width = Math.max(0.5, Math.min(1.4, Number(this.cfg.width)||1));
        this.cfg.wetTrim = Math.max(0.25, Math.min(1.25, Number(this.cfg.wetTrim)||0.92));
        this.controlTarget.earlyMix=this.cfg.earlyMix;
        this.controlTarget.lateMix=this.cfg.lateMix;
        this.controlTarget.width=this.cfg.width;
        this.controlTarget.wetTrim=this.cfg.wetTrim;
        // Once disabled, discard the tail so re-enabling cannot revive stale FDN state.
        if (wasEnabled && this.cfg.enabled === false) this._reset();
        // AI adaptation changes only wet/early/late/width. Avoid rebuilding FDN coefficients
        // for those cheap control updates; structural Hall changes still recalculate normally.
        if (Math.abs(prevRt60-this.cfg.rt60)>1e-6 || Math.abs(prevDampingHz-this.cfg.dampingHz)>1e-3 || String(prevGeometry)!==String(this.cfg.geometry)) this._recalc();
      } else if (m.type === "reset") this._reset();
    };
  }

  _reset() {
    this.preL.fill(0); this.preR.fill(0); this.prePos = 0;
    for (const b of this.lines) b.fill(0);
    this.linePos.fill(0); this.damp.fill(0); this.feedback.fill(0);
    this.reads.fill(0);this.modStart.fill(0);this.modStep.fill(0);
    for(let i=0;i<this.phase.length;i++)this.phase[i]=i*.7;
    this.dcL = this.dcR = this.prevOutL = this.prevOutR = 0;
  }

  _recalc() {
    const rt = Math.max(0.8, this.cfg.rt60);
    // Calibrated against the deterministic broadband Schroeder-decay bench.
    // The 1.25 factor offsets frequency-dependent damping so the measured
    // mid-tail RT60 tracks the requested acoustic RT60 instead of the raw line decay.
    this.fbGain = this.lineMs.map(ms => Math.pow(0.001, (ms/1000)/(rt*1.25)));
    const x = Math.exp(-2*Math.PI*this.cfg.dampingHz/sampleRate);
    this.dampA = Math.max(0, Math.min(0.99995, x));
    const geom = String(this.cfg.geometry || "reference-shoebox");
    const sets = {
      "reference-shoebox": [11.4,17.8,23.9,31.6,42.7,55.1],
      "vineyard": [8.7,13.1,18.6,26.4,37.2,49.5],
      "chamber": [7.1,11.8,16.9,24.2,34.8,45.7],
      "opera": [9.8,15.6,22.4,30.9,41.8,53.0]
    };
    this.earlyMs = sets[geom] || sets["reference-shoebox"];
    this.earlyG = geom === "vineyard" ? [0.31,0.27,0.23,0.19,0.15,0.12]
      : geom === "chamber" ? [0.29,0.24,0.20,0.16,0.13,0.10]
      : geom === "opera" ? [0.30,0.25,0.21,0.17,0.14,0.11]
      : [0.34,0.29,0.24,0.20,0.16,0.13];
    for (let i=0;i<this.earlySamples.length;i++) this.earlySamples[i]=this.earlyMs[i]*sampleRate/1000;
  }

  _fault(outL,outR,start=0) {
    this.audioFaultCount++;
    this.port.postMessage({type:"hall-audio-fault",audioFaultCount:this.audioFaultCount,error:"non-finite hall wet state",nonFiniteInputs:this.nonFiniteInputs});
    this._reset();outL.fill(0,start);if(outR&&outR!==outL)outR.fill(0,start);
  }

  _readPre(buf, delaySamples) {
    const n = buf.length;
    let p = this.prePos - delaySamples;
    // All configured delays are strictly shorter than the circular buffer, so one wrap is enough.
    if (p < 0) p += n;
    const i0 = Math.floor(p);
    const i1 = i0 + 1 < n ? i0 + 1 : 0;
    const f = p - i0;
    return buf[i0] + (buf[i1] - buf[i0]) * f;
  }

  _readLine(i, offset) {
    const buf = this.lines[i], n = buf.length;
    let p = this.linePos[i] - offset;
    if (p < 0) p += n;
    const i0 = Math.floor(p), i1=i0+1<n?i0+1:0, f=p-i0;
    return buf[i0] + (buf[i1]-buf[i0])*f;
  }

  process(inputs, outputs) {
    const input=inputs[0]||[],output=outputs[0]||[];
    const outL=output[0],outR=output[1]||output[0];if(!outL)return true;
    const inL=input[0],inR=input[1]||input[0];
    if(this.cfg.enabled===false){outL.fill(0);if(outR&&outR!==outL)outR.fill(0);return true;}
    // Check the small recursive state once per quantum before it can poison a
    // complete delay-line cycle. Long delay buffers are checked on actual reads.
    if(!Number.isFinite(this.dcL)||!Number.isFinite(this.dcR)||!Number.isFinite(this.prevOutL)||!Number.isFinite(this.prevOutR)||!this.damp.every(Number.isFinite)||!this.phase.every(Number.isFinite)){
      this._fault(outL,outR);return true;
    }
    const frames=outL.length,twoPi=Math.PI*2,diff=this.cfg.diffusion;
    const ctl=this.control,tgt=this.controlTarget,k=1-Math.exp(-frames/Math.max(1,sampleRate*this.controlTauSec));
    const w0=ctl.width,w1=w0+(tgt.width-w0)*k,wStep=(w1-w0)/Math.max(1,frames);
    const e0=ctl.earlyMix,e1=e0+(tgt.earlyMix-e0)*k,eStep=(e1-e0)/Math.max(1,frames);
    const l0=ctl.lateMix,l1=l0+(tgt.lateMix-l0)*k,lStep=(l1-l0)/Math.max(1,frames);
    const t0=ctl.wetTrim,t1=t0+(tgt.wetTrim-t0)*k,tStep=(t1-t0)/Math.max(1,frames);
    const pred=this.cfg.predelayMs*sampleRate/1000,preL=this.preL,preR=this.preR,preLen=this.preLen;
    const lines=this.lines,linePos=this.linePos,lineDelay=this.lineDelaySamples,damp=this.damp,fb=this.fbGain,reads=this.reads,signL=this.signL,signR=this.signR;
    const dampA=this.dampA,earlyG=this.earlyG,earlyDel=this.earlyDelayScratch,active=this.activeLines;
    for(let t=0;t<this.earlySamples.length;t++)earlyDel[t]=pred+this.earlySamples[t];
    for(let i=0;i<active;i++){let p0=this.phase[i],p1=p0+twoPi*this.modRates[i]*frames/sampleRate,m0=Math.sin(p0)*this.modDepthSamples[i]*diff,m1=Math.sin(p1)*this.modDepthSamples[i]*diff;this.modStart[i]=m0;this.modStep[i]=(m1-m0)/Math.max(1,frames);if(p1>twoPi)p1-=twoPi*Math.floor(p1/twoPi);this.phase[i]=p1;}
    let prePos=this.prePos,dcLState=this.dcL,dcRState=this.dcR,prevL=this.prevOutL,prevR=this.prevOutR;
    const earlyCount=earlyDel.length,dcGain=this.dcGain,dcPole=this.dcPole;
    for(let s=0;s<frames;s++){
      const width=w0+wStep*(s+1),earlyMix=e0+eStep*(s+1),lateMix=l0+lStep*(s+1),wetTrim=t0+tStep*(s+1);
      let L=inL?.[s]??0,R=inR?.[s]??L;if(!Number.isFinite(L)){L=0;this.nonFiniteInputs++;}if(!Number.isFinite(R)){R=0;this.nonFiniteInputs++;}
      preL[prePos]=L;preR[prePos]=R;
      let eL=0,eR=0;
      for(let t=0;t<earlyCount;t++){
        let p=prePos-earlyDel[t];if(p<0)p+=preLen;const i0=p|0,i1=i0+1<preLen?i0+1:0,f=p-i0,g=earlyG[t];
        const aL=preL[i0]+(preL[i1]-preL[i0])*f,aR=preR[i0]+(preR[i1]-preR[i0])*f;
        if((t&1)===0){eL+=aR*g*(.92+.08*width);eR+=aL*g;}else{eL+=aL*g*.86;eR+=aR*g*(.90+.10*width);}
      }
      let pp=prePos-pred;if(pp<0)pp+=preLen;const pi0=pp|0,pi1=pi0+1<preLen?pi0+1:0,pf=pp-pi0,pL=preL[pi0]+(preL[pi1]-preL[pi0])*pf,pR=preR[pi0]+(preR[pi1]-preR[pi0])*pf;
      let sum=0;
      for(let i=0;i<active;i++){
        const buf=lines[i],n=buf.length,mod=this.modStart[i]+this.modStep[i]*(s+1);let p=linePos[i]-(lineDelay[i]+mod);if(p<0)p+=n;const i0=p|0,i1=i0+1<n?i0+1:0,f=p-i0,v=buf[i0]+(buf[i1]-buf[i0])*f;reads[i]=v;sum+=v;
      }
      const mean=sum/active;let lateL=0,lateR=0;
      for(let i=0;i<active;i++){
        const h=2*mean-reads[i],di=dampA*damp[i]+(1-dampA)*h;damp[i]=di;
        const injBase=((i&1)?pR:pL)*.19+(((i%3)===0)?eL:eR)*.035,decor=(i===2||i===5)?-1:1,w=injBase*decor+di*fb[i];
        const buf=lines[i],pos=linePos[i];buf[pos]=w>2.5?2.5:w<-2.5?-2.5:w;linePos[i]=pos+1<buf.length?pos+1:0;lateL+=signL[i]*reads[i];lateR+=signR[i]*reads[i];
      }
      const lateNorm=active===8?.235:.271;lateL*=lateNorm;lateR*=lateNorm;const mid=(lateL+lateR)*.5,side=(lateL-lateR)*.5*width;lateL=mid+side;lateR=mid-side;
      let yL=(eL*earlyMix+lateL*lateMix)*wetTrim,yR=(eR*earlyMix+lateR*lateMix)*wetTrim;
      const nextDcL=dcGain*(yL-prevL)+dcPole*dcLState,nextDcR=dcGain*(yR-prevR)+dcPole*dcRState;
      if(!Number.isFinite(nextDcL)||!Number.isFinite(nextDcR)){
        this._fault(outL,outR,s);
        // FIX33: do not restore poisoned local DC/pre-delay state at the end of
        // the quantum, or emit one fault message for every remaining sample.
        return true;
      }
      dcLState=nextDcL;dcRState=nextDcR;prevL=yL;prevR=yR;outL[s]=nextDcL;if(outR)outR[s]=nextDcR;
      prePos++;if(prePos>=preLen)prePos=0;
    }
    this.prePos=prePos;this.dcL=dcLState;this.dcR=dcRState;this.prevOutL=prevL;this.prevOutR=prevR;
    ctl.width=w1;ctl.earlyMix=e1;ctl.lateMix=l1;ctl.wetTrim=t1;
    return true;
  }}

registerProcessor("yurika-concert-hall", YurikaConcertHallProcessor);
