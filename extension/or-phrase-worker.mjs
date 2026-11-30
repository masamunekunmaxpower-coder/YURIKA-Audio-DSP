import {unpack,measure} from "./or-phrase-metrics.mjs";
self.onmessage=({data})=>{
  try {
    const channels=unpack(data.pcm,data.used,data.pos),report=measure(channels,data.rate,data.scope);
    self.postMessage({channels,report},channels.map(c=>c.buffer));
  } catch(error){self.postMessage({error:String(error?.message||error)});}
};
