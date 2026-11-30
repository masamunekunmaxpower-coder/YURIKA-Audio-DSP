"use strict";

(() => {
  const contexts = new WeakSet();

  async function prepare(ctx) {
    if (!ctx?.audioWorklet) throw new Error("AudioWorklet unavailable");
    if (!contexts.has(ctx)) {
      await ctx.audioWorklet.addModule(chrome.runtime.getURL("stem-separator-worklet.js"));
      contexts.add(ctx);
    }
  }

  async function createStage(ctx, input, channels = 2, settings = {}) {
    // FIX36: audible audio never passes through the stem analyser. The listener gets one
    // direct host GainNode; the AudioWorklet is a muted side-chain used only for metrics.
    // If the analyser faults, stalls, or misclassifies voice, bass/drums cannot disappear.
    const output = ctx.createGain(); output.gain.value = 1; input.connect(output);
    const analysisSink = ctx.createGain(); analysisSink.gain.value = 0; analysisSink.connect(ctx.destination);
    const stage = {
      available:false, backend:"bypass", error:null, enabled:Boolean(settings.stemSeparationEnabled),
      algorithmicLatencyFrames:0, analysisKind:"deterministic-low-latency-soft-separation",
      semanticSeparationGuaranteed:false, audibleMode:"host-direct-analysis-sidechain",
      hostStemFanout:false, ratios:{bass:0,drums:0,voice:0,effects:1,ambient:0},
      rms:{bass:0,drums:0,voice:0,effects:0,ambient:0}, reconstructionError:0, analysisStride:1,
      node:null, output, analysisSink, hostProcessorBypass:false, faultBypass:false, nonFiniteInputs:0,
      passthroughFrames:0, analyzedFrames:0
    };
    try {
      await prepare(ctx);
      const count = Math.max(1, Math.min(2, Number(channels) || 2));
      const node = new AudioWorkletNode(ctx, "yurika-five-stem-separator", {
        numberOfInputs:1, numberOfOutputs:1, channelCount:count,
        outputChannelCount:[count], channelCountMode:"explicit", channelInterpretation:"speakers"
      });
      input.connect(node); node.connect(analysisSink);
      node.port.onmessage = (event) => {
        const d = event?.data || {};
        if(d.type==="stem-fault"){
          stage.faultBypass=true; stage.enabled=false; stage.backend="analysis-fault";
          stage.error=String(d.error||"5-Stem analysis fault"); return;
        }
        if(d.type==="stem-input-sanitized"){
          stage.nonFiniteInputs=Number(d.nonFiniteInputs)||0; stage.onInputFault?.(d); return;
        }
        if(stage.faultBypass || d.type !== "stem-runtime") return;
        stage.nonFiniteInputs=Number(d.nonFiniteInputs)||stage.nonFiniteInputs;
        stage.enabled = d.enabled !== false;
        stage.ratios = d.ratios || stage.ratios;
        stage.rms = d.rms || stage.rms;
        stage.reconstructionError = Number(d.reconstructionError || 0);
        stage.analysisStride = Math.max(1, Number(d.analysisStride || stage.analysisStride || 1));
        stage.algorithmicLatencyFrames = Number(d.algorithmicLatencyFrames || 0);
        stage.analysisKind = d.analysisKind || stage.analysisKind;
        stage.semanticSeparationGuaranteed = Boolean(d.semanticSeparationGuaranteed);
        stage.passthroughFrames=Number(d.passthroughFrames)||stage.passthroughFrames;
        stage.analyzedFrames=Number(d.analyzedFrames)||stage.analyzedFrames;
      };
      stage.node = node; stage.available = true; stage.backend = "audio-worklet-5stem-analysis-sidechain";
      node.onprocessorerror=()=>{
        stage.hostProcessorBypass=true; stage.faultBypass=true; stage.available=false; stage.enabled=false;
        stage.backend="analysis-fault"; stage.error="5-Stem processor failed; analyser disabled; audible direct path unaffected";
        try{node.disconnect();}catch{}
      };
      apply(stage, settings);
      return { output, stage };
    } catch (error) {
      stage.error = String(error?.message || error);
      stage.available=false; stage.enabled=false; stage.backend="analysis-unavailable";
      try{stage.node?.disconnect();}catch{}
      return { output, stage };
    }
  }

  function apply(stage, settings = {}) {
    if (!stage) return;
    stage.enabled = settings.stemSeparationEnabled !== false && stage.available && !stage.faultBypass;
    stage.node?.port?.postMessage({type:"config", enabled:stage.enabled});
  }

  function snapshot(stage) {
    if (!stage) return null;
    return {
      available:Boolean(stage.available), enabled:Boolean(stage.enabled), backend:stage.backend || "bypass", error:stage.error || null,
      faultBypass:Boolean(stage.faultBypass),hostProcessorBypass:Boolean(stage.hostProcessorBypass),nonFiniteInputs:Number(stage.nonFiniteInputs)||0,
      algorithmicLatencyFrames:Number(stage.algorithmicLatencyFrames || 0), algorithmicLatencyMs:0,
      analysisKind:stage.analysisKind, semanticSeparationGuaranteed:Boolean(stage.semanticSeparationGuaranteed),
      audibleMode:stage.audibleMode||"host-direct-analysis-sidechain",hostStemFanout:false,
      passthroughFrames:Number(stage.passthroughFrames)||0,analyzedFrames:Number(stage.analyzedFrames)||0,
      ratios:{...stage.ratios}, rms:{...stage.rms}, reconstructionError:Number(stage.reconstructionError || 0), analysisStride:Number(stage.analysisStride || 1)
    };
  }

  globalThis.YurikaStemSeparator = Object.freeze({ createStage, apply, snapshot });
})();
