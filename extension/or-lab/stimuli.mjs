// Authored acoustic test signals. Variants are deterministic and contain no copied recordings.
export function random(seed) {
  return () => {seed=(Math.imul(1664525,seed)+1013904223)>>>0;return seed/4294967296;};
}
export const vowels=[[720,1210,2560],[350,2170,2900],[310,910,2200],[490,1810,2650],[510,920,2460]];
export function fixture(kind, seed, rate=16000, seconds=.50, options={}) {
  const rnd=random(seed),n=Math.round(rate*seconds),out=new Float32Array(n);
  const f0=options.f0??(95+rnd()*275),v=vowels[seed%vowels.length];
  const amp=.08+.18*rnd(), df=.88+.24*rnd(), dark=.5+.65*rnd(), release=1.4+4*rnd();
  const phases=new Float64Array(22),partial=new Float64Array(22);
  for(let h=1;h<22;h++){
    phases[h]=rnd()*.25;
    const f=h*f0;
    const peak=(hz,bw)=>Math.exp(-.5*((f-hz*df)/bw)**2);
    if(kind==="vowel") partial[h]=(.13+3.4*peak(v[0],85+50*rnd())+3.6*peak(v[1],140)+1.1*peak(v[2],190))/(h**dark);
    else if(kind==="pluck")partial[h]=(0.22+.78*Math.abs(Math.sin(.31*h+.17)))/h**(.62+.5*dark);
    else if(kind==="bow")partial[h]=1/h**(.45+.38*dark);
    else if(kind==="flute")partial[h]=h===1?1:h===2?.16:h===3?.06:0;
    else partial[h]=h===1?1:0;
    if(f>.45*rate)partial[h]=0;
  }
  let phase=0,env=0,lp=0;
  for(let i=0;i<n;i++){
    const t=i/rate;
    phase+=f0/rate*(1+(kind==="vowel"?.011:kind==="bow"?.004:0)*Math.sin(t*32));
    env=Math.min(1,t/(kind==="pluck"?.004:.022));
    let x=0;
    if(kind==="noise" || kind==="sibilant"){
      const u=rnd()*2-1;lp+=.16*(u-lp);x=kind==="noise"?u:u-lp;
    } else if(kind==="chord")x=(Math.sin(2*Math.PI*phase)+.9*Math.sin(2*Math.PI*phase*1.28)+.75*Math.sin(2*Math.PI*phase*1.51))*.48;
    else {
      for(let h=1;h<22;h++){
        if(!partial[h])continue;
        const decay=kind==="pluck"?Math.exp(-t*release*(1+.23*h)):1;
        x+=partial[h]*decay*Math.sin(2*Math.PI*(phase*h+phases[h]));
      }
    }
    out[i]=amp*x*env;
  }
  const peak=out.reduce((a,b)=>Math.max(a,Math.abs(b)),.0001);
  for(let i=0;i<n;i++)out[i]*=amp/peak;
  return out;
}
