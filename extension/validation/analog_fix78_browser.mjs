// This page can run under the unpacked extension or a local HTTP server.
if (!globalThis.chrome?.runtime?.getURL) {
  globalThis.chrome ??= {};
  chrome.runtime = {getURL:name => new URL("../"+name, location.href).href};
}
const check = (ok, message) => { if(!ok) throw new Error(message); };
const results = [];
async function render(key, hz, options) {
  const sr=48000, frames=sr;
  const ctx = new OfflineAudioContext(2,frames,sr);
  const s = YurikaAudioCore.sanitizeSettings({...YurikaAudioCore.DEFAULTS,preset:"custom",
    virtualAmpEnabled:false,cartridgeEnabled:false,thermalEnabled:false,...options});
  const buf=ctx.createBuffer(2,frames,sr);
  for(let i=0;i<frames;i++) {
    const v=.22*Math.sin(2*Math.PI*hz*i/sr);
    buf.getChannelData(0)[i]=v;buf.getChannelData(1)[i]=-v;
  }
  const source=ctx.createBufferSource(); source.buffer=buf;
  const cut=await YurikaAnalogCut.createStage(ctx,source,s);
  const cart=YurikaAudioModules.createCartridgeStage(ctx,cut.output);
  YurikaAudioModules.applyCartridgeStage(cart.stage,s,ctx);
  const amp=await YurikaVirtualAmp.createStage(ctx,cart.output,2,s);
  check(cut.available,"AudioWorklet: "+cut.error);
  check(amp.stage.available,"Amp: "+amp.stage.error);
  amp.output.connect(ctx.destination);source.start();
  const b=await ctx.startRendering();
  let ip=0,op=0,residual=0,max=0;
  for(let i=frames/2;i<frames;i++){
    const x=buf.getChannelData(0)[i],y=b.getChannelData(0)[i],r=b.getChannelData(1)[i];
    check(Number.isFinite(y+r),"non-finite audio");
    if (s.cartridgeMode!=="ab-split") check(Math.abs(y+r)<2e-6,"stereo image changed");
    ip+=x*x;op+=y*y;max=Math.max(max,Math.abs(y));residual=Math.max(residual,Math.abs(y-x));
  }
  const gain=10*Math.log10(op/ip);
  results.push({key,hz,gainDb:+gain.toFixed(4),peak:+max.toFixed(5)});
  return {gain,residual};
}
const root=document.querySelector("#result");
try {
  const ref=await render("bypass",90,{}); check(ref.residual===0,"dry mismatch");
  const body=await render("amp body",90,{virtualAmpEnabled:true,virtualAmpBody:55});
  check(body.gain>1 && body.gain<3,"amp body");
  const warm=await render("thermal warm",100,{thermalEnabled:true});
  const cool=await render("thermal cool",8500,{thermalEnabled:true});
  check(warm.gain>.5 && cool.gain>.5,"adaptive tilt");
  for(const mode of ["a","b","c","mix","ab-split"]){
    const old=await render(mode+" cartridge",12000,{cartridgeEnabled:true,cartridgeMode:mode,cartridgeGroove:0});
    const cut=await render(mode+" cut",12000,{cartridgeEnabled:true,cartridgeMode:mode,cartridgeGroove:65});
    check(cut.gain<old.gain-.2,"inactive groove in "+mode);
  }
  root.textContent="PASS\n"+JSON.stringify(results,null,2);
} catch(e) {root.textContent="FAIL\n"+(e.stack||e)+"\n"+JSON.stringify(results);}
