"use strict";
(() => {
  async function createStage(ctx, input, settings) {
    const output = ctx.createGain();
    const stage = {output, node:null, available:false, error:null, cut:0, depth:0, runtime:null};
    input.connect(output);
    apply(stage, settings);
    let node;
    try {
      await ctx.audioWorklet.addModule(chrome.runtime.getURL("analog-cut-worklet.mjs"));
      node = new AudioWorkletNode(ctx, "yurika-analog-cut", {
        numberOfInputs:1, numberOfOutputs:1, channelCount:2, outputChannelCount:[2],
        channelCountMode:"explicit", channelInterpretation:"speakers"
      });
      node.port.onmessage = ({data}) => { if (stage.available) stage.runtime = data; };
      node.onprocessorerror = () => {
        if (!stage.available) return;
        stage.available = false;
        stage.runtime = null;
        stage.error = "溝・温冷処理が停止しました";
        input.disconnect(node); node.disconnect(output); input.connect(output);
      };
      stage.node = node;
      node.port.postMessage({type:"config", cut:stage.cut, depth:stage.depth});
      input.connect(node); node.connect(output); input.disconnect(output);
      stage.available = true;
    } catch (error) {
      if (node) {
        try { input.disconnect(node); } catch {}
        try { node.disconnect(); } catch {}
        node.port.close();
      }
      stage.node = null;
      stage.error = String(error?.message || error);
    }
    return stage;
  }
  function apply(stage, s) {
    const cut = s.cartridgeEnabled && s.cartridgeMode !== "off" ? s.cartridgeGroove / 100 : 0;
    const depth = s.thermalEnabled ? s.thermalDepth / 100 : 0;
    if (cut === stage.cut && depth === stage.depth) return;
    if (!depth || !stage.depth) stage.runtime = null;
    stage.cut = cut;
    stage.depth = depth;
    stage.node?.port.postMessage({type:"config", cut, depth});
  }
  function snapshot(stage) {
    if (!stage) return null;
    return {available:stage.available, error:stage.error, cut:stage.cut, depth:stage.depth, runtime:stage.runtime};
  }
  globalThis.YurikaAnalogCut = Object.freeze({createStage, apply, snapshot});
})();
