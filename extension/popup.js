"use strict";

const { DEFAULTS, sanitizeSettings } = globalThis.YurikaAudioCore;
const AdaptiveV29 = globalThis.YurikaAdaptiveV29;
const HeadphoneProfiles = globalThis.YurikaHeadphoneProfiles;
const SpatialProfiles = globalThis.YurikaSpatialDeviceProfiles;

const ids = [
  "atomicNgClarityEnabled","atomicNgClarity",
  "atomicNgEnabled","atomicNgPhysicalEnabled","atomicNgMacroEnabled","atomicNgMonitorEnabled","atomicNgTier","atomicNgDistance","atomicNgAir","atomicNgOcclusion","atomicNgTransmission","atomicNgDiffraction","atomicNgReflection","atomicNgRoom","atomicNgPortal","atomicNgDepth","atomicNgZones","atomicNgHalo","atomicNgAlignment","atomicNgBass","atomicNgCrossover","atomicNgLowDb","atomicNgMidDb","atomicNgHighDb",
  "atomicDepth","atomicStereoEnabled","atomicStereoWidth","atomicWetBoostDb","atomicDirectBoostDb","atomicWetBalanceEnabled","atomicWetTargetDb","atomicCtcEnabled","atomicCtcAmount","atomicSpeakerAngle","atomicSpeakerDistance",
    "atomicEnabled","atomicAmount","atomicSpeed","atomicRadius","atomicElevation","atomicBackend","atomicGpuPreference","atomicHrtfSource","atomicFirEnabled","atomicFirBassDb","atomicFirMidDb","atomicFirAirDb",
  "enabled","preset","lowCutHz","bassDb","warmthDb","clarityDb","airDb","outputDb","compressor",
  "detail","width","reality","noiseReduction","spectralFill","hiResMode","aiHiResEnabled","aiHiResAmount","orRealityEnabled","orRealityAmount","orSourceMode","orSourceTone","orSourceStrength","orMouthFilm","dapMode","dapStrength",
  "selfDapEnabled","selfDapStrength","selfDapRestoration","selfDapRestorationCutoffKhz",
  "perspectiveEnabled","perspectiveDepth","spatialEnabled","spatialMode","spatialDeviceProfile","spatialOutputTarget","concertHallEnabled","concertHallMode","concertHallSeat","concertHallAmount","concertHallOccupancy","r5RealityEnabled","r5RealityAmount","r5RealityMode","virtualAmpEnabled","virtualAmpOpAmpEnabled","virtualAmpHeadroomDb","virtualAmpBody","stemSeparationEnabled","adaptiveSafetyEnabled",
  "sceneEnabled","sceneStrength","sceneExponent","sceneInertia","impactEnabled","impactAmount","seamNaturalizerEnabled","seamNaturalizerAmount","transientValleyEnabled","transientValleyAmount","transientEdgeEnabled","transientEdgeAmount","transientEdgeTone","orbitKeeperEnabled","deviceProfile","multiSpeakerEnabled","multiSpeakerAmount",
  "voiceMaterialEnabled","voiceMaterialAmount","voiceDepthMode","voiceTransparency","voiceAir","headphoneCorrectionEnabled","headphoneModel","headphoneCorrectionStrength","headphoneCalibrationEnabled","headphoneCalibrationStrength","hrtfEnabled","hrtfProfile","hrtfAmount","spatialTelemetryEnabled","reflectionCharacterEnabled","reflectionCharacterAmount","reflectionCharacterMode","avSyncEnabled","avSyncDelayMs",
  "dacMatrixMode","dacMatrixStrength","dacAkmWeight","dacEssWeight","dacTiWeight",
  "roomEnabled","roomMode","roomAmount","integrityEnabled","integrityMode","integrityStrength",
  "djEnabled","djCrossfader","djAutoMixSeconds","deckAGainDb","deckBGainDb","deckALowDb","deckAMidDb","deckAHighDb","deckBLowDb","deckBMidDb","deckBHighDb",
  "thermalEnabled","thermalDepth","cartridgeGroove","cartridgeEnabled","cartridgeMode","cartridgeAResistance","cartridgeACapacitance","cartridgeAGainDb",
  "cartridgeBResistance","cartridgeBCapacitance","cartridgeBGainDb","cartridgeCResistance","cartridgeCCapacitance","cartridgeCGainDb",
  "cartridgeMixA","cartridgeMixB","cartridgeMixC"
];
const el = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
const statusEl = document.getElementById("status");
const diagEl = {
  peak: document.getElementById("diagPeak"), rms: document.getElementById("diagRms"), corr: document.getElementById("diagCorr"),
  stereo: document.getElementById("diagStereo"), trim: document.getElementById("diagTrim"), limiter: document.getElementById("diagLimiter"),
  impact: document.getElementById("diagImpact"), compEscape: document.getElementById("diagCompEscape"), seam: document.getElementById("diagSeam"), valley: document.getElementById("diagValley"), edge: document.getElementById("diagEdge"), voice: document.getElementById("diagVoice"), headphone: document.getElementById("diagHeadphone"), orbit: document.getElementById("diagOrbit"), effectiveGain: document.getElementById("diagEffectiveGain"),
  supervisor: document.getElementById("diagSupervisor"), scene: document.getElementById("diagScene"), device: document.getElementById("diagDevice"),
  spatialOn:document.getElementById("diagSpatialOn"), spatialMode:document.getElementById("diagSpatialMode"), spatialOutput:document.getElementById("diagSpatialOutput"), spatialProfile:document.getElementById("diagSpatialProfile"), spatialIo:document.getElementById("diagSpatialIo"), spatialHrtf:document.getElementById("diagSpatialHrtf"), spatialStrength:document.getElementById("diagSpatialStrength"), spatialCuePreserve:document.getElementById("diagSpatialCuePreserve"), spatialShape:document.getElementById("diagSpatialShape"), spatialElevation:document.getElementById("diagSpatialElevation"), spatialCues:document.getElementById("diagSpatialCues"), spatialReflection:document.getElementById("diagSpatialReflection"), spatialCrosstalk:document.getElementById("diagSpatialCrosstalk"), spatialLatency:document.getElementById("diagSpatialLatency"), spatialGain:document.getElementById("diagSpatialGain"), spatialHeadroom:document.getElementById("diagSpatialHeadroom"), spatialFallback:document.getElementById("diagSpatialFallback"),
  r5State:document.getElementById("diagR5State"), r5Features:document.getElementById("diagR5Features"), r5Interaction:document.getElementById("diagR5Interaction"), r5Confidence:document.getElementById("diagR5Confidence"), r5Injection:document.getElementById("diagR5Injection"), r5Latency:document.getElementById("diagR5Latency"),
  aiContextRate:document.getElementById("diagAiContextRate"), aiRateGate:document.getElementById("diagAiRateGate"), aiWasm:document.getElementById("diagAiWasm"), aiDrives:document.getElementById("diagAiDrives"), aiMacroDensity:document.getElementById("diagAiMacroDensity"), aiResolutionDensity:document.getElementById("diagAiResolutionDensity"), aiResolutionControl:document.getElementById("diagAiResolutionControl"), aiBandwidthSource:document.getElementById("diagAiBandwidthSource"), aiBandwidthDensity:document.getElementById("diagAiBandwidthDensity"), aiBandwidthControl:document.getElementById("diagAiBandwidthControl"), aiNativeProtect:document.getElementById("diagAiNativeProtect"), aiBranchMask:document.getElementById("diagAiBranchMask"), aiBranchRms:document.getElementById("diagAiBranchRms"), aiInjectionRms:document.getElementById("diagAiInjectionRms"), aiStrategy:document.getElementById("diagAiStrategy"), aiHierarchy:document.getElementById("diagAiHierarchy"), aiObjects:document.getElementById("diagAiObjects"), aiDetector:document.getElementById("diagAiDetector"), aiLiveness:document.getElementById("diagAiLiveness"), aiCpu:document.getElementById("diagAiCpu"), aiBudget:document.getElementById("diagAiBudget"), aiBypass:document.getElementById("diagAiBypass"), aiLatency:document.getElementById("diagAiLatency"), aiGuarantee:document.getElementById("diagAiGuarantee"), aiDensityProfile:document.getElementById("diagAiDensityProfile"), aiDacBwePass:document.getElementById("diagAiDacBwePass"),
  hallState:document.getElementById("diagHallState"), hallMode:document.getElementById("diagHallMode"), hallSeat:document.getElementById("diagHallSeat"), hallRt60:document.getElementById("diagHallRt60"), hallPredelay:document.getElementById("diagHallPredelay"), hallBalance:document.getElementById("diagHallBalance"), hallDiffuse:document.getElementById("diagHallDiffuse"), hallOccupancy:document.getElementById("diagHallOccupancy"), hallOutput:document.getElementById("diagHallOutput"), hallWet:document.getElementById("diagHallWet"), hallLatency:document.getElementById("diagHallLatency"), hallBackend:document.getElementById("diagHallBackend"),
  ampState:document.getElementById("diagAmpState"), ampBackend:document.getElementById("diagAmpBackend"), ampPower:document.getElementById("diagAmpPower"), ampP1db:document.getElementById("diagAmpP1db"), ampOpAmp:document.getElementById("diagAmpOpAmp"), ampThdn:document.getElementById("diagAmpThdn"), ampSnr:document.getElementById("diagAmpSnr"), ampLevel:document.getElementById("diagAmpLevel"), ampLatency:document.getElementById("diagAmpLatency"), ampFault:document.getElementById("diagAmpFault"),
  stemState:document.getElementById("diagStemState"), stemBass:document.getElementById("diagStemBass"), stemDrums:document.getElementById("diagStemDrums"), stemVoice:document.getElementById("diagStemVoice"), stemEffects:document.getElementById("diagStemEffects"), stemAmbient:document.getElementById("diagStemAmbient"), stemRecon:document.getElementById("diagStemRecon"),
  itd:document.getElementById("diagItd"),ild:document.getElementById("diagIld"),iacc:document.getElementById("diagIacc"),localization:document.getElementById("diagLocalization"),hrtfCue:document.getElementById("diagHrtfCue"),avSync:document.getElementById("diagAvSync"),sessions:document.getElementById("diagSessions")
};
const RANGE_KEYS = new Set(["atomicNgClarity","atomicNgDistance","atomicNgAir","atomicNgOcclusion","atomicNgTransmission","atomicNgDiffraction","atomicNgReflection","atomicNgRoom","atomicNgPortal","atomicNgDepth","atomicNgZones","atomicNgHalo","atomicNgAlignment","atomicNgBass","atomicNgCrossover","atomicNgLowDb","atomicNgMidDb","atomicNgHighDb","bassDb","warmthDb","clarityDb","airDb","outputDb","detail","width","reality","noiseReduction","spectralFill","dapStrength","selfDapStrength","perspectiveDepth",
  "atomicDepth","atomicStereoWidth","atomicWetBoostDb","atomicDirectBoostDb","atomicWetTargetDb","atomicCtcAmount","atomicSpeakerAngle","atomicSpeakerDistance","atomicAmount","atomicSpeed","atomicRadius","atomicElevation","atomicFirBassDb","atomicFirMidDb","atomicFirAirDb",
  "concertHallAmount","concertHallOccupancy","r5RealityAmount","aiHiResAmount","orRealityAmount","orSourceStrength","orMouthFilm","virtualAmpHeadroomDb","virtualAmpBody","thermalDepth","cartridgeGroove","sceneStrength","sceneExponent","sceneInertia","impactAmount","seamNaturalizerAmount","transientValleyAmount","transientEdgeAmount","reflectionCharacterAmount","avSyncDelayMs","voiceMaterialAmount","voiceTransparency","voiceAir","headphoneCorrectionStrength","headphoneCalibrationStrength","hrtfAmount","multiSpeakerAmount","dacMatrixStrength","dacAkmWeight","dacEssWeight","dacTiWeight","roomAmount","integrityStrength","djCrossfader","djAutoMixSeconds","deckAGainDb","deckBGainDb","deckALowDb","deckAMidDb","deckAHighDb","deckBLowDb","deckBMidDb","deckBHighDb","cartridgeMixA","cartridgeMixB","cartridgeMixC"]);
const pendingTimers = new Map();
const fieldGeneration = new Map();
let uiState = { ...DEFAULTS };
let actionQueue = Promise.resolve();
let initialized = false;
let statusTimer = null;

const dbText = (v) => `${Number(v) > 0 ? "+" : ""}${Number(v).toFixed(1)} dB`;
async function send(type, extra = {}) {
  try {
    return await chrome.runtime.sendMessage({ target:"service-worker", type, ...extra });
  } catch (error) {
    return { ok:false, error:`拡張内部通信エラー: ${error?.message || String(error)}` };
  }
}

function setActionStatus(text, state="info") {
  const message = String(text || "");
  const mix = document.getElementById("mixActionStatus");
  if (mix) { mix.textContent = message; mix.dataset.state = state; }
}

function enqueueUiAction(task) {
  const run = actionQueue.then(task, task);
  actionQueue = run.catch(() => {});
  return run;
}

function readControlValue(key) {
  const node = el[key];
  if (!node) return undefined;
  if (node.type === "checkbox") return Boolean(node.checked);
  if (node.type === "range" || node.tagName === "SELECT" && ["lowCutHz","selfDapRestorationCutoffKhz"].includes(key)) return Number(node.value);
  return node.value;
}

function render(settings) {
  uiState = sanitizeSettings({ ...DEFAULTS, ...(settings || {}) });
  for (const [key, value] of Object.entries(uiState)) {
    if (!el[key]) continue;
    if (el[key].type === "checkbox") el[key].checked = Boolean(value);
    else el[key].value = String(value);
  }
  updateOutputs();
  updateAvSyncUi();
}

function updateOutputs() {
  const clarityOut=document.getElementById("atomicNgClarityOut");if(clarityOut&&el.atomicNgClarity)clarityOut.textContent=Number(el.atomicNgClarity.value).toFixed(0);
  for(const key of ["atomicNgDistance","atomicNgAir","atomicNgOcclusion","atomicNgTransmission","atomicNgDiffraction","atomicNgReflection","atomicNgRoom","atomicNgPortal","atomicNgDepth","atomicNgZones","atomicNgHalo","atomicNgAlignment","atomicNgBass","atomicNgCrossover","atomicNgLowDb","atomicNgMidDb","atomicNgHighDb","atomicDepth","atomicStereoWidth","atomicWetBoostDb","atomicDirectBoostDb","atomicWetTargetDb","atomicCtcAmount","atomicSpeakerAngle","atomicSpeakerDistance","atomicAmount","atomicSpeed","atomicRadius","atomicElevation","atomicFirBassDb","atomicFirMidDb","atomicFirAirDb"]){const o=document.getElementById(`${key}Out`);if(o&&el[key])o.textContent=key.includes("Db")?dbText(el[key].value):Number(el[key].value).toFixed(1);}
  for (const key of ["bassDb","warmthDb","clarityDb","airDb","outputDb","deckAGainDb","deckBGainDb"]) { const o=document.getElementById(`${key}Out`); if(o)o.textContent=dbText(el[key].value); }
  for (const key of ["detail","width","reality","noiseReduction","spectralFill","aiHiResAmount","orRealityAmount","orSourceStrength","orMouthFilm","dapStrength","selfDapStrength","perspectiveDepth","concertHallAmount","concertHallOccupancy","r5RealityAmount","virtualAmpHeadroomDb","virtualAmpBody","thermalDepth","cartridgeGroove","sceneStrength","sceneExponent","sceneInertia","impactAmount","seamNaturalizerAmount","transientValleyAmount","transientEdgeAmount","reflectionCharacterAmount","avSyncDelayMs","voiceMaterialAmount","voiceTransparency","voiceAir","headphoneCorrectionStrength","headphoneCalibrationStrength","hrtfAmount","multiSpeakerAmount","dacMatrixStrength","dacAkmWeight","dacEssWeight","dacTiWeight","roomAmount","integrityStrength","djCrossfader","deckALowDb","deckAMidDb","deckAHighDb","deckBLowDb","deckBMidDb","deckBHighDb","cartridgeMixA","cartridgeMixB","cartridgeMixC"]) { const o=document.getElementById(`${key}Out`); if(o)o.textContent=Number(el[key].value).toFixed(1); }
  const expOut=document.getElementById("sceneExponentOut"); if(expOut) expOut.textContent=Number(el.sceneExponent.value).toFixed(2);
  const ampHr=document.getElementById("virtualAmpHeadroomDbOut"); if(ampHr&&el.virtualAmpHeadroomDb)ampHr.textContent=`${Number(el.virtualAmpHeadroomDb.value).toFixed(1)} dB`;
  const mixSeconds=document.getElementById("djAutoMixSecondsOut"); if(mixSeconds)mixSeconds.textContent=`${Number(el.djAutoMixSeconds.value).toFixed(1)} s`;
}

function updateAvSyncUi(){
  if(!el.avSyncDelayMs)return;
  const enabled=Boolean(uiState.avSyncEnabled);
  el.avSyncDelayMs.disabled=!enabled;
  el.avSyncDelayMs.setAttribute("aria-disabled",String(!enabled));
  const label=el.avSyncDelayMs.closest("label");
  if(label)label.style.opacity=enabled?"1":"0.62";
}

function updateLocalField(key) {
  fieldGeneration.set(key, (fieldGeneration.get(key) || 0) + 1);
  const rawValue = readControlValue(key);
  const next = sanitizeSettings({ ...uiState, [key]: rawValue, enabled: uiState.enabled, preset: uiState.preset });
  uiState = next;
  if (el[key]) {
    if (el[key].type === "checkbox") el[key].checked = Boolean(next[key]);
    else el[key].value = String(next[key]);
  }
  updateOutputs();
  if(key==="avSyncEnabled"||key==="avSyncDelayMs")updateAvSyncUi();
  return next[key];
}

async function flushField(key) {
  const timer = pendingTimers.get(key);
  if (timer) clearTimeout(timer);
  pendingTimers.delete(key);
  const value = uiState[key];
  const generation = fieldGeneration.get(key) || 0;
  return enqueueUiAction(async () => {
    const result = await send("APPLY_PATCH", { patch: { [key]: value } });
    if (!result?.ok) {
      statusEl.textContent = result?.error || "設定更新に失敗";
      setActionStatus(statusEl.textContent, "error");
      const canonical = await send("GET_SETTINGS");
      if (canonical?.ok) render(canonical.settings);
      return result;
    }
    // Only accept the acknowledged field. Never repaint unrelated layers from a slider response.
    if (result.settings && Object.prototype.hasOwnProperty.call(result.settings, key) && (fieldGeneration.get(key) || 0) === generation) {
      uiState = sanitizeSettings({ ...uiState, [key]: result.settings[key], enabled: uiState.enabled, preset: uiState.preset });
      if (el[key]?.type === "checkbox") el[key].checked = Boolean(uiState[key]);
      else if (el[key]) el[key].value = String(uiState[key]);
      updateOutputs();
    }
    if (key.startsWith("atomic") || key === "hiResMode" || key === "aiHiResEnabled" || key === "aiHiResAmount" || key === "orRealityEnabled" || key === "orRealityAmount" || key === "virtualAmpEnabled" || key === "virtualAmpOpAmpEnabled" || key === "virtualAmpHeadroomDb" || key === "stemSeparationEnabled" || key === "spatialEnabled" || key === "spatialMode" || key === "spatialDeviceProfile" || key === "spatialOutputTarget" || key === "concertHallEnabled" || key === "concertHallMode" || key === "concertHallSeat" || key === "concertHallAmount" || key === "concertHallOccupancy" || key === "r5RealityEnabled" || key === "r5RealityAmount" || key === "r5RealityMode" || key === "selfDapEnabled" || key === "perspectiveEnabled" || key === "dapMode" || key === "sceneEnabled" || key === "impactEnabled" || key === "seamNaturalizerEnabled" || key === "transientValleyEnabled" || key === "transientEdgeEnabled" || key === "transientEdgeTone" || key === "voiceMaterialEnabled" || key === "voiceDepthMode" || key === "headphoneCorrectionEnabled" || key === "headphoneModel" || key === "hrtfEnabled" || key === "hrtfProfile" || key === "spatialTelemetryEnabled" || key === "reflectionCharacterEnabled" || key === "reflectionCharacterMode" || key === "avSyncEnabled" || key === "orbitKeeperEnabled" || key === "deviceProfile" || key === "multiSpeakerEnabled") await refreshStatus();
    return result;
  });
}

function scheduleFieldPatch(key) {
  const old = pendingTimers.get(key);
  if (old) clearTimeout(old);
  pendingTimers.set(key, setTimeout(() => { void flushField(key); }, 40));
}

function flushAllPendingBestEffort() {
  for (const key of [...pendingTimers.keys()]) void flushField(key);
}

async function setEnabled(enabled) {
  el.enabled.disabled = true;
  try {
    await enqueueUiAction(async () => {
      statusEl.textContent = enabled ? "DSPを開始しています…" : "DSPを停止しています…";
      // Re-arm the activeTab grant on the same user gesture before tabCapture startup.
      if(enabled) await send("REGISTER_ACTIVE_TAB_GRANT");
      const response = await send("SET_ENABLED", { enabled });
      if (!response?.ok) {
        // Do not lie to the UI: a failed new capture can coexist with an already-live session.
        const actualEnabled=Boolean(response?.settings?.enabled);
        uiState = sanitizeSettings({ ...uiState, ...(response?.settings||{}), enabled:actualEnabled });
        el.enabled.checked = actualEnabled;
        statusEl.textContent = response?.error || "開始できませんでした";
        await refreshStatus();
        return;
      }
      uiState = sanitizeSettings({ ...uiState, ...(response.settings||{}), enabled:Boolean(response.settings?.enabled) });
      el.enabled.checked = uiState.enabled;
      await refreshStatus();
    });
  } catch (error) {
    statusEl.textContent = error?.message || String(error);
    await refreshStatus().catch(()=>{});
  } finally {
    el.enabled.disabled = false;
  }
}

function dbfs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return "-∞ dBFS";
  return `${(20 * Math.log10(n)).toFixed(1)} dBFS`;
}

function renderAtomicSphere(s){
  renderAudioQuality(s);
  const ng=s?.atomicSphere?.nextgen,ngText=document.getElementById("atomicNgState");
  if(ngText){const timing=ng?.composerTiming;ngText.textContent=!uiState.atomicNgEnabled?"次世代空間: OFF":!s?.atomicSphere?.enabled?"Atomic SphereをONにすると有効になります":ng?.lastFault?`安全復帰: ${ng.lastFault}`:`Au-79 / Tier ${ng?.tier??"待機"} / epoch ${ng?.epochId??0} / 更新 ${ng?.dirtySourceCount??0}音源 / Composer P95 ${timing?.p95Ms?.toFixed(3)??"未測定"} ms`; }
  const a=s?.atomicSphere,text=document.getElementById("atomicState"),canvas=document.getElementById("atomicSphereView");
  globalThis.YurikaAtomicDiagnostics?.render(s,uiState);
  if(!canvas)return;const g=canvas.getContext("2d");if(!g)return;
  const w=canvas.width,h=canvas.height;g.clearRect(0,0,w,h);
  g.fillStyle="rgba(12,15,25,.65)";g.fillRect(0,0,w,h);
  g.strokeStyle="rgba(224,190,95,.22)";g.lineWidth=1;
  for(const r of [24,40,57,73]){g.beginPath();g.ellipse(w*.52,h*.50,r,r*.46,.25,0,Math.PI*2);g.stroke();}
  const positions=a?.positions?.length?a.positions:globalThis.YurikaAtomicCore?.objectsAt(0,uiState)?.positions||[];
  const colors={K:"#fff7c9",L:"#ffd46a",M:"#eeb652",N:"#ab8ce5",O:"#7dbbe4",P:"#8ce5c2"};
  for(const p of [...positions].sort((a,b)=>b.z-a.z)){
    const scale=13/(1+p.z*.045),x=w*.52+p.x*scale,y=h*.50-p.y*scale;
    g.fillStyle=colors[p.shell]||"#eac66a";g.globalAlpha=p.z>0?.55:.95;g.beginPath();g.arc(x,y,p.z>0?1.6:2.2,0,Math.PI*2);g.fill();
  }
  g.globalAlpha=1;g.fillStyle="#ffdf80";g.beginPath();g.arc(w*.52,h*.50,9,0,Math.PI*2);g.fill();
  g.font="12px system-ui";g.fillStyle="#fff0bd";g.fillText("+79e",w*.52+13,h*.50+4);
  g.fillStyle="#e0d3b9";g.fillText("K 2 · L 8 · M 18",12,24);g.fillText("N 32 · O 18 · P 1",12,43);
  g.fillStyle="#ababbc";g.fillText("中心を保ち、周囲が動く",12,h-13);
}

let orQualityExport=null;
function renderOrQuality(s){
  const source=s?.orReality?.source, rtSource=source?.runtime, cfgSource=source?.config;
  const readout=document.getElementById("orSourceState");
  if(readout)readout.textContent=source?.error || (!s?.active?"再生待機中":!s?.orReality?.enabled?"OR OFF":
    !cfgSource||cfgSource.mode==="off"?"従来のORで再生中":!cfgSource.strength?"再合成の適用量 0%":
    !rtSource?"音を解析中":`${rtSource.reason} · 基音 ${rtSource.pitchHz?.toFixed(0)??"—"} Hz · 作動量 母音 ${Math.round(rtSource.voiceMix*100)}% / 撥弦 ${Math.round(rtSource.pluckMix*100)}% · 追加音 ${rtSource.addedRelativeDb?.toFixed(1)??"—"} dB（入力比）`);
  const q=s?.orQuality||{},r=q.report,m=r?.orRealityMeasurement||{},cfg=r?.orRealityConfig||{};
  orQualityExport=r||null;
  const put=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
  const db=v=>typeof v==="number"&&Number.isFinite(v)?`${v.toFixed(4)} dB`:"--";
  const n=v=>typeof v==="number"&&Number.isFinite(v)?v.toFixed(6):"--";
  const rows=r?.stages||[],i=rows[0],o=rows[1];
  const running=q.state==="running"||q.state==="finalizing";
  put("orQualityState",!q.available?`利用不可: ${q.error||"DSP未起動"}`:q.state==="running"?"OR直前／直後を3秒観測中":q.state==="finalizing"?"集計中":q.state==="complete"?(m.valid?"実測完了 / 2か所を全サンプル観測":"測定完了 / 有効音声不足"):q.state==="error"?`エラー: ${q.error||"unknown"}`:q.state==="cancelled"?"中止しました":"未測定");
  const run=document.getElementById("orQualityRun"),cancel=document.getElementById("orQualityCancel"),exp=document.getElementById("orQualityExport");
  if(run)run.disabled=!q.available||running;if(cancel)cancel.disabled=!running;if(exp)exp.disabled=!r;
  const st=cfg.atStart,ed=cfg.atEnd;
  put("orQualityEnabled",st?`${st.enabled?"ON":"OFF"} / Amount ${st.amount}%${cfg.settingsChanged?" / 計測中設定変更・参考値":""}`:"--");
  const rt=ed?.runtime||s?.orReality?.runtime||{},op=rt.optimizer||{};
  put("orQualityOptimizer",typeof op.choice==="number"?`選択 ${(op.choice*100).toFixed(1)}% / 平滑後 ${((rt.smoothedAmount??rt.effective??0)*100).toFixed(1)}% / 中域実効 ${((rt.actualBodyAmount??0)*100).toFixed(1)}% / 倍音実効 ${((rt.actualHarmonicAmount??0)*100).toFixed(1)}% / 設定上限 ${ed?.amount??st?.amount??"--"}% / ノイズ警戒 ${((op.noiseRisk||0)*100).toFixed(0)}% / 高域量警戒 ${((op.missingHighRisk||0)*100).toFixed(0)}%（品質不良判定ではない）`:"--");
  put("orQualityRms",i&&o?`${db(i.rmsDbfs)} → ${db(o.rmsDbfs)} / Δ${db(m.rmsDeltaDb)}`:"--");
  put("orQualityPeak",i&&o?`Peak ${db(i.samplePeakDbfs)}→${db(o.samplePeakDbfs)} / Crest ${db(i.crestDb)}→${db(o.crestDb)}`:"--");
  put("orQualityResidual",m.valid?`${db(m.residualRmsRelativeDb)} / 補正量 ${db(m.levelMatchGainDb)}`:"--");
  put("orQualityWaveCorr",m.valid?n(m.waveCorrelation):"--");
  put("orQualityStereo",i&&o?`L/R ${n(i.correlation)} → ${n(o.correlation)} / Side-Mid Δ${db(m.sideMidDeltaDb)}`:"--");
  const bands=r?.levelMatchedAB;
  put("orQualitySpectrum",bands?bands.bandDeltaAfterLevelMatchDb?.map((v,j)=>`${bands.bandLabels[j]}Hz ${db(v)}`).join(" ｜ "):"--");
  put("orQualityFaults",i&&o?`入力Clip ${i.clipSamplesObserved}・非有限 ${i.nonFiniteFramesObserved} / 出力Clip ${o.clipSamplesObserved}・非有限 ${o.nonFiniteFramesObserved}`:"--");
}

let finalQualityExport=null;
function renderFinalQuality(s){
  const q=s?.finalQuality||{},r=q.report;
  finalQualityExport=r||null;
  const set=(id,v)=>{const n=document.getElementById(id);if(n)n.textContent=v;};
  const fmt=v=>typeof v==="number"&&Number.isFinite(v)?v.toFixed(2):"--";
  const db=v=>`${fmt(v)} dB`;
  const running=q.state==="running"||q.state==="finalizing";
  set("finalQualityState",!q.available?`利用不可 / ${q.error||"DSP未起動"}`:
    q.state==="running"?"録音せず信号統計を観測中（6秒）...":
    q.state==="finalizing"?"測定結果を集計中...":
    q.state==="complete"&&r?(r.stages?.[r.finalIndex]?.signalPresent?`測定完了 / ${r.stages?.length||0}境界 / ${fmt(r.durationSec)}秒`:`測定完了ですが、最終出力は無音でした / ${fmt(r.durationSec)}秒`):
    q.state==="error"?`測定エラー / ${q.error||"unknown"}`:
    q.state==="cancelled"?"測定は中止されました":"未測定 / DSP再生中に測定できます");
  const run=document.getElementById("finalQualityRun"),cancel=document.getElementById("finalQualityCancel"),exp=document.getElementById("finalQualityExport");
  if(run)run.disabled=!q.available||running;
  if(cancel)cancel.disabled=!running;
  if(exp)exp.disabled=!r;
  const rows=r?.stages||[],input=rows[r?.referenceIndex],output=rows[r?.finalIndex];
  set("finalQualityInput",input?`${db(input.rmsDbfs)} / ${db(input.samplePeakDbfs)}`:"--");
  set("finalQualityOutput",output?`${db(output.rmsDbfs)} / ${db(output.samplePeakDbfs)}`:"--");
  set("finalQualityCorrelation",input&&output?`${fmt(input.correlation)} → ${fmt(output.correlation)}`:"--");
  set("finalQualityBands",output?`低域 ${db(output.lowChangeDb)} / 高域 ${db(output.highChangeDb)}`:"--");
  set("finalQualityTruePeak",input&&output?`${db(input.truePeak4xDbtp)} → ${db(output.truePeak4xDbtp)}`:"--");
  set("finalQualityLevelMatch",r?.levelMatchedAB?db(r.levelMatchedAB.gainForProcessedDb):"--");
  const dw=r?.atomicDryWet;
  set("finalQualityDryWet",dw?`Dry ${db(dw.dryRmsDbfs)} / Wet ${db(dw.wetRmsDbfs)} / Wet-Dry ${db(dw.wetToDryDb)}`:"--");
  const band=r?.levelMatchedAB;
  set("finalQualitySpectrum",band?band.bandDeltaAfterLevelMatchDb?.map((v,i)=>`${band.bandLabels[i]}: ${db(v)}`).join(' ｜ '):"--");
  set("finalQualityFaults",output?`Clip ${output.clipSamplesObserved}, NaN/Inf ${output.nonFiniteFramesObserved}`:"--");
  set("finalQualityDuration",r?`${fmt(r.durationSec)}秒 / ${fmt((r.rate||0)/1000)}kHz`:"--");
  const container=document.getElementById("finalQualityStages");if(!container)return;
  // Avoid repainting a long table for every 500ms status poll.
  const signature=r?`${r.atMs||0}:${rows.length}`:"none";
  if(container.dataset.signature===signature)return;
  container.dataset.signature=signature;container.replaceChildren();
  if(!r){container.textContent="測定後に表示します。";return;}
  const table=document.createElement("table");table.style.cssText="font-size:11px;min-width:630px;width:100%;border-collapse:collapse";
  const head=document.createElement("tr");
  for(const name of ["音声境界","RMS","Peak","Crest","L/R相関","左右レベル差","低域比","高域比","Clip*","非有限*"]){const th=document.createElement("th");th.textContent=name;th.style.padding="5px";head.append(th);}
  const thead=document.createElement("thead");thead.append(head);table.append(thead);
  const body=document.createElement("tbody");
  for(let i=0;i<rows.length;i++){
    const row=rows[i],tr=document.createElement("tr");
    const cells=[row.name,db(row.rmsDbfs),db(row.samplePeakDbfs),db(row.crestDb),fmt(row.correlation),db(row.ildDb),db(row.lowChangeDb),db(row.highChangeDb),String(row.clipSamplesObserved),String(row.nonFiniteFramesObserved)];
    for(const value of cells){const td=document.createElement("td");td.textContent=value;td.style.cssText="padding:5px;border-top:1px solid #6665;white-space:nowrap";tr.append(td);}
    if(i===r.finalIndex)tr.style.fontWeight="bold";
    body.append(tr);
  }
  table.append(body);container.append(table);
  const foot=document.createElement("p");foot.textContent="*途中段は1/16間引き、Captured inputとPlayback feedは全サンプル観測。無音・信号未接続段は数値が--になります。";container.append(foot);
}

function renderAudioQuality(s){
  renderFinalQuality(s);
  renderOrQuality(s);
  const q=s?.atomicSphere?.runtime?.audioQuality,c=s?.atomicSphere?.runtime?.nextgen?.clarity;
  const put=(id,value)=>{const n=document.getElementById(id);if(n)n.textContent=value;};
  const num=(v,d=2)=>typeof v==="number"&&Number.isFinite(v)?v.toFixed(d):"--";
  const dB=v=>`${num(v)} dB`,a=s?.atomicSphere;
  put("audioQualityState",!a?.enabled?"Atomic SphereをONにすると実測します":q?.nonFiniteFrames||q?.outputClippedSamples?`要確認 / 非有限 ${q.nonFiniteFrames} frame / 出力Clip ${q.outputClippedSamples} sample`:!q?.available?"有効な音声区間を待っています":`実測 ${num(q.durationMs/1000,2)}秒 / この区間の非有限 ${q.nonFiniteFrames}・出力Clip ${q.outputClippedSamples} / 聴感評価は未判定`);
  for(const id of ["audioQualityLevel","audioQualityPeak","audioQualityStereo","audioQualityCenter","audioQualityBands","audioQualityDifference"])put(id,"--");
  if(q?.available){
    put("audioQualityLevel",`${dB(q.inputRmsDb)} → ${dB(q.outputRmsDb)} / 差 ${dB(q.gainChangeDb)}`);
    put("audioQualityPeak",`出力 ${dB(q.outputPeakDb)} / Crest ${dB(q.inputCrestDb)} → ${dB(q.outputCrestDb)}`);
    put("audioQualityStereo",`相関 ${num(q.inputCorrelation,3)} → ${num(q.outputCorrelation,3)} / 出力Side/Mid ${dB(q.outputSideMidDb)}`);
    put("audioQualityCenter",q.centerApplicable?`${dB(q.centerLeakageDb)}（小さいほど、このmono入力のSide漏れが少ない）`:"対象外 / この区間の入力はmonoではありません");
    put("audioQualityBands",`低域 ${dB(q.lowBandChangeDb)} / 高域 ${dB(q.highBandChangeDb)}（簡易指標）`);
    put("audioQualityDifference",`${q.differenceBelowFloor?"≤ ":""}${dB(q.levelMatchedDifferenceDb)} / 大きさは良し悪しを示しません`);
  }
  put("audioQualityClarity",!c?"未取得":c.faultBypass?`安全復帰 / fault ${c.faults}`:!c.active?"OFF / 反射音の保護なし":`保護量 ${num(c.strength*100,0)}% / 反射エネルギー変化 ${dB(c.wetEnergyChangeDb)} / 最大アタック抑制 ${dB(c.maxAttackReductionDb)}`);
}

function renderDiagnostics(s) {
  renderAtomicSphere(s);
  const captureEl=document.getElementById("diagTabCapture"),cap=s?.captureDiagnostics||{};
  if(captureEl){
    const age=Number.isFinite(Number(cap.streamAgeMs))?`${Number(cap.streamAgeMs).toFixed(0)}ms`:"--";
    const err=cap.lastError?` / ERR ${cap.lastErrorName?cap.lastErrorName+": ":""}${cap.lastError}`:"";
    captureEl.textContent=`${cap.stage||"idle"} / attempt ${Number(cap.attempts||cap.attempt||0)} / retry ${Number(cap.retries||0)} / ID age ${age}${err}`;
    captureEl.title="getMediaStreamId取得→offscreenで即consume→DSP構築の順を診断。Error starting tab capture時は一度だけ新しいstream IDで自動再試行します。";
  }
  if (!diagEl.peak) return;
  diagEl.peak.textContent = Number.isFinite(Number(s?.safetyPeak)) ? dbfs(s.safetyPeak) : "--";
  diagEl.rms.textContent = Number.isFinite(Number(s?.safetyRms)) ? dbfs(s.safetyRms) : "--";
  diagEl.corr.textContent = Number.isFinite(Number(s?.stereoCorrelation)) ? Number(s.stereoCorrelation).toFixed(5) : "--";
  diagEl.stereo.textContent = s?.stereoClass || "--";
  diagEl.trim.textContent = Number.isFinite(Number(s?.adaptiveTrimDb)) ? `${Number(s.adaptiveTrimDb).toFixed(2)} dB` : "0.00 dB";
  if (diagEl.limiter) diagEl.limiter.textContent = Number.isFinite(Number(s?.limiterReductionDb)) ? `${Number(s.limiterReductionDb).toFixed(2)} dB` : "--";
  const guardEl=document.getElementById("diagOutputGuard"),guard=s?.outputGuard;
  if(guardEl){
    guardEl.textContent=!guard?"--":guard.available?`-0.30 dBFS / GR ${Number(guard.reductionDb||0).toFixed(2)} dB / +${Number(guard.algorithmicLatencyMs||0).toFixed(1)} ms`:"Fallback / -0.30 dBFS";
    guardEl.title=guard?.error||"全入力の合成後にピークを抑えます。GRが頻繁に大きくなる場合はOutputを下げてください。";
  }
  if (diagEl.impact) diagEl.impact.textContent = Number.isFinite(Number(s?.impactGain)) ? Number(s.impactGain).toFixed(4) : "0.0000";
  if (diagEl.compEscape) diagEl.compEscape.textContent = Number.isFinite(Number(s?.compressorEscape)) ? `${(Math.max(0,Number(s.compressorEscape))*100).toFixed(0)}%` : "0%";
  if (diagEl.seam) diagEl.seam.textContent = Number.isFinite(Number(s?.seamConfidence)) ? `${Number(s.seamConfidence).toFixed(3)} / ${Number(s.seamEvents||0)}` : "0.000";
  if (diagEl.valley) diagEl.valley.textContent = Number.isFinite(Number(s?.transientValleyDepthDb)) ? `-${Number(s.transientValleyDepthDb).toFixed(3)} dB / ${Number(s.transientValleyTriggers||0)} (gate ${Number(s.transientValleyRejects||0)})` : "0.000 dB";
  if (diagEl.edge) diagEl.edge.textContent = Number.isFinite(Number(s?.transientEdgeWet)) ? `${Number(s.transientEdgeWet).toFixed(4)} / ${Number(s.transientEdgeTriggers||0)} (gate ${Number(s.transientEdgeRejects||0)})` : "0.0000";
  if (diagEl.voice) {
    const stable=Number(s?.voiceConfidence), raw=Number(s?.voiceConfidenceRaw), syn=Number(s?.voiceSyntheticTendency), synRaw=Number(s?.voiceSyntheticTendencyRaw);
    diagEl.voice.textContent=Number.isFinite(stable)?`${stable.toFixed(3)} / syn ${Number.isFinite(syn)?syn.toFixed(3):"0.000"}`:"0.000";
    diagEl.voice.title=Number.isFinite(raw)?`Raw Voice ${raw.toFixed(3)} / Raw synthetic ${Number.isFinite(synRaw)?synRaw.toFixed(3):"0.000"}`:"";
  }
  if (diagEl.headphone) diagEl.headphone.textContent = s?.headphoneEffectiveMode ? `${s.headphoneModel || "generic"}${s.headphoneCalibrationEnabled ? " / CAL" : ""}${s.hrtfEffectiveEnabled ? ` / HRTF ${s.hrtfEffectiveProfile||s.hrtfProfile}` : ""}` : "inactive"; const hpState=document.getElementById("headphoneAutoState"); if(hpState)hpState.textContent=`Output: ${s?.headphoneOutputLabel||"not selected"} / sink:${s?.headphoneOutputSinkApplied?"active":(s?.headphoneOutputDeviceSelected?"selected":"default")} / calibration:${s?.headphoneCalibrationEnabled?"measurement":"profile only"}`;
  if (diagEl.orbit) diagEl.orbit.textContent = Number.isFinite(Number(s?.orbitHealthScore)) ? `${Number(s.orbitHealthScore).toFixed(0)} / L${Number(s.orbitLevel||0)}${s?.orbitDegraded ? " SAFE" : ""}` : "--";
  const sm=s?.spatialMetrics||{};
  if(diagEl.itd)diagEl.itd.textContent=Number.isFinite(Number(sm.itdMs))?`${Number(sm.itdMs).toFixed(3)} ms`:"--";
  if(diagEl.ild)diagEl.ild.textContent=Number.isFinite(Number(sm.ildDb))?`${Number(sm.ildDb).toFixed(2)} dB`:"--";
  if(diagEl.iacc)diagEl.iacc.textContent=Number.isFinite(Number(sm.iacc))?`${Number(sm.iacc).toFixed(4)}${Number.isFinite(Number(sm.iaccSigned))&&Number(sm.iaccSigned)<0?" (inv)":""}`:"--";
  if(diagEl.localization)diagEl.localization.textContent=Number.isFinite(Number(sm.localizationErrorProxyDeg))?`${Number(sm.localizationErrorProxyDeg).toFixed(1)}° proxy`:"--";
  if(diagEl.hrtfCue){
    const stable=Number(sm.hrtfCueConsistency),raw=Number(sm.hrtfCueConsistencyRaw);
    diagEl.hrtfCue.textContent=Number.isFinite(stable)?`${stable.toFixed(0)}/100`:"--";
    diagEl.hrtfCue.title=Number.isFinite(raw)?`Raw HRTF cue ${raw.toFixed(1)}/100 / stable=9-report median`:"";
  }
  if(diagEl.avSync){
    const total=Number(s?.avSyncEstimatedAudioLatencyMs),base=Number(s?.avSyncBaseLatencyMs),applied=Number(s?.avSyncAppliedDelayMs);
    if(Number.isFinite(total)){
      diagEl.avSync.textContent=Number.isFinite(applied)&&applied>0.05?`${total.toFixed(1)} ms (+${applied.toFixed(1)} A/V)`:`${total.toFixed(1)} ms`;
      diagEl.avSync.title=Number.isFinite(base)?`Base ${base.toFixed(1)} ms / Applied A/V delay ${Number.isFinite(applied)?applied.toFixed(1):"0.0"} ms / Policy ${s?.contextLatencyPolicy||"unknown"}`:"";
    }else{diagEl.avSync.textContent="--";diagEl.avSync.title="";}
  }
  if(diagEl.sessions)diagEl.sessions.textContent=`${Number(s?.sessionCount||0)} / ${Number(s?.maxSessions||1)}`;
  if (diagEl.effectiveGain) diagEl.effectiveGain.textContent = Number.isFinite(Number(s?.effectiveLevelDb)) ? `${Number(s.effectiveLevelDb).toFixed(3)} dB` : "0.000 dB";
  const sup = s?.safetyFaultLatched ? "通常音声バイパス / DSP復帰待ち" : s?.safetyMeterAvailable ? "ACTIVE" : "fallback";
  diagEl.supervisor.textContent = `${sup}${Number(s?.runtimeRecoveries || 0) ? ` / rec ${s.runtimeRecoveries}` : ""}`;
  if (diagEl.scene) diagEl.scene.textContent = s?.scenePatternId === null || s?.scenePatternId === undefined ? "--" : `#${s.scenePatternId} / A${String(s.sceneAccent ?? 0).padStart(2,"0")}`;
  if (diagEl.device) diagEl.device.textContent = s?.deviceProfile || "stereo";
  const sp=s?.spatial3d||{};
  if(diagEl.spatialOn)diagEl.spatialOn.textContent=sp.enabled?"ON":"OFF";
  if(diagEl.spatialMode)diagEl.spatialMode.textContent=sp.mode||"--";
  if(diagEl.spatialOutput)diagEl.spatialOutput.textContent=sp.outputDevice||"Default";
  if(diagEl.spatialProfile)diagEl.spatialProfile.textContent=sp.resolvedDeviceProfile||"--";
  if(diagEl.spatialIo)diagEl.spatialIo.textContent=Number.isFinite(Number(sp.sampleRate))?`${Number(sp.outputChannels||0)}ch / ${(Number(sp.sampleRate)/1000).toFixed(1)} kHz`:`${Number(sp.outputChannels||0)}ch / --`;
  if(diagEl.spatialHrtf)diagEl.spatialHrtf.textContent=sp.hrtfProfile||"--";
  if(diagEl.spatialStrength)diagEl.spatialStrength.textContent=Number.isFinite(Number(sp.spatialStrength))?Number(sp.spatialStrength).toFixed(3):"--";
  if(diagEl.spatialCuePreserve)diagEl.spatialCuePreserve.textContent=Number.isFinite(Number(sp.cuePreservationFactor))?Number(sp.cuePreservationFactor).toFixed(2):"--";
  if(diagEl.spatialShape)diagEl.spatialShape.textContent=Number.isFinite(Number(sp.width))?`${Number(sp.width).toFixed(3)} / ${Number(sp.depth||0).toFixed(3)}`:"--";
  if(diagEl.spatialElevation)diagEl.spatialElevation.textContent=Number.isFinite(Number(sp.elevation))?Number(sp.elevation).toFixed(3):"--";
  if(diagEl.spatialCues)diagEl.spatialCues.textContent=Number.isFinite(Number(sp.itdAmountMs))?`${Number(sp.itdAmountMs).toFixed(3)} ms / ${Number(sp.ildAmountDb||0).toFixed(2)} dB`:"--";
  if(diagEl.spatialReflection)diagEl.spatialReflection.textContent=Number.isFinite(Number(sp.earlyReflection))?Number(sp.earlyReflection).toFixed(4):"--";
  if(diagEl.spatialCrosstalk)diagEl.spatialCrosstalk.textContent=Number.isFinite(Number(sp.estimatedSpatialCrosstalk))?Number(sp.estimatedSpatialCrosstalk).toFixed(4):"--";
  if(diagEl.spatialLatency){
    const dsp=Number.isFinite(Number(sp.addedLatencyMs))?`${Number(sp.addedLatencyMs).toFixed(2)} ms DSP`:"--";
    const base=Number.isFinite(Number(sp.audioContextBaseLatencyMs))?` / base ${Number(sp.audioContextBaseLatencyMs).toFixed(2)} ms`:"";
    diagEl.spatialLatency.textContent=`${dsp}${base}`;
    diagEl.spatialLatency.title=sp.transportLatencyKind||"";
  }
  if(diagEl.spatialGain)diagEl.spatialGain.textContent=Number.isFinite(Number(sp.gainCompensationDb))?`${Number(sp.gainCompensationDb).toFixed(2)} dB`:"--";
  if(diagEl.spatialHeadroom)diagEl.spatialHeadroom.textContent=Number.isFinite(Number(sp.peakHeadroomDb))?`${Number(sp.peakHeadroomDb).toFixed(2)} dB`:"--";
  if(diagEl.spatialFallback)diagEl.spatialFallback.textContent=sp.fallbackStatus||"none";
  const spatialState=document.getElementById("spatialOutputState");if(spatialState)spatialState.textContent=`Target: ${sp.outputTarget||uiState.spatialOutputTarget||"local"} / PC Output: ${sp.outputDevice||"Default"} / Profile: ${sp.resolvedDeviceProfile||uiState.spatialDeviceProfile||"auto"}${sp.sinkError?` / fallback: ${sp.sinkError}`:""}`;
  const hall=s?.concertHall||{};
  if(diagEl.hallState)diagEl.hallState.textContent=hall.enabled?(hall.available?(hall.aiAdaptive?.active?"ON / AI-ADAPT":"ON"):"BYPASS / unavailable"):"OFF";
  if(diagEl.hallMode)diagEl.hallMode.textContent=hall.mode||"--";
  if(diagEl.hallSeat)diagEl.hallSeat.textContent=hall.seat||"--";
  if(diagEl.hallRt60)diagEl.hallRt60.textContent=Number.isFinite(Number(hall.rt60))?`${Number(hall.rt60).toFixed(2)} s target`:"--";
  if(diagEl.hallPredelay)diagEl.hallPredelay.textContent=Number.isFinite(Number(hall.predelayMs))?`${Number(hall.predelayMs).toFixed(1)} ms (wet only)`:"--";
  if(diagEl.hallBalance)diagEl.hallBalance.textContent=Number.isFinite(Number(hall.earlyMix))?`Early ${(Number(hall.earlyMix)*100).toFixed(0)}% / Late ${(Number(hall.lateMix||0)*100).toFixed(0)}%`:"--";
  if(diagEl.hallDiffuse)diagEl.hallDiffuse.textContent=Number.isFinite(Number(hall.diffusion))?`${(Number(hall.diffusion)*100).toFixed(0)}% / ${Number(hall.dampingHz||0).toFixed(0)} Hz damping`:"--";
  if(diagEl.hallOccupancy)diagEl.hallOccupancy.textContent=Number.isFinite(Number(hall.occupancy))?`${(Number(hall.occupancy)*100).toFixed(0)}% audience`:"--";
  if(diagEl.hallOutput)diagEl.hallOutput.textContent=hall.outputClass||"--";
  if(diagEl.hallWet){diagEl.hallWet.textContent=Number.isFinite(Number(hall.wet))?`${(Number(hall.wet)*100).toFixed(1)}% wet / ${(Number(hall.dry||1)*100).toFixed(1)}% direct`:"--";diagEl.hallWet.title=hall.aiAdaptive?.active?`AI: T ${(Number(hall.aiAdaptive.transient||0)*100).toFixed(0)} / X ${(Number(hall.aiAdaptive.texture||0)*100).toFixed(0)} / A ${(Number(hall.aiAdaptive.ambience||0)*100).toFixed(0)} / conf ${(Number(hall.aiAdaptive.confidence||0)*100).toFixed(0)}%`:"";}
  if(diagEl.hallLatency)diagEl.hallLatency.textContent=hall.enabled?"0.00 ms* serial / acoustic tail separate":"--";
  if(diagEl.hallBackend)diagEl.hallBackend.textContent=hall.backend||"--";
  const r5=s?.realityResolution||{}; const rf=r5.featureRms||{};
  if(diagEl.r5State)diagEl.r5State.textContent=r5.available?(r5.enabled?`ACTIVE / ${r5.mode||"auto"} / ${(Number(r5.amount||0)*100).toFixed(0)}%`:`BYPASS`):(r5.error||"unavailable");
  if(diagEl.r5Features)diagEl.r5Features.textContent=[rf.vVelocity,rf.wCurvature,rf.xPredictionResidual,rf.yEnvelopeMicro,rf.zMicroCoherence].every(v=>Number.isFinite(Number(v)))?[rf.vVelocity,rf.wCurvature,rf.xPredictionResidual,rf.yEnvelopeMicro,rf.zMicroCoherence].map(v=>Number(v).toFixed(3)).join(" / "):"--";
  if(diagEl.r5Interaction)diagEl.r5Interaction.textContent=Number.isFinite(Number(r5.fifthOrderInteractionRms))?Number(r5.fifthOrderInteractionRms).toExponential(3):"--";
  if(diagEl.r5Confidence)diagEl.r5Confidence.textContent=Number.isFinite(Number(r5.confidenceMean))?Number(r5.confidenceMean).toFixed(4):"--";
  if(diagEl.r5Injection)diagEl.r5Injection.textContent=Number.isFinite(Number(r5.injectionToInputDb))?`${Number(r5.injectionToInputDb).toFixed(1)} dB rel / pk ${Number(r5.maxInjection||0).toExponential(2)}`:"--";
  if(diagEl.r5Latency)diagEl.r5Latency.textContent=`${Number(r5.algorithmicLatencyFrames||0)} frames / ${Number(r5.algorithmicLatencyMs||0).toFixed(2)} ms*`;
  const r5StateEl=document.getElementById("r5RealityState"); if(r5StateEl)r5StateEl.textContent=r5.available?(r5.enabled?`R5: ACTIVE / ${r5.mode||"auto"} / confidence ${Number(r5.confidenceMean||0).toFixed(3)}`:"R5: BYPASS"):`R5: ${r5.error||"unavailable"}`;
  const ai=s?.aiHiRes||{};
  const ast=ai.strategy||{}, ad=ai.density||{}, ard=ad.resolution||{}, abd=ad.bandwidth||{}, abr=ai.branches||{}, adet=ai.detector||{}, ah=ast.hierarchy||{};
  const pct3=(v)=>Number.isFinite(Number(v))?`${(Number(v)*100).toFixed(1)}%`:"--";
  const num3=(v)=>Number.isFinite(Number(v))?Number(v).toFixed(3):"--";
  if(diagEl.aiContextRate)diagEl.aiContextRate.textContent=Number.isFinite(Number(ai.sampleRate||ai.contextSampleRate))?`${(Number(ai.sampleRate||ai.contextSampleRate)/1000).toFixed(1)} kHz`:"--";
  if(diagEl.aiRateGate)diagEl.aiRateGate.textContent=`SR ${ai.srRateSupported ?? ai.rateSupported?"PASS":"BLOCK"} / BWE ${ai.bweRateSupported?"PASS":"BLOCK"} / ${ai.certifiedSampleRate||"SR 44.1-100 / BWE 88.2-100 kHz"}`;
  if(diagEl.aiWasm)diagEl.aiWasm.textContent=`${ai.wasmReady===false?"NOT READY":"READY"} / ${Number.isFinite(Number(ai.wasmBytes))?`${Number(ai.wasmBytes)} B`:(ai.model||"--")}`;
  if(diagEl.aiDrives)diagEl.aiDrives.textContent=`SR ${pct3(ast.srDrive)} / BWE ${pct3(ast.bweDrive)} / conf ${pct3(ast.confidence)}`;
  if(diagEl.aiMacroDensity)diagEl.aiMacroDensity.textContent=pct3(ad.macro);
  if(diagEl.aiResolutionDensity)diagEl.aiResolutionDensity.textContent=`measured ${pct3(ard.measured)} / target ${pct3(ard.target)}`;
  if(diagEl.aiResolutionControl)diagEl.aiResolutionControl.textContent=`def ${pct3(ard.deficit)} / x${Number.isFinite(Number(ard.boost))?Number(ard.boost).toFixed(3):"--"}`;
  if(diagEl.aiBandwidthSource)diagEl.aiBandwidthSource.textContent=pct3(abd.source);
  if(diagEl.aiBandwidthDensity)diagEl.aiBandwidthDensity.textContent=`target ${pct3(abd.target)} / generated ${pct3(abd.generated)}`;
  if(diagEl.aiBandwidthControl)diagEl.aiBandwidthControl.textContent=`def ${pct3(abd.deficit)} / x${Number.isFinite(Number(abd.boost))?Number(abd.boost).toFixed(3):"--"}`;
  if(diagEl.aiNativeProtect)diagEl.aiNativeProtect.textContent=`native ${pct3(ast.nativeHfRatio)} / protect ${pct3(abd.nativeProtect)}`;
  if(diagEl.aiBranchMask)diagEl.aiBranchMask.textContent=`${Number(abr.mask||0)} / L:${abr.learned?"ON":"OFF"} SR:${abr.sr?"ON":"OFF"} BWE:${abr.bwe?"ON":"OFF"}`;
  if(diagEl.aiBranchRms)diagEl.aiBranchRms.textContent=`${dbfs(abr.learnedRms)} / ${dbfs(abr.srRms)} / ${dbfs(abr.bweRms)}`;
  if(diagEl.aiInjectionRms)diagEl.aiInjectionRms.textContent=dbfs(abr.injectionRms);
  if(diagEl.aiStrategy)diagEl.aiStrategy.textContent=[ast.harmonic,ast.transient,ast.texture,ast.ambience].map(num3).join(" / ");
  if(diagEl.aiHierarchy)diagEl.aiHierarchy.textContent=`${num3(ah.l1)} / ${num3(ah.l2)} / ${num3(ah.l3)} / C ${num3(ah.confidence)}`;
  const sos=Array.isArray(adet.softObjects)?adet.softObjects:[];
  if(diagEl.aiObjects){const top=sos.slice().sort((a,b)=>(Number(b.confidence)||0)-(Number(a.confidence)||0))[0];diagEl.aiObjects.textContent=`${Number(ast.objectCount||sos.length||0)}${top?` / top ${top.type||"?"} C ${num3(top.confidence)}`:""}`;}
  if(diagEl.aiDetector)diagEl.aiDetector.textContent=`${adet.kind||"--"} / age ${Number.isFinite(Number(adet.ageBlocks))?Number(adet.ageBlocks):"--"} blocks / C ${num3(adet.confidence)}`;
  if(diagEl.aiLiveness)diagEl.aiLiveness.textContent=`host ${Number.isFinite(Number(ai.hostHeartbeatAgeMs))?`${Number(ai.hostHeartbeatAgeMs).toFixed(0)} ms`:"--"} / probe ${Number.isFinite(Number(ai.hostProbeAgeMs))?`${Number(ai.hostProbeAgeMs).toFixed(0)} ms`:"--"}${ai.hostHeartbeatStale||ai.hostProbeStale?" STALE":""}`;
  if(diagEl.aiCpu)diagEl.aiCpu.textContent=ai.timingMonitorSupported===false?"timing unavailable":`${Number.isFinite(Number(ai.lastProcessMs))?Number(ai.lastProcessMs).toFixed(3):"--"} / ${Number.isFinite(Number(ai.emaProcessMs))?Number(ai.emaProcessMs).toFixed(3):"--"} / ${Number.isFinite(Number(ai.maxProcessMs))?Number(ai.maxProcessMs).toFixed(3):"--"} ms`;
  if(diagEl.aiBudget)diagEl.aiBudget.textContent=`soft ${Number(ai.softBudgetMs||0).toFixed(3)} / hard ${Number(ai.hardBudgetMs||0).toFixed(3)} ms / guard ${ai.deadlineGuardActive?"ON":"OFF"}`;
  if(diagEl.aiBypass)diagEl.aiBypass.textContent=ai.faultBypass?"FAULT":ai.loadBypass?`CPU / ${ai.loadBypassReason||"pressure"}`:ai.active===false?"BYPASS":"none";
  if(diagEl.aiLatency)diagEl.aiLatency.textContent=`${Number(ai.algorithmicLatencyFrames||0)} frames / ${Number(ai.algorithmicLatencyMs||0).toFixed(3)} ms`;
  if(diagEl.aiGuarantee)diagEl.aiGuarantee.textContent=ai.bweRateSupported?`BWE synthesis ON / historical recovery ${ai.sourceBandwidthRecoveredGuaranteed?"guaranteed":"not guaranteed"}`:`BWE rate BLOCK / SR+density remain active`;
  if(diagEl.aiDensityProfile)diagEl.aiDensityProfile.textContent=`${s?.aiHiResDensityProfile||"--"} / side +${Number(s?.aiHiResStereoRecoveryDb||0).toFixed(2)} dB / ${s?.aiHiResStereoPreserve!==false?"ON":"OFF"}`;
  if(diagEl.aiDacBwePass){
    const mode=String(s?.dacMatrixBwePassMode||"unknown"),cut=Number(s?.dacMatrixEffectiveCutoffHz||0),profileCut=Number(s?.dacMatrixProfileCutoffHz||0);
    diagEl.aiDacBwePass.textContent=mode==="dac-bypass"?"PASS / DAC BYPASS / no LP":mode==="high-rate-pass"?`PASS / high-rate LP ${cut.toFixed(0)} Hz`:mode==="dac-bypass-ai-off"?"DAC BYPASS / AI BWE inactive":mode==="profile"?`PROFILE / LP ${cut.toFixed(0)} Hz${profileCut?` (profile ${profileCut.toFixed(0)})`:""}`:"--";
  }
  const aiStateEl=document.getElementById("aiHiResState"); if(aiStateEl){const ms=ai.timingMonitorSupported===false?"CPU timing unavailable":(Number.isFinite(Number(ai.emaProcessMs))?`${Number(ai.emaProcessMs).toFixed(3)} ms`:"--");const heartbeat=(ai.hostHeartbeatStale?" / heartbeat stale":"")+(ai.hostProbeStale?" / detector probe stale":"")+(ai.detectorError?" / detector error":"");const top=sos.slice().sort((a,b)=>(Number(b.confidence)||0)-(Number(a.confidence)||0))[0];const topTxt=top?` / Obj:${top.type} C:${Number(top.confidence||0).toFixed(2)}`:"";const strat=Number.isFinite(Number(ast.harmonic))?` / SR:${Number(ast.srDrive||0).toFixed(2)} BWE:${Number(ast.bweDrive||0).toFixed(2)} / Dens:${Number(ard.measured||0).toFixed(2)}→${Number(ard.target||0).toFixed(2)} / BW:${Number(abd.source||0).toFixed(2)}→${Number(abd.generated||0).toFixed(2)}`:"";aiStateEl.textContent=ai.available?(ai.enabled?(ai.active===false?`AI Hi-Res: BYPASS / ${ai.loadBypass?"CPU guard":ai.faultBypass?"fault":ai.srRateSupported===false?"SR sample-rate":"idle"}`:`AI Resolution: ACTIVE / BWE ${ai.bweRateSupported?"ACTIVE":"BLOCK(rate)"} / ${Number(ai.params||697)}+${Number(ai.controllerParams||60)} params / ${ms}${heartbeat}${topTxt}${strat}`):"AI Hi-Res: BYPASS"):`AI Hi-Res: ${ai.error||"unavailable"}`;}
  const cut = s?.analogCut;
  const groove = document.getElementById("grooveState");
  if (groove) groove.textContent = cut?.error ? cut.error : !s?.active ? "溝の加工：再生待機中"
    : cut?.cut ? `溝の加工：${Math.round(cut.cut * 100)}%` : "溝の加工：OFF";
  const live = document.getElementById("thermalState");
  if (live) {
    const rt = cut?.runtime;
    const t = Number(rt?.applied || 0);
    live.textContent = cut?.error ? cut.error : !s?.active ? "再生待機中" : !cut?.depth ? "温冷センサー OFF"
      : !rt || !rt.depth ? "音を検出中" : Math.abs(t) < 0.025 ? "音色：中立"
      : `音色：${t > 0 ? "暖" : "冷"} ${Math.round(Math.abs(t)*100)}%（適用量）`;
  }
  const amp=s?.virtualAmp||{};
  const ampRequested=Boolean(amp.requestedEnabled ?? uiState.virtualAmpEnabled);
  const ampEffective=Boolean(amp.effectiveEnabled);
  const ampStateText=!ampRequested?"OFF":amp.neutralBypass?"NEUTRAL BYPASS":ampEffective?"ACTIVE":"BYPASS";
  if(diagEl.ampState)diagEl.ampState.textContent=ampStateText;
  if(diagEl.ampBackend)diagEl.ampBackend.textContent=amp.backend||"--";
  if(diagEl.ampPower)diagEl.ampPower.textContent=Number.isFinite(Number(amp.estimatedPowerWPerChannel))?`${Number(amp.estimatedPowerWPerChannel).toFixed(3)} W/ch avg / ${Number(amp.estimatedPeakPowerWPerChannel||0).toFixed(3)} W peak*`:`ref ${Number(amp.ratedPowerWPerChannel||0).toFixed(0)} / ${Number(amp.maxPowerWPerChannel||0).toFixed(0)} W*`;
  if(diagEl.ampP1db)diagEl.ampP1db.textContent=Number.isFinite(Number(amp.p1dBEquivalentInputDbfs))?`${Number(amp.p1dBEquivalentInputDbfs).toFixed(2)} dBFS eq / margin ${(amp.p1dBMarginDb!=null && Number.isFinite(Number(amp.p1dBMarginDb)))?Number(amp.p1dBMarginDb).toFixed(2):"--"} dB`:"--";
  if(diagEl.ampOpAmp)diagEl.ampOpAmp.textContent=amp.opAmpEnabled?`ON / feedback ${(Number(amp.opAmpFeedback||0)*100).toFixed(0)}%`:"OFF";
  if(diagEl.ampThdn)diagEl.ampThdn.textContent=amp.bodyAmount>0?"重厚感適用中 / 未測定":(amp.runtimeThdnEstimateDb!=null && Number.isFinite(Number(amp.runtimeThdnEstimateDb)))?`${Number(amp.runtimeThdnEstimateDb).toFixed(1)} dB est`:(Number.isFinite(Number(amp.ampOnlyThdnDb))?`${Number(amp.ampOnlyThdnDb).toFixed(1)} dB nominal`:"--");
  if(diagEl.ampSnr)diagEl.ampSnr.textContent=(amp.runtimeSnrDb!=null && Number.isFinite(Number(amp.runtimeSnrDb)))?`${Number(amp.runtimeSnrDb).toFixed(1)} dB est`:(amp.effectiveEnabled && amp.modelNoiseInjected===false?"未測定 / 付加ノイズなし":(Number.isFinite(Number(amp.snrDbA))?`${Number(amp.snrDbA).toFixed(0)} dB(A) nominal`:"--"));
  if(diagEl.ampLevel)diagEl.ampLevel.textContent=Number.isFinite(Number(amp.inputPeak))?`in pk ${Number(amp.inputPeak).toFixed(4)} / out pk ${Number(amp.outputPeak||0).toFixed(4)}`:"--";
  if(diagEl.ampLatency)diagEl.ampLatency.textContent=Number.isFinite(Number(amp.addedAlgorithmicLatencyFrames))?`${Number(amp.addedAlgorithmicLatencyFrames)} frames / ${Number(amp.addedAlgorithmicLatencyMs||0).toFixed(2)} ms*`:"--";
  if(diagEl.ampFault)diagEl.ampFault.textContent=amp.error||"none";
  const stems=s?.stemSeparation||{}; const sr=stems.ratios||{};
  const pct=(v)=>Number.isFinite(Number(v))?`${(Number(v)*100).toFixed(1)}%`:"--";
  if(diagEl.stemState)diagEl.stemState.textContent=stems.available?(stems.enabled?`${stems.backend||"5-stem"} / ${stems.audibleMode||"legacy"} / 0-frame*`:"BYPASS"):(stems.error||"unavailable");
  if(diagEl.stemBass)diagEl.stemBass.textContent=pct(sr.bass); if(diagEl.stemDrums)diagEl.stemDrums.textContent=pct(sr.drums); if(diagEl.stemVoice)diagEl.stemVoice.textContent=pct(sr.voice); if(diagEl.stemEffects)diagEl.stemEffects.textContent=pct(sr.effects); if(diagEl.stemAmbient)diagEl.stemAmbient.textContent=pct(sr.ambient);
  if(diagEl.stemRecon)diagEl.stemRecon.textContent=Number.isFinite(Number(stems.reconstructionError))?`analysis err ${Number(stems.reconstructionError).toExponential(2)} / audible ${stems.hostStemFanout===false?"direct passthrough":"stem recombine"}`:"--";
  const stemStateEl=document.getElementById("stemState"); if(stemStateEl){stemStateEl.textContent=stems.available?(stems.enabled?`Stems: ANALYSIS / audible direct / ${stems.backend||"5-stem"} / analysis ${Number(stems.reconstructionError||0).toExponential(2)}`:"Stems: BYPASS"):`Stems: ${stems.error||"unavailable"}`;}
  const ampStateEl=document.getElementById("virtualAmpState");
  if(ampStateEl){
    const base=`Amp: ${ampStateText} / ${amp.backend||"--"}` + (ampEffective ? ` / 重厚感 ${Math.round((amp.bodyAmount || 0)*100)}%` : "");
    ampStateEl.textContent=amp.error?`${base} / ERROR: ${amp.error}`:amp.neutralBypass?`${base} / Neutral transparency protection`:base;
    ampStateEl.dataset.state=amp.error?"error":amp.neutralBypass?"warn":ampEffective?"ok":"info";
  }
}

async function refreshStatus() {
  try {
    const s = await send("STATUS");
    const active = Boolean(s?.ok && s.active);
    const activeTabEnabled = Boolean(s?.activeTabEnabled);
    renderDiagnostics(s);
    uiState = sanitizeSettings({ ...uiState, enabled:active });
    el.enabled.checked = activeTabEnabled;
    if (!s?.ok) statusEl.textContent = s?.error || "状態を取得できません";
    else if (!active) statusEl.textContent = "BYPASS / YouTube本来の音声";
    else {
      const rate = s.sampleRate ? `${(s.sampleRate/1000).toFixed(1)} kHz` : "? kHz";
      const hi = s.requestedHiRes ? (s.hiResActive ? ` / Hi-Res DSP active${s.sampleRate===48000?" (48k host / internal OS)":""}` : " / Hi-Res fallback") : "";
      const nr = s.noiseWorkletAvailable ? " / NR" : " / NR fallback";
      const lim = Number.isFinite(s.limiterReductionDb) && s.limiterReductionDb < -0.05 ? ` / LIM ${s.limiterReductionDb.toFixed(1)} dB` : "";
      const dap = s.dapMode && s.dapMode !== "off" ? ` / DAP ${s.dapMode} ${s.dapStrength ?? 0}` : "";
      const selfDap = s.selfDapEnabled ? ` / SELF-DAP ${s.selfDapStrength ?? 0} R:${s.selfDapRestorationActive ? "ON" : (s.selfDapRestoration || "auto")} @${s.selfDapRestorationCutoffKhz ?? 14}k` : "";
      const aiHi = s.aiHiRes?.enabled ? ` / AI-HR ${s.aiHiRes.active===false?"BYP":"ON"}` : "";
      const perspective = s.perspectiveEnabled ? ` / DEPTH ${s.perspectiveDepth ?? 0}` : "";
      const trim = Number(s.adaptiveTrimDb || 0) < -0.05 ? ` / SAFE ${Number(s.adaptiveTrimDb).toFixed(1)}dB` : "";
      const dm = s.dacMatrixMode && s.dacMatrixMode !== "off" ? ` / DAC ${s.dacMatrixMode}` : "";
      const room = s.roomEnabled ? ` / ROOM ${s.roomMode}` : "";
      const input = s.inputMode ? ` / ${String(s.inputMode).toUpperCase()}` : "";
      const autoMix = s.djAutoMixActive ? ` / AUTO-MIX ${Number(s.djAutoMixProgress || 0).toFixed(0)}%` : "";
      const scene = s.sceneEnabled ? ` / SCENE #${s.scenePatternId ?? "--"}` : "";
      const impact = s.impactEnabled ? ` / IMPACT ${Number(s.impactAmount || 0).toFixed(0)}` : "";
      const seam = s.seamNaturalizerEnabled ? ` / SEAM ${Number(s.seamNaturalizerAmount || 0).toFixed(0)}` : "";
      const valley = s.transientValleyEnabled ? ` / VALLEY ${Number(s.transientValleyAmount || 0).toFixed(0)}` : "";
      const edge = s.transientEdgeEnabled ? ` / EDGE ${Number(s.transientEdgeAmount || 0).toFixed(0)}` : "";
      const voice = s.voiceMaterialEnabled ? ` / VOICE ${s.voiceDepthMode || "normal"}` : "";
      const hp = s.headphoneEffectiveMode && s.headphoneCorrectionEnabled ? ` / HP ${s.headphoneModel || "generic"}${s.headphoneCalibrationEnabled?"+CAL":""}` : "";
      const hrtf = s.hrtfEffectiveEnabled ? ` / HRTF ${s.hrtfEffectiveProfile || s.hrtfProfile || "natural"}` : "";
      const orbit = s.orbitKeeperEnabled ? ` / ORBIT L${Number(s.orbitLevel || 0)}` : "";
      const spatTelemetry=s.spatialMetricsAvailable?` / SPAT-MET ${s.schedulerTier||"?"}`:""; const spatial3d=s.spatial3d?.enabled?` / 3D ${String(s.spatial3d.mode||"auto").toUpperCase()} ${s.spatial3d.resolvedDeviceProfile||"auto"}`:""; const hall=s.concertHall?.enabled?` / HALL ${String(s.concertHall.mode||"reference-shoebox").toUpperCase()}`:""; const refl=s.reflectionCharacterEnabled?` / REFL ${Number(s.reflectionCharacterAmount||0).toFixed(0)}`:""; const sessions=Number(s.sessionCount||0)>1?` / TABS ${s.sessionCount}`:"";
      const device = s.deviceProfile && s.deviceProfile !== "stereo" ? ` / OUT ${s.deviceProfile}` : "";
      const multi = s.multiSpeakerEnabled ? ` / VMS ${Number(s.multiSpeakerAmount || 0).toFixed(0)}` : "";
      const stemStatus=s.stemSeparation?.enabled?" / STEM5":"";
      const ampStatus=s.virtualAmp?.requestedEnabled?(s.virtualAmp?.effectiveEnabled?" / AMP A":" / AMP BYPASS"):"";
      const contextPending=(s.contextRestartRequired?" / 高音質・遅延方式は再ONで更新":"")+(s.settingsRuntimeSyncPending?" / 設定の再送待ち":"");
      statusEl.textContent = `DSP ON / ${rate}${hi}${aiHi}${nr}${dap}${selfDap}${perspective}${dm}${room}${scene}${impact}${seam}${valley}${edge}${voice}${hp}${hrtf}${orbit}${spatTelemetry}${spatial3d}${hall}${refl}${sessions}${device}${multi}${stemStatus}${ampStatus}${lim}${trim}${input}${autoMix}${contextPending}`;
      const deckState=document.getElementById("deckState"); if(deckState) deckState.textContent=`A: ${s.deckAActive?"ON":"--"} / B: ${s.deckBActive?"ON":"--"}`;
    }
  } catch {
    statusEl.textContent = "状態を取得できません";
  }
}

el.enabled.addEventListener("change", () => { if (initialized) void setEnabled(el.enabled.checked); });

el.preset.addEventListener("change", () => {
  if (!initialized) return;
  const name = el.preset.value;
  void enqueueUiAction(async () => {
    // Any pending manual action happened before this explicit preset selection and must be committed first.
    // Range `change` normally flushes it already; this branch handles keyboard/edge cases.
    for (const key of [...pendingTimers.keys()]) {
      const timer = pendingTimers.get(key); if (timer) clearTimeout(timer); pendingTimers.delete(key);
      const value = uiState[key];
      const r = await send("APPLY_PATCH", { patch:{ [key]:value } });
      if (!r?.ok) throw new Error(r?.error || `failed to flush ${key}`);
    }
    const result = await send("APPLY_PRESET", { name });
    if (!result?.ok) {
      statusEl.textContent = result?.error || "プリセット適用に失敗";
      const canonical = await send("GET_SETTINGS");
      if (canonical?.ok) render(canonical.settings);
      return;
    }
    render(result.settings);
    await refreshStatus();
  }).catch((error) => { statusEl.textContent = error?.message || String(error); });
});

for (const key of ids) {
  if (key === "enabled" || key === "preset") continue;
  if (RANGE_KEYS.has(key)) {
    el[key].addEventListener("input", () => {
      if (!initialized) return;
      updateLocalField(key);
      scheduleFieldPatch(key);
    });
    el[key].addEventListener("change", () => {
      if (!initialized) return;
      updateLocalField(key);
      void flushField(key);
    });
  } else {
    el[key].addEventListener("change", () => {
      if (!initialized) return;
      updateLocalField(key);
      void flushField(key);
    });
  }
}


async function primeExternalInputPermission(){
  if(!navigator?.mediaDevices?.getUserMedia) throw new Error("External Input: MediaDevices/getUserMedia is unavailable in this Chrome context.");
  let stream=null;
  try {
    stream=await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:{ideal:2},echoCancellation:false,noiseSuppression:false,autoGainControl:false},
      video:false
    });
    return true;
  } catch(error) {
    const name=String(error?.name||"");
    const msg=String(error?.message||error||"permission denied");
    if(name==="NotAllowedError" || /permission|dismiss/i.test(msg)) {
      throw new Error("External Input: マイク/ライン入力の許可が必要です。Chromeの許可ダイアログで『許可』を選んでから再試行してください。");
    }
    throw new Error(`External Input permission failed: ${msg}`);
  } finally {
    if(stream) for(const track of stream.getTracks?.()||[]) { try { track.stop(); } catch {} }
  }
}

for (const [id,type,extra] of [["armDeckA","ARM_DECK",{deck:"A"}],["armDeckB","ARM_DECK",{deck:"B"}],["stopDeckA","STOP_DECK",{deck:"A"}],["stopDeckB","STOP_DECK",{deck:"B"}],["startExternal","START_EXTERNAL",{}]]) {
  const b=document.getElementById(id); if(!b) continue;
  b.addEventListener("click",()=>{ void enqueueUiAction(async()=>{
    flushAllPendingBestEffort(); b.disabled=true;
    try {
      if(type==="ARM_DECK") await send("REGISTER_ACTIVE_TAB_GRANT");
      if(type==="START_EXTERNAL") {
        setActionStatus("External Input: 入力デバイス許可を確認しています...","info");
        try { await primeExternalInputPermission(); }
        catch(error) {
          const message=error?.message||String(error);
          statusEl.textContent=message;
          setActionStatus(message,"error");
          return;
        }
      }
      const r=await send(type,extra);
      if(!r?.ok){statusEl.textContent=r?.error||`${type} failed`;setActionStatus(statusEl.textContent,"error");}
      else {
        const name=type==="ARM_DECK"?`Deck ${extra.deck} を現在タブへ適用しました`:type==="STOP_DECK"?`Deck ${extra.deck} を解除しました`:"外部入力を開始しました";
        setActionStatus(name,"ok");
      }
      if(r?.settings) render(r.settings); await refreshStatus(); if(type!=="START_EXTERNAL") await refreshTabSessions();
    } finally { b.disabled=false; }
  }); });
}

for (const [id,direction] of [["autoMixAB","A_TO_B"],["autoMixBA","B_TO_A"]]) {
  const b=document.getElementById(id); if(!b) continue;
  b.addEventListener("click",()=>{ void enqueueUiAction(async()=>{ await flushField("djAutoMixSeconds"); b.disabled=true; try { const r=await send("AUTO_MIX",{direction}); if(!r?.ok){statusEl.textContent=r?.error||"AUTO MIX failed";setActionStatus(statusEl.textContent,"error");}else setActionStatus(`AUTO MIX ${direction==="A_TO_B"?"A → B":"B → A"} を開始しました`,"ok"); if(r?.settings) render(r.settings); await refreshStatus(); } finally { b.disabled=false; } }); });
}


async function chooseSpatialOutput(){
  if(!navigator?.mediaDevices)throw new Error("MediaDevices API unavailable");
  let d=null;
  if(typeof navigator.mediaDevices.selectAudioOutput==="function") d=await navigator.mediaDevices.selectAudioOutput();
  else {
    const devices=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==="audiooutput"&&x.label);
    if(devices.length===1)d=devices[0];
    else throw new Error("出力選択APIが使えません。マイク権限は要求せずDefault出力へFallbackします。");
  }
  const match=SpatialProfiles?.resolve?.({requestedProfile:"auto",outputTarget:uiState.spatialOutputTarget||"local",label:d?.label||"",legacyDeviceProfile:uiState.deviceProfile,headphoneIntent:Boolean(uiState.deviceProfile==="headphone"||uiState.headphoneOutputDeviceId||uiState.headphoneOutputLabel||uiState.headphoneCorrectionEnabled)})||{profileId:"generic-stereo-speaker",confidence:0,reason:"registry-unavailable"};
  const patch={spatialOutputDeviceId:d?.deviceId||"",spatialOutputLabel:d?.label||"",spatialDeviceProfile:uiState.spatialDeviceProfile==="auto"?"auto":uiState.spatialDeviceProfile};
  const r=await send("APPLY_PATCH",{patch});if(!r?.ok)throw new Error(r?.error||"spatial output apply failed");if(r.settings)render(r.settings);
  const st=document.getElementById("spatialOutputState");if(st)st.textContent=`Output: ${d?.label||"unnamed"} / Auto match: ${match.profileId} / confidence ${Number(match.confidence||0).toFixed(2)}`;
  await refreshStatus(); return{device:d,match};
}

async function chooseHeadphoneOutput(){
  if(!navigator?.mediaDevices)throw new Error("MediaDevices API unavailable");
  let d=null;
  if(typeof navigator.mediaDevices.selectAudioOutput==="function")d=await navigator.mediaDevices.selectAudioOutput();
  else{
    const devices=(await navigator.mediaDevices.enumerateDevices()).filter(x=>x.kind==="audiooutput"&&x.label);
    if(devices.length===1)d=devices[0]; else throw new Error("出力選択APIが使えません。Chromeの対応環境で実行してください。");
  }
  const match=HeadphoneProfiles?.matchOutputLabel?.(d.label)||{profileId:"generic-neutral",confidence:0,reason:"matcher-unavailable"};
  const patch={deviceProfile:"headphone",headphoneCorrectionEnabled:true,headphoneModel:match.profileId,headphoneOutputDeviceId:d.deviceId||"",headphoneOutputLabel:d.label||"",headphoneCalibrationMode:"profile-only"};
  const r=await send("APPLY_PATCH",{patch}); if(!r?.ok)throw new Error(r?.error||"output apply failed"); if(r.settings)render(r.settings);
  const st=document.getElementById("headphoneAutoState");if(st)st.textContent=`Output: ${d.label||"unnamed"} / model:${match.profileId} / confidence:${Number(match.confidence||0).toFixed(2)} / ${match.reason}`;
  await refreshStatus(); return{device:d,match};
}
function sleep(ms){return new Promise(r=>setTimeout(r,ms));}
async function createCalibrationContext(deviceId=""){
  const ctx=new AudioContext({latencyHint:"interactive"});
  if(deviceId&&typeof ctx.setSinkId==="function")await ctx.setSinkId(deviceId);
  return ctx;
}
async function playTestSignal(){
  let sink=uiState.headphoneOutputDeviceId||""; if(!sink){const x=await chooseHeadphoneOutput();sink=x.device.deviceId||"";}
  const ctx=await createCalibrationContext(sink); const master=ctx.createGain();master.gain.value=0.018;master.connect(ctx.destination);
  try{for(const f of (AdaptiveV29?.CALIBRATION_FREQUENCIES||[80,160,315,630,1250,2500,5000,10000])){const o=ctx.createOscillator();const g=ctx.createGain();o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(0,ctx.currentTime);g.gain.linearRampToValueAtTime(1,ctx.currentTime+.02);g.gain.setValueAtTime(1,ctx.currentTime+.12);g.gain.linearRampToValueAtTime(0,ctx.currentTime+.18);o.connect(g);g.connect(master);o.start();o.stop(ctx.currentTime+.20);await sleep(230);}}
  finally{await ctx.close();}
}
async function measureRms(analyser,ms){
  const buf=new Float32Array(analyser.fftSize);const vals=[];const end=performance.now()+ms;
  while(performance.now()<end){analyser.getFloatTimeDomainData(buf);let e=0;for(const x of buf)e+=x*x;vals.push(Math.sqrt(e/buf.length+1e-15));await sleep(30);}
  vals.sort((a,b)=>a-b);return vals.length?vals[Math.floor(vals.length/2)]:0;
}
async function runMeasurementCalibration(){
  if(!AdaptiveV29)throw new Error("calibration engine unavailable");
  let sink=uiState.headphoneOutputDeviceId||"";if(!sink){const x=await chooseHeadphoneOutput();sink=x.device.deviceId||"";}
  const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false,channelCount:1},video:false});
  const ctx=await createCalibrationContext(sink);const src=ctx.createMediaStreamSource(stream),an=ctx.createAnalyser();an.fftSize=2048;src.connect(an);
  const master=ctx.createGain();master.gain.value=0.014;master.connect(ctx.destination);
  const stateEl=document.getElementById("headphoneAutoState");
  try{
    if(stateEl)stateEl.textContent="Calibration: measuring noise floor...";const noise=Math.max(1e-12,await measureRms(an,700));const noiseDb=20*Math.log10(noise);
    const measured=[];for(const f of AdaptiveV29.CALIBRATION_FREQUENCIES){if(stateEl)stateEl.textContent=`Calibration: ${f} Hz`;const o=ctx.createOscillator();const g=ctx.createGain();o.type="sine";o.frequency.value=f;g.gain.setValueAtTime(0,ctx.currentTime);g.gain.linearRampToValueAtTime(1,ctx.currentTime+.03);o.connect(g);g.connect(master);o.start();await sleep(260);const v=await measureRms(an,520);measured.push(20*Math.log10(Math.max(v,1e-12)));g.gain.linearRampToValueAtTime(0,ctx.currentTime+.04);await sleep(90);o.stop();}
    const cal=AdaptiveV29.deriveCalibrationGains(measured,noiseDb);if(!cal.ok)throw new Error(`測定を採用できません: ${cal.reason}. 測定マイク/カプラの位置とSNRを確認してください。`);
    const patch={deviceProfile:"headphone",headphoneCalibrationEnabled:true,headphoneCalibrationStrength:100,headphoneCalibrationGainsDb:cal.gainsDb,headphoneCalibrationMode:"measurement"};const r=await send("APPLY_PATCH",{patch});if(!r?.ok)throw new Error(r?.error||"calibration apply failed");if(r.settings)render(r.settings);
    if(stateEl)stateEl.textContent=`Calibration applied / confidence ${Number(cal.confidence).toFixed(2)} / gains ${cal.gainsDb.map(x=>Number(x).toFixed(1)).join(", ")} dB`;await refreshStatus();
  }finally{for(const t of stream.getTracks())t.stop();await ctx.close();}
}

async function refreshTabSessions(){
  const box=document.getElementById("multiTabList"),label=document.getElementById("cpuSchedulerState");if(!box)return;
  const r=await send("LIST_YOUTUBE_TABS");if(!r?.ok){box.textContent=r?.error||"tab list failed";setActionStatus(box.textContent,"error");return;}
  if(label)label.textContent=`CPU ${r.cpuProfile?.logicalProcessors||"?"} logical / ${r.cpuProfile?.name||"?"} / max ${r.cpuProfile?.maxSessions||1}`;
  box.textContent="";
  for(const t of r.tabs||[]){
    const row=document.createElement("label");row.className="check";
    const cb=document.createElement("input");cb.type="checkbox";cb.checked=Boolean(t.active);
    const deck=String(t.deck||"");
    const ready=Boolean(t.active||t.captureReady);cb.disabled=!ready||Boolean(deck);
    const title=document.createElement("span");
    const prefix=t.current?"▶ ":"";
    const suffix=deck?` [Deck ${deck}]`:t.active?" [DSP ON]":ready?" [Capture Ready]":" [要: このタブでYURIKAを開く]";
    title.textContent=`${prefix}${t.title}${suffix}`;
    if(deck) row.title=`このタブはDeck ${deck}として使用中です。Multi-Tab DSPとの二重キャプチャは無効です。`;
    else if(!ready) row.title="ChromeのactiveTab制約により、先にこのYouTubeタブを前面に出してYURIKAを一度開く必要があります。";
    cb.addEventListener("change",()=>{void enqueueUiAction(async()=>{
      cb.disabled=true;try{
        const want=cb.checked;const x=await send("SET_TAB_SESSION",{tabId:t.id,enabled:want});
        if(!x?.ok){cb.checked=!want;setActionStatus(x?.error||"session failed","error");}
        else setActionStatus(`${t.title}: DSP ${want?"ON":"OFF"}`,"ok");
        await refreshStatus();await refreshTabSessions();
      }finally{cb.disabled=false;}
    });});
    row.append(cb,title);box.appendChild(row);
  }
  if(!(r.tabs||[]).length)box.textContent="YouTubeタブなし";
}
const refreshTabs=document.getElementById("refreshTabs");if(refreshTabs)refreshTabs.addEventListener("click",()=>void enqueueUiAction(async()=>{
  setActionStatus("YouTubeタブ一覧を更新中…","info");
  const g=await send("REGISTER_ACTIVE_TAB_GRANT");
  if(g?.registered)setActionStatus("現在タブをCapture Readyとして登録しました。","ok");
  await refreshTabSessions();
}));


const spatialSelectOutput=document.getElementById("spatialSelectOutput");if(spatialSelectOutput)spatialSelectOutput.addEventListener("click",()=>void enqueueUiAction(async()=>{spatialSelectOutput.disabled=true;try{await chooseSpatialOutput();}catch(e){statusEl.textContent=e?.message||String(e);}finally{spatialSelectOutput.disabled=false;}}));
chrome.runtime.onMessage.addListener((message)=>{if(message?.target!=="popup"||message?.type!=="SPATIAL_EVENT")return false;try{window.dispatchEvent(new CustomEvent(message.event||"spatial:event",{detail:message.detail||{}}));}catch{}return false;});

const autoHp=document.getElementById("autoDetectHeadphone");if(autoHp)autoHp.addEventListener("click",()=>void enqueueUiAction(async()=>{autoHp.disabled=true;try{await chooseHeadphoneOutput();}catch(e){statusEl.textContent=e?.message||String(e);}finally{autoHp.disabled=false;}}));
const hpTest=document.getElementById("headphoneTestTone");if(hpTest)hpTest.addEventListener("click",()=>void enqueueUiAction(async()=>{hpTest.disabled=true;try{await playTestSignal();}catch(e){statusEl.textContent=e?.message||String(e);}finally{hpTest.disabled=false;}}));
const hpCal=document.getElementById("headphoneCalibrate");if(hpCal)hpCal.addEventListener("click",()=>void enqueueUiAction(async()=>{hpCal.disabled=true;try{await runMeasurementCalibration();}catch(e){statusEl.textContent=e?.message||String(e);}finally{hpCal.disabled=false;}}));
const hpReset=document.getElementById("headphoneCalibrationReset");if(hpReset)hpReset.addEventListener("click",()=>void enqueueUiAction(async()=>{const r=await send("APPLY_PATCH",{patch:{headphoneCalibrationEnabled:false,headphoneCalibrationGainsDb:[0,0,0,0,0,0,0,0],headphoneCalibrationMode:"profile-only"}});if(r?.settings)render(r.settings);await refreshStatus();}));

window.addEventListener("pagehide", () => { flushAllPendingBestEffort(); if (statusTimer) clearInterval(statusTimer); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAllPendingBestEffort(); });

(async () => {
  const grant = await send("REGISTER_ACTIVE_TAB_GRANT");
  if(grant?.registered) setActionStatus("現在タブ: Capture Ready","ok");
  const result = await send("GET_SETTINGS");
  render(result?.ok ? result.settings : DEFAULTS);
  initialized = true;
  await refreshStatus();
  await refreshTabSessions();
  statusTimer = setInterval(() => { if (document.visibilityState !== "hidden") void refreshStatus(); }, 500);
})().catch((error) => {
  render(DEFAULTS);
  initialized = true;
  statusEl.textContent = error?.message || "初期化に失敗";
});

document.getElementById("atomicShowDiagnostics")?.addEventListener("click",()=>{const d=document.getElementById("atomicDiagnostics");if(d){d.open=true;d.scrollIntoView?.({block:"start"});}});
document.getElementById("atomicCaptureIncident")?.addEventListener("click",async event=>{const button=event.currentTarget;button.disabled=true;const r=await send("CAPTURE_STATIC_INCIDENT");if(!r?.ok)setActionStatus(r?.error||"固定記録に失敗","error");await refreshStatus();if(!r?.ok)button.disabled=false;});
document.getElementById("atomicClearIncident")?.addEventListener("click",async event=>{const button=event.currentTarget;button.disabled=true;const r=await send("CLEAR_STATIC_INCIDENT");if(!r?.ok)setActionStatus(r?.error||"固定記録のクリアに失敗","error");await refreshStatus();if(!r?.ok)button.disabled=false;});
document.getElementById("atomicExportDiagnostics")?.addEventListener("click",()=>{
  const report=globalThis.YurikaAtomicDiagnostics?.exportReport();if(!report)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"})),link=document.createElement("a");
  link.href=url;link.download="YURIKA-Atomic-Sphere-Diagnostics.json";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
});
document.getElementById("atomicSelfTest")?.addEventListener("click",()=>{chrome.tabs.create({url:chrome.runtime.getURL("atomic-selftest.html")});});
document.getElementById("atomicNgBenchmark")?.addEventListener("click",()=>{chrome.tabs.create({url:chrome.runtime.getURL("nextgen-selftest.html")});});
document.getElementById("orPhraseOpen")?.addEventListener("click",()=>chrome.tabs.create({url:chrome.runtime.getURL("or-phrase.html")}));
document.getElementById("audioQualityOpen")?.addEventListener("click",()=>{chrome.tabs.create({url:chrome.runtime.getURL("audio-quality.html")});});
document.getElementById("atomicClarityPreset")?.addEventListener("click",async event=>{
  const button=event.currentTarget;button.disabled=true;flushAllPendingBestEffort();
  try{await enqueueUiAction(async()=>{const r=await send("APPLY_PATCH",{patch:globalThis.YurikaAudioQuality.CLARITY_PRESET});if(r?.ok){render(r.settings||{...uiState,...globalThis.YurikaAudioQuality.CLARITY_PRESET});setActionStatus("明瞭さ優先：反射音保護85% / EQ Flat / motion 0.65","ok");await refreshStatus();}else setActionStatus(r?.error||"プリセット適用に失敗","error");});}finally{button.disabled=false;}
});
function showLastQualityReport(r){const n=document.getElementById("audioQualityLastAB");if(n)n.textContent=r?`${r.date||""} / ${r.listening?.preference||"試聴評価なし"} / 音声差分 ${Number.isFinite(r.comparison?.levelMatchedDifferenceDb)?r.comparison.levelMatchedDifferenceDb.toFixed(1):"--"} dB`:"未実施";}
chrome.storage.local.get("audioQualityLastReport").then(r=>showLastQualityReport(r.audioQualityLastReport)).catch(()=>{});
chrome.storage.onChanged?.addListener((changes,area)=>{if(area==="local"&&changes.audioQualityLastReport)showLastQualityReport(changes.audioQualityLastReport.newValue);});
document.getElementById("orQualityRun")?.addEventListener("click",async()=>{
  const r=await send("RUN_OR_QUALITY",{durationMs:3000});
  if(!r?.ok)setActionStatus(r?.error||"OR測定を開始できませんでした","error");
  await refreshStatus();
});
document.getElementById("orQualityCancel")?.addEventListener("click",async()=>{await send("CANCEL_OR_QUALITY");await refreshStatus();});
document.getElementById("orQualityExport")?.addEventListener("click",()=>{
  if(!orQualityExport)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(orQualityExport,null,2)],{type:"application/json"})),a=document.createElement("a");
  a.href=url;a.download=`YURIKA-FIX74-OR-Quality-${new Date(orQualityExport.atMs).toISOString().replace(/[:.]/g,"-")}.json`;
  a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
});
document.getElementById("finalQualityRun")?.addEventListener("click",async()=>{
  const response=await send("RUN_FINAL_QUALITY");
  if(!response?.ok)setActionStatus(response?.error||"音質測定を開始できませんでした","error");
  await refreshStatus();
});
document.getElementById("finalQualityCancel")?.addEventListener("click",async()=>{
  await send("CANCEL_FINAL_QUALITY");await refreshStatus();
});
document.getElementById("finalQualityExport")?.addEventListener("click",()=>{
  if(!finalQualityExport)return;
  const url=URL.createObjectURL(new Blob([JSON.stringify(finalQualityExport,null,2)],{type:"application/json"})),a=document.createElement("a");
  a.href=url;a.download=`YURIKA-FIX74-Final-Quality-${new Date(finalQualityExport.atMs).toISOString().replace(/[:.]/g,"-")}.json`;
  a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
});
document.getElementById("atomicRetryGpu")?.addEventListener("click",async event=>{const button=event.currentTarget;button.disabled=true;try{await send("RETEST_ATOMIC_GPU");await refreshStatus();}finally{button.disabled=false;}});
