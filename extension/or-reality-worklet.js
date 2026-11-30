"use strict";
// FIX77: split mid-band texture from upper-band synthetic components.
// Dark tonal balance alone is not evidence of damaged audio. The risk metrics
// are conservative DSP proxies, not noise classifiers or objective quality.
class YurikaOrRealityProcessor extends AudioWorkletProcessor {
  constructor(options={}) {
    super();
    const opt=options?.processorOptions||{};
    this.enabled=Boolean(opt.enabled);
    this.amount=Math.max(0,Math.min(1,Number(opt.amount)||0));
    this.current=0;this.target=0;this.choice=0;this.frames=0;this.nan=0;
    this.lp150=[0,0];this.lp850=[0,0];this.lp2600=[0,0];this.lp7500=[0,0];
    this.hp8lp1=[0,0];this.hp8lp2=[0,0];this.hp8lp3=[0,0];
    this.previousHi=[0,0];this.prev=[0,0];
    this.alpha150=1-Math.exp(-2*Math.PI*150/sampleRate);
    this.alpha850=1-Math.exp(-2*Math.PI*850/sampleRate);
    this.alpha2600=1-Math.exp(-2*Math.PI*2600/sampleRate);
    this.alpha7500=1-Math.exp(-2*Math.PI*7500/sampleRate);
    this.alpha8000=1-Math.exp(-2*Math.PI*8000/sampleRate);
    this.slew=1-Math.exp(-1/(.06*sampleRate));
    this.guardSlew=1-Math.exp(-1/(.035*sampleRate));this.guardCurrent=0;this.guardTarget=0;
    this.harmonicCurrent=0;this.harmonicTarget=0;this.airCurrent=0;this.airTarget=0;
    // energy, presence, attack, high residual, HP8k^3, bass, 150-850 Hz, HF roughness
    this.features=new Float64Array(8);this.block=0;
    this.noiseRisk=0;this.missingHighRisk=0;this.reliability=0;this.guard=0;
    this.lastOptimization={texture:0,attack:0,noiseRatio:0,score:0,amount:this.amount,sourceConfidence:0,noiseRisk:0,missingHighRisk:0,highEnergyRatio:0,choice:0};
    this.port.onmessage=e=>{const m=e.data||{};if(m.type==='config'){
      this.enabled=Boolean(m.enabled);
      this.amount=Math.max(0,Math.min(1,Number(m.amount)||0));
      if(!this.enabled)this.target=0;
    }};
  }
  static clamp(x,a=0,b=1){return Math.max(a,Math.min(b,x));}
  optimize(){
    // 512-frame features; decisions contain no instrument/genre classifiers.
    const f=this.features, n=Math.max(1,this.block*2);
    const rms=Math.sqrt(f[0]/n),body=Math.sqrt(f[1]/n),attack=Math.sqrt(f[2]/n);
    const high=Math.sqrt(f[3]/n),hf=Math.sqrt(f[4]/n),bass=Math.sqrt(f[5]/n);
    const texture=YurikaOrRealityProcessor.clamp(body/(rms+.018));
    const articulation=YurikaOrRealityProcessor.clamp(attack/(rms+.018));
    const noiseRatio=YurikaOrRealityProcessor.clamp(high/(rms+.018));
    const highEnergyRatio=hf/(rms+.0001);
    const hfRoughness=YurikaOrRealityProcessor.clamp(Math.sqrt(f[7]/(f[4]+1e-14))*.5);
    // HF scarcity alone is NOT a distortion or recording-defect detector.
    // Retain it only as confidence for generating NEW >7 kHz energy.
    const highConfidence=YurikaOrRealityProcessor.clamp((highEnergyRatio-.0008)/.0024);
    const missingHighRisk=1-highConfidence;
    // High-band uncorrelated energy is only a hiss proxy; noise that overlaps
    // the wanted spectrum cannot be identified reliably without a reference.
    const roughRisk=YurikaOrRealityProcessor.clamp((hfRoughness-.42)/.20);
    const hfExcess=YurikaOrRealityProcessor.clamp((highEnergyRatio-.015)/.060);
    // Roughness on a nearly empty HF band is a noise-floor artifact, not hiss
    // evidence. Require both HF energy and irregularity before global caution.
    const hfEvidence=YurikaOrRealityProcessor.clamp((highEnergyRatio-.002)/.018);
    const noiseRisk=roughRisk*hfEvidence;
    const headroom=YurikaOrRealityProcessor.clamp((.82-rms)/.36,.20,1);
    // Extremely quiet/low information windows should not generate texture.
    const active=YurikaOrRealityProcessor.clamp((rms-.00035)/.012);
    // Report signal confidence independent from high-frequency availability.
    const sourceConfidence=active*(1-.55*noiseRisk);
    const max=this.enabled?this.amount*headroom*active:0;
    // FIX75 linear reward dominated quadratic penalty and chose the MAX in
    // all 14 validation cases. FIX76 optimizes the fraction of the user amount
    // (u = k/16); the amount remains a proportional master strength control.
    // Higher spectral risk shifts the discrete optimum toward zero.
    const reward=(.14+.080*texture+.025*articulation)*(1-.60*noiseRisk);
    const penalty=.19+.20*noiseRisk+.025*missingHighRisk+.03*hfExcess;
    let best=0,bestScore=0;
    for(let k=1;k<=16;k++){
      const u=k/16;
      const x=max*u;
      const score=reward*u-penalty*u*u-.002*u;
      if(score>bestScore){best=x;bestScore=score;}
    }
    this.choice=best;this.target=best;
    this.noiseRisk=noiseRisk;this.missingHighRisk=missingHighRisk;
    this.reliability=sourceConfidence;
    // FIX77: independent controls. Keep safe low/mid tonal processing on dark
    // but well-formed audio; limit nonlinear upper harmonics and air separately.
    // When a sparse upper band coincides with rapid sample-to-sample motion,
    // avoid revoicing the lower harmonics as well. This is a caution proxy;
    // it cannot tell deliberate lo-fi edits from damaged recordings.
    const transientCaution=YurikaOrRealityProcessor.clamp((articulation-.05)/.045);
    this.guardTarget=active*(1-.70*noiseRisk)*(1-.93*transientCaution*missingHighRisk);
    this.harmonicTarget=(1-.96*noiseRisk)*(.08+.92*highConfidence);
    this.airTarget=(1-.98*noiseRisk)*highConfidence;
    this.lastOptimization={texture,attack:articulation,noiseRatio,score:bestScore,amount:this.amount,sourceConfidence,noiseRisk,missingHighRisk,highEnergyRatio,hfRoughness,hfEvidence,transientCaution,choice:best,headroom,bodyGuard:this.guardTarget,harmonicGuard:this.harmonicTarget,airGuard:this.airTarget};
    f.fill(0);this.block=0;
  }
  process(inputs,outputs){
    const input=inputs[0]||[],out=outputs[0]||[],count=out[0]?.length||128;
    if(!this.enabled&&this.current<1e-8&&this.target===0){
      for(let c=0;c<out.length;c++){const src=input[c]||input[0];if(src)out[c].set(src);else out[c].fill(0);}
      this.frames+=count;return true;
    }
    for(let i=0;i<count;i++){
      this.current+=(this.target-this.current)*this.slew;
      this.guardCurrent+=(this.guardTarget-this.guardCurrent)*this.guardSlew;
      this.harmonicCurrent+=(this.harmonicTarget-this.harmonicCurrent)*this.guardSlew;
      this.airCurrent+=(this.airTarget-this.airCurrent)*this.guardSlew;
      for(let c=0;c<out.length;c++){
        const x=input[c]?.[i]??input[0]?.[i]??0;
        if(!Number.isFinite(x)){out[c][i]=0;this.nan++;continue;}
        const ch=Math.min(1,c);
        const low=this.lp150[ch]+=this.alpha150*(x-this.lp150[ch]);
        const body=this.lp850[ch]+=this.alpha850*(x-this.lp850[ch]);
        const mid=this.lp2600[ch]+=this.alpha2600*(x-this.lp2600[ch]);
        const air=this.lp7500[ch]+=this.alpha7500*(x-this.lp7500[ch]);
        const presence=mid-low,bodyBand=body-low,high=x-air;
        const delta=x-this.prev[ch];this.prev[ch]=x;
        let hp=x-(this.hp8lp1[ch]+=this.alpha8000*(x-this.hp8lp1[ch]));
        hp-=(this.hp8lp2[ch]+=this.alpha8000*(hp-this.hp8lp2[ch]));
        hp-=(this.hp8lp3[ch]+=this.alpha8000*(hp-this.hp8lp3[ch]));
        const rough=hp-this.previousHi[ch];this.previousHi[ch]=hp;
        // Sample-aligned conservative texture: strongly attenuate harmonic and
        // high edge additions under missing-bandwidth or unstructured-HF risk.
        const harmonic=presence*(1-1/(1+3*Math.abs(presence)));
        const edge=delta/(1+10*Math.abs(delta));
        const bodyAdded=.085*bodyBand+.06*presence;
        const detailAdded=this.harmonicCurrent*(.24*harmonic+.038*edge)+this.airCurrent*.012*high;
        const added=this.guardCurrent*bodyAdded+detailAdded;
        const y=x*(1-.005*this.current)+this.current*YurikaOrRealityProcessor.clamp(added,-.075,.075);
        out[c][i]=Number.isFinite(y)?YurikaOrRealityProcessor.clamp(y,-1.05,1.05):x;
        const f=this.features;f[0]+=x*x;f[1]+=presence*presence;
        f[2]+=delta*delta;f[3]+=high*high;f[4]+=hp*hp;
        f[5]+=low*low;f[6]+=bodyBand*bodyBand;f[7]+=rough*rough;
      }
      this.frames++;this.block++;
      if(this.block>=512)this.optimize();
    }
    if(this.frames%(Math.round(sampleRate*2))<128)this.port.postMessage({type:'or-runtime',effective:this.current,choice:this.choice,smoothedAmount:this.current,actualBodyAmount:this.current*this.guardCurrent,actualHarmonicAmount:this.current*this.harmonicCurrent,actualAirAmount:this.current*this.airCurrent,nonFinite:this.nan,frames:this.frames,optimizer:this.lastOptimization,algorithm:'FIX77-split-band-confidence-grid-16'});
    return true;
  }
}
registerProcessor('yurika-or-reality',YurikaOrRealityProcessor);
