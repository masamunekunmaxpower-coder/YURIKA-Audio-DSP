/* FIX70: paired, time-aligned signal descriptors. These are not a listening-quality score. */
(() => {
  "use strict";
  const db=x=>x>0?10*Math.log10(x):null;
  class PairedMeter {
    constructor(sr=48000){this.sr=sr;this.lowPole=Math.exp(-2*Math.PI*160/sr);this.highPole=Math.exp(-2*Math.PI*4000/sr);this.lp=new Float64Array(8);this.clear();}
    clear(){this.n=0;this.nonfinite=0;this.inClip=0;this.outClip=0;this.inPeak=0;this.outPeak=0;this.ie=0;this.oe=0;this.cross=0;this.ill=0;this.irr=0;this.ilr=0;this.oll=0;this.orr=0;this.olr=0;this.im=0;this.is=0;this.om=0;this.os=0;this.inLow=0;this.outLow=0;this.inHigh=0;this.outHigh=0;this.lp.fill(0);}
    observe(dl,dr,ol,or){
      this.n++;
      if(!Number.isFinite(dl)||!Number.isFinite(dr)||!Number.isFinite(ol)||!Number.isFinite(or)){this.nonfinite++;return;}
      this.ie+=dl*dl+dr*dr;this.oe+=ol*ol+or*or;this.cross+=dl*ol+dr*or;
      this.ill+=dl*dl;this.irr+=dr*dr;this.ilr+=dl*dr;this.oll+=ol*ol;this.orr+=or*or;this.olr+=ol*or;
      this.im+=(dl+dr)**2*.25;this.is+=(dl-dr)**2*.25;this.om+=(ol+or)**2*.25;this.os+=(ol-or)**2*.25;
      this.inPeak=Math.max(this.inPeak,Math.abs(dl),Math.abs(dr));this.outPeak=Math.max(this.outPeak,Math.abs(ol),Math.abs(or));
      this.inClip+=(Math.abs(dl)>=.9999?1:0)+(Math.abs(dr)>=.9999?1:0);this.outClip+=(Math.abs(ol)>=.9999?1:0)+(Math.abs(or)>=.9999?1:0);
      const a=this.lowPole,b=this.highPole,lp=this.lp;
      lp[0]=a*lp[0]+(1-a)*dl;lp[1]=a*lp[1]+(1-a)*dr;lp[2]=a*lp[2]+(1-a)*ol;lp[3]=a*lp[3]+(1-a)*or;
      lp[4]=b*lp[4]+(1-b)*dl;lp[5]=b*lp[5]+(1-b)*dr;lp[6]=b*lp[6]+(1-b)*ol;lp[7]=b*lp[7]+(1-b)*or;
      this.inLow+=lp[0]*lp[0]+lp[1]*lp[1];this.outLow+=lp[2]*lp[2]+lp[3]*lp[3];this.inHigh+=(dl-lp[4])**2+(dr-lp[5])**2;this.outHigh+=(ol-lp[6])**2+(or-lp[7])**2;
    }
    snapshot(){
      const valid=this.n>0&&this.ie>1e-12&&this.oe>1e-12&&this.nonfinite===0,g=valid?Math.sqrt(this.ie/this.oe):1;
      const difference=valid?Math.max(0,this.ie+g*g*this.oe-2*g*this.cross)/this.ie:null;
      const corr=(a,b,c)=>a*b>1e-20?Math.max(-1,Math.min(1,c/Math.sqrt(a*b))):null;
      const centered=valid&&this.im>1e-12&&this.is/this.im<1e-4;
      return {available:valid,frames:this.n,durationMs:this.n*1000/this.sr,nonFiniteFrames:this.nonfinite,inputClippedSamples:this.inClip,outputClippedSamples:this.outClip,inputRmsDb:db(this.ie/(2*Math.max(1,this.n))),outputRmsDb:db(this.oe/(2*Math.max(1,this.n))),gainChangeDb:valid?db(this.oe/this.ie):null,inputPeakDb:db(this.inPeak*this.inPeak),outputPeakDb:db(this.outPeak*this.outPeak),inputCrestDb:this.ie>0?db(this.inPeak*this.inPeak/(this.ie/(2*this.n))):null,outputCrestDb:this.oe>0?db(this.outPeak*this.outPeak/(this.oe/(2*this.n))):null,inputCorrelation:corr(this.ill,this.irr,this.ilr),outputCorrelation:corr(this.oll,this.orr,this.olr),inputSideMidDb:this.im>1e-12?db(this.is/this.im):null,outputSideMidDb:this.om>1e-12?db(this.os/this.om):null,centerApplicable:centered,centerLeakageDb:centered?(this.os>0?db(this.os/Math.max(1e-30,this.om)):-300):null,levelMatchedDifferenceDb:valid?(difference>1e-14?db(difference):-140):null,differenceBelowFloor:valid&&difference<=1e-14,lowBandChangeDb:valid&&this.inLow>1e-12?db(this.outLow/this.inLow):null,highBandChangeDb:valid&&this.inHigh>1e-12?db(this.outHigh/this.inHigh):null,scope:"time-aligned Atomic delayed direct input vs Atomic output; band values are one-pole proxies; not THD/SNR/true peak or subjective quality"};
    }
  }
  function compare(left,right,sr=48000){
    if(!left||!right||left.length!==2||right.length!==2||left[0].length!==left[1].length||left[0].length!==right[0].length||right[0].length!==right[1].length)throw Error("同じ長さのステレオ音声が必要です");
    const meter=new PairedMeter(sr);for(let i=0;i<left[0].length;i++)meter.observe(left[0][i],left[1][i],right[0][i],right[1][i]);return meter.snapshot();
  }
  const CLARITY_PRESET=Object.freeze({atomicEnabled:true,atomicNgEnabled:true,atomicNgClarityEnabled:true,atomicNgClarity:85,atomicNgTier:"auto",atomicNgBass:25,atomicNgLowDb:0,atomicNgMidDb:0,atomicNgHighDb:0,atomicNgMonitorEnabled:true,atomicNgDepth:55,atomicNgHalo:25,atomicNgAlignment:55,atomicNgPhysicalEnabled:true,atomicNgDistance:1,atomicNgOcclusion:0,atomicSpeed:.65});
  globalThis.YurikaAudioQuality=Object.freeze({PairedMeter,compare,CLARITY_PRESET});
})();
