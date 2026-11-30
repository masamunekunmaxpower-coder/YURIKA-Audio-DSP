"use strict";

// FIX18: contains non-finite samples immediately before Virtual Amp.
// Input 0 = processed path, input 1 = clean captured fallback.
// Healthy processed samples pass bit-for-bit; only malformed samples are replaced.
class YurikaFiniteFallbackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.replacements = 0;
    this.fallbackNonFinite = 0;
    this.totalFrames = 0;
    this.nextReportFrame = 0;
    this.healthyFrames = 0;
    this.faultActive = false;
  }

  process(inputs, outputs) {
    const processed = inputs[0] || [];
    const fallback = inputs[1] || [];
    const output = outputs[0] || [];
    const frames = output[0]?.length || 128;
    let replaced = 0;
    let fallbackBad = 0;

    for (let ch = 0; ch < output.length; ch++) {
      const p = processed[ch] || processed[0];
      const f = fallback[ch] || fallback[0];
      const out = output[ch];
      for (let i = 0; i < frames; i++) {
        const pv = p?.[i] ?? 0;
        if (Number.isFinite(pv)) { out[i] = pv; continue; }
        replaced++;
        const fv = f?.[i] ?? 0;
        if (Number.isFinite(fv)) out[i] = fv;
        else { out[i] = 0; fallbackBad++; }
      }
    }

    this.totalFrames += frames;
    if (replaced) {
      this.replacements += replaced;
      this.fallbackNonFinite += fallbackBad;
      this.healthyFrames = 0;
      this.faultActive = true;
      if (this.totalFrames >= this.nextReportFrame) {
        this.port.postMessage({
          type: "finite-fallback-fault",
          count: replaced,
          replacements: this.replacements,
          fallbackNonFinite: this.fallbackNonFinite
        });
        this.nextReportFrame = this.totalFrames + sampleRate * 0.25;
      }
    } else if (this.faultActive) {
      this.healthyFrames += frames;
      if (this.healthyFrames >= sampleRate * 0.25) {
        this.faultActive = false;
        this.healthyFrames = 0;
        this.port.postMessage({
          type: "finite-fallback-recovered",
          replacements: this.replacements,
          fallbackNonFinite: this.fallbackNonFinite
        });
      }
    }
    return true;
  }
}

registerProcessor("yurika-finite-fallback", YurikaFiniteFallbackProcessor);
