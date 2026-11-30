/* FIX69: Au-79 state deltas, not a second audio/HRTF renderer. CPU/Worker shared. */
(() => {
  "use strict";
  const COUNT=79, STRIDE=16, COUNTS=Object.freeze([2,8,18,32,18,1]);
  const finite=(x,a,b,d)=>typeof x==="number"&&Number.isFinite(x)?Math.max(a,Math.min(b,x)):d;
  const DEFAULTS=Object.freeze({
    atomicNgEnabled:false,atomicNgClarityEnabled:true,atomicNgClarity:75,atomicNgPhysicalEnabled:true,atomicNgMacroEnabled:true,atomicNgMonitorEnabled:true,
    atomicNgTier:"auto",atomicNgDistance:1,atomicNgAir:55,atomicNgOcclusion:0,atomicNgTransmission:35,
    atomicNgDiffraction:25,atomicNgReflection:30,atomicNgRoom:50,atomicNgPortal:100,
    atomicNgDepth:55,atomicNgZones:45,atomicNgHalo:35,atomicNgAlignment:50,
    atomicNgBass:0,atomicNgCrossover:80,atomicNgLowDb:0,atomicNgMidDb:0,atomicNgHighDb:0
  });
  const KEYS=Object.freeze(Object.keys(DEFAULTS));
  function sanitize(raw={}){
    raw=raw&&typeof raw==="object"?raw:{};
    const s={...DEFAULTS};
    for(const key of KEYS){
      if(typeof s[key]==="boolean")s[key]=key==="atomicNgEnabled"?raw[key]===true:raw[key]!==false;
      else if(key==="atomicNgTier")s[key]=["auto","0","1","2","3"].includes(String(raw[key]))?String(raw[key]):"auto";
      else if(key==="atomicNgDistance")s[key]=finite(raw[key],.5,4,s[key]);
      else if(key==="atomicNgCrossover")s[key]=finite(raw[key],70,100,s[key]);
      else if(key.endsWith("Db"))s[key]=finite(raw[key],-3,3,s[key]);
      else s[key]=finite(raw[key],0,100,s[key]);
    }
    return s;
  }
  function tierFor(sr,requested="auto",pressure=0){
    const baseline=sr>=176400?1:sr>=88200?2:3;
    const requestedTier=requested==="auto"?baseline:finite(Number(requested),0,3,baseline);
    // 96/192 kHz never auto-promote; explicit tiers are still bounded by rate.
    const cap=sr>=176400?1:sr>=88200?2:3;
    return Math.max(requestedTier===0?0:1,Math.min(cap,requestedTier)-Math.min(2,Math.floor(finite(pressure,0,3,0))));
  }
  const anchors=Object.freeze([[-30,0,1.5],[0,0,1.5],[30,0,1.5],[-90,0,1.5],[90,0,1.5],[-150,0,1.6],[150,0,1.6],[-30,45,1.7],[30,45,1.7],[-150,45,1.7],[150,45,1.7]].map(([az,el,distance])=>{
    const a=az*Math.PI/180,e=el*Math.PI/180;return Object.freeze({x:Math.sin(a)*Math.cos(e),y:Math.sin(e),z:-Math.cos(a)*Math.cos(e),distance});
  }));
  function interpolate(entries,b,x,y,z){
    const az=(Math.atan2(x,-z)*180/Math.PI+360)%360,el=Math.asin(finite(y,-1,1,0))*180/Math.PI;
    const cell=Math.floor(az/45)%8,next=(cell+1)%8,fa=(az-cell*45)/45;
    let a,c,d,wa,wc,wd;
    if(el>=45||el<=-45){const top=el>=45,base=top?16:0,t=finite((Math.abs(el)-45)/45,0,1,0);a=base+cell;c=base+next;d=top?24:25;wa=(1-t)*(1-fa);wc=(1-t)*fa;wd=t;}
    else {const lo=el<0?0:8,hi=lo+8,fe=(el-(el<0?-45:0))/45;
      if(fa+fe<=1){a=lo+cell;c=lo+next;d=hi+cell;wa=1-fa-fe;wc=fa;wd=fe;}
      else{a=hi+next;c=hi+cell;d=lo+next;wa=fa+fe-1;wc=1-fa;wd=1-fe;}
    }
    entries[b+1]=a;entries[b+2]=c;entries[b+3]=d;entries[b+4]=wa;entries[b+5]=wc;entries[b+6]=wd;
  }
  const floats=Object.freeze(["directionX","directionY","directionZ","gain","weight","radius","delay","damping","reflection","reflectionDelay","diffusion","distance","anchorWeightA","anchorWeightB"]);
  function makeState(){const state={entries:new Float32Array(COUNT*STRIDE),anchorA:new Uint8Array(COUNT),anchorB:new Uint8Array(COUNT),ring:new Uint8Array(COUNT),zone:new Uint8Array(COUNT)};for(const k of floats)state[k]=new Float32Array(COUNT);return state;}
  function percentile(values,p){if(!values.length)return null;const a=values.slice().sort((a,b)=>a-b);return a[Math.min(a.length-1,Math.ceil(p*a.length)-1)];}
  class Composer{
    constructor(sr=48000){
      this.sr=finite(sr,8000,192000,48000);this.buffers=[makeState(),makeState()];this.active=0;
      this.dirty=new Uint32Array(3);this.shell=new Uint8Array(COUNT);this.dirtyShells=0;
      let i=0;for(let k=0;k<COUNTS.length;k++)for(let j=0;j<COUNTS[k];j++)this.shell[i++]=k;
      this.sourceOverrides=new Map();this.previousBase=new Float32Array(COUNT*STRIDE);this.requestDirection=new Float32Array(COUNT*3);
      this.committedDirection=new Float32Array(COUNT*3);this.lastDirectionAt=new Float64Array(COUNT);this.directionPendingAt=new Float64Array(COUNT);this.directionPendingAt.fill(-1);
      this.residual=new Float32Array(COUNT);this.needs=new Uint8Array(COUNT);this.initialized=false;this.lastTime=null;this.lastKey="";this.config=sanitize();this.tier=0;this.force=true;
      this.times=new Float64Array(128);this.timeCount=0;this.timeCursor=0;this.stats={epochId:0,statePublishes:0,dirtySourceCount:0,dirtyShellCount:0,cacheHits:0,cacheMisses:0,directionCommits:0,directionDefers:0,residualFlushes:0,resets:0,downgrades:0,faults:0,lastFault:null,pressure:0,composerTimeMs:null};
    }
    markGlobal(){this.dirty[0]=0xffffffff;this.dirty[1]=0xffffffff;this.dirty[2]=0x7fff;this.force=true;}
    markSource(i){if(Number.isInteger(i)&&i>=0&&i<COUNT)this.dirty[i>>>5]|=1<<(i&31);}
    markShell(k){if(!Number.isInteger(k)||k<0||k>5)return;for(let i=0;i<COUNT;i++)if(this.shell[i]===k)this.markSource(i);}
    setSource(i,patch){
      if(!Number.isInteger(i)||i<0||i>=COUNT)throw RangeError("source ID must be 0..78");
      if(patch===null)this.sourceOverrides.delete(i);
      else {const v={};for(const key of ["distance","occlusion","transmission"])if(Object.hasOwn(patch||{},key))v[key]=finite(patch[key],key==="distance"?.1:0,key==="distance"?24:1,key==="distance"?1:0);this.sourceOverrides.set(i,{...this.sourceOverrides.get(i),...v});}
      this.markSource(i);
    }
    reset(reason="explicit"){
      this.initialized=false;this.lastTime=null;this.force=true;this.residual.fill(0);this.directionPendingAt.fill(-1);this.dirty.fill(0);this.stats.resets++;this.stats.resetReason=String(reason);
    }
    configure(raw,pressure=0){
      const s=sanitize(raw),tier=tierFor(this.sr,s.atomicNgTier,pressure),key=KEYS.filter(k=>!k.startsWith("atomicNgClarity")).map(k=>s[k]).join("|")+"|"+tier;
      if(key!==this.lastKey){if(this.tier>tier)this.stats.downgrades++;this.lastKey=key;this.config=s;this.tier=tier;this.markGlobal();}
      this.stats.pressure=finite(pressure,0,3,0);return s;
    }
    compose(objects,raw={},seconds=0,pressure=0){
      const s=this.configure(raw,pressure);
      if(!s.atomicNgEnabled||this.tier===0){this.initialized=false;return objects;}
      const started=typeof performance!=="undefined"&&performance.now?performance.now():null;
      if(!objects?.entries||objects.entries.length!==COUNT*STRIDE||objects.positions?.length!==COUNT)throw Error("invalid Au-79 source state");
      const now=finite(seconds,0,1e12,this.lastTime??0);
      if(this.lastTime!==null&&(now<this.lastTime||now-this.lastTime>2))this.reset("clock-discontinuity");
      const dt=this.lastTime===null?.25:Math.max(0,Math.min(.5,now-this.lastTime));
      const fast=1-Math.exp(-dt/.035),medium=1-Math.exp(-dt/.12),slow=1-Math.exp(-dt/.45);
      const previous=this.buffers[this.active],target=this.buffers[1-this.active];target.entries.set(previous.entries);
      for(const k of floats)target[k].set(previous[k]);
      for(const k of ["anchorA","anchorB","ring","zone"])target[k].set(previous[k]);
      const maxDelay=globalThis.YurikaAtomicCore.kernelLength(this.sr)-globalThis.YurikaAtomicCore.hrirLength(this.sr)-2;
      let changed=0,shellMask=0,modified=false;
      for(let i=0;i<COUNT;i++){
        const b=i*STRIDE,p=objects.positions[i],bit=1<<(i&31),word=i>>>5;
        const radius=Math.hypot(p.x,p.y,p.z);
        if(!Number.isFinite(radius)||radius<=0)throw Error("invalid source geometry");
        for(let k=0;k<9;k++)if(!Number.isFinite(objects.entries[b+k]))throw Error("non-finite source state");
        let baseChanged=!this.initialized;for(let k=0;k<9&&!baseChanged;k++)if(objects.entries[b+k]!==this.previousBase[b+k])baseChanged=true;
        const pending=this.initialized&&this.directionPendingAt[i]>=0;
        // Remaining smoothing debt is processed even when the geometry is stationary.
        if(!this.force&&!baseChanged&&!pending&&!this.needs[i]&&!(this.dirty[word]&bit)){
          this.stats.cacheHits++;p.x=previous.directionX[i]*radius;p.y=previous.directionY[i]*radius;p.z=previous.directionZ[i]*radius;p.azimuth=Math.atan2(previous.directionX[i],-previous.directionZ[i])*180/Math.PI;p.elevation=Math.asin(previous.directionY[i])*180/Math.PI;continue;
        }
        this.dirty[word]|=bit;changed++;shellMask|=1<<this.shell[i];this.stats.cacheMisses++;
        let x=p.x/radius,y=p.y/radius,z=p.z/radius;
        const ring=radius<1.6?0:radius<3.5?1:2;target.ring[i]=ring;
        const zone=y>.55?4:ring===2&&Math.abs(z)>=Math.abs(x)?5:Math.abs(x)>Math.abs(z)?(x<0?2:3):(z<0?0:1);target.zone[i]=zone;
        const centerGuard=z<0?1-finite(Math.abs(x)/.32,0,1,1):0;
        const sizeGuard=1-.9*centerGuard,over=this.sourceOverrides.get(i);
        const dist=s.atomicNgPhysicalEnabled?finite(over?.distance,.1,24,radius*s.atomicNgDistance):radius;
        const occ=s.atomicNgPhysicalEnabled?finite(over?.occlusion,0,1,s.atomicNgOcclusion/100):0;
        const transmission=this.tier>=2?finite(over?.transmission,0,1,s.atomicNgTransmission/100):0;
        const diffraction=this.tier>=3?s.atomicNgDiffraction/100*occ*.12:0;
        const portal=this.tier>=3?s.atomicNgPortal/100:1;
        const physical=s.atomicNgPhysicalEnabled?Math.min(1,radius/Math.max(.1,dist))*((1-occ)+occ*transmission+diffraction)*(.5+.5*portal):1;
        const air=s.atomicNgPhysicalEnabled?s.atomicNgAir/100*Math.max(0,dist-radius)*.04:0;
        const damping=finite(occ*.72+air-diffraction,0,.95,0);
        let delay=objects.entries[b]+(s.atomicNgPhysicalEnabled?Math.max(0,dist-radius)/343*this.sr:0);
        const macro=s.atomicNgMacroEnabled?s.atomicNgDepth/100:0;
        delay+=macro*(ring-1)*.0010*this.sr*sizeGuard;
        const halo=s.atomicNgMacroEnabled&&this.tier>=2?s.atomicNgHalo/100*.18*sizeGuard:0;
        const zoneBias=s.atomicNgMacroEnabled&&this.tier>=2?s.atomicNgZones/100*.070*sizeGuard:0;
        x*=1+zoneBias*(zone===2||zone===3?1:.3);y*=1+zoneBias*(zone===4?1:.3);z*=1+macro*.050*(ring-1)*sizeGuard+zoneBias*(zone===1||zone===5?.7:0);
        let norm=Math.hypot(x,y,z);x/=norm;y/=norm;z/=norm;
        // Cached nearest anchor membership. Weights remain continuous, never angle-quantized.
        let a=previous.anchorA[i],c=previous.anchorB[i];
        const directionDelta=1-(x*previous.directionX[i]+y*previous.directionY[i]+z*previous.directionZ[i]);
        if(!this.initialized||this.force||directionDelta>.0002){
          let best=-Infinity,second=-Infinity;
          for(let j=0;j<anchors.length;j++){const h=anchors[j],dot=x*h.x+y*h.y+z*h.z;if(dot>best){second=best;c=a;best=dot;a=j;}else if(dot>second){second=dot;c=j;}}
        }
        const aa=anchors[a],bb=anchors[c],da=Math.max(.00001,1-(x*aa.x+y*aa.y+z*aa.z)),db=Math.max(.00001,1-(x*bb.x+y*bb.y+z*bb.z));
        const wa=this.tier>=2?db/(da+db):1,wb=1-wa;
        target.anchorA[i]=a;target.anchorB[i]=c;target.anchorWeightA[i]=wa;target.anchorWeightB[i]=wb;
        const align=s.atomicNgMonitorEnabled?s.atomicNgAlignment/100:0;
        const bias=align*.065*sizeGuard;
        x=x*(1-bias)+(aa.x*wa+bb.x*wb)*bias;y=y*(1-bias)+(aa.y*wa+bb.y*wb)*bias;z=z*(1-bias)+(aa.z*wa+bb.z*wb)*bias;
        norm=Math.hypot(x,y,z);x/=norm;y/=norm;z/=norm;
        delay+=align*Math.max(0,aa.distance*wa+bb.distance*wb-1.5)/343*this.sr;
        const j=i*3;let commit=!this.initialized;
        if(this.initialized){
          const dot=finite(x*this.committedDirection[j]+y*this.committedDirection[j+1]+z*this.committedDirection[j+2],-1,1,1);
          const angle=Math.acos(dot),small=angle<.00175;
          if(small){this.residual[i]=angle;this.directionPendingAt[i]=-1;}
          else{
            if(this.directionPendingAt[i]<0)this.directionPendingAt[i]=now;
            const requestDot=finite(x*this.requestDirection[j]+y*this.requestDirection[j+1]+z*this.requestDirection[j+2],-1,1,1);
            const stable=Math.acos(requestDot)<.035,age=now-this.directionPendingAt[i];
            commit=angle>.35||(angle>=.00245&&stable&&age>=.020&&now-this.lastDirectionAt[i]>=.060)||age>=.240;
            if(!commit)this.stats.directionDefers++;
          }
        }
        this.requestDirection[j]=x;this.requestDirection[j+1]=y;this.requestDirection[j+2]=z;
        if(commit){this.committedDirection[j]=x;this.committedDirection[j+1]=y;this.committedDirection[j+2]=z;this.lastDirectionAt[i]=now;this.directionPendingAt[i]=-1;if(this.residual[i]>0)this.stats.residualFlushes++;this.residual[i]=0;this.stats.directionCommits++;}
        x=this.committedDirection[j];y=this.committedDirection[j+1];z=this.committedDirection[j+2];
        const blend=this.initialized?fast:1;
        x=previous.directionX[i]+(x-previous.directionX[i])*blend;y=previous.directionY[i]+(y-previous.directionY[i])*blend;z=previous.directionZ[i]+(z-previous.directionZ[i])*blend;
        norm=Math.hypot(x,y,z)||1;x/=norm;y/=norm;z/=norm;
        target.directionX[i]=x;target.directionY[i]=y;target.directionZ[i]=z;
        target.distance[i]=dist;
        target.gain[i]=this.initialized?previous.gain[i]+(physical-previous.gain[i])*(occ>.35?fast:medium):physical;
        target.weight[i]=p.weight*target.gain[i];target.radius[i]=radius;
        target.delay[i]=finite(this.initialized?previous.delay[i]+(delay-previous.delay[i])*medium:delay,0,maxDelay,objects.entries[b]);
        target.damping[i]=this.initialized?previous.damping[i]+(damping-previous.damping[i])*fast:damping;
        target.diffusion[i]=this.initialized?previous.diffusion[i]+(halo-previous.diffusion[i])*slow:halo;
        const reflection=s.atomicNgPhysicalEnabled&&this.tier>=3?s.atomicNgReflection/100*.16*(.3+.7*s.atomicNgRoom/100):0;
        target.reflection[i]=this.initialized?previous.reflection[i]+(reflection-previous.reflection[i])*slow:reflection;
        target.reflectionDelay[i]=Math.min(.008*this.sr*(.5+s.atomicNgRoom/100),Math.max(0,maxDelay-target.delay[i]));
        target.entries.set(objects.entries.subarray(b,b+STRIDE),b);
        interpolate(target.entries,b,x,y,z);target.entries[b]=target.delay[i];
        // Halo narrows only the source's stereo feed; normalize its vector energy.
        const l=objects.entries[b+7],r=objects.entries[b+8],m=(l+r)*.5,side=(l-r)*.5*(1-target.diffusion[i]);
        const ll=m+side,rr=m-side,energy=Math.sqrt((l*l+r*r)/Math.max(1e-30,ll*ll+rr*rr));
        target.entries[b+7]=ll*energy*target.gain[i];target.entries[b+8]=rr*energy*target.gain[i];
        target.entries[b+9]=target.damping[i];target.entries[b+10]=target.reflection[i];target.entries[b+11]=target.reflectionDelay[i];
        this.needs[i]=Math.abs(target.gain[i]-physical)>1e-6||Math.abs(target.delay[i]-finite(delay,0,maxDelay,0))>.001||Math.abs(target.damping[i]-damping)>1e-6||Math.abs(target.diffusion[i]-halo)>1e-6||Math.abs(target.reflection[i]-reflection)>1e-6||Math.hypot(x-this.committedDirection[j],y-this.committedDirection[j+1],z-this.committedDirection[j+2])>1e-6?1:0;
        let entryChanged=!this.initialized;
        for(let k=0;k<12&&!entryChanged;k++)if(Math.abs(target.entries[b+k]-previous.entries[b+k])>(k===0||k===11?.001:1e-7))entryChanged=true;
        if(entryChanged)modified=true;else target.entries.set(previous.entries.subarray(b,b+STRIDE),b);
        p.x=x*radius;p.y=y*radius;p.z=z*radius;p.azimuth=Math.atan2(x,-z)*180/Math.PI;p.elevation=Math.asin(y)*180/Math.PI;
      }
      if(changed)this.active=1-this.active;
      if(modified){this.stats.epochId++;this.stats.statePublishes++;}
      this.stats.publishRequested=modified;
      const state=this.buffers[this.active];
      this.previousBase.set(objects.entries);this.initialized=true;this.force=false;this.lastTime=now;
      // Continue slow state convergence for a bounded time after the latest configuration.
      if(this.previousConfigKey!==this.lastKey){this.settleUntil=now+6.5;this.previousConfigKey=this.lastKey;}
      this.settling=now<(this.settleUntil||0);
      this.stats.dirtySourceCount=changed;this.stats.dirtyShellCount=0;for(let k=0;k<6;k++)if(shellMask&(1<<k))this.stats.dirtyShellCount++;
      this.dirtyShells=shellMask;this.dirty.fill(0);
      objects.entries=state.entries;objects.propagation=true;objects.nextgenState=state;objects.spread=globalThis.YurikaAtomicCore.fieldSpread(objects.positions);
      if(started!==null){const ms=performance.now()-started;this.stats.composerTimeMs=ms;this.times[this.timeCursor++&127]=ms;this.timeCount=Math.min(128,this.timeCount+1);}
      return objects;
    }
    snapshot(){
      const a=Array.from(this.times.subarray(0,this.timeCount)),total=this.stats.cacheHits+this.stats.cacheMisses;
      return {...this.stats,enabled:this.config.atomicNgEnabled,tier:this.tier,sourceCount:COUNT,shellCounts:COUNTS,anchorCount:11,anchorsPerSource:this.tier>=2?2:1,cacheHitRate:total?this.stats.cacheHits/total:null,dirtyRatio:this.stats.dirtySourceCount/COUNT,composerTiming:{samples:a.length,p50Ms:percentile(a,.5),p95Ms:percentile(a,.95),p99Ms:percentile(a,.99),maxMs:a.length?Math.max(...a):null,scope:"control-thread state composition; not AudioWorklet deadline"},model:"parameter-driven propagation approximation; no scene geometry is inferred",energyPolicy:"Physical attenuation only; Macro/VRM feed-vector energy neutral",rollback:"atomicNgEnabled=false"};
    }
  }
  globalThis.YurikaNextgenSpatial=Object.freeze({COUNT,STRIDE,COUNTS,KEYS,DEFAULTS,sanitize,tierFor,anchors,interpolate,Composer});
})();
