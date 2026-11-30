// Scope "source" and "or" are simultaneous additive, zero-lookahead boundaries.
// The complete graph may delay, decorrelate or remix the signal. Only accept a
// measured full-chain lag when independent sections and neighboring candidates agree.
const db = x=>x>0?10*Math.log10(x):null;
export function unpack(pcm,used,pos) {
  const cap=pcm.length/4, start=(pos+cap-used)%cap, first=Math.min(cap-start,used);
  return Array.from({length:4},(_,i)=>{
    const base=i*cap, out=new Float32Array(used);
    out.set(pcm.subarray(base+start,base+start+first));
    if(first<used)out.set(pcm.subarray(base,base+used-first),first);
    return out;
  });
}
function coarse(ch,step) {
  const m=Math.floor(ch.length/step),out=new Float64Array(m);
  for(let j=0;j<m;j++){let s=0;for(let i=j*step;i<(j+1)*step;i++)s+=ch[i];out[j]=s/step;}
  return out;
}
function corr(ch,start,len,lag,stride) {
  let xx=0,yy=0,xy=0,ax=0,ay=0,bx=0,by=0,n=0;
  for(let i=start;i<start+len;i+=stride){
    const a=ch[0][i],b=ch[1][i],x=ch[2][i+lag],y=ch[3][i+lag];
    xx+=a*a+b*b;yy+=x*x+y*y;xy+=a*x+b*y;
    ax+=a;ay+=b;bx+=x;by+=y;n++;
  }
  xx-=(ax*ax+ay*ay)/n;yy-=(bx*bx+by*by)/n;xy-=(ax*bx+ay*by)/n;
  return xx>n*1e-11 && yy>n*1e-11?xy/Math.sqrt(xx*yy):0;
}
function achieveWindow(ch,small,start,length,limit,step) {
  const scores=new Float64Array(limit+1);
  let idx=0,best=0;
  for(let d=0;d<=limit;d++) {
    scores[d]=corr(small,start,length,d,1);
    if(scores[d]>best){best=scores[d];idx=d;}
  }
  let rival=0;
  for(let i=0;i<=limit;i++)if(Math.abs(i-idx)>3)rival=Math.max(rival,scores[i]);
  const coarseMargin=best-rival;
  if(best<.49||coarseMargin<.052)return {accepted:false,score:best,margin:coarseMargin};
  let lag=idx*step,score=-1;
  const lo=Math.max(0,lag-step*2),hi=Math.min(limit*step,lag+step*2);
  for(let k=lo;k<=hi;k++){
    const c=corr(ch,start*step,length*step,k,Math.max(1,Math.floor(step/6)));
    if(c>score){score=c;lag=k;}
  }
  return {accepted:score>=.52,lag,score,margin:coarseMargin};
}
export function align(ch,rate,scope) {
  if(scope!=="full")return {valid:true,lag:0,method:"same-render-frame",windows:[]};
  const step=Math.max(4,Math.round(rate/1400)),small=ch.map(x=>coarse(x,step)),n=small[0].length;
  const limit=Math.min(Math.ceil(.75*rate/step),Math.floor(n*.24));
  const width=Math.min(Math.round(.25*rate/step),Math.floor((n-limit)*.24));
  if(width<32)return {valid:false,lag:null,method:"insufficient-audio",windows:[]};
  const span=n-limit-width-3;
  const windows=[.04,.35,.65,.96].map(p=>achieveWindow(ch,small,Math.floor(span*p),width,limit,step));
  const winners=windows.filter(x=>x.accepted).sort((a,b)=>a.lag-b.lag);
  if(winners.length<2||winners.at(-1).lag-winners[0].lag>Math.max(3,Math.round(rate*.0006)))
    return {valid:false,lag:null,method:"ambiguous-or-changing-delay",windows};
  const selected=winners[Math.floor(winners.length/2)];
  return {valid:true,lag:selected.lag,lagMs:1000*selected.lag/rate,method:"multi-window-stereo-correlation",windows};
}
export function measure(ch,rate,scope){
  const alignment=align(ch,rate,scope),lag=alignment.lag??0,n=ch[0].length-lag;
  let ea=0,eb=0,xy=0,pa=0,pb=0,ca=0,cb=0;
  for(let c=0;c<2;c++)for(let i=0;i<n;i++){
    const a=ch[c][i],b=ch[c+2][i+lag];ea+=a*a;eb+=b*b;xy+=a*b;
    pa=Math.max(pa,Math.abs(a));pb=Math.max(pb,Math.abs(b));ca+=Math.abs(a)>=1;cb+=Math.abs(b)>=1;
  }
  const signal=ea>n*1e-11&&eb>n*1e-11,match=signal?Math.sqrt(ea/eb):1;
  const gainA=Math.min(1,1/match,.84/Math.max(1e-12,pa,pb*match)),gainB=gainA*match;
  // Directly accumulate the null to retain precision for almost identical signals.
  let residual=0;
  if(alignment.valid&&signal)for(let c=0;c<2;c++)for(let i=0;i<n;i++)residual+=(ch[c+2][i+lag]*match-ch[c][i])**2;
  return {sampleRate:rate,scope,captureFrames:ch[0].length,comparisonFrames:n,alignment,
    beforeRmsDb:db(ea/(2*n)),afterRmsDb:db(eb/(2*n)),beforePeakDb:db(pa*pa),afterPeakDb:db(pb*pb),
    beforeClippedSamples:ca,afterClippedSamples:cb,
    matchedResidualDb:alignment.valid&&signal?db(Math.max(1e-18,residual/ea)):null,
    waveCorrelation:alignment.valid&&signal?xy/Math.sqrt(ea*eb):null,
    listening:{available:alignment.valid&&signal,gains:[gainA,gainB],offsets:[0,lag],frames:n},
    scopeNote:"PCM metrics describe change. Full-chain waveform comparison is withheld for ambiguous timing."};
}
export function wavBytes(l,r,rate) {
  // Raw, float32 stereo WAVE with fact chunk. Preserve the captured levels, including overs.
  const n=l.length,b=new ArrayBuffer(56+n*8),d=new DataView(b);
  const tag=(i,s)=>{for(let j=0;j<s.length;j++)d.setUint8(i+j,s.charCodeAt(j));};
  tag(0,"RIFF");d.setUint32(4,b.byteLength-8,true);tag(8,"WAVE");tag(12,"fmt ");d.setUint32(16,16,true);
  d.setUint16(20,3,true);d.setUint16(22,2,true);d.setUint32(24,rate,true);d.setUint32(28,rate*8,true);
  d.setUint16(32,8,true);d.setUint16(34,32,true);tag(36,"fact");d.setUint32(40,4,true);d.setUint32(44,n,true);
  tag(48,"data");d.setUint32(52,n*8,true);
  for(let i=0;i<n;i++){d.setFloat32(56+i*8,l[i],true);d.setFloat32(60+i*8,r[i],true);}
  return b;
}
