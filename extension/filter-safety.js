/* Native Biquad control plane. FIX23 updates one whole Biquad coefficient vector per
   control tick. Chromium can reject the internal state when frequency/Q/gain are
   changed on separate clocks. Coalesce all targets for a node, then apply a bounded
   k-rate vector step in one task. No sample-accurate coefficient ramps are used. */
(() => {
  "use strict";
  const paramMeta=new WeakMap(),nodeMeta=new WeakMap(),contexts=new WeakMap();
  let nextNodeId=1;
  // FIX27: Chromium's native Biquad can still reject its internal state when a slowly
  // moving target is implemented as many 80 ms coefficient writes. Limit actual native
  // coefficient commits to 4 Hz. The detector/scene lanes may run faster, but their
  // Biquad shape is a low-rate control signal, not an audio-rate modulation source.
  const STEP_MS=250,MIN_INTERVAL=STEP_MS/1000,MIN_SETTLE=.25;
  const ROLES=["frequency","Q","gain","detune"];
  const resonance=type=>type==="lowpass"||type==="highpass";
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  function bounds(meta,role,value,type=meta.node.type){
    const n=Number(value);if(!Number.isFinite(n))return null;
    if(role==="frequency")return clamp(n,5,meta.ctx.sampleRate*.44);
    if(role==="Q")return resonance(type)?clamp(n,-24,12):clamp(n,.05,18);
    if(role==="gain")return clamp(n,-24,24);
    if(role==="detune")return clamp(n,-1200,1200);
    return n;
  }
  function ensureRecord(ctx){let r=contexts.get(ctx);if(!r){r={nodes:new Set(),held:false,currentSource:null,currentSourceDetails:null,sourceStack:[]};contexts.set(ctx,r);}return r;}
  function creationSite(){
    try{const lines=String(new Error().stack||"").split("\n").map(x=>x.trim()).filter(Boolean);return lines.find(x=>!x.includes("filter-safety.js")&&!/^Error$/.test(x))||null;}catch{return null;}
  }
  function register(node,ctx,label=null){
    const record=ensureRecord(ctx);record.nodes.add(node);
    let meta=nodeMeta.get(node);if(!meta){meta={node,ctx,record,id:nextNodeId++,label:label||null,creationSite:creationSite(),targets:{},settle:{},lastWrite:-Infinity,lastWriteWallMs:0,writeHistory:[],writeCount:0,typeChanges:0,lastType:String(node.type||""),lastTypeChangeWallMs:0,timer:null,pendingType:null,pendingSource:null,pendingSourceDetails:null,lastSource:null,lastSourceDetails:null,sourceHistory:[]};nodeMeta.set(node,meta);}
    else if(label)meta.label=String(label);
    for(const role of ROLES){const param=node[role];if(!param)continue;try{param.automationRate="k-rate";}catch{}paramMeta.set(param,{meta,role});}
    return node;
  }
  function cancel(meta){if(meta.timer!==null)clearTimeout(meta.timer);meta.timer=null;}
  function current(meta,role,type=meta.node.type){const v=bounds(meta,role,meta.node[role]?.value,type);return v===null?bounds(meta,role,meta.targets[role],type):v;}
  function closeEnough(role,a,b){
    const eps=role==="frequency"?Math.max(1,Math.abs(b)*.003):role==="gain"?.05:role==="Q"?.01:.01;
    return Math.abs(a-b)<=eps;
  }
  function interpolate(role,a,b,alpha){if(role==="frequency"&&a>0&&b>0)return Math.exp(Math.log(a)+(Math.log(b)-Math.log(a))*alpha);return a+(b-a)*alpha;}
  function directWrite(meta,values,type=meta.node.type,sourceOverride=null,detailsOverride=null){
    const roles=ROLES.filter(role=>values[role]!==undefined&&values[role]!==null);
    if(!roles.length)return false;
    const now=meta.ctx.currentTime;
    for(const role of ROLES){const p=meta.node[role];if(!p)continue;try{p.cancelScheduledValues(now);}catch{} }
    // Frequency first, then Q/gain/detune. All writes occur in one JS task so Blink
    // never observes a long-lived half-updated coefficient tuple.
    for(const role of roles){const p=meta.node[role],v=values[role];if(!p)continue;try{p.value=v;}catch{try{p.setValueAtTime(v,now);}catch{}}}
    meta.lastWrite=now;meta.lastWriteWallMs=Date.now();meta.writeCount++;meta.writeHistory.push(meta.lastWriteWallMs);while(meta.writeHistory.length&&meta.lastWriteWallMs-meta.writeHistory[0]>5000)meta.writeHistory.shift();
    const src=sourceOverride||meta.pendingSource||meta.record.currentSource||"unspecified";
    const details=detailsOverride||meta.pendingSourceDetails||meta.record.currentSourceDetails||null;
    meta.lastSource=String(src);meta.lastSourceDetails=details?JSON.parse(JSON.stringify(details)):null;
    meta.sourceHistory.push({atMs:meta.lastWriteWallMs,source:meta.lastSource,details:meta.lastSourceDetails});
    while(meta.sourceHistory.length&&meta.lastWriteWallMs-meta.sourceHistory[0].atMs>10000)meta.sourceHistory.shift();
    return true;
  }
  function vectorStep(meta){
    meta.timer=null;if(meta.record.held||meta.ctx.state!=="running")return;
    const type=meta.pendingType||meta.node.type;
    if(meta.pendingType&&meta.node.type!==meta.pendingType){
      // Neutralize Q before topology/unit change, then restore the bounded target vector.
      try{meta.node.Q.value=.707106781187;}catch{}
      meta.node.type=meta.pendingType;meta.pendingType=null;
    }
    const values={},remaining={};let needsMore=false;
    for(const role of ROLES){
      const targetRaw=meta.targets[role];if(targetRaw===undefined)continue;
      const target=bounds(meta,role,targetRaw,type);if(target===null)continue;
      let from=current(meta,role,type);if(from===null)from=target;
      if(closeEnough(role,from,target))continue;
      const settle=Math.max(MIN_SETTLE,Number(meta.settle[role])||MIN_SETTLE),alpha=clamp(MIN_INTERVAL/settle,.35,.65);
      let next=bounds(meta,role,interpolate(role,from,target,alpha),type);if(next===null)next=target;
      if(closeEnough(role,next,target))next=target;
      values[role]=next;remaining[role]=!closeEnough(role,next,target);needsMore||=remaining[role];
    }
    directWrite(meta,values,type,meta.pendingSource,meta.pendingSourceDetails);
    if(needsMore&&!meta.record.held)meta.timer=setTimeout(()=>vectorStep(meta),STEP_MS);
    else{meta.pendingSource=null;meta.pendingSourceDetails=null;}
  }
  function schedule(meta){if(meta.record.held||meta.ctx.state==="closed"||meta.timer!==null)return;
    // Always defer at least one task. Callers commonly set frequency, Q and gain in
    // sequence; deferral coalesces them into one coefficient-vector update.
    const wait=Math.max(0,(meta.lastWrite+MIN_INTERVAL)-meta.ctx.currentTime);
    meta.timer=setTimeout(()=>vectorStep(meta),Math.max(0,Math.ceil(wait*1000)));
  }
  function smooth(param,value,now,seconds){
    const pm=paramMeta.get(param);if(!pm)return false;const {meta,role}=pm,target=bounds(meta,role,value);if(target===null)return true;
    const oldTarget=meta.targets[role];
    meta.targets[role]=target;meta.settle[role]=Math.max(MIN_SETTLE,Number(seconds)||MIN_SETTLE);
    meta.pendingSource=meta.record.currentSource||meta.pendingSource||"unspecified";
    meta.pendingSourceDetails=meta.record.currentSourceDetails||meta.pendingSourceDetails||null;
    const cur=current(meta,role);
    if(oldTarget!==undefined&&closeEnough(role,oldTarget,target)&&cur!==null&&closeEnough(role,cur,target)&&meta.timer===null)return true;
    schedule(meta);return true;
  }
  function setType(node,type,ctx){
    const meta=nodeMeta.get(node)||register(node,ctx)&&nodeMeta.get(node);if(!meta||node.type===type)return;
    cancel(meta);const now=ctx.currentTime;for(const role of ROLES){try{node[role]?.cancelScheduledValues(now);}catch{}}
    try{node.Q.value=.707106781187;}catch{}
    node.type=type;meta.typeChanges++;meta.lastType=type;meta.lastTypeChangeWallMs=Date.now();const q=resonance(type)?-3.01029995664:.707106781187;meta.targets.Q=q;meta.settle.Q=MIN_SETTLE;
    const values={};for(const role of ROLES){const raw=role==="Q"?q:(meta.targets[role]===undefined?node[role]?.value:meta.targets[role]);const v=bounds(meta,role,raw,type);if(v!==null)values[role]=v;}
    directWrite(meta,values,type,meta.record.currentSource,meta.record.currentSourceDetails);meta.pendingType=null;
  }
  function configure(node,values={},ctx,nodeType=null,resetState=false){
    const meta=nodeMeta.get(node)||register(node,ctx)&&nodeMeta.get(node);if(!meta)return false;cancel(meta);
    const type=nodeType||values.type||node.type;if(type!==node.type){try{node.Q.value=.707106781187;}catch{}node.type=type;meta.typeChanges++;meta.lastType=type;meta.lastTypeChangeWallMs=Date.now();}
    const vector={};for(const role of ROLES){const raw=values[role];const fallback=raw===undefined?(meta.targets[role]===undefined?node[role]?.value:meta.targets[role]):raw;const v=bounds(meta,role,fallback,type);if(v!==null){vector[role]=v;meta.targets[role]=v;meta.settle[role]=MIN_SETTLE;}}
    if(resetState){const original=node.type;try{node.Q.value=.707106781187;}catch{};try{node.type=original==="allpass"?"lowpass":"allpass";node.type=original;}catch{}}
    directWrite(meta,vector,type,meta.record.currentSource,meta.record.currentSourceDetails);meta.pendingType=null;return true;
  }

  function beginSource(ctx,source,details=null){const record=ensureRecord(ctx);record.sourceStack.push({source:record.currentSource,details:record.currentSourceDetails});record.currentSource=String(source||"unspecified");record.currentSourceDetails=details?JSON.parse(JSON.stringify(details)):null;}
  function endSource(ctx){const record=contexts.get(ctx);if(!record)return;const prev=record.sourceStack.pop()||{source:null,details:null};record.currentSource=prev.source;record.currentSourceDetails=prev.details;}
  function withSource(ctx,source,details,fn){beginSource(ctx,source,details);try{return fn();}finally{endSource(ctx);}}
  function hold(ctx,enabled){const record=contexts.get(ctx);if(!record)return;record.held=Boolean(enabled);for(const node of record.nodes){const meta=nodeMeta.get(node);if(!meta)continue;if(record.held)cancel(meta);else schedule(meta);}}
  function resetContext(ctx){
    const record=contexts.get(ctx);if(!record)return {count:0};let count=0;
    for(const node of record.nodes){const meta=nodeMeta.get(node);if(!meta)continue;cancel(meta);const type=node.type,values={};for(const role of ROLES){const v=bounds(meta,role,meta.targets[role]===undefined?node[role]?.value:meta.targets[role],type);if(v!==null)values[role]=v;}
      try{node.Q.value=.707106781187;}catch{};try{node.type=type==="allpass"?"lowpass":"allpass";node.type=type;}catch{};directWrite(meta,values,type,"safety:reset-context",{reason:"state-reset"});meta.pendingType=null;count++;}
    return {count,method:"chromium-biquad-coalesced-vector-state-reset"};
  }
  function tag(node,label){const meta=nodeMeta.get(node);if(meta)meta.label=String(label||meta.label||`Biquad #${meta.id}`);return node;}
  function snapshot(ctx){
    const record=contexts.get(ctx);if(!record)return {count:0,pending:0,recent:[]};let pending=0;const now=Date.now(),recent=[];
    for(const node of record.nodes){const m=nodeMeta.get(node);if(!m)continue;if(m.timer!==null)pending++;while(m.writeHistory.length&&now-m.writeHistory[0]>5000)m.writeHistory.shift();
      const age=m.lastWriteWallMs?now-m.lastWriteWallMs:null,writes2s=m.writeHistory.filter(t=>now-t<=2000).length,typeAge=m.lastTypeChangeWallMs?now-m.lastTypeChangeWallMs:null;
      if(age!==null&&age<=5000)recent.push({id:m.id,label:m.label||`Biquad #${m.id}`,creationSite:m.creationSite||null,type:node.type,frequency:Number(node.frequency?.value),Q:Number(node.Q?.value),gain:Number(node.gain?.value),detune:Number(node.detune?.value),lastWriteAgeMs:age,writes2s,writeCount:m.writeCount,typeChanges:m.typeChanges,lastTypeChangeAgeMs:typeAge,pending:m.timer!==null,lastSource:m.lastSource||null,lastSourceDetails:m.lastSourceDetails||null,sourceHistory:m.sourceHistory.slice(-6)});
    }
    recent.sort((a,b)=>(a.lastWriteAgeMs??1e12)-(b.lastWriteAgeMs??1e12));
    // FIX45: coefficient writes on a zero-gain shadow bank are intentionally inaudible.
    // Keep them in `recent` for auditing, but do not inflate the audible Biquad-risk score.
    const audible=x=>x?.lastSourceDetails?.audible!==false;
    const suspicious=recent.filter(x=>audible(x)&&(x.writes2s>=4||(x.lastTypeChangeAgeMs!==null&&x.lastTypeChangeAgeMs<=5000)));
    const bySource={};for(const x of recent){if(!x.lastSource||!audible(x))continue;bySource[x.lastSource]=(bySource[x.lastSource]||0)+x.writes2s;}
    const sourceRanking=Object.entries(bySource).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([source,writes2s])=>({source,writes2s}));
    return {count:record.nodes.size,pending,held:record.held,currentSource:record.currentSource,recent:recent.slice(0,16),highChurn:recent.filter(x=>audible(x)&&x.writes2s>=8).slice(0,8),suspicious:suspicious.slice(0,10),sourceRanking};
  }
  function disposeContext(ctx){const record=contexts.get(ctx);if(!record)return;for(const node of record.nodes){const meta=nodeMeta.get(node);if(meta){cancel(meta);for(const role of ROLES){const p=node[role];if(p)paramMeta.delete(p);}nodeMeta.delete(node);}}record.nodes.clear();contexts.delete(ctx);}
  globalThis.YurikaFilterSafety=Object.freeze({register,tag,smooth,setType,configure,beginSource,endSource,withSource,hold,resetContext,snapshot,disposeContext});
})();
