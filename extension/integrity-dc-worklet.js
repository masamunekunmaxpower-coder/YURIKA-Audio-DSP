"use strict";

// FIX18: resettable, self-sanitizing first-order DC blocker.
// Replaces the native IIRFilter integrity stage because native recursive state
// cannot be explicitly cleared after a malformed sample reaches it.
class YurikaIntegrityDcProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.mix = 0;
    this.cutoffHz = 0;
    this.r = 0;
    this.k = 1;
    this.prevX = new Float64Array(2);
    this.prevY = new Float64Array(2);
    this.nonFiniteInputs = 0;
    this.nonFiniteStateResets = 0;
    this.framesSinceReport = 0;
    this.nextFaultReportFrame = 0;
    this.totalFrames = 0;
    this._setCutoff(0);
    this.port.onmessage = (event) => {
      const m = event?.data || {};
      if (m.type === "config") {
        const nextMix = Number.isFinite(Number(m.mix)) ? Math.max(0, Math.min(1, Number(m.mix))) : 0;
        const nextCutoff = Number.isFinite(Number(m.cutoffHz)) ? Math.max(0, Math.min(20, Number(m.cutoffHz))) : 0;
        const wasActive = this.mix > 0 && this.cutoffHz > 0;
        this.mix = nextMix;
        this._setCutoff(nextCutoff);
        if (wasActive && !(this.mix > 0 && this.cutoffHz > 0)) this._resetState();
      } else if (m.type === "reset") {
        this._resetState();
      }
    };
  }

  _setCutoff(fc) {
    this.cutoffHz = fc;
    if (!(fc > 0)) { this.r = 0; this.k = 1; return; }
    const r = Math.exp((-2 * Math.PI * fc) / sampleRate);
    this.r = Number.isFinite(r) ? Math.max(0, Math.min(0.999999999, r)) : 0;
    this.k = (1 + this.r) * 0.5;
  }

  _resetState() {
    this.prevX.fill(0);
    this.prevY.fill(0);
  }

  process(inputs, outputs) {
    const input = inputs[0] || [];
    const output = outputs[0] || [];
    const frames = output[0]?.length || 128;
    const active = this.mix > 0 && this.cutoffHz > 0;
    let badInputs = 0;
    let stateResets = 0;

    for (let ch = 0; ch < output.length; ch++) {
      const src = input[ch] || input[0];
      const out = output[ch];
      const stateCh = Math.min(ch, 1);
      let px = this.prevX[stateCh];
      let py = this.prevY[stateCh];
      if (!Number.isFinite(px) || !Number.isFinite(py)) {
        px = 0; py = 0; stateResets++;
      }
      for (let i = 0; i < frames; i++) {
        let x = src?.[i] ?? 0;
        if (!Number.isFinite(x)) { x = 0; badInputs++; }
        let y = x;
        if (active) {
          y = this.k * (x - px) + this.r * py;
          if (!Number.isFinite(y)) {
            y = x;
            px = 0; py = 0; stateResets++;
          } else {
            px = x; py = y;
          }
          y = x + (y - x) * this.mix;
        } else {
          px = py = 0;
        }
        out[i] = Number.isFinite(y) ? y : 0;
      }
      this.prevX[stateCh] = px;
      this.prevY[stateCh] = py;
    }

    this.totalFrames += frames;
    this.framesSinceReport += frames;
    if (badInputs) this.nonFiniteInputs += badInputs;
    if (stateResets) this.nonFiniteStateResets += stateResets;
    if ((badInputs || stateResets) && this.totalFrames >= this.nextFaultReportFrame) {
      this.port.postMessage({
        type: "integrity-fault-contained",
        count: badInputs,
        stateResets,
        nonFiniteInputs: this.nonFiniteInputs,
        nonFiniteStateResets: this.nonFiniteStateResets
      });
      this.nextFaultReportFrame = this.totalFrames + sampleRate * 0.25;
    }
    if (this.framesSinceReport >= sampleRate * 0.5) {
      this.framesSinceReport = 0;
      this.port.postMessage({
        type: "integrity-runtime",
        mix: this.mix,
        cutoffHz: this.cutoffHz,
        nonFiniteInputs: this.nonFiniteInputs,
        nonFiniteStateResets: this.nonFiniteStateResets
      });
    }
    return true;
  }
}

registerProcessor("yurika-integrity-dc", YurikaIntegrityDcProcessor);
