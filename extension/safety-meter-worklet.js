"use strict";

class YurikaSafetyMeterProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.resetAccumulators();
    // FIX44 RT: preserve every-sample finite/peak/clip protection, but decimate only
    // non-critical RMS/correlation telemetry and stagger its heartbeat away from other Worklets.
    this.reportEveryFrames = 131 * 128;
    this.metricStride = 64;
    this.faultPosted = false;
  }
  resetAccumulators() {
    this.frames=0;this.channelCount=0;this.peak=0;this.sumSq=0;this.sampleCount=0;
    this.nonFiniteCount=0;this.clipCount=0;this.sumL=0;this.sumR=0;this.sumLL=0;
    this.sumRR=0;this.sumLR=0;this.stereoCount=0;
  }
  sanitize(v){
    if(Number.isFinite(v))return v;
    this.nonFiniteCount++;
    if(this.nonFiniteCount>=4&&!this.faultPosted){
      this.faultPosted=true;
      this.port.postMessage({type:"fault",reason:"non-finite-dsp-samples",stage:"pre-atomic-dsp",nonFiniteCount:this.nonFiniteCount});
    }
    return 0;
  }
  process(inputs, outputs) {
    const input=inputs[0]||[],output=outputs[0]||[],outputFrames=output[0]?.length||128,channels=Math.min(input.length,output.length),stride=this.metricStride;
    this.channelCount=Math.max(this.channelCount,channels);
    if(channels>=2&&input[0]&&input[1]&&output[0]&&output[1]){
      const lIn=input[0],rIn=input[1],lOut=output[0],rOut=output[1],frames=Math.min(lOut.length,rOut.length,lIn.length,rIn.length);
      for(let i=0;i<frames;i++){
        const l=this.sanitize(lIn[i]),r=this.sanitize(rIn[i]);lOut[i]=l;rOut[i]=r;
        const al=Math.abs(l),ar=Math.abs(r);if(al>this.peak)this.peak=al;if(ar>this.peak)this.peak=ar;if(al>=.9999)this.clipCount++;if(ar>=.9999)this.clipCount++;
        if((i%stride)===0){this.sumSq+=l*l+r*r;this.sampleCount+=2;this.sumL+=l;this.sumR+=r;this.sumLL+=l*l;this.sumRR+=r*r;this.sumLR+=l*r;this.stereoCount++;}
      }
      for(let ch=2;ch<output.length;ch++){
        const out=output[ch],src=input[ch];if(!src){out.fill(0);continue;}
        for(let i=0;i<out.length;i++){const v=this.sanitize(src[i]);out[i]=v;const a=Math.abs(v);if(a>this.peak)this.peak=a;if(a>=.9999)this.clipCount++;if((i%stride)===0){this.sumSq+=v*v;this.sampleCount++;}}
      }
    }else{
      for(let ch=0;ch<output.length;ch++){
        const out=output[ch],src=input[ch];if(!src){out.fill(0);continue;}
        for(let i=0;i<out.length;i++){const v=this.sanitize(src[i]);out[i]=v;const a=Math.abs(v);if(a>this.peak)this.peak=a;if(a>=.9999)this.clipCount++;if((i%stride)===0){this.sumSq+=v*v;this.sampleCount++;}}
      }
    }
    this.frames+=outputFrames;
    if(this.frames>=this.reportEveryFrames){
      const rms=this.sampleCount?Math.sqrt(this.sumSq/this.sampleCount):0;let corr=null,rmsL=null,rmsR=null,balanceDb=null;
      if(this.stereoCount>8){const n=this.stereoCount,meanL=this.sumL/n,meanR=this.sumR/n,varL=Math.max(0,this.sumLL/n-meanL*meanL),varR=Math.max(0,this.sumRR/n-meanR*meanR),cov=this.sumLR/n-meanL*meanR,denom=Math.sqrt(varL*varR);corr=denom>1e-14?Math.max(-1,Math.min(1,cov/denom)):null;rmsL=Math.sqrt(this.sumLL/n);rmsR=Math.sqrt(this.sumRR/n);if(rmsL>1e-12&&rmsR>1e-12)balanceDb=20*Math.log10(rmsL/rmsR);}
      this.port.postMessage({type:"stats",channels:this.channelCount,frames:this.frames,stage:"pre-atomic-dsp",peak:this.peak,rms,correlation:corr,rmsL,rmsR,balanceDb,nonFiniteCount:this.nonFiniteCount,clipCount:this.clipCount});
      this.resetAccumulators();this.faultPosted=false;
    }
    return true;
  }
}
registerProcessor("yurika-safety-meter", YurikaSafetyMeterProcessor);
