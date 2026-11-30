"use strict";

// Stereo-linked sample-peak protection after ALL effect/bypass sums.
// No makeup gain, EQ, harmonic generation or true-peak certification.
class YurikaOutputGuardProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ceiling = Math.pow(10, -0.3 / 20);
    this.lookaheadFrames = Math.max(1, Math.round(sampleRate * 0.002));
    this.size = this.lookaheadFrames + 2;
    this.left = new Float32Array(this.lookaheadFrames + 1);
    this.right = new Float32Array(this.lookaheadFrames + 1);
    this.peakValues = new Float64Array(this.size);
    this.peakIndices = new Float64Array(this.size);
    this.head = 0; this.tail = 0; this.pos = 0; this.index = 0;
    this.gain = 1;
    this.release = Math.exp(-1 / (sampleRate * 0.070));
    this.blocks = 0; this.maxInput = 0; this.maxOutput = 0; this.minGain = 1; this.nonFinite = 0;
    // FIX25 final-graph render watchdog. If the Atomic worklet and this final guard
    // both render valid samples but an external recording still contains exact 10 ms
    // zero packets, the dropout is downstream of the WebAudio graph.
    this.wallClockSupported=typeof Date!=="undefined"&&typeof Date.now==="function";
    this.lastWallMs=null;this.maxWallGapMs=0;this.lastWallGapMs=0;this.renderGapCount=0;this.wallGap10msCount=0;this.estimatedMissedQuanta=0;
    this.unexpectedZeroQuanta=0;this.unexpectedZeroEvents=0;this.unexpectedZeroRun=0;this.maxUnexpectedZeroRun=0;this.lastUnexpectedZeroIndex=null;
    this.reportEveryBlocks = Math.max(1, Math.round(sampleRate / 128 / 8));
    this.port.postMessage({type:"ready", lookaheadFrames:this.lookaheadFrames, ceilingDb:-0.3});
  }

  process(inputs, outputs) {
    const input = inputs[0] || [], output = outputs[0] || [];
    const outL = output[0], outR = output[1];
    if (!outL) return true;
    const inL = input[0], inR = input[1] || input[0];
    const frames=outL.length,quantumBudgetMs=frames*1000/sampleRate;
    if(this.wallClockSupported){const wall=Date.now();if(this.lastWallMs!==null){const gap=wall-this.lastWallMs;this.maxWallGapMs=Math.max(this.maxWallGapMs,gap);const threshold=Math.max(12,quantumBudgetMs*6);if(gap>=8&&gap<=12)this.wallGap10msCount++;if(gap>threshold){this.renderGapCount++;this.lastWallGapMs=gap;this.estimatedMissedQuanta+=Math.max(1,Math.floor(gap/Math.max(.25,quantumBudgetMs))-1);}}this.lastWallMs=wall;}
    let quantumDelayedInputEnergy=0,quantumOutputEnergy=0,quantumOutputPeak=0;
    const finite=Number.isFinite;
    const values=this.peakValues,indices=this.peakIndices,left=this.left,right=this.right;
    const size=this.size,delay=this.lookaheadFrames,length=left.length,ceiling=this.ceiling,release=this.release;
    let head=this.head,tail=this.tail,pos=this.pos,index=this.index,gain=this.gain;
    let maxInput=this.maxInput,maxOutput=this.maxOutput,minGain=this.minGain,nonFinite=this.nonFinite;
    for (let i=0; i<outL.length; i++) {
      let l=inL?.[i] ?? 0, r=inR?.[i] ?? 0;
      if (!finite(l)) {l=0;nonFinite++;}
      if (!finite(r)) {r=0;nonFinite++;}
      const al=l<0?-l:l,ar=r<0?-r:r,peak=al>ar?al:ar;
      if(peak>maxInput)maxInput=peak;
      // Monotonic deque: the maximum covers the delayed sample and its future
      // lookahead. All storage is preallocated; amortized O(1) work per frame.
      while (head!==tail && indices[head]<index-delay)head=head+1<size?head+1:0;
      while (head!==tail) {
        const prev=tail===0?size-1:tail-1;
        if (values[prev]>peak) break;
        tail=prev;
      }
      values[tail]=peak;indices[tail]=index;tail=tail+1<size?tail+1:0;
      const windowPeak=values[head];
      const target=windowPeak>ceiling ? ceiling/windowPeak : 1;
      gain=target<gain ? target : target+(gain-target)*release;
      if(gain<minGain)minGain=gain;
      left[pos]=l;right[pos]=r;
      const read=pos+1<length?pos+1:0;
      const delayedL=left[read],delayedR=right[read];
      quantumDelayedInputEnergy+=delayedL*delayedL+delayedR*delayedR;
      const yl=delayedL*gain,yr=delayedR*gain;
      outL[i]=yl;if(outR)outR[i]=yr;
      const ayl=yl<0?-yl:yl,ayr=yr<0?-yr:yr;
      if(ayl>maxOutput)maxOutput=ayl;if(ayr>maxOutput)maxOutput=ayr;
      quantumOutputEnergy+=yl*yl+yr*yr;quantumOutputPeak=Math.max(quantumOutputPeak,ayl,ayr);
      pos=read;index++;
    }
    this.head=head;this.tail=tail;this.pos=pos;this.index=index;this.gain=gain;
    this.maxInput=maxInput;this.maxOutput=maxOutput;this.minGain=minGain;this.nonFinite=nonFinite;
    if(index>this.lookaheadFrames*2){const delayedInRms=Math.sqrt(quantumDelayedInputEnergy/Math.max(1,2*frames)),outRms=Math.sqrt(quantumOutputEnergy/Math.max(1,2*frames));const unexpectedZero=delayedInRms>1e-4&&outRms<1e-9&&quantumOutputPeak<1e-8;if(unexpectedZero){this.unexpectedZeroQuanta++;if(this.unexpectedZeroRun===0)this.unexpectedZeroEvents++;this.unexpectedZeroRun++;this.maxUnexpectedZeroRun=Math.max(this.maxUnexpectedZeroRun,this.unexpectedZeroRun);this.lastUnexpectedZeroIndex=index;}else this.unexpectedZeroRun=0;}else this.unexpectedZeroRun=0;
    for(let ch=2;ch<output.length;ch++)output[ch].fill(0);
    if (++this.blocks>=this.reportEveryBlocks) {
      this.port.postMessage({type:"output-guard-runtime",inputPeak:this.maxInput,outputPeak:this.maxOutput,
        reductionDb:20*Math.log10(Math.max(this.minGain,1e-30)),nonFiniteCount:this.nonFinite,
        renderWatchdog:{wallClockSupported:this.wallClockSupported,renderGapCount:this.renderGapCount,wallGap10msCount:this.wallGap10msCount,estimatedMissedQuanta:this.estimatedMissedQuanta,maxWallGapMs:this.maxWallGapMs,lastWallGapMs:this.lastWallGapMs,unexpectedZeroQuanta:this.unexpectedZeroQuanta,unexpectedZeroEvents:this.unexpectedZeroEvents,maxUnexpectedZeroRun:this.maxUnexpectedZeroRun,maxUnexpectedZeroMs:this.maxUnexpectedZeroRun*quantumBudgetMs,lastUnexpectedZeroIndex:this.lastUnexpectedZeroIndex,quantumBudgetMs,wallGapThresholdMs:Math.max(12,quantumBudgetMs*6)},
        ceilingDb:-0.3,algorithmicLatencyFrames:this.lookaheadFrames,truePeakGuaranteed:false});
      this.blocks=0;this.maxInput=0;this.maxOutput=0;this.minGain=1;this.nonFinite=0;
    }
    return true;
  }
}
registerProcessor("yurika-output-guard", YurikaOutputGuardProcessor);
