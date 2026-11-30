"use strict";
// FIX72: read-only, opt-in, bounded-window signal descriptor meter.
// ZERO output: this sidechain is never part of the audible path.
// Metrics describe the signal, NOT perceived sound quality, THD, SNR, true peak or HRTF accuracy.
const dbPower = x => Number.isFinite(x) && x > 1e-30 ? 10 * Math.log10(x) : null;
const dbAmplitude = x => Number.isFinite(x) && x > 1e-15 ? 20 * Math.log10(x) : null;
const clipCorr = x => Math.max(-1, Math.min(1, x));
const BAND_CUTOFF=[90,240,600,1400,3200,6800,12000];
// A 12-tap, 4x polyphase windowed-sinc true-peak *estimate* (not IEC certified).
const TP_KERNELS=[.25,.5,.75].map(phase=>{
  let coeff=[],sum=0;
  for(let i=0;i<12;i++){
    const t=i-5-phase,win=.5-.5*Math.cos(2*Math.PI*i/11);
    const v=(Math.abs(t)<1e-12?1:Math.sin(Math.PI*t)/(Math.PI*t))*win;
    coeff.push(v);sum+=v;
  }
  return coeff.map(x=>x/sum);
});
class SignalRow {
  constructor(stride,skipTruePeak=false) {
    this.stride = stride;this.skipTruePeak=skipTruePeak;
    this.alphaLow = Math.exp(-2*Math.PI*160*stride/sampleRate);
    this.alphaHigh = Math.exp(-2*Math.PI*4000*stride/sampleRate);
    this.reset();
  }
  reset() {
    this.frames = 0; this.samples = 0; this.nonfinite = 0; this.clip = 0;
    this.peak = 0; this.energy = 0; this.signed = 0;
    this.left = 0; this.right = 0; this.cross = 0; this.mid = 0; this.side = 0;
    this.low = 0; this.high = 0;
    this.lowPole = [0,0]; this.highPole = [0,0];
    this.truePeak=0;this.tpHistory=[new Float32Array(12),new Float32Array(12)];this.tpIndex=0;
    this.bandEnergy=new Float64Array(8);this.bandPole=[new Float64Array(7),new Float64Array(7)];
    this.bandAlpha=BAND_CUTOFF.map(f=>Math.exp(-2*Math.PI*f/sampleRate));
  }
  observe(channels, frame, alphaLow, alphaHigh) {
    if (!channels.length) return;
    const l = channels[0]?.[frame] ?? 0;
    const r = channels[1]?.[frame] ?? l;
    this.frames++;
    if (!Number.isFinite(l) || !Number.isFinite(r)) { this.nonfinite++; return; }
    this.samples += 2;
    this.clip += Number(Math.abs(l) >= .9999) + Number(Math.abs(r) >= .9999);
    this.peak = Math.max(this.peak, Math.abs(l), Math.abs(r));
    this.energy += l*l+r*r; this.signed += l+r;
    this.left += l*l; this.right += r*r; this.cross += l*r;
    this.mid += (l+r)*(l+r)*.25; this.side += (l-r)*(l-r)*.25;
    // Spectral proxy requires full-rate samples; sparse sampling would alias high frequencies.
    if(this.stride===1)for (let ch=0;ch<2;ch++) {
      const v=ch===0?l:r;
      if(!this.skipTruePeak){
        const history=this.tpHistory[ch];history[this.tpIndex]=v;
        this.truePeak=Math.max(this.truePeak,Math.abs(v));
        // History at n-5 is FIR's integer interpolation location.
        for(const coeff of TP_KERNELS){let y=0;
          for(let k=0;k<12;k++)y+=coeff[k]*history[(this.tpIndex-k+12)%12];
          this.truePeak=Math.max(this.truePeak,Math.abs(y));
        }
      }
      let prior=0;const poles=this.bandPole[ch];
      for(let b=0;b<7;b++){
        poles[b]=this.bandAlpha[b]*poles[b]+(1-this.bandAlpha[b])*v;
        const component=poles[b]-prior;this.bandEnergy[b]+=component*component;
        prior=poles[b];
      }
      const top=v-prior;this.bandEnergy[7]+=top*top;
      const x = ch === 0 ? l : r;
      const low = this.lowPole[ch] = alphaLow*this.lowPole[ch]+(1-alphaLow)*x;
      const highLp = this.highPole[ch] = alphaHigh*this.highPole[ch]+(1-alphaHigh)*x;
      this.low += low*low; this.high += (x-highLp)*(x-highLp);
    }
    if(this.stride===1&&!this.skipTruePeak)this.tpIndex=(this.tpIndex+1)%12;
  }
  summary() {
    const n=this.frames, power=this.samples?this.energy/this.samples:0;
    const correlation=this.left*this.right>1e-20?clipCorr(this.cross/Math.sqrt(this.left*this.right)):null;
    return {
      observedFrames:n,sampledValues:this.samples,stride:this.stride,
      samplePeakDbfs:dbAmplitude(this.peak),rmsDbfs:dbPower(power),
      truePeak4xDbtp:this.stride===1&&!this.skipTruePeak?dbAmplitude(this.truePeak):null,
      bandEnergies:this.stride===1?Array.from(this.bandEnergy):null,
      crestDb:power>1e-30?dbPower(this.peak*this.peak/power):null,
      ildDb:this.left>1e-20&&this.right>1e-20?dbPower(this.left/this.right):null,
      dc:this.samples?this.signed/this.samples:null,correlation,
      sideMidDb:this.mid>1e-20?dbPower(this.side/this.mid):null,
      lowBandPower:this.stride===1?this.low/Math.max(1,this.samples):null,
      highBandPower:this.stride===1?this.high/Math.max(1,this.samples):null,
      clipSamplesObserved:this.clip,nonFiniteFramesObserved:this.nonfinite,
      signalPresent:this.energy>1e-16,scope:this.stride===1?"all-frames sample-peak + 4x windowed-sinc interpolated true-peak estimate":"sparse-sampled stages; transient/clip events may be missed"
    };
  }
}
class YurikaFinalQualityMeter extends AudioWorkletProcessor {
  constructor(options) {
    super();const p=options?.processorOptions||{};
    this.names=Array.isArray(p.stageNames)?p.stageNames.map(String):[];
    this.referenceIndex=Number.isInteger(p.referenceIndex)?p.referenceIndex:0;
    this.finalIndex=Number.isInteger(p.finalIndex)?p.finalIndex:Math.max(0,this.names.length-1);
    this.stageStride=Math.min(64,Math.max(1,Math.floor(Number(p.stageStride)||16)));
    this.orMode=p.orMode===true;this.orEnergyIn=0;this.orEnergyOut=0;this.orCross=0;this.orSamples=0;
    this.rows=this.names.map((_,i)=>new SignalRow(i===this.referenceIndex||i===this.finalIndex?1:this.stageStride,this.orMode));
    this.totalFrames=0;this.enabled=false;this.generation=0;
    this.port.onmessage=e=>{
      const m=e.data||{};
      if(m.type==="start"){
        this.rows.forEach(row=>row.reset());this.totalFrames=0;
        this.orEnergyIn=0;this.orEnergyOut=0;this.orCross=0;this.orSamples=0;
        this.generation=Number(m.generation)||0;this.enabled=true;
      }else if(m.type==="finish"){
        if(!this.enabled||Number(m.generation)!==this.generation)return;
        this.enabled=false;
        const stages=this.rows.map((row,i)=>({name:this.names[i],...row.summary()}));
        const reference=stages[this.referenceIndex];
        if(reference){
          for(const stage of stages){
            stage.lowChangeDb=stage.stride===1&&reference.lowBandPower>1e-20?dbPower(stage.lowBandPower/reference.lowBandPower):null;
            stage.highChangeDb=stage.stride===1&&reference.highBandPower>1e-20?dbPower(stage.highBandPower/reference.highBandPower):null;
          }
        }
        const output=stages[this.finalIndex];
        const relativeSpectrum=reference?.bandEnergies?.map((referenceBand,i)=>{
          const processedBand=output?.bandEnergies?.[i];
          if(!(referenceBand>1e-20)||!(processedBand>=0)||!(reference.rmsDbfs!==null&&output.rmsDbfs!==null))return null;
          const levelChange=output.rmsDbfs-reference.rmsDbfs;
          const rawChange=10*Math.log10(Math.max(1e-30,processedBand)/referenceBand);
          return rawChange-levelChange;
        })||null;
        const levelMatched=reference?.rmsDbfs!=null&&output?.rmsDbfs!=null?{
          gainForProcessedDb:reference.rmsDbfs-output.rmsDbfs,
          rmsMatched:true,
          inputSideMidDb:reference.sideMidDb,outputSideMidDb:output.sideMidDb,
          sideMidDeltaDb:reference.sideMidDb!=null&&output.sideMidDb!=null?output.sideMidDb-reference.sideMidDb:null,
          inputCorrelation:reference.correlation,outputCorrelation:output.correlation,
          bandDeltaAfterLevelMatchDb:relativeSpectrum,
          bandLabels:['0-90','90-240','240-600','600-1400','1400-3200','3200-6800','6800-12000','12000+ Hz'],
          note:'同じ時間枠の帯域エネルギー差。正規化値であり、真の線形周波数応答や聴感改善ではない。経路遅延が異なるため波形null比較ではない。'
        }:null;
        const find=n=>stages.find(x=>x.name===n);
        const orMeasurement=this.orMode?(()=>{
          const a=stages[0],b=stages[1],valid=this.orSamples>0&&this.orEnergyIn>1e-20&&this.orEnergyOut>1e-20;
          const gain=valid?Math.sqrt(this.orEnergyIn/this.orEnergyOut):null;
          const residual=valid?Math.max(0,this.orEnergyIn+gain*gain*this.orEnergyOut-2*gain*this.orCross)/this.orEnergyIn:null;
          const waveCorrelation=valid?clipCorr(this.orCross/Math.sqrt(this.orEnergyIn*this.orEnergyOut)):null;
          return {valid,alignedSamples:this.orSamples,levelMatchGainDb:valid?20*Math.log10(gain):null,
            residualRmsRelativeDb:valid?(residual>1e-28?10*Math.log10(residual):-280):null,
            waveCorrelation,changed:valid&&residual>1e-14,
            rmsDeltaDb:a?.rmsDbfs!=null&&b?.rmsDbfs!=null?b.rmsDbfs-a.rmsDbfs:null,
            crestDeltaDb:a?.crestDb!=null&&b?.crestDb!=null?b.crestDb-a.crestDb:null,
            stereoCorrelationDelta:a?.correlation!=null&&b?.correlation!=null?b.correlation-a.correlation:null,
            sideMidDeltaDb:a?.sideMidDb!=null&&b?.sideMidDb!=null?b.sideMidDb-a.sideMidDb:null,
            bandDeltaAfterLevelMatchDb:levelMatched?.bandDeltaAfterLevelMatchDb||null,
            note:'OR処理直前と直後を同時刻に観測した近似比較。非線形音色の品質・主観的改善や高級機材再現を証明しない。入力/出力の経路が同期していない場合、同期残差は無効。'};
        })():null;
        const dry=find('Atomic direct (delayed, pre-CTC)'),wet=find('Atomic reflection wet (pre-CTC)');
        const dryWet=dry&&wet?{dryRmsDbfs:dry.rmsDbfs,wetRmsDbfs:wet.rmsDbfs,
          wetToDryDb:dry.rmsDbfs!=null&&wet.rmsDbfs!=null?wet.rmsDbfs-dry.rmsDbfs:null,
          note:'Atomic出力直前の直音/反射音。Crossfeed、CTC、NextGen後処理前のため最終音声の完全分解ではない。'}:null;
        this.port.postMessage({type:"final-quality-result",generation:this.generation,rate:sampleRate,frames:this.totalFrames,
          levelMatchedAB:levelMatched,atomicDryWet:dryWet,orRealityMeasurement:orMeasurement,
          durationSec:this.totalFrames/sampleRate,referenceIndex:this.referenceIndex,finalIndex:this.finalIndex,
          stages,method:this.orMode?"FIX74 OR-only simultaneous full-rate input/output, gain-matched sample-aligned residual (no true-peak interpolation; no quality score)":"FIX74 full-chain opt-in observer; 4x/12tap interpolated true-peak estimate; level-matched contemporaneous band-energy A/B proxy (NOT null test, frequency-response transfer function, THD or subjective quality)"});
      }
    };
  }
  process(inputs,outputs) {
    const out=outputs[0]||[];
    for(const ch of out)ch.fill(0);
    if(!this.enabled)return true;
    const frames=out[0]?.length||128;
    for(let i=0;i<this.rows.length;i++){
      const row=this.rows[i],channels=inputs[i]||[];
      const stride=row.stride;
      for(let f=0;f<frames;f+=stride)row.observe(channels,f,row.alphaLow,row.alphaHigh);
    }
    if(this.orMode&&this.rows.length===2){
      const a=inputs[0]||[],b=inputs[1]||[];
      if(a[0]&&b[0])for(let f=0;f<frames;f++)for(let ch=0;ch<2;ch++){
        const x=(a[ch]||a[0])[f]??0,y=(b[ch]||b[0])[f]??0;
        if(Number.isFinite(x)&&Number.isFinite(y)){
          this.orEnergyIn+=x*x;this.orEnergyOut+=y*y;this.orCross+=x*y;this.orSamples++;
        }
      }
    }
    this.totalFrames+=frames;
    return true;
  }
}
registerProcessor("yurika-final-quality-meter",YurikaFinalQualityMeter);
