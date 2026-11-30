/* Deterministic DSP only. Shared by the worker, AudioWorklet and numerical tests. */
(() => {
  "use strict";
  const SHELLS=Object.freeze([
    {name:"K",count:2,radius:.7,delayMs:4,weight:.20},
    {name:"L",count:8,radius:1.3,delayMs:10,weight:.25},
    {name:"M",count:18,radius:2.1,delayMs:18,weight:.20},
    {name:"N",count:32,radius:3.0,delayMs:26,weight:.18},
    {name:"O",count:18,radius:4.0,delayMs:36,weight:.12},
    {name:"P",count:1,radius:5.0,delayMs:44,weight:.05}
  ].map(Object.freeze));
  const clamp=(x,a,b,d=0)=>Number.isFinite(Number(x))?Math.max(a,Math.min(b,Number(x))):d;
  const pow2=n=>2**Math.ceil(Math.log2(Math.max(1,n)));
  const HOP=256, GPU_BATCH=512, WET_DELAY=1024;
  // FIX31: keep the historical 1024-frame floor, but give 96 kHz WebGPU an extra
  // 512-frame transport lead. CPU and GPU share the same common-latency lane, so
  // fallback remains phase/time aligned.
  const transportDelay=(sampleRate)=>Number(sampleRate)>=88200?1536:WET_DELAY;
  const kernelLength=sr=>pow2(Math.ceil(clamp(sr,8000,192000,48000)*.080));
  const hrirLength=sr=>Math.ceil(clamp(sr,8000,192000,48000)*.008);
  const wetMix=amount=>clamp(amount,0,100,35)/100*.45;
  function directions(){
    const d=[];
    for(const el of [-45,0,45])for(let az=0;az<360;az+=45){
      const a=az*Math.PI/180,e=el*Math.PI/180;
      d.push({azimuth:az,elevation:el,x:Math.sin(a)*Math.cos(e),y:Math.sin(e),z:-Math.cos(a)*Math.cos(e)});
    }
    d.push({azimuth:0,elevation:90,x:0,y:1,z:0},{azimuth:0,elevation:-90,x:0,y:-1,z:0});
    return d;
  }
  function fractionalTap(a,t,v){
    const i=Math.floor(t),f=t-i;
    if(i>=0&&i<a.length)a[i]+=v*(1-f);
    if(i+1>=0&&i+1<a.length)a[i+1]+=v*f;
  }
  function makeParametricBank(sr=48000,profile={}){
    const dirs=directions(),length=hrirLength(sr),data=new Float32Array(dirs.length*2*length);
    // Extend the legacy headphone delay / shadow / pinna controls to directions.
    // This is explicitly an approximation, never labelled a measured HRTF.
    const itd=Math.max(.00045,clamp(profile.delaySeconds,0,.001,.00028)*1.6);
    const shadowHz=clamp(profile.lowpassHz,1800,10000,5200);
    for(let n=0;n<dirs.length;n++)for(let ear=0;ear<2;ear++){
      const dir=dirs[n],opposite=ear===0?Math.max(0,dir.x):Math.max(0,-dir.x);
      const delay=opposite*itd*sr,shadow=1-.48*opposite;
      const pole=Math.exp(-2*Math.PI*shadowHz/sr);
      const a=new Float32Array(length),diffuse=.20*opposite;
      fractionalTap(a,delay,shadow*(1-diffuse));
      for(let k=0;k<Math.min(length-4,Math.ceil(sr*.003));k++)
        fractionalTap(a,delay+k,shadow*diffuse*(1-pole)*pole**k);
      const rear=Math.max(0,dir.z),height=dir.y;
      fractionalTap(a,delay+sr*(.00016+.00008*rear),-.10*rear-.035*height);
      fractionalTap(a,delay+sr*.00038,.05*rear+.035*height);
      data.set(a,(n*2+ear)*length);
    }
    return {data,length,directions:dirs,source:"legacy-parametric-directional",personalized:false};
  }

  // FIX32: keep requested visual/orbit energy, but govern the acoustic HRTF motion.
  // Fast browser-native HRTF motion can audibly modulate the whole finished mix even
  // when interpolation is continuous. The governor only affects the reflection FIR.
  function acousticMotionSpeed(settings={},bankSource="") {
    const requested=clamp(settings.atomicSpeed,0,6,1);
    if(bankSource!=="browser-native-hrtf")return requested;
    if(requested<=1.5)return requested;
    // FIX33: both branches must meet at 1.75. FIX32 jumped from 2.0 to
    // 1.75 at the 2.5 boundary, reversing the acoustic motion on a slider tick.
    if(requested<=2.5)return 1.5+(requested-1.5)*.25;
    return Math.min(2.0,1.75+(requested-2.5)*.10);
  }
  // Integrate the previous rate up to a control change, then use the new rate.
  // Multiplying absolute context time by the latest speed moves the whole field
  // discontinuously after a long playback and sends a stopped field back to zero.
  class MotionClock {
    constructor(){this.time=null;this.phase=0;this.rate=0;}
    sample(seconds,rate){
      const time=Number(seconds);
      if(!Number.isFinite(time))return this.phase;
      if(this.time!==null)this.phase+=Math.max(0,time-this.time)*this.rate;
      this.time=time;this.rate=clamp(rate,0,6,0);
      return this.phase;
    }
  }
  function temporalKernelAlpha(settings={},bankSource="") {
    const requested=clamp(settings.atomicSpeed,0,6,1);
    if(bankSource!=="browser-native-hrtf"||requested<=0)return 1;
    if(requested<=1.5)return .78;
    if(requested<=2.5)return .58;
    // FIX49: fast native-HRTF motion was still changing roughly 4-5% of the
    // stabilized 4096-tap field per update on real playback. A smaller anchor
    // step keeps the same target trajectory but prevents the whole reflection
    // field from becoming a continuously audible phase/noise texture.
    return .28;
  }
  function temporalKernelSoftTargetPercent(settings={},bankSource="") {
    const requested=clamp(settings.atomicSpeed,0,6,1);
    if(bankSource!=="browser-native-hrtf"||requested<=2.5)return null;
    // FIX51: FIX50's hard 4% cap could force alpha down to ~0.07 on real playback,
    // leaving the audible FIR far behind a moving native-HRTF target. That tracking
    // debt then grew the raw delta (53% observed) and was heard as intermittent cuts.
    // Use a soft target instead: reduce unusually large steps, but never starve motion.
    // FIX58: FIX57 restored alpha near base at extreme native-HRTF motion (>3.5),
    // but real playback still showed raw FIR delta above 30% during bass-safe updates.
    // Give only that top-motion band a final 0.5-point tracking relief. Mid-high native
    // motion keeps the proven FIX51 8% target.
    return requested>3.5?9.5:8.0;
  }
  function temporalKernelMinAlpha(settings={},bankSource="") {
    const requested=clamp(settings.atomicSpeed,0,6,1);
    return bankSource==="browser-native-hrtf"&&requested>2.5?.18:null;
  }
  function stabilizeKernels(previous,next,length,settings={},bankSource="") {
    const baseAlpha=temporalKernelAlpha(settings,bankSource);
    const requested=clamp(settings.atomicSpeed,0,6,1),effective=acousticMotionSpeed(settings,bankSource);
    const softTargetPercent=temporalKernelSoftTargetPercent(settings,bankSource);
    const minAlpha=temporalKernelMinAlpha(settings,bankSource);
    if(!previous||previous.length!==next.kernels.length||baseAlpha>=.999){
      return {...next,temporal:{requestedMotion:requested,effectiveMotion:effective,alpha:baseAlpha,baseAlpha,softTargetPercent,minAlpha,softLimited:false,floorActive:false,rawDeltaPercent:0,stableDeltaPercent:0,anchored:false}};
    }
    let ref=0,raw=0;
    for(let i=0;i<next.kernels.length;i++){const a=previous[i],d=next.kernels[i]-a;ref+=a*a;raw+=d*d;}
    const rawDeltaPercent=100*Math.sqrt(raw/Math.max(1e-20,ref));
    let alpha=baseAlpha;
    if(Number.isFinite(softTargetPercent)&&softTargetPercent>0&&rawDeltaPercent>softTargetPercent){
      const desired=softTargetPercent/Math.max(1e-12,rawDeltaPercent);
      alpha=Math.min(baseAlpha,Math.max(Number.isFinite(minAlpha)?minAlpha:0,desired));
    }
    function blendAndNormalize(a){
      const blended=new Float32Array(next.kernels.length);
      for(let i=0;i<blended.length;i++)blended[i]=previous[i]+(next.kernels[i]-previous[i])*a;
      const normalized=normalizeKernels(blended,length);let stable=0;
      for(let i=0;i<normalized.kernels.length;i++){const d=normalized.kernels[i]-previous[i];stable+=d*d;}
      return {normalized,stableDeltaPercent:100*Math.sqrt(stable/Math.max(1e-20,ref))};
    }
    let pass=blendAndNormalize(alpha);
    // One gentle correction is allowed only while there is alpha headroom. Unlike
    // FIX50, normalization may never push alpha below the tracking floor.
    if(Number.isFinite(softTargetPercent)&&pass.stableDeltaPercent>softTargetPercent*1.08&&alpha>(minAlpha??0)+1e-6){
      alpha=Math.max(minAlpha??0,alpha*softTargetPercent/pass.stableDeltaPercent);
      pass=blendAndNormalize(alpha);
    }
    const softLimited=alpha<baseAlpha-1e-6;
    const floorActive=Number.isFinite(minAlpha)&&alpha<=minAlpha+1e-6&&softLimited;
    return {...pass.normalized,stereoEnabled:next.stereoEnabled,stereoSideGain:next.stereoSideGain,temporal:{requestedMotion:requested,effectiveMotion:effective,alpha,baseAlpha,softTargetPercent,minAlpha,softLimited,floorActive,rawDeltaPercent,stableDeltaPercent:pass.stableDeltaPercent,anchored:true}};
  }
  function objectsAt(seconds,settings={},bankDirs=directions(),sr=48000,composer=null,controlSeconds=seconds,pressure=0){
    const speed=clamp(settings.atomicSpeed,0,6,1),radius=clamp(settings.atomicRadius,0,100,50)/100;
    const height=clamp(settings.atomicElevation,0,100,65)/100;
    const width=clamp(settings.atomicStereoWidth,0,100,70)/100,depth=clamp(settings.atomicDepth,0,100,85)/100;
    const profile=String(settings.hrtfProfile||"natural");
    const entries=new Float32Array(79*16),positions=[];
    let index=0;
    SHELLS.forEach((shell,si)=>{
      for(let j=0;j<shell.count;j++,index++){
        const y0=1-2*(j+.5)/shell.count;
        const seed=j*Math.PI*(3-Math.sqrt(5))+si*.79;
        const phase=seed+seconds*speed*Math.PI/30*(si%2?-1:1)*(1+.09*si);
        const baseElevation=Math.asin(y0)*Math.min(1,height*1.35)+.17*height*Math.sin(phase*.71+si);
        const elevation0=clamp(baseElevation,-Math.PI/2,Math.PI/2);
        const elevation=Math.atan2(Math.sin(elevation0)*(1+height*.40),Math.cos(elevation0));
        const ce=Math.cos(elevation);
        const vx=Math.sin(phase)*ce*(.90+.28*width),vy=Math.sin(elevation),vz=-Math.cos(phase)*ce*(.85+.68*depth);
        const norm=Math.hypot(vx,vy,vz),x=vx/norm,y=vy/norm,z=vz/norm;
        // FIX30: continuous triangular interpolation on the embedded 45-degree HRTF grid.
        // The old nearest-three search was smooth inside a cell but changed membership
        // discontinuously at cell boundaries. With 79 moving sources that could make many
        // HRIR triplets change together and modulate the whole reflection field. The grid
        // interpolation below remains continuous across azimuth/elevation boundaries while
        // still using only three HRIRs per source.
        const az=((Math.atan2(x,-z)*180/Math.PI)%360+360)%360;
        const el=Math.asin(Math.max(-1,Math.min(1,y)))*180/Math.PI;
        const azCell=Math.floor(az/45)%8,azNext=(azCell+1)%8,fa=(az-azCell*45)/45;
        let ranks,weights;
        if(el>=45){
          const t=Math.min(1,(el-45)/45),base=16;
          ranks=[{i:base+azCell},{i:base+azNext},{i:24}];
          weights=[(1-t)*(1-fa),(1-t)*fa,t];
        }else if(el<=-45){
          const t=Math.min(1,(-45-el)/45),base=0;
          ranks=[{i:base+azCell},{i:base+azNext},{i:25}];
          weights=[(1-t)*(1-fa),(1-t)*fa,t];
        }else{
          const lowerEl=el<0?-45:0,lowerRing=el<0?0:8,upperRing=el<0?8:16;
          const fe=(el-lowerEl)/45;
          const A=lowerRing+azCell,B=lowerRing+azNext,C=upperRing+azCell,D=upperRing+azNext;
          if(fa+fe<=1){ranks=[{i:A},{i:B},{i:C}];weights=[1-fa-fe,fa,fe];}
          else{ranks=[{i:D},{i:C},{i:B}];weights=[fa+fe-1,1-fa,1-fe];}
        }
        const frontBias=profile==="front"?(.55+.45*Math.max(0,-z)):1;
        const w=shell.weight/shell.count*frontBias;
        const side=(index%2?1:-1)*(.26+.08*Math.sin(seed));
        const stereoL=.5+side,stereoR=.5-side;
        const delayMs=shell.delayMs*(profile==="near"?.82:1)+radius*(2+si*2.2);
        const base=index*16;
        entries[base]=delayMs*sr/1000;
        for(let k=0;k<3;k++){entries[base+1+k]=ranks[k].i;entries[base+4+k]=weights[k];}
        entries[base+7]=stereoL*w;entries[base+8]=stereoR*w;
        const positionRadius=shell.radius*(.65+.70*radius);
        positions.push({shell:shell.name,x:x*positionRadius,y:y*positionRadius,z:z*positionRadius,weight:w,azimuth:Math.atan2(x,-z)*180/Math.PI,elevation:Math.asin(y)*180/Math.PI});
      }
    });
    const objects={entries,positions,sampleRate:sr,spread:fieldSpread(positions),settings:{atomicStereoEnabled:settings.atomicStereoEnabled,atomicStereoWidth:settings.atomicStereoWidth}};
    if(composer)try{return composer.compose(objects,settings,controlSeconds,pressure);}
    catch(error){composer.stats.faults++;composer.stats.lastFault=String(error?.message||error);composer.reset("invalid-state-rollback");objects.nextgenError=composer.stats.lastFault;}
    return objects;
  }
  function fieldSpread(positions){
    let total=0,x=0,y=0,z=0,front=0,rear=0,up=0,down=0,minEl=90,maxEl=-90;
    for(const p of positions){
      const r=Math.hypot(p.x,p.y,p.z);if(!r)continue;const w=Number.isFinite(p.weight)?Math.max(0,p.weight):1;
      total+=w;x+=w*(p.x/r)**2;y+=w*(p.y/r)**2;z+=w*(p.z/r)**2;
      if(p.z<=0)front+=w;else rear+=w;if(p.y>=0)up+=w;else down+=w;
      minEl=Math.min(minEl,p.elevation);maxEl=Math.max(maxEl,p.elevation);
    }
    const scale=total?100/total:0;
    return {kind:"weighted virtual-source direction energy; not measured perceived width/depth/height",horizontalPercent:Math.sqrt(x*scale/100)*100,frontBackPercent:Math.sqrt(z*scale/100)*100,verticalPercent:Math.sqrt(y*scale/100)*100,frontPercent:front*scale,rearPercent:rear*scale,upperPercent:up*scale,lowerPercent:down*scale,elevationMinDeg:total?minEl:null,elevationMaxDeg:total?maxEl:null};
  }
  function finishKernels(kernels,length,settings={}){
    const stereo=settings.atomicStereoEnabled!==false,sideGain=stereo?1+.48*clamp(settings.atomicStereoWidth,0,100,70)/100:1;
    if(sideGain!==1)for(let input=0;input<2;input++)for(let tap=0;tap<length;tap++){
      const l=input*length+tap,r=(2+input)*length+tap,m=(kernels[l]+kernels[r])*.5,s=(kernels[l]-kernels[r])*.5*sideGain;
      kernels[l]=m+s;kernels[r]=m-s;
    }
    return {...normalizeKernels(kernels,length),stereoEnabled:stereo,stereoSideGain:sideGain};
  }
  function ctcParameters(settings={},sr=48000){
    const kind=settings.atomicOutputClass||"unknown",headphone=["headphone","iem","earbuds","remote-binaural","remote-headphone"].includes(kind);
    const speaker=["speaker","studio-monitor","laptop","tv","portable-speaker","remote-speaker"].includes(kind);
    const amount=clamp(settings.atomicCtcAmount,0,70,60)/100;
    const enabled=settings.atomicCtcEnabled===true&&speaker&&amount>0;
    const angle=clamp(settings.atomicSpeakerAngle,15,60,30)*Math.PI/180,distance=clamp(settings.atomicSpeakerDistance,.4,4,1.2),ear=.0875;
    const sx=Math.sin(angle)*distance,z=Math.cos(angle)*distance;
    const near=Math.hypot(sx-ear,z),far=Math.hypot(sx+ear,z),delayFrames=Math.max(1,Math.round((far-near)/343*sr));
    const gamma=clamp(near/far*.64,0,.64),feedback=enabled?amount*gamma:0;
    return {enabled,kind:"regularized causal cross-channel inverse / geometry model",outputClass:kind,amount,feedback,gamma,delayFrames,delayMs:delayFrames*1000/sr,cutoffHz:Math.min(3200,sr*.35),compensation:1+feedback*.40,measured:false,reason:enabled?"speaker-model-active":headphone?"headphones-do-not-have-acoustic-speaker-crosstalk":!speaker?"output-class-unknown":settings.atomicCtcEnabled!==true?"disabled":"zero-amount"};
  }
  class CrosstalkCancel{
    constructor(sr){this.sr=sr;this.capacity=pow2(Math.ceil(sr*.0012)+2);this.mask=this.capacity-1;this.lines=[new Float64Array(this.capacity),new Float64Array(this.capacity)];this.shadow=[0,0];this.position=0;this.feedback=0;this.target=0;this.delay=1;this.targetDelay=1;this.pole=Math.exp(-2*Math.PI*3200/sr);this.smooth=1-Math.exp(-1/(sr*.040));this.out=new Float64Array(2);this.fault=false;this.params=ctcParameters({},sr);}
    configure(settings){this.params=ctcParameters(settings,this.sr);this.target=this.fault?0:this.params.feedback;this.targetDelay=Math.min(this.capacity-2,this.params.delayFrames);}
    reset(){for(const a of this.lines)a.fill(0);this.shadow.fill(0);this.position=0;this.feedback=0;this.delay=this.targetDelay;this.fault=false;this.target=this.params.feedback;}
    healthy(){return Number.isFinite(this.shadow[0])&&Number.isFinite(this.shadow[1])&&Number.isFinite(this.feedback)&&Number.isFinite(this.delay);}
    process(l,r){
      if(!Number.isFinite(this.feedback)||!Number.isFinite(this.delay)){this.reset();this.fault=true;this.target=0;}
      this.feedback+=(this.target-this.feedback)*this.smooth;if(Math.abs(this.feedback-this.target)<1e-7)this.feedback=this.target;
      if(!this.feedback){this.out[0]=l;this.out[1]=r;return this.out;}
      this.delay+=(this.targetDelay-this.delay)*this.smooth;const d=Math.floor(this.delay),f=this.delay-d,i=(this.position-d)&this.mask,j=(i-1)&this.mask;
      const a=this.lines[0][i]*(1-f)+this.lines[0][j]*f,b=this.lines[1][i]*(1-f)+this.lines[1][j]*f,gain=1+this.feedback*.40;
      this.shadow[0]=(1-this.pole)*a+this.pole*this.shadow[0];this.shadow[1]=(1-this.pole)*b+this.pole*this.shadow[1];
      const yl=l*gain-this.feedback*this.shadow[1],yr=r*gain-this.feedback*this.shadow[0];
      if(!Number.isFinite(yl)||!Number.isFinite(yr)){this.reset();this.fault=true;this.target=0;this.out[0]=l;this.out[1]=r;return this.out;}
      this.lines[0][this.position]=yl;this.lines[1][this.position]=yr;this.position=(this.position+1)&this.mask;this.out[0]=yl;this.out[1]=yr;return this.out;
    }
  }
  function normalizeKernels(kernels,length){
    let bound=0;
    for(let ear=0;ear<2;ear++){
      let sum=0;for(let k=ear*2*length;k<(ear+1)*2*length;k++)sum+=Math.abs(kernels[k]);
      bound=Math.max(bound,sum);
    }
    const scale=bound>1?1/bound:1;
    for(let i=0;i<kernels.length;i++)kernels[i]*=scale;
    return {kernels,l1Bound:bound*scale,normalization:scale};
  }
  function buildKernels(bank,objects,length){
    const kernels=new Float32Array(4*length),hl=bank.length;
    for(let o=0;o<79;o++){
      const b=o*16,delay=objects.entries[b],di=Math.floor(delay),f=delay-di;
      for(let ear=0;ear<2;ear++)for(let input=0;input<2;input++){
        const coef=objects.entries[b+7+input],base=(ear*2+input)*length;
        const damping=objects.propagation?clamp(objects.entries[b+9],0,.95,0):0;
        const rate=objects.sampleRate||srForBank(bank),pole=damping>1e-8?Math.exp(-2*Math.PI*Math.min(rate*.40,20000*Math.pow(.08,damping))/rate):0;
        const reflection=objects.propagation?clamp(objects.entries[b+10],0,.15,0):0,reflectionDelay=objects.propagation?clamp(objects.entries[b+11],0,length,0):0;
        const reflected=reflection?kernels.subarray(base,base+length):null;
        let filtered=0;
        for(let tap=0;tap<hl&&di+tap<length;tap++){
          let h=0;
          for(let d=0;d<3;d++)h+=bank.data[(Math.round(objects.entries[b+1+d])*2+ear)*hl+tap]*objects.entries[b+4+d];
          if(pole){filtered=(1-pole)*h+pole*filtered;h=filtered;}
          const v=h*coef/(1+reflection);kernels[base+di+tap]+=v*(1-f);
          if(di+tap+1<length)kernels[base+di+tap+1]+=v*f;
          if(reflection)fractionalTap(reflected,delay+tap+reflectionDelay,v*reflection);
        }
      }
    }
    return finishKernels(kernels,length,objects.settings||{});
  }
  // FIX77: compute once per kernel publication (worker or non-worker host), NEVER
  // on the audio render thread. Actual composed 79-object entries + 2x2 FIR.
  // The FIR is a *linear reflection-field model*, not the final headphone output.
  function measureReflectionField(objects,kernels,length){
    const sr=objects.sampleRate||48000,entries=objects.entries;
    if(!(entries instanceof Float32Array)||entries.length<79*16||!(kernels instanceof Float32Array)||kernels.length!==4*length)throw Error("Invalid Atomic diagnostic inputs");
    let weight=0,weightedDelay=0,minDelay=Infinity,maxDelay=-Infinity,meanSq=0;
    const sources=[];
    for(let i=0;i<79;i++){
      const k=i*16,pos=objects.positions?.[i]||{},delayMs=entries[k]*1000/sr;
      const left=entries[k+7],right=entries[k+8],w=Math.max(0,Math.abs(left)+Math.abs(right));
      weight+=w;weightedDelay+=w*delayMs;meanSq+=w*delayMs*delayMs;
      minDelay=Math.min(minDelay,delayMs);maxDelay=Math.max(maxDelay,delayMs);
      sources.push({index:i+1,shell:pos.shell||null,azimuthDeg:pos.azimuth??null,elevationDeg:pos.elevation??null,
        x:pos.x??null,y:pos.y??null,z:pos.z??null,radius:Math.hypot(pos.x||0,pos.y||0,pos.z||0),
        firstReflectionDelayMs:delayMs,weight:pos.weight??null,leftInputGain:left,rightInputGain:right,
        hrtfIndices:[entries[k+1],entries[k+2],entries[k+3]].map(Math.round),
        hrtfWeights:[entries[k+4],entries[k+5],entries[k+6]],
        propagationDamping:objects.propagation?entries[k+9]:null,
        secondaryReflection:objects.propagation?entries[k+10]:null,
        secondaryDelayMs:objects.propagation?entries[k+11]*1000/sr:null});
    }
    const mean=weightedDelay/Math.max(1e-20,weight),spread=Math.sqrt(Math.max(0,meanSq/Math.max(1e-20,weight)-mean*mean));
    // Impulse responses for the same mono excitation L=R. Internal stereo
    // matrix is ordered [LL, LR, RL, RR], with N coefficients per route.
    const l=new Float64Array(length),r=new Float64Array(length);
    let sumL=0,sumR=0,sumLR=0,side=0,mid=0,firstActive=length,lastActive=0;
    let absolutePeak=0;
    for(let t=0;t<length;t++){
      const L=kernels[t]+kernels[length+t],R=kernels[2*length+t]+kernels[3*length+t];
      l[t]=L;r[t]=R;sumL+=L*L;sumR+=R*R;sumLR+=L*R;
      const m=(L+R)*.5,d=(L-R)*.5;mid+=m*m;side+=d*d;
      absolutePeak=Math.max(absolutePeak,Math.abs(L),Math.abs(R));
    }
    const threshold=absolutePeak*1e-4;
    let firstLeft=length,firstRight=length;
    for(let t=0;t<length;t++){
      if(Math.abs(l[t])>threshold)firstLeft=Math.min(firstLeft,t);
      if(Math.abs(r[t])>threshold)firstRight=Math.min(firstRight,t);
      if(Math.abs(l[t])>threshold||Math.abs(r[t])>threshold){firstActive=Math.min(firstActive,t);lastActive=t;}
    }
    const corr=sumL*sumR>1e-24?sumLR/Math.sqrt(sumL*sumR):null;
    const sideMidDb=mid>1e-24?10*Math.log10(Math.max(side,1e-24)/mid):null;
    const onsetDiff=firstLeft<length&&firstRight<length?firstRight-firstLeft:null;
    return {scope:"FIX77 generated 79-source positions, delays and final published reflection FIR at snapshot; not physical HRTF, listening quality or final CTC/crossfeed",sampleRate:sr,sourceCount:sources.length,
      requestedFirstDelayMs:{min:minDelay,max:maxDelay,weightedMean:mean,weightedStd:spread},
      impulse:{earCorrelationMono:corr,rightMinusLeftOnsetSamples:onsetDiff,rightMinusLeftOnsetMs:onsetDiff===null?null:onsetDiff*1000/sr,
        leftEnergy:sumL,rightEnergy:sumR,leftRightLevelDb:sumR>1e-24?10*Math.log10(sumL/sumR):null,sideMidDb,
        firstSignificantTapMs:firstActive<length?firstActive*1000/sr:null,lastSignificantTapMs:lastActive*1000/sr,
        independentEnergyFraction:(sumL+sumR)>1e-24?Math.max(0,Math.min(1,2*side/(sumL+sumR))):null},
      shellCounts:SHELLS.map(x=>({shell:x.name,count:sources.filter(y=>y.shell===x.name).length})),sources};
  }
  function srForBank(bank){return clamp(bank.sampleRate||bank.length/.008,8000,192000,48000);}
  class FFT{
    constructor(size){
      this.size=size;this.rev=new Uint32Array(size);this.cos=new Float64Array(size/2);this.sin=new Float64Array(size/2);
      const bits=Math.log2(size);
      for(let i=0;i<size;i++){let a=i,r=0;for(let j=0;j<bits;j++){r=(r<<1)|(a&1);a>>=1;}this.rev[i]=r;}
      for(let i=0;i<size/2;i++){this.cos[i]=Math.cos(2*Math.PI*i/size);this.sin[i]=Math.sin(2*Math.PI*i/size);}
    }
    transform(a,inverse=false){
      const n=this.size;
      for(let i=0;i<n;i++){const r=this.rev[i];if(r>i){const x=a[2*i],y=a[2*i+1];a[2*i]=a[2*r];a[2*i+1]=a[2*r+1];a[2*r]=x;a[2*r+1]=y;}}
      for(let len=2;len<=n;len*=2){const half=len/2,step=n/len;
        for(let base=0;base<n;base+=len)for(let j=0;j<half;j++){
          const k=j*step,c=this.cos[k],s=(inverse?1:-1)*this.sin[k],i=2*(base+j),v=2*(base+j+half);
          const re=a[v]*c-a[v+1]*s,im=a[v]*s+a[v+1]*c;
          a[v]=a[i]-re;a[v+1]=a[i+1]-im;a[i]+=re;a[i+1]+=im;
        }
      }
      if(inverse)for(let i=0;i<a.length;i++)a[i]/=n;
    }
  }
  // FIX53: fifth-order smootherstep for coefficient morphing.
  // Linear ramps are value-continuous but their slope starts/stops abruptly at
  // each FIR commit. With native HRTF phase/ITD differences that corner can be
  // heard as a faint moving grain even when no sample is dropped. Smootherstep
  // keeps value, velocity and acceleration continuous at both endpoints.
  function kernelMorphCurve(phase){
    const x=clamp(phase,0,1,1);
    return x*x*x*(x*(x*6-15)+10);
  }
  function compileKernels(kernels,length,hop=HOP){
    const n=hop*2,parts=Math.ceil(length/hop),fft=new FFT(n),a=new Float64Array(2*n),spectra=new Float32Array(4*parts*2*n);
    for(let row=0;row<4;row++)for(let p=0;p<parts;p++){
      a.fill(0);for(let j=0;j<hop;j++)a[j*2]=kernels[row*length+p*hop+j]||0;
      fft.transform(a);spectra.set(a,(row*parts+p)*2*n);
    }
    return {spectra,parts,hop,length};
  }
  class MatrixConvolver{
    constructor(length,hop=HOP){
      this.length=length;this.hop=hop;this.n=hop*2;this.parts=Math.ceil(length/hop);this.stride=this.n*2;this.fft=new FFT(this.n);
      this.history=new Float32Array(2*this.parts*this.stride);
      this.previous=[new Float32Array(hop),new Float32Array(hop)];
      this.a=new Float64Array(this.stride);this.accum=[new Float64Array(this.stride),new Float64Array(this.stride)];
      this.output=[new Float32Array(hop),new Float32Array(hop)];
      this.current=null;this.target=null;this.blend=1;this.fadeBlocks=1;this.position=0;this.version=0;
      this.split=Math.max(1,Math.floor(this.parts/2));this.prepared=false;
    }
    reset(){this.history.fill(0);for(const p of this.previous)p.fill(0);for(const y of this.accum)y.fill(0);this.position=0;this.prepared=false;this.preparedCurrent=null;this.preparedTarget=null;}
    validateSpectra(spectra){
      if(!(spectra instanceof Float32Array)||spectra.length!==4*this.parts*this.stride)throw Error("Invalid atomic FIR spectrum size");
      for(let i=0;i<spectra.length;i++)if(!Number.isFinite(spectra[i]))throw Error("Non-finite atomic FIR spectrum");
    }
    setSpectra(spectra,version=0,fadeBlocks=1,validated=false){
      if(!validated)this.validateSpectra(spectra);
      this.prepared=false;
      if(this.target&&this.blend<1){const t=kernelMorphCurve(this.blend),u=1-t,c=new Float32Array(this.current.length);for(let i=0;i<c.length;i++)c[i]=this.current[i]*u+this.target[i]*t;this.current=c;}
      else this.current=this.target||spectra;
      this.target=spectra;this.blend=this.current===spectra?1:0;this.fadeBlocks=Math.max(1,fadeBlocks);this.version=version;
    }
    _accumulate(first,last){
      const {parts,stride,position,preparedCurrent:current,preparedTarget:target,preparedBlend:t}=this;
      if(!target)return;
      const shaped=kernelMorphCurve(t),u=1-shaped,blend=t<1&&current!==target,history=this.history;
      for(let ear=0;ear<2;ear++){
        const y=this.accum[ear];
        for(let input=0;input<2;input++)for(let p=first;p<last;p++){
          const xbase=(input*parts+(position-p+parts)%parts)*stride,hbase=((ear*2+input)*parts+p)*stride;
          if(blend)for(let k=0;k<stride;k+=2){
            const hr=current[hbase+k]*u+target[hbase+k]*shaped,hi=current[hbase+k+1]*u+target[hbase+k+1]*shaped;
            const xr=history[xbase+k],xi=history[xbase+k+1];y[k]+=hr*xr-hi*xi;y[k+1]+=hr*xi+hi*xr;
          }
          else for(let k=0;k<stride;k+=2){
            const hr=target[hbase+k],hi=target[hbase+k+1],xr=history[xbase+k],xi=history[xbase+k+1];
            y[k]+=hr*xr-hi*xi;y[k+1]+=hr*xi+hi*xr;
          }
        }
      }
    }
    prepare(){
      if(this.prepared)return;
      for(const y of this.accum)y.fill(0);
      this.preparedCurrent=this.current;this.preparedTarget=this.target;
      this.preparedBlend=Math.min(1,this.blend+1/this.fadeBlocks);this.prepared=true;
      // Past partitions are already available before the current input hop ends.
      // The worklet evaluates half here and the rest in the following quantum.
      this._accumulate(1,this.split);
    }
    finish(l,r){
      if(!this.prepared)this.prepare();
      const {hop,n,parts,stride,position}=this;
      for(let input=0;input<2;input++){
        const x=input?r:l,a=this.a,prev=this.previous[input];a.fill(0);
        for(let i=0;i<hop;i++){a[i*2]=prev[i];a[(i+hop)*2]=x[i];prev[i]=x[i];}
        this.fft.transform(a);this.history.set(a,(input*parts+position)*stride);
      }
      this._accumulate(0,1);this._accumulate(this.split,parts);
      const t=this.blend=this.preparedBlend;
      for(let ear=0;ear<2;ear++){
        const y=this.accum[ear];
        this.fft.transform(y,true);for(let i=0;i<hop;i++)this.output[ear][i]=y[(i+hop)*2];
      }
      if(t===1)this.current=this.target;
      this.prepared=false;this.preparedCurrent=null;this.preparedTarget=null;
      this.position=(position+1)%parts;return this.output;
    }
    process(l,r){this.prepare();return this.finish(l,r);}
  }
  function correctionFIR(sr,settings={}){
    const size=1024,taps=257,center=128,a=new Float64Array(size*2),fft=new FFT(size);
    const gains=[clamp(settings.atomicFirBassDb,-3,3),clamp(settings.atomicFirMidDb,-3,3),clamp(settings.atomicFirAirDb,-3,3)];
    const preampDb=-Math.max(0,...gains),points=[80,1200,10000].map(x=>Math.min(x,sr*.45));
    for(let k=0;k<size;k++){
      const f=Math.max(1,Math.min(k,size-k)*sr/size);let g=gains[0];
      if(f>=points[2])g=gains[2];
      else for(let i=0;i<2;i++)if(f>=points[i]&&f<points[i+1]){const t=Math.log(f/points[i])/Math.log(points[i+1]/points[i]);g=gains[i]*(1-t)+gains[i+1]*t;break;}
      a[k*2]=10**((g+preampDb)/20);
    }
    fft.transform(a,true);const data=new Float32Array(taps);
    for(let k=0;k<taps;k++){const i=(k-center+size)%size,window=.5+.5*Math.cos(Math.PI*(k-center)/(center+1));data[k]=a[i*2]*window;}
    // Bound actual, windowed response, not just requested EQ gains.
    let peak=0;for(let k=0;k<=size/2;k++){let re=0,im=0;for(let j=0;j<taps;j++){re+=data[j]*Math.cos(2*Math.PI*k*j/size);im-=data[j]*Math.sin(2*Math.PI*k*j/size);}peak=Math.max(peak,Math.hypot(re,im));}
    if(peak>1)for(let i=0;i<taps;i++)data[i]/=peak;
    return {data,groupDelayFrames:center,preampDb,responsePeak:Math.min(1,peak),gainsDb:gains};
  }
  globalThis.YurikaAtomicCore=Object.freeze({SHELLS,HOP,GPU_BATCH,WET_DELAY,transportDelay,clamp,pow2,kernelLength,hrirLength,wetMix,directions,makeParametricBank,acousticMotionSpeed,MotionClock,temporalKernelAlpha,temporalKernelSoftTargetPercent,temporalKernelMinAlpha,stabilizeKernels,objectsAt,fieldSpread,finishKernels,measureReflectionField,ctcParameters,CrosstalkCancel,normalizeKernels,buildKernels,FFT,compileKernels,kernelMorphCurve,MatrixConvolver,correctionFIR});
})();
