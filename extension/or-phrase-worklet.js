"use strict";
// A silent observer. The ring itself is allocated on the host, then transferred.
// Freezing hands off ownership in O(1); it never copies ten seconds on the render thread.
class PhraseCapture extends AudioWorkletProcessor {
  constructor(){
    super(); this.data=null;this.used=this.pos=this.tick=this.samples=this.total=0;
    this.ea=this.eb=this.ab=this.pa=this.pb=this.bad=0;
    this.port.onmessage=({data:m})=>{
      if(m.type==="discard"){this.data=null;this.startFrame=0;return;}
      if(m.type==="arm"){
        this.data=m.pcm;this.capacity=this.data.length/4;this.pos=this.used=this.total=0;
        this.scope=m.scope;this.tick=this.samples=this.ea=this.eb=this.ab=this.pa=this.pb=this.bad=0;
        this.startFrame=null;
      }else if(m.type==="freeze"&&this.data) {
        if(this.used<Math.ceil(sampleRate*.3)){this.port.postMessage({type:"short"});return;}
        const pcm=this.data;this.data=null;this.port.onmessage=null;
        this.port.postMessage({type:"frozen",pcm,used:this.used,pos:this.pos,bad:this.bad,
          endFrame:this.startFrame+this.total,startFrame:this.startFrame+this.total-this.used},[pcm.buffer]);
      }
    };
  }
  process(inputs,outputs){
    const data=this.data,out=outputs[0];if(!data||!out?.length)return this.startFrame==null;
    const a=inputs[0],b=inputs[1],al=a?.[0],ar=a?.[1]||al,bl=b?.[0],br=b?.[1]||bl;
    if(this.startFrame===null)this.startFrame=currentFrame;
    const cap=this.capacity,n=out[0].length;
    for(let i=0;i<n;i++){
      let x=al?.[i]??0,y=ar?.[i]??0,u=bl?.[i]??0,v=br?.[i]??0;
      if(!Number.isFinite(x)){x=0;this.bad++;}if(!Number.isFinite(y)){y=0;this.bad++;}
      if(!Number.isFinite(u)){u=0;this.bad++;}if(!Number.isFinite(v)){v=0;this.bad++;}
      const j=this.pos;
      data[j]=x;data[cap+j]=y;data[2*cap+j]=u;data[3*cap+j]=v;
      this.ea+=x*x+y*y;this.eb+=u*u+v*v;this.ab+=x*u+y*v;
      this.pa=Math.max(this.pa,Math.abs(x),Math.abs(y));this.pb=Math.max(this.pb,Math.abs(u),Math.abs(v));
      if(++this.pos===cap)this.pos=0;
    }
    this.total+=n;this.used=Math.min(cap,this.used+n);this.tick+=n;this.samples+=n*2;
    if(this.tick>=sampleRate/4){
      const db=x=>x>1e-20?10*Math.log10(x):null;
      const match=this.eb>1e-20?Math.sqrt(this.ea/this.eb):0;
      const difference=this.scope!=="full"&&match>0?Math.max(0,this.ea+match*match*this.eb-2*match*this.ab)/this.ea:null;
      this.port.postMessage({type:"meter",seconds:this.used/sampleRate,atFrame:this.startFrame+this.total,
        beforeDb:db(this.ea/this.samples),afterDb:db(this.eb/this.samples),
        beforePeakDb:db(this.pa*this.pa),afterPeakDb:db(this.pb*this.pb),
        residualDb:difference===null?null:db(Math.max(1e-18,difference)),
        invalidSinceArm:this.bad});
      this.tick=this.samples=this.ea=this.eb=this.ab=this.pa=this.pb=0;
    }
    return !!this.data || this.startFrame==null;
  }
}
registerProcessor("yurika-or-phrase",PhraseCapture);
