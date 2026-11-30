import "./adaptive-v27.js";
import {HIDDEN, OUTPUT} from "./or-source-weights.mjs";

const TAU = 2 * Math.PI;
const clip = (x, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const N = 256, HOP = 128;
const voiceSettings = {voiceMaterialEnabled:true, voiceMaterialAmount:100};
const analyzeVoice = globalThis.YurikaAdaptiveV27.deriveVoiceMaterial;

// The window is decimated to roughly 8 kHz. All analysis is causal. The dry
// mix is never delayed to wait for a pitch or a tract estimate.
export class SourceAnalysis {
  constructor(rate) {
    this.rate = rate;
    this.decimation = Math.max(1, Math.round(rate / 8000));
    this.fs = rate / this.decimation;
    this.aa = 1 - Math.exp(-TAU * Math.min(3100, this.fs*.38) / rate);
    this.ring = new Float64Array(N);
    this.time = new Float64Array(N);
    this.re = new Float64Array(N);
    this.im = new Float64Array(N);
    this.window = new Float64Array(N);
    this.order = new Uint16Array(N);
    this.cos = new Float64Array(N/2);
    this.sin = new Float64Array(N/2);
    this.bands = new Float64Array(N/2);
    this.features = new Float64Array(16);
    this.hidden = new Float64Array(12);
    this.partials = new Float64Array(48);
    this.scores = new Float64Array(3);
    this.corr = new Float64Array(N);
    for (let i=0;i<N;i++) {
      this.window[i] = .5 - .5*Math.cos(TAU*i/(N-1));
      let v=i, j=0; for(let b=0;b<8;b++) { j=(j<<1)|(v&1); v>>=1; }
      this.order[i]=j;
    }
    for(let i=0;i<N/2;i++) {this.cos[i]=Math.cos(TAU*i/N); this.sin[i]=Math.sin(-TAU*i/N);}
    this.reset();
  }
  reset() {
    this.ring.fill(0);
    this.write=this.fill=this.div=this.since=0;
    this.pole1=this.pole2=this.pole3=0;
    this.eMid=this.eSide=this.leftTimesMid=this.diff=this.peak=this.prev=0;
    this.rms=this.previousRms=this.peakEnv=this.attack=this.decay=0;
    this.hz=this.lastHz=this.periodicity=this.stable=this.phase=0;
    this.center=this.voicePrior=this.vowelScore=this.pluckScore=0;
    this.f1=650; this.f2=1550; this.pan=1; this.age=100; this.fall=0; this.drift=0; this.lastCentroid=0; this.flux=0;
    this.features.fill(0); this.scores.fill(0); this.frames=0;
  }
  push(l,r) {
    const m=(l+r)*.5, side=(l-r)*.5, delta=m-this.prev;
    this.eMid+=m*m; this.eSide+=side*side; this.leftTimesMid+=l*m;
    this.diff+=delta*delta; this.peak=Math.max(this.peak,Math.abs(m)); this.prev=m;
    this.pole1+=this.aa*(m-this.pole1);
    this.pole2+=this.aa*(this.pole1-this.pole2);
    this.pole3+=this.aa*(this.pole2-this.pole3);
    if(++this.div<this.decimation) return false;
    this.div=0; this.ring[this.write]=this.pole3; this.write=(this.write+1)&255;
    this.fill=Math.min(N,this.fill+1);
    if(++this.since < HOP) return false;
    this.since=0;
    this.update();
    this.eMid=this.eSide=this.leftTimesMid=this.diff=this.peak=0;
    return true;
  }
  spectrum() {
    const re=this.re, im=this.im;
    let mean=0;
    for(let i=0;i<N;i++) {const x=this.ring[(i+this.write)&255];this.time[i]=x;mean+=x;}
    mean/=N;
    for(let i=0;i<N;i++){
      const j=this.order[i];
      re[j]=(this.time[i]-mean)*this.window[i]; im[j]=0; this.time[i]-=mean;
    }
    for(let len=2;len<=N;len*=2){
      const half=len/2, step=N/len;
      for(let i=0;i<N;i+=len)for(let k=0;k<half;k++){
        const a=i+k,b=a+half,w=k*step;
        const rr=re[b]*this.cos[w]-im[b]*this.sin[w], ii=re[b]*this.sin[w]+im[b]*this.cos[w];
        re[b]=re[a]-rr;im[b]=im[a]-ii;re[a]+=rr;im[a]+=ii;
      }
    }
    for(let k=0;k<N/2;k++) this.bands[k]=re[k]*re[k]+im[k]*im[k];
  }
  pitch() {
    const y=this.time, end=Math.min(128,Math.ceil(this.fs/74)), start=Math.max(3,Math.floor(this.fs/800));
    let best=0, peak=0;
    for(let d=start-1;d<=end+1;d++) {
      let xy=0, xx=0, yy=0;
      for(let i=end+1;i<N;i++){const a=y[i],b=y[i-d];xy+=a*b;xx+=a*a;yy+=b*b;}
      const c=xy/Math.sqrt(xx*yy+1e-24);this.corr[d]=c;
      if(d>=start&&d<=end&&c>peak){peak=c;best=d;}
    }
    if(peak<.58) {this.hz=0;this.periodicity=clip(peak);this.stable=0;this.lastHz=0;return;}
    for(let d=start;d<=end;d++) {
      if(this.corr[d]>=Math.max(.62,peak-.052)&&this.corr[d]>=this.corr[d-1]&&this.corr[d]>this.corr[d+1]){best=d;break;}
    }
    const a=this.corr[best-1],b=this.corr[best],c=this.corr[best+1];
    const offset=clip(.5*(a-c)/(a-2*b+c||1),-.5,.5);
    this.hz=this.fs/(best+offset); this.periodicity=clip(b);
    const same=this.lastHz>0 && Math.abs(Math.log2(this.hz/this.lastHz))<.13;
    this.drift=.83*this.drift+.17*(same?Math.min(1,Math.abs(Math.log2(this.hz/this.lastHz))*85):0);
    this.stable=same ? Math.min(1,this.stable+.42) : 0; this.lastHz=this.hz;
    // Demodulation against the tracked fundamental anchors the new source to the old one.
    const w=TAU*this.hz/this.fs, cw=Math.cos(w),sw=Math.sin(w);
    let cs=1,sn=0,q=0,p=0;
    for(let i=0;i<N;i++){const v=y[i]*this.window[i];q+=v*cs;p+=v*sn;const next=cs*cw-sn*sw;sn=sn*cw+cs*sw;cs=next;}
    this.phase=(Math.atan2(q,p)/TAU + (N-1)*this.hz/this.fs + 3*(1-this.aa)/this.aa*this.hz/this.rate)%1;
  }
  update() {
    const samples=HOP*this.decimation, sec=samples/this.rate;
    this.frames++;
    this.rms=Math.sqrt(this.eMid/samples);
    this.center=this.eMid/Math.max(1e-15,this.eMid+this.eSide);
    this.pan=clip(this.leftTimesMid/Math.max(1e-15,this.eMid),0,2);
    const ratio=(this.rms+.0002)/(this.previousRms+.0002);
    this.attack=clip(Math.log2(Math.max(1,ratio))/1.6);
    if(ratio>1.55 && this.rms>.003) {this.age=0;this.peakEnv=this.rms;}
    else this.age+=sec;
    this.peakEnv=Math.max(this.rms,this.peakEnv*Math.exp(-sec/1.4));
    this.decay=clip((1-this.rms/(this.peakEnv+.0001))*1.8);
    const gradual=ratio<.997&&ratio>.67;
    this.fall=clip(this.fall+(gradual?.22:ratio>1.024||ratio<=.67?-.46:-.09));
    this.previousRms=this.rms;
    if(this.fill<N||this.rms<.0012||this.center<.24) {
      this.hz=this.lastHz=this.periodicity=this.stable=this.vowelScore=this.pluckScore=this.voicePrior=0;
      this.features.fill(0);return;
    }
    this.spectrum(); this.pitch();
    const power=this.bands, bin=this.fs/N;
    let total=0,low=0,body=0,upper=0,top=0,largest=0;
    let f1p=0,f2p=0,idx1=0,idx2=0;
    for(let k=2;k<N/2-2;k++){
      const hz=k*bin,v=power[k],sum=v+.72*(power[k-1]+power[k+1])+.3*(power[k-2]+power[k+2]);
      total+=v; largest=Math.max(largest,v);
      if(hz<350)low+=v;else if(hz<1000)body+=v;else if(hz<2200)upper+=v;else top+=v;
      if(hz>=270&&hz<=1020&&sum>f1p){f1p=sum;idx1=k;}
      if(hz>=1050&&hz<=3000&&sum>f2p){f2p=sum;idx2=k;}
    }
    const den=Math.max(total,1e-15);
    this.f1=clip(idx1*bin,270,1020);this.f2=clip(idx2*bin,1050,3000);
    const fundamentalBin=Math.round(this.hz/bin);
    let fundamental=0;
    if(fundamentalBin>=2)for(let i=-1;i<=1;i++)fundamental+=power[fundamentalBin+i];
    const f=this.features;
    f[0]=this.periodicity; f[1]=Math.sqrt(low/den);f[2]=Math.sqrt(body/den);
    f[3]=Math.sqrt(upper/den);f[4]=Math.sqrt(top/den);
    f[5]=Math.sqrt(fundamental/den);f[6]=clip(1-largest/den); f[7]=this.decay;
    f[8]=this.age<.8 ? Math.exp(-this.age/.38) : 0;
    // A vowel envelope often rises again around a tract resonance. Smooth harmonic
    // roll-off alone (e.g. bowed string or flute) is weak evidence of a vowel.
    const count=this.hz>0?Math.min(47,Math.floor(.44*this.fs/this.hz)):0;
    for(let h=1;h<=count;h++){
      const k=Math.round(h*this.hz/bin);
      this.partials[h]=Math.sqrt(power[k-1]+power[k]+power[k+1])*h;
    }
    let prominence=0;
    for(let h=2;h<count;h++){
      if(h*this.hz<800 || h*this.hz>3000)continue;
      const v=this.partials[h], left=this.partials[h-1],right=this.partials[h+1];
      if(v<Math.sqrt(den)*.09 || v<left || v<right)continue;
      prominence=Math.max(prominence,(v-Math.sqrt(left*right))/(v+1e-10));
    }
    f[9]=clip(prominence);
    f[10]=this.fall; f[11]=clip((1-ratio)*8); f[12]=this.drift;
    f[13]=clip(Math.log2(Math.max(75,this.hz)/75)/3.3);
    let centroid=0,entropy=0;
    for(let k=2;k<N/2-2;k++){
      const share=power[k]/den;centroid+=share*k*bin;
      if(share>1e-8)entropy-=share*Math.log(share);
    }
    this.flux=.73*this.flux+.27*clip(Math.abs(centroid-this.lastCentroid)/210);
    this.lastCentroid=centroid;f[14]=this.flux;f[15]=clip(entropy/4.2);
    const voice=analyzeVoice({speechRatio:(body+upper)/den,breathRatio:top/den,
      speechStability:this.stable,rms:this.rms,crest:this.peak/this.rms,
      zcr:Math.min(1,Math.sqrt(this.diff/(this.eMid+1e-15))*.24),discontinuity:this.attack},voiceSettings);
    this.voicePrior=voice.voiceConfidence;
    for(let h=0;h<this.hidden.length;h++){
      const row=HIDDEN[h];let v=row[0];for(let i=0;i<f.length;i++)v+=row[i+1]*(2*f[i]-1);
      this.hidden[h]=Math.tanh(v);
    }
    let largestScore=-Infinity;
    for(let j=0;j<3;j++){
      const row=OUTPUT[j];let v=row[0];for(let i=0;i<this.hidden.length;i++)v+=row[i+1]*this.hidden[i];
      this.scores[j]=v;largestScore=Math.max(largestScore,v);
    }
    let sum=0;
    for(let i=0;i<3;i++){this.scores[i]=Math.exp(this.scores[i]-largestScore);sum+=this.scores[i];}
    this.vowelScore=this.scores[1]/sum;this.pluckScore=this.scores[2]/sum;
  }
}

class Resonance {
  constructor(rate) {this.rate=rate;this.y1=this.y2=this.x1=this.x2=0;this.tune(400,100);}
  tune(hz,width) {
    const r=Math.exp(-Math.PI*width/this.rate);
    this.a=2*r*Math.cos(TAU*hz/this.rate);this.b=-r*r;this.k=(1-r*r)*.5;
  }
  process(x) {
    const y=this.k*(x-this.x2)+this.a*this.y1+this.b*this.y2;
    this.x2=this.x1;this.x1=x;this.y2=this.y1;this.y1=y;return y;
  }
  reset(){this.y1=this.y2=this.x1=this.x2=0;}
}

// Band-limited Rosenberg-style glottal flow and its radiated derivative. Keep
// headroom above the twelfth harmonic at the top of the allowed singing range.
function makeGlottis(open) {
  const size=512, flow=new Float64Array(size),table=new Float64Array(size+1);
  const rise=.64*open;
  for(let i=0;i<size;i++) {
    const t=i/size;
    flow[i]=t<rise?.5*(1-Math.cos(Math.PI*t/rise)):t<open?Math.cos(.5*Math.PI*(t-rise)/(open-rise)):0;
  }
  for(let h=1;h<=12;h++) {
    let a=0,b=0; const w=TAU*h/size;
    for(let i=0;i<size;i++){a+=flow[i]*Math.cos(w*i);b+=flow[i]*Math.sin(w*i);}
    for(let i=0;i<size;i++){
      const c=Math.cos(w*i),s=Math.sin(w*i);
      table[i]+=(a*c+b*s+.26*h*(b*c-a*s))/size;
    }
  }
  // Align fundamental phase to the incoming demodulated sine.
  let q=0,p=0,energy=0;
  for(let i=0;i<size;i++){q+=table[i]*Math.cos(TAU*i/size);p+=table[i]*Math.sin(TAU*i/size);energy+=table[i]**2;}
  const shift=Math.round(size*Math.atan2(q,p)/TAU),rms=Math.sqrt(energy/size);
  const out=new Float64Array(size+1);
  for(let i=0;i<size;i++)out[i]=table[(i-shift+size)&511]/rms;
  out[size]=out[0];return out;
}
const soft=makeGlottis(.76),firm=makeGlottis(.58);

export const toneAmount = name => name==="clear"?1:name==="soft"?-.72:0;

export class SourceResonator {
  constructor(rate) {
    this.rate=rate;this.analysis=new SourceAnalysis(rate);
    this.form1=new Resonance(rate);this.form2=new Resonance(rate);
    this.wood=new Resonance(rate);this.wood.tune(275,125);
    this.box=new Resonance(rate);this.box.tune(520,175);
    this.mouth=new Resonance(rate);this.mouth.tune(2250,1200);
    this.string=new Float64Array(Math.ceil(rate/65)+4);
    this.fast=1-Math.exp(-1/(.006*rate));this.release=1-Math.exp(-1/(.014*rate));
    this.ramp=1-Math.exp(-1/(.012*rate));this.deltaSlew=1-Math.exp(-1/(.003*rate));
    this.hissFast=1-Math.exp(-1/(.0018*rate));this.hissSlow=1-Math.exp(-1/(.012*rate));
    this.presencePole=1-Math.exp(-TAU*1800/rate);
    this.filmDrain=Math.exp(-1/(.013*rate));
    this.reset();
  }
  reset() {
    this.analysis.reset();this.string.fill(0);this.pos=this.yPrev=0;
    for(const r of [this.form1,this.form2,this.wood,this.box,this.mouth])r.reset();
    this.phase=this.step=this.goalStep=this.phasePull=0;
    this.voice=this.pluck=this.voiceGoal=this.pluckGoal=this.env=this.last=0;
    this.period=this.goalPeriod=this.rate/220;this.damp=.97;this.shape=.5;this.pan=this.panGoal=1;
    this.f1=650;this.f2=1550;this.film=0;this.motion=0;this.oralPulse=0;this.quietTime=1;this.wasClosed=false;
    this.lastVoiceAge=2;this.oralEvents=0;this.lastMaterial="待機";this.smoothedMouth=0;
    this.lowPresence=this.upperEnv=this.tone=0;
    this.outL=this.outR=0;this.voiceSamples=this.pluckSamples=0;
    this.energyIn=this.energyAdd=this.energyMouth=0;this.maxAdd=0;this.steps=0;
  }
  control(mode) {
    const a=this.analysis;
    const trust=clip((a.periodicity-.72)/.22)*a.stable*clip((a.center-.30)/.53)*clip((a.rms-.0015)/.007);
    const tractEvidence=clip((a.features[9]-.07)/.29)*clip((a.features[3]-.045)/.10);
    const threshold=mode==="auto"?.82:.52;
    const vc=clip((a.vowelScore-threshold)/(1-threshold))*clip((a.voicePrior-.12)/.42)*tractEvidence;
    const pc=clip((a.pluckScore-threshold)/(1-threshold))*clip((a.decay-.015)/.19)*clip((a.fall-.12)/.52)
      *(a.age<1.2?1:0);
    this.voiceGoal=(mode==="voice"||mode==="auto")&&vc>0&&(mode!=="auto"||vc>=pc) ? trust*vc : 0;
    this.pluckGoal=(mode==="pluck"||mode==="auto")&&pc>0&&(mode!=="auto"||pc>vc) ? trust*pc : 0;
    this.lastMaterial=this.voiceGoal>.05?"母音":this.pluckGoal>.05?"撥弦の減衰":a.rms<.0015?"微小・無音":
      a.center<.30?"左右不一致":!a.hz||a.periodicity<.72?"周期不明":a.stable<.8?"音程を確認中":"対象音の証拠不足";
    if(this.voiceGoal>.08)this.lastVoiceAge=0;
    this.panGoal=a.pan;
    if(a.hz>0 && trust>.1){
      this.goalStep=a.hz/this.rate;
      let error=a.phase-this.phase;error-=Math.round(error);
      this.phasePull=clip(error,-.3,.3)/(HOP*a.decimation);
      if(this.voice<.001 && this.pluck<.001){this.phase=a.phase-Math.floor(a.phase);this.phasePull=0;this.step=this.goalStep;}
      this.goalPeriod=clip(this.rate/a.hz-.5,3,this.string.length-2);
    } else this.phasePull=0;
    if(this.voiceGoal>.015){
      this.f1+=.38*(a.f1-this.f1);this.f2+=.34*(a.f2-this.f2);
      this.form1.tune(this.f1,105+this.f1*.09);this.form2.tune(this.f2,155+this.f2*.07);
      this.shape=clip(.28+.72*a.features[3]);
    }
    this.damp=.966-.09*a.decay;
  }
  sample(l,r,mode,strength,wetness,tone=0) {
    const m=(l+r)*.5;
    if(this.analysis.push(l,r)) this.control(mode);
    this.voice+=(this.voiceGoal-this.voice)*this.ramp;
    this.pluck+=(this.pluckGoal-this.pluck)*this.ramp;
    this.pan+=(this.panGoal-this.pan)*this.ramp;
    const level=Math.abs(m);
    this.env+=(level-this.env)*(level>this.env?this.fast:this.release);
    this.step+=(this.goalStep-this.step)*this.deltaSlew;
    this.phase+=this.step+this.phasePull;this.phase-=Math.floor(this.phase);
    const delta=m-this.last;this.last=m;
    const slope=Math.abs(delta)*(this.rate/48000);
    this.motion+=(slope-this.motion)*(slope>this.motion?this.hissFast:this.hissSlow);
    const consonantGuard=1-clip((this.motion/(this.env+.0003)-.27)/.55);
    this.lastVoiceAge+=1/this.rate;
    let vocal=0,wood=0,oral=0;
    if(this.voice>.0001 || this.voiceGoal>0) {
      const t=this.phase*512,i=Math.floor(t),f=t-i;
      const a=soft[i]+(soft[i+1]-soft[i])*f,b=firm[i]+(firm[i+1]-firm[i])*f;
      const glottis=(a+(b-a)*this.shape)*this.env;
      vocal=(.23*glottis+1.65*this.form1.process(glottis)+1.2*this.form2.process(glottis))*.40;
    }
    // A fractional delay with a lossy reflection models a string; a band-limited
    // change in the input drives it. Never retrigger a synthetic note on a timer.
    this.period+=(this.goalPeriod-this.period)*this.deltaSlew;
    if(this.pluck>.0001 || this.pluckGoal>0) {
      const len=this.string.length;
      let read=this.pos-this.period;if(read<0)read+=len;
      const i=Math.floor(read),s=this.string[i]+(this.string[(i+1)%len]-this.string[i])*(read-i);
      const bridge=(s+this.yPrev)*.5;this.yPrev=s;
      this.string[this.pos]=this.damp*bridge+.13*m+.44*delta;
      wood=.27*bridge+.80*this.wood.process(bridge)+.54*this.box.process(bridge);
    }else {this.string[this.pos]=0;this.yPrev=0;}
    if(++this.pos===this.string.length)this.pos=0;
    // Adhesive lip film loads during a short closure and relaxes on release.
    // Its excitation comes from the actual opening. No free-running click/noise source.
    this.smoothedMouth+=(wetness-this.smoothedMouth)*this.ramp;
    if(this.smoothedMouth>.0001 && (mode==="voice"||mode==="auto") && this.lastVoiceAge<.24) {
      const closed=this.env<Math.max(.002,this.analysis.peakEnv*.12);
      if(closed){
        this.quietTime+=1/this.rate;
        this.film+=this.fast*.13*(1-this.film);
        if(this.quietTime>.010)this.wasClosed=true;
      }else{
        if(this.wasClosed&&this.quietTime<.22){
          this.oralPulse=this.film*this.smoothedMouth; this.oralEvents++;
        }
        this.wasClosed=false;this.quietTime=0;this.film*=this.filmDrain;
      }
      this.oralPulse*=this.filmDrain;
      oral=this.oralPulse*this.mouth.process(delta)*.22;
    }else{this.film=this.oralPulse=0;this.wasClosed=false;this.quietTime=0;}
    // Keep the phase and articulation of partials already present in the recording.
    // A small parallel presence shelf shares the material envelope with the physical
    // model. It fades out on bright content; sibilants retain the fast guard above.
    this.lowPresence+=this.presencePole*(m-this.lowPresence);
    const upper=m-this.lowPresence;
    this.upperEnv+=(Math.abs(upper)-this.upperEnv)*this.release;
    this.tone+=(tone-this.tone)*this.ramp;
    const upperShare=this.upperEnv/(this.env+.0003);
    const toneGuard=this.tone>=0?clip((.56-upperShare)/.33):clip((upperShare-.025)/.12);
    const detail=upper*this.tone*toneGuard;
    const body=consonantGuard*(this.voice*(.52*vocal+.84*detail)+this.pluck*(.22*wood+.92*detail));
    const room=Math.max(0,.997-Math.max(Math.abs(l),Math.abs(r)));
    const limit=Math.min(.10,.55*this.env,room/Math.max(1,this.pan,2-this.pan));
    const add=(l||r)?clip(strength*(body+oral),-limit,limit):0;
    this.outL=add*this.pan;this.outR=add*(2-this.pan);
    this.steps++;this.voiceSamples+=Number(this.voice>.05);this.pluckSamples+=Number(this.pluck>.05);
    this.energyIn+=m*m;this.energyAdd+=add*add;this.energyMouth+=(strength*oral)**2;
    this.maxAdd=Math.max(this.maxAdd,Math.abs(add));
  }
  report() {
    const a=this.analysis;
    const out={reason:this.lastMaterial, pitchHz:a.hz||null,periodicity:a.periodicity,
      voiceScore:a.vowelScore,pluckScore:a.pluckScore,voiceMix:this.voice,pluckMix:this.pluck,
      formant1Hz:this.voice>.02?this.f1:null,formant2Hz:this.voice>.02?this.f2:null,
      voiceFraction:this.voiceSamples/Math.max(1,this.steps),pluckFraction:this.pluckSamples/Math.max(1,this.steps),
      addedRelativeDb:this.energyIn>1e-15&&this.energyAdd>1e-20?10*Math.log10(this.energyAdd/this.energyIn):null,
      oralDriveRelativeDb:this.energyIn>1e-15&&this.energyMouth>1e-20?10*Math.log10(this.energyMouth/this.energyIn):null,
      oralReleases:this.oralEvents,peakAdded:this.maxAdd};
    this.energyIn=this.energyAdd=this.energyMouth=this.maxAdd=this.steps=this.voiceSamples=this.pluckSamples=0;
    return out;
  }
}
