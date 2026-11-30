// Rebuild the 3-class, 243-parameter predictor. The physics renderer has no learned audio samples.
import {SourceAnalysis} from "../or-source-model.mjs";
import {fixture,random} from "./stimuli.mjs";
import fs from "node:fs";
import path from "node:path";
const examples=[],rate=16000, seed=20261130, rnd=random(seed);
for(const [kind, count, label] of [["vowel",65,1],["pluck",65,2],["sine",14,0],["noise",10,0],["chord",22,0],["bow",22,0],["flute",18,0]]) {
  for(let j=0;j<count;j++){
    const a=new SourceAnalysis(rate),y=fixture(kind,Math.floor(rnd()*4294967295),rate);
    for(let i=0;i<y.length;i++){
      if(a.push(y[i],y[i])&&a.frames>3&&a.rms>.0025)
        examples.push({x:[1,...a.features],label});
    }
  }
}
// Local multisample projections broaden the negative/positive examples. Their PCM
// is not included in the extension. Labels are coarse; voiced speech frames only.
if(process.argv[2]){
  for(const file of fs.readdirSync(process.argv[2]).filter(x=>x.endsWith(".f32")).sort()){
    const label=file.startsWith("pluck-")?2:file.startsWith("voice-")?1:0;
    const buf=fs.readFileSync(path.join(process.argv[2],file)),frames=buf.length/8;
    let pk=.001;
    for(let i=0;i<frames;i++)pk=Math.max(pk,Math.abs(buf.readFloatLE(i*8)),Math.abs(buf.readFloatLE(i*8+4)));
    const a=new SourceAnalysis(48000);
    for(let i=0;i<frames;i++){
      if(a.push(.25*buf.readFloatLE(i*8)/pk,.25*buf.readFloatLE(i*8+4)/pk)&&a.frames>3&&a.rms>.0025){
        if(label===1 && (a.periodicity<.87||a.stable<.5))continue;
        examples.push({x:[1,...a.features],label});
      }
    }
  }
}
const groups=[0,1,2].map(y=>examples.filter(e=>e.label===y));
const matrix=(h,w)=>Array.from({length:h},()=>Array.from({length:w},()=>.18*(rnd()-.5)));
const A=matrix(12,17),B=matrix(3,13),act=new Float64Array(12),out=new Float64Array(3);
for(let it=0;it<210000;it++){
  const j=it%3,g=groups[j],{x,label}=g[Math.floor(rnd()*g.length)];
  for(let h=0;h<12;h++){let v=A[h][0];for(let k=1;k<17;k++)v+=A[h][k]*(2*x[k]-1);act[h]=Math.tanh(v);}
  for(let c=0;c<3;c++){let v=B[c][0];for(let h=0;h<12;h++)v+=B[c][h+1]*act[h];out[c]=v;}
  const best=Math.max(...out);let sum=0;
  for(let c=0;c<3;c++){out[c]=Math.exp(out[c]-best);sum+=out[c];}
  for(let c=0;c<3;c++)out[c]=Number(c===label)-out[c]/sum;
  const lr=.026/(1+it/70000),reg=.0003;
  for(let h=0;h<12;h++){
    let grad=0;for(let c=0;c<3;c++)grad+=B[c][h+1]*out[c];
    grad*=1-act[h]*act[h];A[h][0]+=lr*grad;
    for(let k=1;k<17;k++)A[h][k]+=lr*(grad*(2*x[k]-1)-reg*A[h][k]);
  }
  for(let c=0;c<3;c++){B[c][0]+=lr*out[c];for(let h=0;h<12;h++)B[c][h+1]+=lr*(out[c]*act[h]-reg*B[c][h+1]);}
}
const block=(name,rows)=>`export const ${name} = [\n`+rows.map(row=>"  ["+row.map(x=>x.toFixed(7)).join(", ")+"]").join(",\n")+"\n];\n";
fs.writeFileSync(new URL("../or-source-weights.mjs",import.meta.url),"// Generated locally with or-lab/train.mjs. Labels: other, vowel, pluck. Seed "+seed+".\n"+block("HIDDEN",A)+block("OUTPUT",B));
console.log(JSON.stringify({frames:examples.length,classes:groups.map(g=>g.length),parameters:243}));
