import { createThermalSensor } from "./thermal-sensor.mjs";

// A groove axis stores a leaky displacement in sample units. The pickup measures
// the matching discrete velocity. A finite contact bandwidth limits fast modulation.
class GrooveAxis {
  constructor(rate, vertical) {
    this.eq = 1 - Math.exp(-2 * Math.PI * 2100 / rate);
    this.writeShelf = 0.70;
    this.inverse = 1 / (1 + this.writeShelf * (1 - this.eq));
    this.leak = Math.exp(-2 * Math.PI * 18 / rate);
    this.freeContact = 1 - Math.exp(-2 * Math.PI * (vertical ? 21000 : 25000) / rate);
    this.loadedContact = 1 - Math.exp(-2 * Math.PI * (vertical ? 10900 : 13500) / rate);
    this.slopeScale = 0.9 * rate / 48000;
    this.reset();
  }
  reset() {
    this.writeLow = this.readLow = this.position = this.tip = this.lastVelocity = 0;
  }
  trace(x) {
    this.writeLow += this.eq * (x - this.writeLow);
    const encoded = x + this.writeShelf * (x - this.writeLow);
    const velocity = encoded / (1 + 0.034 * encoded * encoded);
    const load = Math.min(1, Math.abs(velocity - this.lastVelocity) * this.slopeScale);
    this.lastVelocity = velocity;
    this.position = this.leak * this.position + velocity;
    const previousTip = this.tip;
    this.tip += (this.freeContact + load * (this.loadedContact - this.freeContact)) * (this.position - this.tip);
    const readVelocity = this.tip - this.leak * previousTip;
    const decoded = (readVelocity + this.writeShelf * (1 - this.eq) * this.readLow) * this.inverse;
    this.readLow += this.eq * (decoded - this.readLow);
    return decoded;
  }
}

class AnalogCutProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.lateral = new GrooveAxis(sampleRate, false);
    this.vertical = new GrooveAxis(sampleRate, true);
    this.sensor = createThermalSensor(sampleRate);
    this.step = 1 / (0.016 * sampleRate);
    this.cut = this.depth = this.cutTarget = this.depthTarget = this.reportFrames = 0;
    this.port.onmessage = ({data}) => {
      if (data?.type !== "config") return;
      this.cutTarget = Number.isFinite(data.cut) ? Math.min(1, Math.max(0, data.cut)) : 0;
      this.depthTarget = Number.isFinite(data.depth) ? Math.min(1, Math.max(0, data.depth)) : 0;
    };
  }
  approach(value, target) {
    return value + Math.max(-this.step, Math.min(this.step, target - value));
  }
  process(inputs, outputs) {
    const input = inputs[0], output = outputs[0];
    if (!output?.length) return true;
    const lIn = input?.[0], rIn = input?.[1] || lIn, lOut = output[0], rOut = output[1];
    if (!(this.cut || this.depth || this.cutTarget || this.depthTarget)) {
      for (let ch = 0; ch < output.length; ch++) {
        const src = input?.[ch] || lIn;
        if (src) {
          for (let i = 0; i < src.length; i++) output[ch][i] = Number.isFinite(src[i]) ? src[i] : 0;
        } else output[ch].fill(0);
      }
      return true;
    }
    for (let i = 0; i < lOut.length; i++) {
      const l = Number.isFinite(lIn?.[i]) ? lIn[i] : 0;
      const r = Number.isFinite(rIn?.[i]) ? rIn[i] : 0;
      const prevCut = this.cut, prevDepth = this.depth;
      this.cut = this.approach(this.cut, this.cutTarget);
      this.depth = this.approach(this.depth, this.depthTarget);
      let a = l, b = r;
      if (this.depth > 0) {
        this.sensor.process(l, r, this.depth);
        a = this.sensor.left; b = this.sensor.right;
      } else if (prevDepth > 0) this.sensor.reset();
      if (this.cut > 0) {
        const mid = this.lateral.trace((a + b) * 0.5);
        const side = this.vertical.trace((a - b) * 0.5);
        a += this.cut * (mid + side - a);
        b += this.cut * (mid - side - b);
      } else if (prevCut > 0) {
        this.lateral.reset(); this.vertical.reset();
      }
      // Only scale the added residual near full scale; use one gain for both channels.
      const margin = Math.max(0, 1 - Math.max(Math.abs(l), Math.abs(r)));
      const gain = Math.min(1, margin / Math.max(1e-12, Math.abs(a-l), Math.abs(b-r)));
      lOut[i] = l + (a - l) * gain;
      if (rOut) rOut[i] = r + (b - r) * gain;
    }
    this.reportFrames += lOut.length;
    if (this.reportFrames >= sampleRate / 4) {
      this.reportFrames = 0;
      this.port.postMessage({temperature:this.sensor.temperature, applied:this.sensor.temperature*this.depth,
        lowRatio:this.sensor.lowRatio, highRatio:this.sensor.highRatio, cut:this.cut, depth:this.depth});
    }
    return true;
  }
}
registerProcessor("yurika-analog-cut", AnalogCutProcessor);
