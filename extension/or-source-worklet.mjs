import {SourceResonator,toneAmount} from "./or-source-model.mjs";

class OrSourceProcessor extends AudioWorkletProcessor {
  constructor(options={}) {
    super();
    this.model=new SourceResonator(sampleRate);
    this.mode="off";this.nextMode="off";this.level=this.target=0;this.wetness=0;
    this.step=1/(.014*sampleRate);this.count=0;this.faults=0;
    this.set(options.processorOptions||{});
    this.port.onmessage=({data})=>this.set(data||{});
  }
  set(cfg){
    this.nextMode=cfg.enabled && ["voice","pluck","auto"].includes(cfg.mode)?cfg.mode:"off";
    this.target=Number.isFinite(cfg.strength)?Math.max(0,Math.min(1,cfg.strength)):0;
    this.tone=toneAmount(cfg.tone);
    this.wetness=Number.isFinite(cfg.wetness)?Math.max(0,Math.min(1,cfg.wetness)):0;
  }
  process(inputs,outputs){
    const out=outputs[0],channels=inputs[0];
    if(!out?.[0])return true;
    const l=channels?.[0],r=channels?.[1]||l;
    if(this.level===0&&this.mode!==this.nextMode){this.model.reset();this.mode=this.nextMode;}
    if(this.mode==="off" || (!this.target && !this.level)) {
      for(const ch of out)ch.fill(0);
      return true;
    }
    const target=this.nextMode===this.mode?this.target:0,frames=out[0].length;
    for(let i=0;i<frames;i++) {
      this.level+=Math.max(-this.step,Math.min(this.step,target-this.level));
      const a=l?.[i]??0,b=r?.[i]??0;
      if(!Number.isFinite(a+b)||Math.max(Math.abs(a),Math.abs(b))>8) {
        this.faults++;
        if(out[1])out[1][i]=0;out[0][i]=0;
        continue;
      }
      this.model.sample(a,b,this.mode,this.level,this.wetness,this.tone);
      out[0][i]=this.model.outL;if(out[1])out[1][i]=this.model.outR;
    }
    this.count+=frames;
    if(this.count>=sampleRate*.25){
      this.port.postMessage({...this.model.report(),mode:this.mode,level:this.level,nonfinite:this.faults});
      this.count=0;
    }
    if(this.level===0&&target===0)this.model.reset();
    return true;
  }
}
registerProcessor("yurika-or-source",OrSourceProcessor);
