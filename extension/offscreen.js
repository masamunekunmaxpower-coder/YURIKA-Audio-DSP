"use strict";

const {
  DEFAULTS, sanitizeSettings, dbToGain, computeEffectiveOutputDb,
  widthToMatrix, spectralFillGains, detailMixGain, realityMixGains,
  makeSoftSaturationCurve, dapProfile, perspectiveProfile, classifyStereo,
  webAudioResonanceDb
} = globalThis.YurikaAudioCore;
const SelfDAP = globalThis.YurikaSelfDap;
const Modular = globalThis.YurikaModularCore;
const AudioModules = globalThis.YurikaAudioModules;
const SceneEngine = globalThis.YurikaSceneEngine;
const AdaptiveV26 = globalThis.YurikaAdaptiveV26;
const AdaptiveV27 = globalThis.YurikaAdaptiveV27;
const AdaptiveV28 = globalThis.YurikaAdaptiveV28;
const AdaptiveV29 = globalThis.YurikaAdaptiveV29;
const HeadphoneProfiles = globalThis.YurikaHeadphoneProfiles;
const SpatialProfiles = globalThis.YurikaSpatialDeviceProfiles;
const SpatialEngine = globalThis.YurikaSpatialEngine;
const SpatialDiagnostics = globalThis.YurikaSpatialDiagnostics;
const ConcertHall = globalThis.YurikaConcertHall;
const StemSeparator = globalThis.YurikaStemSeparator;
const RealityResolution = globalThis.YurikaRealityResolution;
const AiHiRes = globalThis.YurikaAiHiRes;
const OrReality = globalThis.YurikaOrReality;
const VirtualAmp = globalThis.YurikaVirtualAmp;
const OutputGuard = globalThis.YurikaOutputGuard;
const AtomicSphere = globalThis.YurikaAtomicSphere;
const FilterSafety = globalThis.YurikaFilterSafety;

let state = freshState();

function freshState(previousSettings = DEFAULTS, previousRevision = 0) {
  return {
    tabId: null, stream: null, streams: { A:null, B:null, external:null }, deckTabIds:{A:null,B:null}, replacingDecks:{A:false,B:false}, tabSessions:{}, context: null, source: null, nodes: null, deckNodes: { A:null, B:null },
    inputMode: "tab", externalActive: false, settings: { ...previousSettings, enabled: false }, error: null, startedAt: null,
    noiseWorkletAvailable: false, safetyMeterAvailable: false, sparkWorkletAvailable: false, spatialMetricsAvailable:false, requestedHiRes: false, inputChannels: null,
    cpuProfile: AdaptiveV28 ? AdaptiveV28.cpuProfile(navigator.hardwareConcurrency || 1) : {name:"balanced",logicalProcessors:navigator.hardwareConcurrency||1,maxSessions:2,spatialReportMs:80}, spatialMetrics:null, spatialLastReportAtMs:0,
    headphoneOutputSinkApplied:false, headphoneOutputSinkError:null, headphoneDetectedLabel:previousSettings.headphoneOutputLabel||"", headphoneCalibrationLastAppliedAtMs:0,
    headphoneEffectiveMode:false, hrtfEffectiveActive:false, hrtfEffectiveProfile:null,
    spatialResolved:null, spatialParams:null, spatialFallbackStatus:"none", spatialLastAdaptiveApplyMs:0, reflectionLastAdaptiveApplyMs:0,
    spatialDeviceListener:null, spatialSinkListener:null, spatialSinkApplied:false, spatialSinkError:null, spatialRuntimeOutputLabel:previousSettings.spatialOutputLabel||"",
    contextLatencyPolicy:"uninitialized",
    contextPolicySettings:null,contextRestartRequired:false,startupHandoffTimer:null,startupHandoff:null,
    contextResumePending:false,
    captureDiagnostics:{stage:"idle",attempt:0,streamIssuedAtMs:0,streamAgeMs:null,lastError:null,lastErrorName:null,lastSuccessAtMs:0},
    videoTelemetry:{}, avSyncEstimatedAudioLatencyMs:null, avSyncBaseLatencyMs:null, avSyncAppliedDelayMs:0,
    safetyMonitorTimer: null, safetyStats: null, safetyLastStatsAtMs: 0, adaptiveTrimDb: 0,
    safetyLastFault:null,safetyHistory:[],safetyRecoveryReason:"none",safetyStableFrames:0,safetyIo:{input:null,output:null,measuredAtMs:0},
    safetyFilterResetTimer:null,safetyFilterResets:0,safetyLastFilterReset:null,safetyFilterResetTimes:[],safetyNativeResetBlocked:false,
    qualityMeterAvailable:false,qualityMeterControl:null,qualityMeterState:"idle",qualityMeterStartedAtMs:0,qualityMeterLastResult:null,qualityMeterError:null,
    orQualityMeterAvailable:false,orQualityMeterControl:null,orQualityMeterState:"idle",orQualityMeterStartedAtMs:0,orQualityMeterLastResult:null,orQualityMeterError:null,
    stageTelemetry:{},stageTelemetryAtMs:0,stageMeterAvailable:false,stageMeterActive:false,stageMeterControl:null,stageMeterLastReason:"idle",stageMeterLastActivatedAtMs:0,deepStageMeterAvailable:false,deepStageMeterActive:false,deepStageMeterControl:null,deepStageMeterLastReason:"idle",deepStageMeterLastActivatedAtMs:0,deepDiagWatch:{aZero:0,fZero:0,aOverrun:0},stageFaultHistory:[],deepStageFaultHistory:[],firstStageFault:null,
    containedFaults:0,lastContainedFault:null,preAmpFallbackReplacements:0,preAmpFallbackRecoveredAtMs:0,
    adaptiveTrimQuietStreak: 0, adaptiveTrimHoldReason: "unity", adaptiveTrimLastPressureAtMs: 0, adaptiveTrimReleaseCount: 0,
    limiterPressureStreak: 0, limiterRelaxStreak: 0, safetyFaultLatched: false, safetyFaults: 0,
    autoLevelTimer: null, autoLevelDb: 0, sparkMakeupDb: 0, effectiveLevelDb: 0, effectiveLevelWrites: 0, autoLevelMeasuredDbfs: null, autoLevelRmsEma: null, autoLevelBuffer: null,
    djAutoMixTimer: null, djAutoMixActive: false, djAutoMixPosition: null, djAutoMixStartedAt: 0, djAutoMixDurationMs: 0, djAutoMixDirection: null,
    safetyStableReports: 0, runtimeRecoveries: 0, runtimeWatchdogMisses: 0, stereoCorrelationEma: null, monoLikeStreak: 0,
    selfDapMonitorTimer: null, selfDapBands: null, selfDapFreqData: null,
    sceneMonitorTimer: null, sceneFreqData: null, sceneTimeData: null, sceneRuntime: null, sceneLastTickMs: 0,
    sceneBiquadLastApplyMs:0, sceneBiquadSkipped:0, sceneBiquadApplies:0,
    settingsTransitionUntilMs:0, settingsLastChangeAtMs:0, settingsTransitionCount:0, dynamicGuardSkips:0, settingsLastChangedKeys:[],
    presetDiagnostics:{current:previousSettings.preset||"clean",previous:null,lastAppliedAtMs:0,applyCount:0,changedKeys:[],hiResRestart:false},
    sparkPulse: 0, sparkRawPulse: 0, sparkLastReportAtMs: 0, sparkReports: 0, sparkFallbackActive: false,
    fastMonitorSilenceArmed: true, fastMonitorSilenceSinceMs: 0, onsetGraceUntilMs: 0,
    sparkLastAppliedPulse: 0, sparkLastAppliedAtMs: 0, impactGain: 0, compressorEscape: 0,
    sparkPeak: 0, sparkRms: 0, sparkCrest: 0, seamDiscontinuity: 0, seamSpeechRatio: 0, seamConfidence: 0, seamEvents: 0, seamLastAppliedAtMs:0, seamBiquadLastAppliedAtMs:0, seamEqAppliedDb:null, seamEqCommits:0, seamEqSkipped:0,
    voiceConfidence: 0, voiceConfidenceRaw:0, voiceSyntheticTendency: 0, voiceSyntheticTendencyRaw:0, voiceEvents: 0, voiceLastActive:false, voiceLastReportAtMs:0, voiceLastAppliedAtMs:0, voiceBiquadLastAppliedAtMs:0, voiceEqAppliedDb:{body:0,mud:0,presence:0,air:0}, voiceEqDesiredDb:{body:0,mud:0,presence:0,air:0}, voiceEqCommits:0, voiceEqSkipped:0, voiceEqBankSwitches:0, voiceEqBrightHolds:0,
    dynamicEqHoldUntilMs:0, dynamicEqHoldEvents:0, dynamicEqLastHoldReason:"none",
    hrtfCueHistory:[],
    transientEdgeWet:0, transientEdgeTriggers:0, transientEdgeRejects:0, transientEdgeLastTriggerAtMs:0, transientEdgeLastPulse:0, transientEdgeBusyUntilMs:0,
    transientValleyDepthDb: 0, transientValleyTriggers: 0, transientValleyRejects:0, transientValleyLastTriggerAtMs: 0, transientValleyLastPulse: 0, transientValleyBusyUntilMs:0,
    transientDriveGate:0, transientDriveReason:"idle", transientDriveScore:0,
    transientContinuityProtects:0, transientContinuityLastReason:"none",
    concertAiLastKey:"base", concertAiUpdates:0, concertAiLastApplyAtMs:0,
    dspTransitionEvents:[],
    crossDspAtomicGuardUntilMs:0, crossDspAtomicGuardEvents:0, crossDspHostDefers:0, crossDspAtomicDefers:0,
    crossDspLastDeferredType:"none", crossDspLastHostGuardAtMs:0, crossDspLastHostGuardType:"none", crossDspLastHostGuardSources:[],
    hostStructuralUntilMs:0, hostStructuralOwner:"none", hostStructuralCommits:0, hostStructuralDefers:0, hostStructuralLastDeferredType:"none", hostStructuralLastDurationMs:0,
    crossDspTransientGuardUntilMs:0, crossDspTransientDefers:0, crossDspTransientReleases:0, crossDspTransientStaleDrops:0,
    crossDspTransientReverseGuards:0, crossDspLastTransientReverseGuardType:"none",
    crossDspPendingValley:null, crossDspPendingEdge:null, crossDspLastTransientAction:"none",
    // FIX66: immutable incident latch. The first confirmed machine anomaly, or an explicit
    // user capture, freezes a compact causal snapshot until the user clears it or the audio
    // session is rebuilt. Live diagnostics may keep moving; this object never does.
    staticIncident:null, staticIncidentSequence:0,
    staticIncidentWatch:{aZero:0,fZero:0,aGap:0,fGap:0,aOverrun:0,aFault:0,safetyFaults:0,stageFaults:0},
    orbitKeeperTimer: null, orbitLastTickAtMs: 0, orbitTimerDriftMs: 0,
    orbitHealthScore: 100, orbitLevel: 0, orbitStableTicks: 0, orbitFaultTicks: 0, orbitActions: 0, orbitLastAction: "idle", orbitLastChangeAtMs: 0, orbitDegraded: false,
    selfDapRestorationActive: false, selfDapRestorationReason: "idle", selfDapRestorationScore: 0,
    selfDapOnStreak: 0, selfDapOffStreak: 0, selfDapLastMonitorAtMs: 0, selfDapWatchdogTrips: 0,
    lastSettingsRevision: Number.isFinite(Number(previousRevision)) ? Number(previousRevision) : 0
  };
}

function recordDspTransition(type,details={}) {
  const events=state.dspTransitionEvents||(state.dspTransitionEvents=[]);
  events.push({atMs:Date.now(),type,...details});
  if(events.length>64)events.splice(0,events.length-64);
}

// FIX66: static incident recorder. It does not pretend to hear acoustic "noise".
// Automatic latching is reserved for measurable internal anomalies. A user who hears a
// short rasp/drop can press the popup button, which freezes the exact live state and the
// nearest transition candidates without allowing later telemetry to overwrite them.
function incidentPlainClone(value){
  try{return JSON.parse(JSON.stringify(value));}catch{return null;}
}
function currentStaticIncidentWatch(){
  const a=state.nodes?.atomicSphere?.runtime||{},aw=a.renderWatchdog||{},fw=state.nodes?.outputGuard?.runtime?.renderWatchdog||{};
  return {aZero:Number(aw.unexpectedZeroEvents)||0,fZero:Number(fw.unexpectedZeroEvents)||0,aGap:Number(aw.renderGapCount)||0,fGap:Number(fw.renderGapCount)||0,aOverrun:Number(a.overrunBlocks)||0,aFault:Number(a.audioFaultCount)||0,safetyFaults:Number(state.safetyFaults)||0,stageFaults:Number(state.stageFaultHistory?.length)||0};
}
function staticIncidentTransitions(nowMs,atomic){
  const host=(state.dspTransitionEvents||[]).map(e=>({...e,scope:"host"}));
  const aev=(atomic?.runtime?.recentTransitionEventsHostClock||[]).map(e=>({...e,scope:"atomic"}));
  const allowed=[...host,...aev].filter(e=>Number.isFinite(Number(e.atMs))&&nowMs-Number(e.atMs)<=3000&&Number(e.atMs)<=nowMs+20).sort((x,y)=>Number(x.atMs)-Number(y.atMs)).slice(-18);
  return allowed.map(e=>{const keep={scope:e.scope||"host",type:String(e.type||"unknown"),atMs:Number(e.atMs),offsetMs:Number(e.atMs)-nowMs};for(const k of ["version","mode","reason","forcedReason","fadeMs","alpha","baseAlpha","rawDeltaPercent","stableDeltaPercent","hostWaitHops","bassEligibleAgeHops","depthDb","attackMs","holdMs","releaseMs","wet","reverseGuardMs","preset","targetDb","confidence","active","key","kind","action","holdAgeMs","bank","source"]){if(e[k]!==undefined&&e[k]!==null)keep[k]=e[k];}return keep;});
}
function classifyStaticIncidentCause(trigger,events,atomic){
  const hard={"atomic-internal-zero":["atomic-internal-zero","Atomic内部zeroを実測","confirmed"],"final-internal-zero":["final-internal-zero","最終出力ガード内部zeroを実測","confirmed"],"atomic-render-gap":["atomic-render-gap","Atomic render gapが実閾値を超過","measured"],"final-render-gap":["final-render-gap","Final render gapが実閾値を超過","measured"],"atomic-overrun":["atomic-overrun","Atomic処理予算超過を実測","measured"],"atomic-audio-fault":["atomic-audio-fault","Atomic音声異常カウンタ増加","confirmed"],"safety-fault":["safety-fault","Safety/境界異常を実測","confirmed"],"stage-fault":["stage-fault","DSP境界異常を実測","confirmed"]};
  if(hard[trigger]){const [code,text,confidence]=hard[trigger];return {code,text,confidence,separationMs:null,direction:null};}

  // FIX67 classifier-v2: inspect host-host structural clusters before Atomic proximity.
  // Seam + clarity-shadow are one logical operation, so collapse them to one family and
  // only call it a cluster when at least two *independent* structural families overlap.
  const structuralTypes=new Set(["scene-biquad","seam","clarity-shadow","voice-shadow","hall-adapt"]);
  const family=e=>e.type==="scene-biquad"?"scene":(e.type==="seam"||e.type==="clarity-shadow")?"clarity":e.type==="voice-shadow"?"voice":e.type==="hall-adapt"?"hall":null;
  const structural=events.filter(e=>structuralTypes.has(e.type)).sort((a,b)=>Number(a.atMs)-Number(b.atMs));
  let cluster=null;
  for(let i=0;i<structural.length;i++)for(let j=i+1;j<structural.length;j++){
    const a=structural[i],b=structural[j],sep=Math.abs(Number(a.atMs)-Number(b.atMs));if(sep>20)break;
    const fa=family(a),fb=family(b);if(!fa||!fb||fa===fb)continue;
    const recency=Math.max(0,-Math.max(Number(a.offsetMs)||0,Number(b.offsetMs)||0)),score=sep+recency*.02;
    if(!cluster||score<cluster.score)cluster={a,b,fa,fb,sep,score};
  }
  if(cluster){
    const label=x=>x==="scene"?"Scene Biquad":x==="clarity"?"Seam/Clarity":x==="voice"?"Voice shadow":x==="hall"?"Hall AI":x;
    return {code:"host-structural-cluster",text:`${label(cluster.fa)} + ${label(cluster.fb)} host構造遷移近接`,confidence:"candidate",separationMs:cluster.sep,direction:"host-to-host"};
  }

  const commits=events.filter(e=>e.type==="atomic-commit"),hostTypes=new Set(["valley","edge","hall-adapt","scene-biquad","seam","clarity-shadow","voice-shadow"]),hosts=events.filter(e=>hostTypes.has(e.type));
  let best=null;for(const a of commits)for(const h of hosts){const separation=Math.abs(Number(a.atMs)-Number(h.atMs));if(separation>180)continue;const recency=Math.max(0,-Math.max(Number(a.offsetMs)||0,Number(h.offsetMs)||0));const score=separation+recency*.04;if(!best||score<best.score)best={a,h,separation,score};}
  if(best){const transient=best.h.type==="valley"||best.h.type==="edge",hostFirst=Number(best.h.atMs)<=Number(best.a.atMs);if(transient&&best.separation<=140)return {code:hostFirst?"transient-before-atomic":"atomic-before-transient",text:`${hostFirst?"Valley/Edge→Atomic":"Atomic→Valley/Edge"} 遷移近接`,confidence:"candidate",separationMs:best.separation,direction:hostFirst?"host-to-atomic":"atomic-to-host"};if(best.separation<=150)return {code:"cross-dsp-near",text:`${best.h.type} と Atomic の遷移近接`,confidence:"candidate",separationMs:best.separation,direction:hostFirst?"host-to-atomic":"atomic-to-host"};}
  const latestCommit=[...commits].sort((x,y)=>Number(y.atMs)-Number(x.atMs))[0];if(latestCommit&&(latestCommit.mode==="forced"||latestCommit.mode==="safe-window"))return {code:"atomic-guarded-transition",text:`Atomic ${latestCommit.mode} 遷移付近`,confidence:"candidate",separationMs:null,direction:null};
  return {code:"unresolved-subjective",text:"主観異常を固定 / 自動原因は未確定",confidence:"unknown",separationMs:null,direction:null};
}
function captureStaticIncident(trigger="manual-user-report",{source="manual",detail=null}={}){
  if(state.staticIncident)return {ok:true,latched:false,alreadyLatched:true,incident:incidentPlainClone(state.staticIncident)};
  const nowMs=Date.now(),atomic=atomicDiagnosticsSnapshot()||{},r=atomic.runtime||{},output=OutputGuard?.snapshot?.(state.nodes?.outputGuard,state.context?.sampleRate||48000)||{},events=staticIncidentTransitions(nowMs,atomic),cause=classifyStaticIncidentCause(trigger,events,atomic),aw=r.renderWatchdog||{},fw=output.renderWatchdog||{},bg=r.bassTransitionGuard||{},ks=r.kernelScheduler||{};
  const xa={atomicGuardRemainingMs:crossDspAtomicRemainingMs(nowMs),transientGuardRemainingMs:crossDspTransientRemainingMs(nowMs),atomicGuardEvents:Number(state.crossDspAtomicGuardEvents)||0,hostDefers:Number(state.crossDspHostDefers)||0,lastDeferredType:state.crossDspLastDeferredType||"none",lastHostGuardType:state.crossDspLastHostGuardType||"none",lastHostGuardSources:[...(state.crossDspLastHostGuardSources||[])],hostStructuralRemainingMs:hostStructuralRemainingMs(nowMs),hostStructuralOwner:state.hostStructuralOwner||"none",hostStructuralCommits:Number(state.hostStructuralCommits)||0,hostStructuralDefers:Number(state.hostStructuralDefers)||0,hostStructuralLastDeferredType:state.hostStructuralLastDeferredType||"none",transientDefers:Number(state.crossDspTransientDefers)||0,transientReleases:Number(state.crossDspTransientReleases)||0,transientStaleDrops:Number(state.crossDspTransientStaleDrops)||0,transientReverseGuards:Number(state.crossDspTransientReverseGuards)||0,transientReverseGuardMs:CROSS_DSP_TRANSIENT_TO_ATOMIC_MS,lastTransientAction:state.crossDspLastTransientAction||"none"};
  const latestCommit=[...events].reverse().find(e=>e.type==="atomic-commit")||null;state.staticIncidentSequence=(Number(state.staticIncidentSequence)||0)+1;
  state.staticIncident=incidentPlainClone({id:state.staticIncidentSequence,atMs:nowMs,source,trigger,detail:detail?incidentPlainClone(detail):null,cause,immutable:true,policy:"first-event-wins-until-clear-or-session-restart",atomic:{nextgen:incidentPlainClone(atomic.nextgen||null),nextgenRuntime:incidentPlainClone(r.nextgen||null),version:Number(atomic.activeVersion)||0,kernelTransition:r.kernelTransition||null,coefficientsChanging:Boolean(r.coefficientsChanging),kernelUpdatePending:Boolean(r.kernelUpdatePending),realtimePressure:Number(atomic.realtimePressure)||0,temporalHrtf:atomic.temporalHrtf?{alpha:atomic.temporalHrtf.alpha,baseAlpha:atomic.temporalHrtf.baseAlpha,softTargetPercent:atomic.temporalHrtf.softTargetPercent,rawDeltaPercent:atomic.temporalHrtf.rawDeltaPercent,stableDeltaPercent:atomic.temporalHrtf.stableDeltaPercent}:null,latestCommit,renderWatchdog:{renderGapCount:Number(aw.renderGapCount)||0,wallGapThresholdMs:Number(aw.wallGapThresholdMs)||null,maxWallGapMs:Number(aw.maxWallGapMs)||0,lastWallGapMs:Number(aw.lastWallGapMs)||0,unexpectedZeroEvents:Number(aw.unexpectedZeroEvents)||0,unexpectedZeroQuanta:Number(aw.unexpectedZeroQuanta)||0,maxUnexpectedZeroMs:Number(aw.maxUnexpectedZeroMs)||0},overrunBlocks:Number(r.overrunBlocks)||0,audioFaultCount:Number(r.audioFaultCount)||0,inputPeak:r.inputPeak??null,outputPeak:r.outputPeak??null,outputRms:r.outputRms??null,bassGuard:{active:Boolean(bg.active),holdHops:Number(bg.holdHops)||0,lowRatio:bg.lowRatio??null,rms:bg.rms??null,slopeDbPerHop:bg.slopeDbPerHop??null,crest:bg.crest??null,safeCommits:Number(bg.safeCommits)||0,deferredForceHops:Number(bg.deferredForceHops)||0,forcedCommits:Number(bg.forcedCommits)||0,lastCommitMode:bg.lastCommitMode||null,lastCommitReason:bg.lastCommitReason||null,lastForcedReason:bg.lastForcedReason||null,eligibleAgeHops:Number(bg.eligibleAgeHops)||0,lastCommitHostWaitHops:Number(bg.lastCommitHostWaitHops)||0},scheduler:{minCommitGapMs:ks.minCommitGapMs??null,coalescedUpdates:Number(ks.coalescedUpdates)||0,morphWaitHops:Number(ks.morphWaitHops)||0,minGapWaitHops:Number(ks.minGapWaitHops)||0,lastCommitAgeHops:ks.lastCommitAgeHops??null}},final:{renderWatchdog:{renderGapCount:Number(fw.renderGapCount)||0,wallGapThresholdMs:Number(fw.wallGapThresholdMs)||null,maxWallGapMs:Number(fw.maxWallGapMs)||0,lastWallGapMs:Number(fw.lastWallGapMs)||0,unexpectedZeroEvents:Number(fw.unexpectedZeroEvents)||0,unexpectedZeroQuanta:Number(fw.unexpectedZeroQuanta)||0,maxUnexpectedZeroMs:Number(fw.maxUnexpectedZeroMs)||0}},crossDsp:xa,dynamicEq:{held:Date.now()<Number(state.dynamicEqHoldUntilMs||0),holdRemainingMs:Math.max(0,Number(state.dynamicEqHoldUntilMs||0)-nowMs),lastHoldReason:state.dynamicEqLastHoldReason||"none",voiceEqCommits:Number(state.voiceEqCommits)||0,seamEqCommits:Number(state.seamEqCommits)||0,clarityBank:state.nodes?.clarityShadow?.activeBank||null},safety:{faultLatched:Boolean(state.safetyFaultLatched),faults:Number(state.safetyFaults)||0,lastFault:state.safetyLastFault?incidentPlainClone(state.safetyLastFault):null,firstStageFault:state.firstStageFault?incidentPlainClone(state.firstStageFault):null,adaptiveTrimDb:Number(state.adaptiveTrimDb)||0,limiterReductionDb:Number.isFinite(Number(state.nodes?.limiter?.reduction))?Number(state.nodes.limiter.reduction):null},transitions:events});
  return {ok:true,latched:true,incident:incidentPlainClone(state.staticIncident)};
}
function clearStaticIncident(){state.staticIncident=null;state.staticIncidentWatch=currentStaticIncidentWatch();return {ok:true,cleared:true,incident:null};}
function maybeAutoLatchStaticIncident(){
  const now=currentStaticIncidentWatch(),prev=state.staticIncidentWatch||{aZero:0,fZero:0,aGap:0,fGap:0,aOverrun:0,aFault:0,safetyFaults:0,stageFaults:0};let trigger=null,detail=null;
  if(now.aZero>prev.aZero){trigger="atomic-internal-zero";detail={previous:prev.aZero,current:now.aZero};}else if(now.fZero>prev.fZero){trigger="final-internal-zero";detail={previous:prev.fZero,current:now.fZero};}else if(now.aGap>prev.aGap){trigger="atomic-render-gap";detail={previous:prev.aGap,current:now.aGap};}else if(now.fGap>prev.fGap){trigger="final-render-gap";detail={previous:prev.fGap,current:now.fGap};}else if(now.aOverrun>prev.aOverrun){trigger="atomic-overrun";detail={previous:prev.aOverrun,current:now.aOverrun};}else if(now.aFault>prev.aFault){trigger="atomic-audio-fault";detail={previous:prev.aFault,current:now.aFault};}else if(now.safetyFaults>prev.safetyFaults||now.stageFaults>prev.stageFaults){trigger="safety-fault";detail={safetyFaults:now.safetyFaults,stageFaults:now.stageFaults};}
  state.staticIncidentWatch=now;if(trigger&&!state.staticIncident)captureStaticIncident(trigger,{source:"auto",detail});
}

// FIX61: cross-DSP transition arbiter. Atomic FIR morphs are already smooth, and host
// Biquad/Hall updates are already individually bounded. The remaining correlated risk is
// several *different* audible transition engines landing in the same ~100 ms window.
// Keep fast gain/width/reality lanes live; only defer slow spectral/room updates.
const CROSS_DSP_POST_ATOMIC_MS=100, CROSS_DSP_HOST_TO_ATOMIC_MS=96;
const CROSS_DSP_TRANSIENT_POST_ATOMIC_MS=32, CROSS_DSP_TRANSIENT_MAX_REPLAY_AGE_MS=48;
// FIX67: FIX65's 80 ms reverse guard landed on an actual subjective incident boundary
// (~81 ms). Align transient->Atomic separation with the existing 96 ms structural guard
// without changing any FIR/HRTF morph parameters.
const CROSS_DSP_TRANSIENT_TO_ATOMIC_MS=96;
const HOST_STRUCTURAL_WINDOWS_MS=Object.freeze({
  "scene-biquad":320,
  "seam-clarity":170,
  "voice-shadow":150,
  "hall-adapt":120
});
function crossDspAtomicRemainingMs(nowMs=Date.now()){
  return Math.max(0,Number(state.crossDspAtomicGuardUntilMs||0)-nowMs);
}
function crossDspAtomicBusy(nowMs=Date.now()){ return crossDspAtomicRemainingMs(nowMs)>0; }
function crossDspTransientRemainingMs(nowMs=Date.now()){
  return Math.max(0,Number(state.crossDspTransientGuardUntilMs||0)-nowMs);
}
function crossDspTransientBusy(nowMs=Date.now()){ return crossDspTransientRemainingMs(nowMs)>0; }
function hostStructuralRemainingMs(nowMs=Date.now()){
  return Math.max(0,Number(state.hostStructuralUntilMs||0)-nowMs);
}
function hostStructuralBusy(nowMs=Date.now()){ return hostStructuralRemainingMs(nowMs)>0; }
function deferHostStructuralTransition(type,nowMs=Date.now()){
  if(!hostStructuralBusy(nowMs))return false;
  state.hostStructuralDefers=(Number(state.hostStructuralDefers)||0)+1;
  state.hostStructuralLastDeferredType=String(type||"host-structural");
  return true;
}
function beginHostStructuralTransition(type,durationMs=null,nowMs=Date.now()){
  const key=String(type||"host-structural");
  const span=Math.max(24,Number(durationMs??HOST_STRUCTURAL_WINDOWS_MS[key]??120)||120);
  state.hostStructuralUntilMs=Math.max(Number(state.hostStructuralUntilMs)||0,nowMs+span);
  state.hostStructuralOwner=key;
  state.hostStructuralLastDurationMs=span;
  state.hostStructuralCommits=(Number(state.hostStructuralCommits)||0)+1;
  return span;
}
function holdAudioParamAtNow(param,now){
  if(!param)return 0;
  let held=Number(param.value)||0;
  try{
    if(typeof param.cancelAndHoldAtTime==="function"){
      param.cancelAndHoldAtTime(now);
      held=Number(param.value)||held;
    }else{
      param.cancelScheduledValues(now);
      param.setValueAtTime(held,now);
    }
  }catch{
    try{param.cancelScheduledValues(now);param.setValueAtTime(held,now);}catch{}
  }
  return held;
}
function noteAtomicTransitionForArbiter(event={}){
  const nowMs=Date.now(),type=String(event.type||"");
  let holdMs=0,transientHoldMs=0;
  if(type==="atomic-commit"){
    const fadeMs=Math.max(0,Number(event.fadeMs)||0);
    holdMs=fadeMs+CROSS_DSP_POST_ATOMIC_MS;
    transientHoldMs=fadeMs+CROSS_DSP_TRANSIENT_POST_ATOMIC_MS;
  }else if(type==="atomic-morph-end"){
    holdMs=CROSS_DSP_POST_ATOMIC_MS;
    transientHoldMs=CROSS_DSP_TRANSIENT_POST_ATOMIC_MS;
  }
  if(holdMs>0){
    state.crossDspAtomicGuardUntilMs=Math.max(Number(state.crossDspAtomicGuardUntilMs)||0,nowMs+holdMs);
    state.crossDspAtomicGuardEvents=(Number(state.crossDspAtomicGuardEvents)||0)+1;
  }
  if(transientHoldMs>0)state.crossDspTransientGuardUntilMs=Math.max(Number(state.crossDspTransientGuardUntilMs)||0,nowMs+transientHoldMs);
}
function deferHostTransitionForAtomic(type,nowMs=Date.now()){
  if(!crossDspAtomicBusy(nowMs))return false;
  state.crossDspHostDefers=(Number(state.crossDspHostDefers)||0)+1;
  state.crossDspLastDeferredType=String(type||"host");
  return true;
}
function armAtomicForHostTransition(type,holdMs=CROSS_DSP_HOST_TO_ATOMIC_MS){
  const stage=state.nodes?.atomicSphere;
  if(!stage?.node?.port||!stage.enabled)return false;
  const nowMs=Date.now();
  // One Worklet guard is enough inside a 20 ms cluster, but preserve every caller for
  // diagnostics instead of letting the first structural transition erase later causes.
  const src=String(type||"host");
  if(nowMs-Number(state.crossDspLastHostGuardAtMs||0)<20){
    const list=Array.isArray(state.crossDspLastHostGuardSources)?state.crossDspLastHostGuardSources:[];
    if(!list.includes(src))list.push(src);
    state.crossDspLastHostGuardSources=list.slice(-8);
    return false;
  }
  state.crossDspLastHostGuardAtMs=nowMs;state.crossDspLastHostGuardType=src;state.crossDspLastHostGuardSources=[src];
  try{stage.node.port.postMessage({type:"host-transition-guard",holdMs,source:src});return true;}catch{return false;}
}
function armAtomicForTransientRepair(type){
  const armed=armAtomicForHostTransition(`transient-${String(type||"repair")}`,CROSS_DSP_TRANSIENT_TO_ATOMIC_MS);
  if(armed){
    state.crossDspTransientReverseGuards=(Number(state.crossDspTransientReverseGuards)||0)+1;
    state.crossDspLastTransientReverseGuardType=String(type||"repair");
  }
  return armed;
}

function createFilter(ctx, type, frequency, gain = 0, q = 0.7) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  node.gain.value = gain;
  node.Q.value = (type === "lowpass" || type === "highpass") ? webAudioResonanceDb(q) : q;
  FilterSafety?.register(node,ctx);
  return node;
}

const LAST_SMOOTH_TARGET = new WeakMap();
function smooth(param, value, now, seconds = 0.05, epsilon = 1e-5) {
  if (!param) return;
  if(FilterSafety?.smooth(param,value,now,seconds))return;
  const target = Number(value);
  if (!Number.isFinite(target)) return;
  const last = LAST_SMOOTH_TARGET.get(param);
  // Most adaptive callbacks repeat the same targets many times per second. Do not cancel
  // and rebuild an already-valid AudioParam ramp unless the target actually changed.
  if (Number.isFinite(last) && Math.abs(last - target) <= Math.max(epsilon, Math.abs(target) * 1e-5)) return;
  LAST_SMOOTH_TARGET.set(param, target);
  if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(now);
  else {
    const held = param.value;
    param.cancelScheduledValues(now);
    param.setValueAtTime(held, now);
  }
  param.linearRampToValueAtTime(target, now + seconds);
}

async function createNoiseNode(ctx) {
  const input=ctx.createGain(),output=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain();
  dry.gain.value=1;wet.gain.value=0;input.connect(dry);dry.connect(output);wet.connect(output);
  const stage={available:false,failed:false,error:null,stateResets:0,node:null,input,output,dry,wet};
  try {
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("noise-worklet.js"));
    const node=new AudioWorkletNode(ctx,"yurika-noise-suppressor");
    stage.node=node;input.connect(node);node.connect(wet);dry.gain.value=0;wet.gain.value=1;stage.available=true;
    node.port.onmessage=e=>{if(e.data?.type==="noise-state-reset")stage.stateResets=Number(e.data.stateResets)||stage.stateResets;};
    node.onprocessorerror=()=>{
      if(stage.failed)return;
      stage.failed=true;stage.available=false;stage.error="Noise processor failed; clean audio retained";
      // No latency in this stage: two complementary gains can return to clean
      // audio without deleting the live upstream/downstream connections.
      smooth(wet.gain,0,ctx.currentTime,.012);smooth(dry.gain,1,ctx.currentTime,.012);
      if(state.context===ctx)state.noiseWorkletAvailable=false;
    };
  } catch (error) {
    stage.error=error?.message||String(error);
  }
  return stage;
}

async function createSafetyMeterNode(ctx) {
  try {
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("safety-meter-worklet.js"));
    const node = new AudioWorkletNode(ctx, "yurika-safety-meter");
    node.port.onmessage = (event) => {
      if(state.context!==ctx||state.nodes?.safetyMeter!==node)return;
      const data = event?.data;
      if (!data) return;
      if (data.type === "fault") {
        latchSafetyBypass(data);
        return;
      }
      if (data.type === "stats") handleSafetyStats(data);
    };
    node.onprocessorerror=()=>{
      if(state.context!==ctx||state.nodes?.safetyMeter!==node)return;
      state.safetyMeterAvailable=false;
      latchSafetyBypass({reason:"safety-meter-processor-failed",stage:"pre-atomic-dsp"});
    };
    return { node, available: true };
  } catch {
    return { node: ctx.createGain(), available: false };
  }
}

async function createSparkMonitorNode(ctx) {
  try {
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("spark-monitor-worklet.js"));
    const node = new AudioWorkletNode(ctx, "yurika-spark-monitor", { numberOfInputs:1, numberOfOutputs:1, outputChannelCount:[1] });
    node.port.onmessage = (event) => handleSparkReport(event?.data);
    return { node, available: true };
  } catch {
    return { node: ctx.createGain(), available: false };
  }
}



function emitSpatialEvent(type, detail = {}) {
  const safeType = String(type || "spatial:event");
  try { globalThis.dispatchEvent(new CustomEvent(safeType, { detail })); } catch {}
  try { chrome.runtime.sendMessage({ target:"service-worker", type:"SPATIAL_EVENT", event:safeType, detail }).catch(()=>{}); } catch {}
}

function spatialSceneHint() {
  return {
    sceneWeight: Number(state.sceneRuntime?.controls?.sceneWeight || 0),
    transient: Number(state.sceneRuntime?.features?.transient || state.sparkPulse || 0),
    voiceConfidence: Number(state.voiceConfidence || 0)
  };
}

function applySpatialLayer(initial = false, previous = {}) {
  const ctx=state.context, stage=state.nodes?.spatial3d;
  if (!ctx || !stage || !SpatialEngine || !SpatialProfiles) {
    state.spatialFallbackStatus = state.settings.spatialEnabled ? "spatial-module-unavailable" : "none";
    return;
  }
  const beforeEnabled = Boolean(previous?.spatialEnabled);
  const beforeProfile = state.spatialResolved?.profileId || null;
  try {
    const resolved=SpatialProfiles.resolve({
      requestedProfile:state.settings.spatialDeviceProfile,
      outputTarget:state.settings.spatialOutputTarget,
      label:state.spatialRuntimeOutputLabel || state.settings.spatialOutputLabel,
      legacyDeviceProfile:state.settings.deviceProfile,
      headphoneIntent:isLocalHeadphoneIntent(state.settings)
    });
    const remoteBinaural=state.settings.spatialOutputTarget==="sonobus-mobile-headphones" && state.settings.spatialEnabled;
    const effectiveHrtfProfile=state.hrtfEffectiveProfile || (state.settings.hrtfEnabled ? state.settings.hrtfProfile : (remoteBinaural ? "natural" : state.settings.hrtfProfile));
    const atomicOwns=Boolean(state.settings.atomicEnabled&&state.nodes?.atomicSphere?.available&&!state.safetyFaultLatched);
    const spatialSettings={...state.settings,spatialEnabled:state.settings.spatialEnabled&&!atomicOwns,hrtfEnabled:remoteBinaural?true:state.settings.hrtfEnabled,hrtfProfile:effectiveHrtfProfile,hrtfEffectiveEnabled:Boolean(state.hrtfEffectiveActive),headphoneEffectiveMode:Boolean(state.headphoneEffectiveMode),...(remoteBinaural?{deviceProfile:"headphone"}:{})};
    FilterSafety?.beginSource?.(ctx,atomicOwns?"standard-spatial:bypassed-by-atomic":"standard-spatial:active",{preset:state.settings.preset,profile:resolved.profileId,atomicOwns});
    let result;
    try{result=SpatialEngine.apply(stage,spatialSettings,{resolved,scene:spatialSceneHint(),initial});}
    finally{FilterSafety?.endSource?.(ctx);}
    state.spatialResolved=resolved;
    AtomicSphere?.updateOutput?.(state.nodes?.atomicSphere,{resolved,outputLabel:state.spatialRuntimeOutputLabel||state.settings.spatialOutputLabel});
    state.spatialParams=result?.params || stage.lastParams || null;
    if (stage.monoBypass && state.settings.spatialEnabled) state.spatialFallbackStatus="mono-input-conservative-bypass";
    else if (state.spatialFallbackStatus === "spatial-module-unavailable") state.spatialFallbackStatus="none";
    const nowEnabled=Boolean(state.settings.spatialEnabled);
    if (!initial && nowEnabled !== beforeEnabled) emitSpatialEvent(nowEnabled ? "spatial:on" : "spatial:off", { mode:state.settings.spatialMode, profile:resolved.profileId });
    if (!initial && beforeProfile && beforeProfile !== resolved.profileId) emitSpatialEvent("spatial:device-change", { from:beforeProfile, to:resolved.profileId, label:state.spatialRuntimeOutputLabel || state.settings.spatialOutputLabel || "" });
  } catch (error) {
    state.spatialFallbackStatus=`spatial-engine-error:${error?.message || error}`;
    try { SpatialEngine.apply(stage,{...state.settings,spatialEnabled:false},{resolved:state.spatialResolved,scene:{},initial:false}); } catch {}
    emitSpatialEvent("spatial:fallback", { reason:state.spatialFallbackStatus });
  }
}

async function applyOutputSink(next, previous = {}, force = false) {
  const ctx=state.context;
  if (!ctx) return;
  const targetId=String(next.spatialOutputDeviceId || next.headphoneOutputDeviceId || "");
  const prevId=String(previous.spatialOutputDeviceId || previous.headphoneOutputDeviceId || "");
  // Do not touch the sink when both sides already mean the browser default.
  // setSinkId("") can emit an asynchronous sinkchange on some Chrome/OS combinations,
  // which previously caused an unnecessary Spatial parameter re-ramp.
  if (!targetId && !prevId) {
    state.spatialSinkApplied=true; state.spatialSinkError=null;
    state.headphoneOutputSinkApplied=true; state.headphoneOutputSinkError=null;
    return;
  }
  if (!force && targetId === prevId) return;
  if (typeof ctx.setSinkId !== "function") {
    state.spatialSinkApplied=false;
    state.spatialSinkError=targetId ? "AudioContext.setSinkId unsupported" : null;
    state.headphoneOutputSinkApplied=false; state.headphoneOutputSinkError=state.spatialSinkError;
    if (targetId) { state.spatialFallbackStatus="setSinkId-unsupported"; emitSpatialEvent("spatial:fallback",{reason:state.spatialFallbackStatus}); }
    return;
  }
  try {
    await ctx.setSinkId(targetId);
    state.spatialSinkApplied=true; state.spatialSinkError=null;
    state.headphoneOutputSinkApplied=true; state.headphoneOutputSinkError=null;
    if (/^(setSinkId-|sink-|saved-output-)/.test(String(state.spatialFallbackStatus || ""))) state.spatialFallbackStatus="none";
  } catch (error) {
    state.spatialSinkApplied=false; state.spatialSinkError=error?.message || String(error);
    state.headphoneOutputSinkApplied=false; state.headphoneOutputSinkError=state.spatialSinkError;
    state.spatialFallbackStatus="sink-fallback-default";
    try { await ctx.setSinkId(""); } catch {}
    emitSpatialEvent("spatial:fallback",{reason:state.spatialFallbackStatus,error:state.spatialSinkError});
  }
}

async function handleSpatialDeviceChange(reason = "devicechange") {
  if (!state.context || !navigator?.mediaDevices?.enumerateDevices) return;
  try {
    const outputs=(await navigator.mediaDevices.enumerateDevices()).filter((d)=>d.kind==="audiooutput");
    const saved=String(state.settings.spatialOutputDeviceId || "");
    let selected=saved ? outputs.find((d)=>d.deviceId===saved) : outputs.find((d)=>d.deviceId==="default");
    if (saved && !selected) {
      const patch={spatialOutputDeviceId:"default",spatialOutputLabel:"Default"};
      const previous=state.settings;
      state.settings=sanitizeSettings({...state.settings,...patch});
      state.spatialRuntimeOutputLabel="";
      state.spatialFallbackStatus="saved-output-missing-default-used";
      applyHrtfAndHeadphone(state.settings,false,previous);
      applySpatialLayer(false,previous);
      if (state.nodes?.concertHall && ConcertHall?.apply) ConcertHall.apply(state.nodes.concertHall,state.settings,state.spatialResolved,{initial:false});
      await applyOutputSink(state.settings,previous,true);
      try { await chrome.runtime.sendMessage({target:"service-worker",type:"SPATIAL_RUNTIME_PATCH",patch}); } catch {}
      emitSpatialEvent("spatial:fallback",{reason:state.spatialFallbackStatus,source:reason});
      return;
    }
    if (selected) {
      if (String(state.spatialFallbackStatus || "").startsWith("saved-output-")) state.spatialFallbackStatus="none";
      const label=selected.label || state.settings.spatialOutputLabel || "";
      const runtimeLabelChanged=label !== state.spatialRuntimeOutputLabel;
      state.spatialRuntimeOutputLabel=label;
      if (saved && label && label !== state.settings.spatialOutputLabel) {
        const previous=state.settings;
        const patch={spatialOutputLabel:label};
        state.settings=sanitizeSettings({...state.settings,...patch});
        if (state.settings.spatialOutputTarget === "local") { applyHrtfAndHeadphone(state.settings,false,previous); applySpatialLayer(false,previous); if (state.nodes?.concertHall && ConcertHall?.apply) ConcertHall.apply(state.nodes.concertHall,state.settings,state.spatialResolved,{initial:false}); }
        try { await chrome.runtime.sendMessage({target:"service-worker",type:"SPATIAL_RUNTIME_PATCH",patch}); } catch {}
      } else if (state.settings.spatialDeviceProfile === "auto" && state.settings.spatialOutputTarget === "local" && (runtimeLabelChanged || !state.spatialResolved)) {
        applyHrtfAndHeadphone(state.settings,false,state.settings);
        applySpatialLayer(false,state.settings);
        if (state.nodes?.concertHall && ConcertHall?.apply) ConcertHall.apply(state.nodes.concertHall,state.settings,state.spatialResolved,{initial:false});
      }
      emitSpatialEvent("spatial:device-change",{source:reason,label:label||"unavailable",profile:state.spatialResolved?.profileId||null});
    }
  } catch (error) {
    state.spatialFallbackStatus=`device-enumeration-fallback:${error?.message || error}`;
    emitSpatialEvent("spatial:fallback",{reason:state.spatialFallbackStatus,source:reason});
  }
}

function installSpatialDeviceMonitoring(ctx) {
  if (navigator?.mediaDevices?.addEventListener && !state.spatialDeviceListener) {
    state.spatialDeviceListener=()=>{ void handleSpatialDeviceChange("devicechange"); };
    navigator.mediaDevices.addEventListener("devicechange",state.spatialDeviceListener);
  }
  if (ctx?.addEventListener && !state.spatialSinkListener) {
    state.spatialSinkListener=()=>{ void handleSpatialDeviceChange("sinkchange"); };
    try { ctx.addEventListener("sinkchange",state.spatialSinkListener); } catch {}
  }
}

function removeSpatialDeviceMonitoring() {
  if (state.spatialDeviceListener && navigator?.mediaDevices?.removeEventListener) {
    try { navigator.mediaDevices.removeEventListener("devicechange",state.spatialDeviceListener); } catch {}
  }
  if (state.spatialSinkListener && state.context?.removeEventListener) {
    try { state.context.removeEventListener("sinkchange",state.spatialSinkListener); } catch {}
  }
  state.spatialDeviceListener=null; state.spatialSinkListener=null;
}

function applyLowCutRouting(nodes, frequency, ctx, seconds = 0.05) {
  const hz = Math.max(5, Number(frequency) || 5);
  smooth(nodes.lowCut.frequency, hz, ctx.currentTime, seconds);
  if (!nodes.lowCutBypass || !nodes.lowCutProcessed) return;
  // 5 Hz is YURIKA's explicit transparent/off sentinel. A true bypass avoids
  // residual phase rotation in Flat/Neutral while all audible low-cut presets remain filtered.
  const enabled = hz > 5.0001;
  smooth(nodes.lowCutBypass.gain, enabled ? 0 : 1, ctx.currentTime, seconds);
  smooth(nodes.lowCutProcessed.gain, enabled ? 1 : 0, ctx.currentTime, seconds);
}

function createEarlyReflectionBuffer(ctx) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.028));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const tapsL = [[0, 0.72], [3.2, 0.13], [7.1, -0.08], [12.4, 0.055], [18.6, -0.035]];
  const tapsR = [[0, 0.72], [4.1, 0.12], [8.7, -0.075], [14.2, 0.05], [21.3, -0.03]];
  for (const [channel, taps] of [[0, tapsL], [1, tapsR]]) {
    const data = buffer.getChannelData(channel);
    for (const [ms, amp] of taps) {
      const index = Math.min(data.length - 1, Math.round(ctx.sampleRate * ms / 1000));
      data[index] += amp;
    }
  }
  return buffer;
}

function createPerspectiveBuffer(ctx) {
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.050));
  const buffer = ctx.createBuffer(2, length, ctx.sampleRate);
  const taps = [
    [[7.1, 0.34], [12.8, -0.19], [19.6, 0.12], [28.7, -0.075], [41.2, 0.042]],
    [[8.9, 0.32], [14.7, -0.17], [22.4, 0.115], [31.6, -0.068], [44.1, 0.038]]
  ];
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (const [ms, amp] of taps[ch]) {
      const index = Math.min(data.length - 1, Math.round(ctx.sampleRate * ms / 1000));
      data[index] += amp;
    }
  }
  return buffer;
}

function createPerspectiveStage(ctx, input) {
  const direct = ctx.createGain(); direct.gain.value = 1;
  const ambientHp = createFilter(ctx, "highpass", 150, 0, 0.7);
  const ambientDelay = ctx.createDelay(0.05); ambientDelay.delayTime.value = 0.003;
  const ambientLp = createFilter(ctx, "lowpass", 16000, 0, 0.7);
  FilterSafety?.tag?.(ambientHp,"perspective:ambient-HPF");FilterSafety?.tag?.(ambientLp,"perspective:ambient-LPF");
  const convolver = ctx.createConvolver(); convolver.normalize = false; convolver.buffer = createPerspectiveBuffer(ctx);
  const wet = ctx.createGain(); wet.gain.value = 0;
  const sum = ctx.createGain();
  input.connect(direct); direct.connect(sum);
  input.connect(ambientHp); ambientHp.connect(ambientDelay); ambientDelay.connect(ambientLp); ambientLp.connect(convolver); convolver.connect(wet); wet.connect(sum);
  return { output: sum, stage: { direct, ambientHp, ambientDelay, ambientLp, convolver, wet, sum } };
}



// FIX52: the main 2.6 kHz clarity Biquad used to be rewritten in-place by the
// seam naturalizer. Even tiny coefficient jumps can expose Chromium's recursive
// filter state as a short "zip"/"tick" on dense material. Keep two identical
// clarity filters running continuously, program only the silent bank, let its state
// settle, then linearly crossfade the bank outputs. The audible bank is never
// coefficient-rewritten.
function createMainClarityShadowStage(ctx, input) {
  const makeBank = name => {
    const filter=createFilter(ctx,"peaking",2600,0,0.9);
    const gain=ctx.createGain(); gain.gain.value=name==="a"?1:0;
    FilterSafety?.tag?.(filter,`main:clarity:${name}`);
    input.connect(filter); filter.connect(gain);
    return {filter,gain};
  };
  const a=makeBank("a"), b=makeBank("b"), output=ctx.createGain();
  a.gain.connect(output); b.gain.connect(output);
  return {output,stage:{banks:{a,b},bankGains:{a:a.gain,b:b.gain},activeBank:"a",transitionUntilMs:0,pendingTargetDb:null,pendingDetails:null,pendingTimer:null,commits:0,deferred:0,filter:a.filter}};
}

const CLARITY_BANK_SETTLE_MS=45, CLARITY_BANK_XFADE_MS=105;
function programMainClarityShadow(stage,targetDb,ctx,details={}) {
  if(!stage?.banks||!stage?.bankGains||!ctx)return false;
  const target=Math.max(-24,Math.min(24,Number(targetDb)||0));
  const wall=Date.now();
  if(wall<Number(stage.transitionUntilMs||0)){
    stage.pendingTargetDb=target; stage.pendingDetails={...details}; stage.deferred=(Number(stage.deferred)||0)+1;
    if(stage.pendingTimer===null){
      const wait=Math.max(8,Number(stage.transitionUntilMs||0)-wall+8);
      stage.pendingTimer=setTimeout(()=>{
        stage.pendingTimer=null;
        const pending=stage.pendingTargetDb, pd=stage.pendingDetails||{};
        stage.pendingTargetDb=null; stage.pendingDetails=null;
        if(Number.isFinite(pending)&&state.context===ctx)programMainClarityShadow(stage,pending,ctx,pd);
      },wait);
    }
    return false;
  }
  const dynamicSeamSource=String(details?.source||"").startsWith("seam");
  if(dynamicSeamSource&&deferHostStructuralTransition("seam-clarity",wall)){
    stage.pendingTargetDb=target;stage.pendingDetails={...details};stage.deferred=(Number(stage.deferred)||0)+1;
    if(stage.pendingTimer===null){
      const wait=Math.max(8,hostStructuralRemainingMs(wall)+8);
      stage.pendingTimer=setTimeout(()=>{
        stage.pendingTimer=null;
        const pending=stage.pendingTargetDb,pd=stage.pendingDetails||{};
        stage.pendingTargetDb=null;stage.pendingDetails=null;
        if(Number.isFinite(pending)&&state.context===ctx)programMainClarityShadow(stage,pending,ctx,pd);
      },wait);
    }
    return false;
  }
  const oldKey=stage.activeBank==="b"?"b":"a",newKey=oldKey==="a"?"b":"a";
  const bank=stage.banks[newKey],oldGain=stage.bankGains[oldKey].gain,newGain=stage.bankGains[newKey].gain;
  FilterSafety?.beginSource?.(ctx,"main:clarity-shadow",{...details,audible:false,bank:newKey,mode:"fix52-shadow-xfade"});
  try{ if(FilterSafety?.configure)FilterSafety.configure(bank.filter,{gain:target},ctx);else bank.filter.gain.value=target; }
  finally{FilterSafety?.endSource?.(ctx);}
  const now=ctx.currentTime,start=now+CLARITY_BANK_SETTLE_MS/1000,end=start+CLARITY_BANK_XFADE_MS/1000;
  for(const [param,from,to] of [[oldGain,1,0],[newGain,0,1]]){
    try{param.cancelScheduledValues(now);param.setValueAtTime(from,now);param.setValueAtTime(from,start);param.linearRampToValueAtTime(to,end);}catch{param.value=to;}
  }
  stage.activeBank=newKey; stage.filter=bank.filter; stage.transitionUntilMs=wall+CLARITY_BANK_SETTLE_MS+CLARITY_BANK_XFADE_MS+12; stage.commits=(Number(stage.commits)||0)+1;
  if(dynamicSeamSource)beginHostStructuralTransition("seam-clarity",HOST_STRUCTURAL_WINDOWS_MS["seam-clarity"],wall);
  recordDspTransition("clarity-shadow",{bank:newKey,targetDb:target,source:details?.source||"unknown",settleMs:CLARITY_BANK_SETTLE_MS,xfadeMs:CLARITY_BANK_XFADE_MS});
  if(state.nodes?.clarityShadow===stage)state.nodes.clarity=bank.filter;
  return true;
}

function createVoiceMaterialStage(ctx, input) {
  // FIX45: never rewrite coefficients on the audible voice EQ bank. Two identical
  // banks process continuously; targets are programmed only on the silent bank, then
  // the outputs crossfade. This keeps Chromium's recursive Biquad state out of the
  // audible path while preserving the same filter frequencies/Q/target gains.
  const makeBank = name => {
    const body=createFilter(ctx,"peaking",185,0,0.78), mud=createFilter(ctx,"peaking",430,0,0.85);
    const presence=createFilter(ctx,"peaking",2200,0,0.92), air=createFilter(ctx,"highshelf",9000,0,0.70);
    const gain=ctx.createGain(); gain.gain.value=name==="a"?1:0;
    FilterSafety?.tag?.(body,`voice-material:${name}:body`);FilterSafety?.tag?.(mud,`voice-material:${name}:mud`);
    FilterSafety?.tag?.(presence,`voice-material:${name}:presence`);FilterSafety?.tag?.(air,`voice-material:${name}:air`);
    input.connect(body);body.connect(mud);mud.connect(presence);presence.connect(air);air.connect(gain);
    return {body,mud,presence,air,gain};
  };
  const a=makeBank("a"), b=makeBank("b"), filtered=ctx.createGain();
  a.gain.connect(filtered);b.gain.connect(filtered);
  const direct = ctx.createGain(); direct.gain.value = 1;
  const delay = ctx.createDelay(0.03); delay.delayTime.value = 0.007;
  const reflectionLp = createFilter(ctx, "lowpass", 6800, 0, 0.70);
  FilterSafety?.tag?.(reflectionLp,"voice-material:reflection-LPF");
  const reflectionGain = ctx.createGain(); reflectionGain.gain.value = 0;
  const sum = ctx.createGain();
  filtered.connect(direct); direct.connect(sum);
  filtered.connect(delay); delay.connect(reflectionLp); reflectionLp.connect(reflectionGain); reflectionGain.connect(sum);
  return { output:sum, stage:{banks:{a,b},bankGains:{a:a.gain,b:b.gain},activeBank:"a",transitionUntilMs:0,body:a.body,mud:a.mud,presence:a.presence,air:a.air,direct,delay,reflectionLp,reflectionGain,sum} };
}

const VOICE_BANK_SETTLE_MS=45, VOICE_BANK_XFADE_MS=85;
function programVoiceMaterialShadow(stage, vector, ctx, details={}) {
  if(!stage?.banks||!stage?.bankGains||!ctx)return false;
  const wall=Date.now();if(wall<Number(stage.transitionUntilMs||0))return false;
  const oldKey=stage.activeBank==="b"?"b":"a",newKey=oldKey==="a"?"b":"a";
  const bank=stage.banks[newKey], oldGain=stage.bankGains[oldKey].gain, newGain=stage.bankGains[newKey].gain;
  FilterSafety?.beginSource?.(ctx,"voice:material-shadow",{...details,audible:false,bank:newKey});
  try{
    for(const key of ["body","mud","presence","air"]){
      const node=bank[key],target=Number(vector?.[key])||0;
      if(FilterSafety?.configure)FilterSafety.configure(node,{gain:target},ctx);else node.gain.value=target;
    }
  }finally{FilterSafety?.endSource?.(ctx);}
  const now=ctx.currentTime,start=now+VOICE_BANK_SETTLE_MS/1000,end=start+VOICE_BANK_XFADE_MS/1000;
  for(const [param,from,to] of [[oldGain,1,0],[newGain,0,1]]){
    try{param.cancelScheduledValues(now);param.setValueAtTime(from,now);param.setValueAtTime(from,start);param.linearRampToValueAtTime(to,end);}catch{param.value=to;}
  }
  stage.activeBank=newKey;stage.transitionUntilMs=wall+VOICE_BANK_SETTLE_MS+VOICE_BANK_XFADE_MS+12;
  stage.body=bank.body;stage.mud=bank.mud;stage.presence=bank.presence;stage.air=bank.air;
  return true;
}


function isLocalHeadphoneIntent(settings = {}) {
  if (String(settings.spatialOutputTarget || "local").startsWith("sonobus-")) return false;
  const spatialHeadphone=["generic-headphone","generic-iem","generic-earbuds","sennheiser-hd600","sony-wh1000xm5","airpods-family"].includes(String(settings.spatialDeviceProfile||""));
  const label=String(state.spatialRuntimeOutputLabel||settings.spatialOutputLabel||settings.headphoneOutputLabel||"");
  const labelHeadphone=/headphone|headset|headphones|ヘッドホン|ヘッドセット|airpods|earbuds|iem|audio[- ]?technica|\bath[- _]?[a-z0-9]+|wh[- ]?1000|wf[- ]?/i.test(label);
  return Boolean(settings.atomicEnabled) || settings.deviceProfile === "headphone" || spatialHeadphone || labelHeadphone || Boolean(settings.headphoneOutputDeviceId) || Boolean(settings.headphoneCorrectionEnabled);
}
function createHrtfStage(ctx, input, channels = 2) {
  if (channels < 2) { const bypass=ctx.createGain(); input.connect(bypass); return {output:bypass,stage:{bypass,mono:true,_active:false,_bypassReason:"mono"}}; }
  // FIX30: give the legacy/pre-Atomic HRTF a true dry bypass. Previously Atomic ownership
  // set its crossfeed/pinna gains to neutral values, but the signal still traversed the
  // native Biquad chain. A 0 dB Biquad is mathematically transparent, yet it still exists
  // as mutable WebAudio state and can participate in Chromium filter failures. When Atomic
  // owns spatialization, no second HRTF stage should touch the audible signal at all.
  const output=ctx.createGain(),dry=ctx.createGain(),wet=ctx.createGain();
  dry.gain.value=1;wet.gain.value=0;input.connect(dry);dry.connect(output);
  const split=ctx.createChannelSplitter(2), merge=ctx.createChannelMerger(2);
  const directL=ctx.createGain(), directR=ctx.createGain(); directL.gain.value=1; directR.gain.value=1;
  const crossL=ctx.createGain(), crossR=ctx.createGain(); crossL.gain.value=0; crossR.gain.value=0;
  const delayL=ctx.createDelay(0.01), delayR=ctx.createDelay(0.01);
  const lpL=createFilter(ctx,"lowpass",5200,0,0.7), lpR=createFilter(ctx,"lowpass",5200,0,0.7);
  const pinna=createFilter(ctx,"peaking",3200,0,1.05), air=createFilter(ctx,"highshelf",8500,0,0.7);
  FilterSafety?.tag?.(lpL,"pre-atomic-hrtf:cross-L-LPF");FilterSafety?.tag?.(lpR,"pre-atomic-hrtf:cross-R-LPF");FilterSafety?.tag?.(pinna,"pre-atomic-hrtf:pinna");FilterSafety?.tag?.(air,"pre-atomic-hrtf:air");
  input.connect(split);
  split.connect(directL,0); directL.connect(merge,0,0); split.connect(directR,1); directR.connect(merge,0,1);
  split.connect(delayL,0); delayL.connect(lpL); lpL.connect(crossL); crossL.connect(merge,0,1);
  split.connect(delayR,1); delayR.connect(lpR); lpR.connect(crossR); crossR.connect(merge,0,0);
  merge.connect(pinna); pinna.connect(air); air.connect(wet);wet.connect(output);
  return {output,stage:{output,dry,wet,split,merge,directL,directR,crossL,crossR,delayL,delayR,lpL,lpR,pinna,air,mono:false,_active:false,_bypassReason:"initial"}};
}

function createHeadphoneCorrectionStage(ctx, input, labelPrefix="headphone-correction") {
  const pre=ctx.createGain(); pre.gain.value=1; input.connect(pre);
  const filters=[]; let node=pre;
  for(let i=0;i<10;i++){ const f=createFilter(ctx,"peaking",1000,0,0.7); FilterSafety?.tag?.(f,`${labelPrefix}:model:${i+1}`); node.connect(f); node=f; filters.push(f); }
  const calPre=ctx.createGain(); calPre.gain.value=1; node.connect(calPre); node=calPre;
  const calibrationFilters=[]; const freqs=AdaptiveV29?.CALIBRATION_FREQUENCIES||[80,160,315,630,1250,2500,5000,10000];
  for(const hz of freqs){const f=createFilter(ctx,"peaking",hz,0,0.95);FilterSafety?.tag?.(f,`${labelPrefix}:cal:${hz}Hz`);node.connect(f);node=f;calibrationFilters.push(f);}
  return {output:node,stage:{pre,filters,calPre,calibrationFilters,_active:false,_neutralized:true,labelPrefix}};
}

async function createContext(settings) {
  let ctx;
  const remoteTarget=String(settings.spatialOutputTarget||"local").startsWith("sonobus-");
  const localHeadphone=isLocalHeadphoneIntent(settings);
  const wantsHiRes=Boolean(settings.hiResMode || settings.aiHiResEnabled);

  // FIX42: keep the browser/Windows boundary at 48 kHz. Real-device measurements showed
  // Chrome selecting 480 frames (10 ms) at 48 kHz but 1920 frames (20 ms) at 96 kHz.
  // High-quality nonlinear stages still use their existing 2x/4x internal oversampling;
  // AI Resolution remains available in-band at 44.1/48 kHz. Above-Nyquist (>24 kHz) BWE
  // is intentionally not advertised at a 48 kHz host rate because it cannot reach output.
  // This removes the whole-graph 96 kHz scheduling penalty instead of merely hiding it.
  const policy = remoteTarget ? "fix42-interactive-remote-48k"
    : wantsHiRes ? "fix42-native-48k-internal-oversampling"
    : settings.atomicEnabled ? "fix42-interactive-atomic-48k"
    : localHeadphone ? "fix42-interactive-headphone-48k"
    : "fix42-interactive-default-48k";
  state.contextLatencyPolicy=policy;
  try { ctx = new AudioContext({ latencyHint:"interactive", sampleRate:48000 }); }
  catch {
    try { ctx = new AudioContext({ latencyHint:"interactive" }); }
    catch {
      state.contextLatencyPolicy="fix42-balanced-fallback-48k";
      try { ctx = new AudioContext({ latencyHint:"balanced", sampleRate:48000 }); }
      catch { try { ctx = new AudioContext({ latencyHint:"balanced" }); } catch {} }
    }
  }
  if(!ctx){ state.contextLatencyPolicy="fix42-playback-fallback"; ctx=new AudioContext({ latencyHint:"playback" }); }
  state.headphoneOutputSinkApplied=false; state.headphoneOutputSinkError=null;
  const sink=String(settings.headphoneOutputDeviceId||"");
  if(sink && typeof ctx.setSinkId==="function"){
    try{await ctx.setSinkId(sink);state.headphoneOutputSinkApplied=true;}
    catch(e){state.headphoneOutputSinkError=e?.message||String(e);}
  }
  return ctx;
}

function handleSparkReport(raw) {
  if (ArrayBuffer.isView(raw) && raw.length >= 13) {
    raw={type:"spark",pulse:raw[0],fastEnv:raw[1],slowEnv:raw[2],peak:raw[3],rms:raw[4],crest:raw[5],discontinuity:raw[6],speechRatio:raw[7],breathRatio:raw[8],speechStability:raw[9],zcr:raw[10],derivativeSparsity:raw[11],frames:raw[12]};
  }
  if (!raw || raw.type !== "spark") return;
  state.sparkRawPulse = Math.max(0, Math.min(1, Number(raw.pulse) || 0));
  state.sparkPulse = state.sparkRawPulse;
  state.sparkPeak = Math.max(0, Number(raw.peak) || 0);
  state.sparkRms = Math.max(0, Number(raw.rms) || 0);
  state.sparkCrest = Math.max(0, Number(raw.crest) || 0);
  state.seamDiscontinuity = Math.max(0, Math.min(1, Number(raw.discontinuity) || 0));
  state.seamSpeechRatio = Math.max(0, Math.min(1, Number(raw.speechRatio) || 0));
  raw.breathRatio = Math.max(0, Math.min(1, Number(raw.breathRatio) || 0));
  raw.speechStability = Math.max(0, Math.min(1, Number(raw.speechStability) || 0));
  const nowMs = Date.now();
  state.sparkLastReportAtMs = nowMs;
  state.sparkReports++;
  state.sparkFallbackActive = false;
  if (!state.context || !state.nodes) return;
  // FIX63: release only the newest still-relevant Valley/Edge candidate after an Atomic
  // morph settles. Stale transient events are dropped rather than replayed late.
  flushDeferredTransientRepairs(nowMs);

  // Detect a genuine media onset after a short silence and protect the first attack from
  // seam/transient repair. This covers YouTube/video starts without disabling the tools later.
  const audible = state.sparkRms >= 0.0022 || state.sparkPeak >= 0.010;
  if (!audible) {
    if (!state.fastMonitorSilenceSinceMs) state.fastMonitorSilenceSinceMs = nowMs;
    if (nowMs - state.fastMonitorSilenceSinceMs >= 120) state.fastMonitorSilenceArmed = true;
  } else {
    if (state.fastMonitorSilenceArmed) state.onsetGraceUntilMs = Math.max(state.onsetGraceUntilMs, nowMs + 140);
    state.fastMonitorSilenceArmed = false;
    state.fastMonitorSilenceSinceMs = 0;
  }
  const onsetGrace = nowMs < state.onsetGraceUntilMs;

  const transientEligibility = AdaptiveV27?.deriveTransientEligibility ? AdaptiveV27.deriveTransientEligibility(raw) : {eligible:true,strength:1,score:1,reason:"legacy"};
  state.transientDriveGate = onsetGrace ? 0 : Math.max(0, Math.min(1, Number(transientEligibility.strength) || 0));
  state.transientDriveScore = Math.max(0, Math.min(1, Number(transientEligibility.score) || 0));
  state.transientDriveReason = onsetGrace ? "media-onset-grace" : String(transientEligibility.reason || "unknown");

  if (!onsetGrace && state.settings.seamNaturalizerEnabled && (nowMs-state.seamLastAppliedAtMs>=16 || state.seamLastAppliedAtMs===0)) {
    state.seamLastAppliedAtMs=nowMs; applySeamNaturalizer(raw);
  } else if (onsetGrace && state.seamConfidence > 0) resetSeamNaturalizer(0.035);
  if (state.settings.voiceMaterialEnabled) applyVoiceMaterial(raw);
  if (!onsetGrace && state.settings.transientValleyEnabled) scheduleTransientValley(raw);
  if (!onsetGrace && state.settings.transientEdgeEnabled) scheduleTransientEdge(raw);

  // FIX68: Spark / 弾け is removed from the audible control plane. Keep only the
  // independent Impact lane, driven by the monitor's generic transient metric.
  if (state.orbitDegraded || !SceneEngine || state.settings.impactEnabled === false) return;
  const delta = Math.abs(state.sparkPulse - state.sparkLastAppliedPulse);
  const elapsed = nowMs - state.sparkLastAppliedAtMs;
  if (delta < 0.02 && elapsed < 20) return;
  state.sparkLastAppliedPulse = state.sparkPulse;
  state.sparkLastAppliedAtMs = nowMs;
  const effectivePulse = state.sparkPulse * (1 - 0.62 * Math.max(0, Math.min(1, state.seamConfidence)));
  const fastDelta = SceneEngine.deriveFastSparkDelta(state.settings, effectivePulse);
  applyFastSparkControls(null, fastDelta);
}

function linearToDb(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? 20 * Math.log10(n) : -120;
}


function fastMonitorNeeded(settings = state.settings) {
  return Boolean(settings.impactEnabled || settings.seamNaturalizerEnabled || settings.transientValleyEnabled || settings.transientEdgeEnabled || settings.voiceMaterialEnabled || settings.reflectionCharacterEnabled);
}

// FIX34: audible native Biquads are a low-rate timbre control plane, not a transient
// processor. Fast reports still drive gain-only/transient lanes, while spectral EQ holds
// through genuine attacks and moves in small one-shot coefficient commits. This avoids
// repeatedly walking Chromium's recursive Biquad state while a dense/bright mix is changing.
const DYNAMIC_EQ_HOLD_MS=600, VOICE_EQ_COMMIT_MS=420, SEAM_EQ_COMMIT_MS=900;
const DYNAMIC_EQ_DEADBAND_DB=0.05, VOICE_EQ_MAX_STEP_DB=0.28, VOICE_EQ_HIGH_MAX_STEP_DB=0.18, SEAM_EQ_MAX_STEP_DB=0.10;
function boundedDbStep(current,target,maxStep){
  const c=Number.isFinite(Number(current))?Number(current):Number(target)||0,t=Number(target)||0,d=t-c;
  return Math.abs(d)<=maxStep?t:c+Math.sign(d)*maxStep;
}
function dynamicEqTransientHold(raw,nowMs=Date.now()){
  const report=raw&&typeof raw==="object"?raw:{pulse:raw};
  let eligible=false,strength=0,reason="none";
  try{const e=AdaptiveV27?.deriveTransientEligibility?.(report);eligible=Boolean(e?.eligible);strength=Math.max(0,Math.min(1,Number(e?.strength)||0));reason=String(e?.reason||"transient");}catch{}
  const pulse=Math.max(0,Math.min(1,Number(report.pulse)||0));
  const sharp=eligible&&strength>=0.25 || pulse>=0.52;
  if(sharp){
    const next=nowMs+DYNAMIC_EQ_HOLD_MS;
    if(next>state.dynamicEqHoldUntilMs){state.dynamicEqHoldUntilMs=next;state.dynamicEqHoldEvents++;state.dynamicEqLastHoldReason=reason||"sharp-onset";}
  }
  return nowMs<state.dynamicEqHoldUntilMs;
}

function resetSeamNaturalizer(seconds = 0.10) {
  const ctx = state.context, nodes = state.nodes;
  state.seamConfidence = 0; state.seamLastAppliedAtMs = 0; state.seamBiquadLastAppliedAtMs=0;
  state.seamEqAppliedDb=Number(state.settings.clarityDb)||0;
  if (!ctx || !nodes?.clarity) return;
  FilterSafety?.beginSource?.(ctx,"seam:naturalizer-reset",{preset:state.settings.preset});
  try{ if(nodes.clarityShadow)programMainClarityShadow(nodes.clarityShadow,state.seamEqAppliedDb,ctx,{preset:state.settings.preset,source:"seam-reset"}); else if(FilterSafety?.configure)FilterSafety.configure(nodes.clarity,{gain:state.seamEqAppliedDb},ctx); else smooth(nodes.clarity.gain,state.seamEqAppliedDb,ctx.currentTime,Math.max(0.10,seconds)); }
  finally{ FilterSafety?.endSource?.(ctx); }
}

function applySeamNaturalizer(raw) {
  if (!AdaptiveV26 || !state.context || !state.nodes) return;
  const nowMs = Date.now();
  const confidence = state.orbitDegraded ? 0 : AdaptiveV26.deriveSeamConfidence(raw, state.settings);
  const previous = state.seamConfidence;
  state.seamConfidence = confidence;
  if (confidence >= 0.12 && previous < 0.12) state.seamEvents++;
  const amount = Math.max(0, Math.min(1, (Number(state.settings.seamNaturalizerAmount) || 0) / 100));
  // Bounded post-detection de-harshing. No look-ahead and no phoneme synthesis: only a small 2.6 kHz contour relaxation.
  const cutDb = state.settings.seamNaturalizerEnabled ? Math.min(1.35, 1.35 * confidence * (0.45 + 0.55 * amount)) : 0;
  const target = Number(state.settings.clarityDb) - cutDb;
  // FIX27: seam detection may update at audio-feature cadence, but native Biquad shape
  // must not. Commit the 2.6 kHz contour at <=4 Hz; fast confidence still feeds
  // diagnostics and the rest of the non-Biquad transient lane.
  const eqHeld=dynamicEqTransientHold(raw,nowMs);
  if(eqHeld){state.seamEqSkipped++;return;}
  if(nowMs-state.seamBiquadLastAppliedAtMs>=SEAM_EQ_COMMIT_MS){
    if(deferHostTransitionForAtomic("seam-clarity",nowMs)){state.seamEqSkipped++;return;}
    if(deferHostStructuralTransition("seam-clarity",nowMs)){state.seamEqSkipped++;return;}
    const current=Number.isFinite(Number(state.seamEqAppliedDb))?Number(state.seamEqAppliedDb):Number(state.nodes.clarity.gain.value)||0;
    if(Math.abs(target-current)<DYNAMIC_EQ_DEADBAND_DB){state.seamEqSkipped++;return;}
    const next=boundedDbStep(current,target,SEAM_EQ_MAX_STEP_DB);
    armAtomicForHostTransition("seam-clarity");
    FilterSafety?.beginSource?.(state.context,"seam:naturalizer",{preset:state.settings.preset,confidence:Number(confidence.toFixed(3)),mode:"fix45-shadow-bank"});
    let committed=false;
    try{
      if(state.nodes.clarityShadow)committed=programMainClarityShadow(state.nodes.clarityShadow,next,state.context,{preset:state.settings.preset,confidence:Number(confidence.toFixed(3)),source:"seam-naturalizer"});
      else if(FilterSafety?.configure){FilterSafety.configure(state.nodes.clarity,{gain:next},state.context);beginHostStructuralTransition("seam-clarity");committed=true;}
      else{smooth(state.nodes.clarity.gain,next,state.context.currentTime,0.25,0.05);beginHostStructuralTransition("seam-clarity");committed=true;}
    } finally { FilterSafety?.endSource?.(state.context); }
    if(committed){
      state.seamBiquadLastAppliedAtMs=nowMs;state.seamEqAppliedDb=next;state.seamEqCommits++;recordDspTransition("seam",{targetDb:next,confidence:Number(confidence.toFixed(3))});
    }else state.seamEqSkipped++;
  }
}

function applyDeferredTransientValley(pending){
  const ctx=state.context,node=state.nodes?.transientValley;
  if(!ctx||!node||!pending)return false;
  // FIX65 reverse guard is armed before AudioParam automation is scheduled so the audio
  // thread sees the hold as early as possible. Valley+Edge pairs are naturally deduped by
  // the existing 20 ms host-guard coalescer.
  const reverseGuarded=armAtomicForTransientRepair("valley");
  const now=ctx.currentTime,depthDb=Math.max(0,Number(pending.depthDb)||0);
  const attackMs=Math.max(0.5,Number(pending.attackMs)||0),holdMs=Math.max(0,Number(pending.holdMs)||0),releaseMs=Math.max(1,Number(pending.releaseMs)||0);
  const target=dbToGain(-depthDb),held=Math.max(0.70,Math.min(1.05,holdAudioParamAtNow(node.gain,now)));
  try{node.gain.setValueAtTime(held,now);}catch{}
  node.gain.linearRampToValueAtTime(target,now+attackMs/1000);
  node.gain.setValueAtTime(target,now+(attackMs+holdMs)/1000);
  node.gain.linearRampToValueAtTime(1,now+(attackMs+holdMs+releaseMs)/1000);
  const triggerWall=Date.now(),envelopeMs=attackMs+holdMs+releaseMs;
  state.transientValleyDepthDb=depthDb;state.transientValleyLastTriggerAtMs=triggerWall;state.transientValleyBusyUntilMs=triggerWall+Math.max(78,envelopeMs+8);state.transientValleyTriggers++;
  recordDspTransition("valley",{depthDb,attackMs,holdMs,releaseMs,deferred:Boolean(pending.deferred),reverseGuardMs:reverseGuarded?CROSS_DSP_TRANSIENT_TO_ATOMIC_MS:0});
  return true;
}
function applyDeferredTransientEdge(pending){
  const ctx=state.context,n=state.nodes?.edgeAccentGain;
  if(!ctx||!n||!pending)return false;
  const reverseGuarded=armAtomicForTransientRepair("edge");
  const now=ctx.currentTime,centerHz=Number(pending.centerHz)||0,q=Number(pending.q)||0.7,wet=Math.max(0,Number(pending.wet)||0);
  const holdMs=Math.max(0,Number(pending.holdMs)||0),releaseMs=Math.max(1,Number(pending.releaseMs)||0),edgeAttackSec=0.0028;
  FilterSafety?.beginSource?.(ctx,"transient:edge",{preset:state.settings.preset,centerHz,q,mode:pending.deferred?"fix63-post-atomic-release":"fix22-edge"});
  try{smooth(state.nodes.edgeAccentBand.frequency,centerHz,now,.25,1.0);smooth(state.nodes.edgeAccentBand.Q,q,now,.25,.01);}
  finally{FilterSafety?.endSource?.(ctx);}
  const held=Math.max(0,Math.min(1.25,holdAudioParamAtNow(n.gain,now)));
  try{n.gain.setValueAtTime(held,now);}catch{}
  n.gain.linearRampToValueAtTime(wet,now+edgeAttackSec);n.gain.setValueAtTime(wet,now+edgeAttackSec+holdMs/1000);n.gain.linearRampToValueAtTime(0,now+edgeAttackSec+(holdMs+releaseMs)/1000);
  const triggerWall=Date.now(),edgeEnvelopeMs=edgeAttackSec*1000+holdMs+releaseMs;
  state.transientEdgeWet=wet;state.transientEdgeLastTriggerAtMs=triggerWall;state.transientEdgeBusyUntilMs=triggerWall+Math.max(48,edgeEnvelopeMs+8);state.transientEdgeTriggers++;
  recordDspTransition("edge",{wet,deferred:Boolean(pending.deferred),reverseGuardMs:reverseGuarded?CROSS_DSP_TRANSIENT_TO_ATOMIC_MS:0});
  return true;
}
function holdTransientRepairForAtomic(type,payload,nowMs=Date.now()){
  if(!crossDspTransientBusy(nowMs))return false;
  const entry={...payload,queuedAtMs:nowMs,deferred:true};
  if(type==="valley")state.crossDspPendingValley=entry;
  else if(type==="edge")state.crossDspPendingEdge=entry;
  else return false;
  state.crossDspTransientDefers=(Number(state.crossDspTransientDefers)||0)+1;
  state.crossDspLastTransientAction=`hold-${type}`;
  return true;
}
function flushDeferredTransientRepairs(nowMs=Date.now()){
  if(crossDspTransientBusy(nowMs))return;
  for(const type of ["valley","edge"]){
    const key=type==="valley"?"crossDspPendingValley":"crossDspPendingEdge";
    const pending=state[key];if(!pending)continue;state[key]=null;
    const age=Math.max(0,nowMs-Number(pending.queuedAtMs||nowMs));
    if(age>CROSS_DSP_TRANSIENT_MAX_REPLAY_AGE_MS){
      state.crossDspTransientStaleDrops=(Number(state.crossDspTransientStaleDrops)||0)+1;
      state.crossDspLastTransientAction=`drop-stale-${type}`;
      recordDspTransition("transient-hold",{kind:type,action:"stale-drop",holdAgeMs:age});
      continue;
    }
    const applied=type==="valley"?applyDeferredTransientValley(pending):applyDeferredTransientEdge(pending);
    if(applied){
      state.crossDspTransientReleases=(Number(state.crossDspTransientReleases)||0)+1;
      state.crossDspLastTransientAction=`release-${type}`;
      recordDspTransition("transient-hold",{kind:type,action:"release",holdAgeMs:age});
    }
  }
}

function resetTransientValley(seconds = 0.08) {
  const ctx = state.context, node = state.nodes?.transientValley;
  state.transientValleyDepthDb = 0;
  if (!ctx || !node) return;
  const now=ctx.currentTime,held=Math.max(0.70,Math.min(1.05,holdAudioParamAtNow(node.gain,now)));
  try{node.gain.setValueAtTime(held,now);}catch{}
  const dur=Math.max(0.01,seconds);
  node.gain.linearRampToValueAtTime(1,now+dur);
  state.transientValleyBusyUntilMs=Date.now()+dur*1000+8;
}

function scheduleTransientValley(report) {
  const ctx = state.context, node = state.nodes?.transientValley;
  if (!AdaptiveV26 || !ctx || !node || state.orbitDegraded || state.seamConfidence > 0.38) return;
  const nowMs = Date.now();
  const raw = report && typeof report === "object" ? report : { pulse: report };
  const p = Math.max(0, Math.min(1, Number(raw.pulse) || 0));
  // FIX22: only classify an actual onset candidate. The monitor reports every ~8-12 ms;
  // counting every quiet/steady report as a rejected transient made diagnostics meaningless.
  const rising = p >= 0.36 && (state.transientValleyLastPulse < 0.30 || p - state.transientValleyLastPulse >= 0.18);
  state.transientValleyLastPulse = p;
  if (!rising || nowMs < Number(state.transientValleyBusyUntilMs||0)) return;

  const eligibility = AdaptiveV27?.deriveTransientEligibility ? AdaptiveV27.deriveTransientEligibility(raw) : {eligible:true,strength:1,reason:"legacy"};
  if (!eligibility.eligible) {
    state.transientValleyRejects++; state.transientContinuityLastReason = `gate:${eligibility.reason||"rejected"}`; return;
  }
  // Transient Continuity Guard: do not use a broadband gain valley on legitimate bright,
  // sharp or very hot attacks. Those are exactly the cases where a 5-17 ms full-band dip
  // can be heard as a tiny dropout even though the graph never actually stops rendering.
  const continuity = AdaptiveV26.transientContinuityGuard?.(raw);
  if (continuity?.protect) {
    state.transientContinuityProtects++;
    state.transientContinuityLastReason = continuity.reason || "protected";
    return;
  }
  // Bright sustained material is also a poor target for a broadband valley. Keep cymbals,
  // sibilance and high-register synths from being interpreted as an attack that must be ducked.
  const hfTexture = Math.max(0,Math.min(1,(Number(raw.breathRatio)||0))) * Math.max(0,Math.min(1,(Number(raw.zcr)||0)*3.0));
  if (hfTexture > 0.42 && Number(raw.derivativeSparsity||0) < 4.2) { state.transientContinuityProtects++; state.transientContinuityLastReason="hf-texture"; return; }
  const profile = AdaptiveV26.deriveValleyProfile(state.settings, p, scenePressure());
  if (!profile.active) return;
  const now = ctx.currentTime;
  const gatedDepthDb = profile.depthDb * Math.max(0.20, Math.min(1, Number(eligibility.strength)||0));
  if (gatedDepthDb < 0.06) { state.transientValleyRejects++; return; }
  const pending={depthDb:gatedDepthDb,attackMs:profile.attackMs,holdMs:profile.holdMs,releaseMs:profile.releaseMs};
  if(holdTransientRepairForAtomic("valley",pending,nowMs))return;
  applyDeferredTransientValley({...pending,queuedAtMs:nowMs,deferred:false});
}

function resetVoiceMaterial(seconds = 0.10) {
  state.voiceConfidence=0; state.voiceConfidenceRaw=0; state.voiceSyntheticTendency=0; state.voiceSyntheticTendencyRaw=0; state.voiceLastActive=false; state.voiceLastReportAtMs=0; state.voiceLastAppliedAtMs=0;
  state.voiceEqDesiredDb={body:0,mud:0,presence:0,air:0};
  const ctx=state.context, v=state.nodes?.voiceMaterial; if(!ctx||!v) return;
  const zero={body:0,mud:0,presence:0,air:0},wall=Date.now();
  if(wall<Number(v.transitionUntilMs||0)){
    const wait=Math.max(8,Number(v.transitionUntilMs||0)-wall+8);
    setTimeout(()=>{if(state.context===ctx&&!state.settings.voiceMaterialEnabled)resetVoiceMaterial(seconds);},wait);
    smooth(v.reflectionGain.gain,0,ctx.currentTime,Math.max(seconds,0.10));
    return;
  }
  if(deferHostStructuralTransition("voice-shadow",wall)){
    const wait=Math.max(8,hostStructuralRemainingMs(wall)+8);
    setTimeout(()=>{if(state.context===ctx&&!state.settings.voiceMaterialEnabled)resetVoiceMaterial(seconds);},wait);
  }else if(programVoiceMaterialShadow(v,zero,ctx,{preset:state.settings.preset,mode:"fix67-shadow-reset"})){
    beginHostStructuralTransition("voice-shadow",HOST_STRUCTURAL_WINDOWS_MS["voice-shadow"],wall);
    state.voiceBiquadLastAppliedAtMs=Date.now();state.voiceEqAppliedDb=zero;state.voiceEqCommits++;state.voiceEqBankSwitches++;recordDspTransition("voice-shadow",{mode:"reset",bank:v.activeBank||null});
  }
  smooth(v.reflectionGain.gain,0,ctx.currentTime,Math.max(seconds,0.10));
}

function applyVoiceMaterial(raw) {
  if(!AdaptiveV27 || !state.context || !state.nodes?.voiceMaterial || !state.settings.voiceMaterialEnabled || state.orbitDegraded) return;
  const v=AdaptiveV27.deriveVoiceMaterial(raw,state.settings);
  const ctx=state.context, n=state.nodes.voiceMaterial;
  if(v.active && !state.voiceLastActive) state.voiceEvents++;
  state.voiceLastActive=v.active;

  const nowMs=Date.now();
  const firstReport=!state.voiceLastReportAtMs;
  const dtSec=firstReport ? .008 : Math.max(.004,Math.min(.25,(nowMs-state.voiceLastReportAtMs)/1000));
  state.voiceLastReportAtMs=nowMs;
  const follow=(current,target,attackSec,releaseSec)=>{
    const tau=target>current?attackSec:releaseSec;
    const a=1-Math.exp(-dtSec/Math.max(.001,tau));
    return current+(target-current)*a;
  };
  state.voiceConfidenceRaw=v.voiceConfidence;
  state.voiceSyntheticTendencyRaw=v.syntheticTendency;
  if(firstReport){
    state.voiceConfidence=v.voiceConfidence;
    state.voiceSyntheticTendency=v.syntheticTendency;
  }else{
    state.voiceConfidence=follow(state.voiceConfidence,v.voiceConfidence,.020,.420);
    state.voiceSyntheticTendency=follow(state.voiceSyntheticTendency,v.syntheticTendency,.060,.460);
  }

  const disabled=false;
  if(!state.voiceLastAppliedAtMs || nowMs-state.voiceLastAppliedAtMs>=24){
    state.voiceLastAppliedAtMs=nowMs;
    smooth(n.reflectionGain.gain,disabled?0:v.reflectionWet,ctx.currentTime,0.075,0.0005);
  }

  // FIX45: detector blocks arrive at ~8-12 ms cadence. Do not let one consonant, pause or
  // sudden high note become the next audible EQ vector. First low-pass the *targets*; the
  // native Biquads themselves are only programmed on the silent shadow bank.
  const rawTargets={body:disabled?0:v.bodyDb,mud:disabled?0:v.mudDb,presence:disabled?0:v.presenceDb,air:disabled?0:v.airDb};
  const desired=state.voiceEqDesiredDb||{body:0,mud:0,presence:0,air:0};
  for(const key of ["body","mud","presence","air"]){
    const high=key==="presence"||key==="air",cur=Number(desired[key])||0,target=Number(rawTargets[key])||0;
    desired[key]=follow(cur,target,high ? .24 : .16,high ? .72 : .52);
  }
  state.voiceEqDesiredDb=desired;

  // A voice-like bright onset is exactly where a recursive-EQ coefficient jump is most
  // audible. Extend the transient hold even when the generic transient classifier calls
  // the block tonal/steady; the desired target keeps following underneath the hold.
  const speech=Math.max(0,Math.min(1,Number(raw?.speechRatio)||0)),breath=Math.max(0,Math.min(1,Number(raw?.breathRatio)||0));
  const zcr=Math.max(0,Math.min(1,Number(raw?.zcr)||0)),pulse=Math.max(0,Math.min(1,Number(raw?.pulse)||0));
  const brightVoice=v.voiceConfidence>=0.06&&speech>=0.10&&(breath>=0.16||zcr>=0.16);
  const highJump=Math.max(Math.abs((Number(rawTargets.presence)||0)-(Number(desired.presence)||0)),Math.abs((Number(rawTargets.air)||0)-(Number(desired.air)||0)));
  if(brightVoice&&(pulse>=0.28||highJump>=0.12)){
    const until=nowMs+520;if(until>state.dynamicEqHoldUntilMs){state.dynamicEqHoldUntilMs=until;state.dynamicEqHoldEvents++;state.voiceEqBrightHolds++;state.dynamicEqLastHoldReason="voice-bright-onset";}
  }

  const eqHeld=dynamicEqTransientHold(raw,nowMs);
  if(eqHeld){state.voiceEqSkipped++;return;}
  if(!state.voiceBiquadLastAppliedAtMs || nowMs-state.voiceBiquadLastAppliedAtMs>=VOICE_EQ_COMMIT_MS){
    if(deferHostTransitionForAtomic("voice-shadow",nowMs)){state.voiceEqSkipped++;return;}
    if(deferHostStructuralTransition("voice-shadow",nowMs)){state.voiceEqSkipped++;return;}
    const next={};let changed=false;
    for(const key of ["body","mud","presence","air"]){
      const cur=Number(state.voiceEqAppliedDb?.[key])||0,t=Number(desired[key])||0;
      const maxStep=(key==="presence"||key==="air")?VOICE_EQ_HIGH_MAX_STEP_DB:VOICE_EQ_MAX_STEP_DB;
      if(Math.abs(t-cur)>=DYNAMIC_EQ_DEADBAND_DB){next[key]=boundedDbStep(cur,t,maxStep);changed=true;}else next[key]=cur;
    }
    if(!changed){state.voiceEqSkipped++;return;}
    armAtomicForHostTransition("voice-shadow");
    if(programVoiceMaterialShadow(n,next,ctx,{preset:state.settings.preset,confidence:Number(state.voiceConfidence.toFixed(3)),mode:"fix45-shadow-bank"})){
      beginHostStructuralTransition("voice-shadow",HOST_STRUCTURAL_WINDOWS_MS["voice-shadow"],nowMs);
      state.voiceBiquadLastAppliedAtMs=nowMs;state.voiceEqAppliedDb=next;state.voiceEqCommits++;state.voiceEqBankSwitches++;recordDspTransition("voice-shadow",{mode:"commit",bank:n.activeBank||null,presenceDb:Number(next.presence)||0,airDb:Number(next.air)||0});
    }else state.voiceEqSkipped++;
  }
}

function resetTransientEdge(seconds=0.04){
  const ctx=state.context,n=state.nodes?.edgeAccentGain; state.transientEdgeWet=0; if(!ctx||!n)return;
  const now=ctx.currentTime,held=Math.max(0,Math.min(1.25,holdAudioParamAtNow(n.gain,now))),dur=Math.max(0.008,seconds);
  try{n.gain.setValueAtTime(held,now);}catch{}
  n.gain.linearRampToValueAtTime(0,now+dur);
  state.transientEdgeBusyUntilMs=Date.now()+dur*1000+8;
}

function scheduleTransientEdge(raw={}){
  const ctx=state.context,n=state.nodes?.edgeAccentGain; if(!AdaptiveV27||!ctx||!n||state.orbitDegraded)return;
  const p=Math.max(0,Math.min(1,Number(raw.pulse)||0)); const nowMs=Date.now();
  const rising=p>=0.38 && (state.transientEdgeLastPulse<0.30 || p-state.transientEdgeLastPulse>=0.20); state.transientEdgeLastPulse=p;
  if(!rising || nowMs<Number(state.transientEdgeBusyUntilMs||0))return;
  const prof=AdaptiveV27.deriveEdgeAccent(state.settings,raw,scenePressure(),state.seamConfidence);
  if(!prof.active){state.transientEdgeRejects++;state.transientDriveReason=String(prof.eligibility?.reason||state.transientDriveReason||"edge-rejected");return;}
  const pending={centerHz:prof.centerHz,q:prof.q,wet:prof.wet,holdMs:prof.holdMs,releaseMs:prof.releaseMs};
  if(holdTransientRepairForAtomic("edge",pending,nowMs))return;
  applyDeferredTransientEdge({...pending,queuedAtMs:nowMs,deferred:false});
}

function applyHrtfAndHeadphone(next, initial=false, previous=null){
  const ctx=state.context,h=state.nodes?.hrtf,c=state.nodes?.headphoneCorrection; if(!ctx||!h||!c||!AdaptiveV27||!HeadphoneProfiles)return;
  // A profile/device/remote-target transition changes the expected cue field; start a fresh
  // short diagnostic median instead of mixing old and new spatial states.
  const prev=previous||state.settings;
  if(initial || next.hrtfEnabled!==prev.hrtfEnabled || next.hrtfProfile!==prev.hrtfProfile || Number(next.hrtfAmount)!==Number(prev.hrtfAmount) || next.deviceProfile!==prev.deviceProfile || next.spatialOutputTarget!==prev.spatialOutputTarget) state.hrtfCueHistory=[];
  const localHeadphoneMode=isLocalHeadphoneIntent(next);
  const remoteBinaural=next.spatialEnabled && next.spatialOutputTarget==="sonobus-mobile-headphones";
  const hrtfMode=localHeadphoneMode || remoteBinaural;
  // Remote dataset-free HRTF stays automatic, but defaults to the less aggressive natural
  // field. This avoids stacking a strong front cue field on top of the dedicated Spatial layer.
  const hrtfName=remoteBinaural && !next.hrtfEnabled ? "natural" : next.hrtfProfile;
  const hrtfAmount=remoteBinaural ? Math.max(30,Number(next.hrtfAmount)||0) : Number(next.hrtfAmount)||0;
  const atomicOwns=Boolean(next.atomicEnabled&&state.nodes?.atomicSphere?.available&&!state.safetyFaultLatched);
  const hrtfEffectiveActive=Boolean((hrtfMode && (next.hrtfEnabled||remoteBinaural))||atomicOwns);
  const legacyHrtfActive=Boolean(hrtfEffectiveActive&&!atomicOwns);
  const hp=AdaptiveV27.hrtfProfile(hrtfName,legacyHrtfActive ? hrtfAmount : 0);
  state.headphoneEffectiveMode=Boolean(localHeadphoneMode); state.hrtfEffectiveActive=hrtfEffectiveActive; state.hrtfEffectiveProfile=hrtfEffectiveActive?hrtfName:null;
  // Device-change callbacks use this function without a full settings update.
  // Refresh the final Side stage whenever headphone intent changes as well.
  applyStereoRecovery(state.nodes?.densityStereoRecovery,next,ctx,initial?0.35:0.18);
  if(!h.mono){
    // FIX30: Atomic owns the only audible HRTF when active. Hard-bypass the legacy
    // HRTF path instead of merely programming it to a nominally neutral coefficient set.
    smooth(h.dry.gain,legacyHrtfActive?0:1,ctx.currentTime,initial?0.04:0.08);
    smooth(h.wet.gain,legacyHrtfActive?1:0,ctx.currentTime,initial?0.04:0.08);
    h._active=legacyHrtfActive;h._bypassReason=legacyHrtfActive?"none":atomicOwns?"atomic-owns-hrtf":"hrtf-disabled";
    if(legacyHrtfActive){
      const d=1/(1+hp.crossfeed);
      FilterSafety?.beginSource?.(ctx,"pre-atomic-hrtf",{preset:next.preset,profile:hrtfName,amount:hrtfAmount});
      try{
        smooth(h.directL.gain,d,ctx.currentTime,initial?0.05:0.10); smooth(h.directR.gain,d,ctx.currentTime,initial?0.05:0.10);
        smooth(h.crossL.gain,hp.crossfeed*d,ctx.currentTime,0.10); smooth(h.crossR.gain,hp.crossfeed*d,ctx.currentTime,0.10);
        smooth(h.delayL.delayTime,hp.delaySeconds,ctx.currentTime,0.10); smooth(h.delayR.delayTime,hp.delaySeconds,ctx.currentTime,0.10);
        smooth(h.lpL.frequency,Math.min(hp.lowpassHz,ctx.sampleRate*0.44),ctx.currentTime,0.10); smooth(h.lpR.frequency,Math.min(hp.lowpassHz,ctx.sampleRate*0.44),ctx.currentTime,0.10);
        smooth(h.pinna.gain,hp.pinnaDb,ctx.currentTime,0.10); smooth(h.air.gain,hp.airDb,ctx.currentTime,0.10);
      }finally{FilterSafety?.endSource?.(ctx);}
    }
  }
  applyHeadphoneCorrection(c,next,localHeadphoneMode&&!atomicOwns,initial);
  if(state.nodes?.finalHeadphoneCorrection)applyHeadphoneCorrection(state.nodes.finalHeadphoneCorrection,next,(localHeadphoneMode||next.spatialOutputTarget==="sonobus-mobile-headphones")&&atomicOwns,initial);
  const finalC=state.nodes?.finalHeadphoneCorrection;
  if(finalC?.dry&&finalC?.wet){
    const correctionActive=atomicOwns&&(localHeadphoneMode||next.spatialOutputTarget==="sonobus-mobile-headphones")&&(next.headphoneCorrectionEnabled||(next.headphoneCalibrationEnabled&&next.headphoneCalibrationMode==="measurement"));
    smooth(finalC.dry.gain,correctionActive?0:1,ctx.currentTime,.08);smooth(finalC.wet.gain,correctionActive?1:0,ctx.currentTime,.08);
  }
}

function atomicDiagnosticsSnapshot(){
  const a=AtomicSphere?.snapshot?.(state.nodes?.atomicSphere);if(!a)return null;
  const s=state.settings,owns=Boolean(a.enabled&&a.available&&!state.safetyFaultLatched),final=state.nodes?.finalHeadphoneCorrection;
  const hp=Boolean(owns&&final&&(isLocalHeadphoneIntent(s)||s.spatialOutputTarget==="sonobus-mobile-headphones"));
  const model=Boolean(hp&&s.headphoneCorrectionEnabled&&Number(s.headphoneCorrectionStrength)>0);
  const calibration=Boolean(hp&&s.headphoneCalibrationEnabled&&s.headphoneCalibrationMode==="measurement"&&Number(s.headphoneCalibrationStrength)>0);
  const legacy=state.nodes?.hrtf;
  const postCorrection=Boolean(model||calibration);
  const hrtfRouting={
    owner:owns?"atomic-sphere":legacy?._active?"legacy-pre-atomic":"none",
    atomicHrtf:owns?(a.hrtfSource||"pending"):"inactive",
    preAtomicHrtf:legacy?.mono?"mono-bypass":legacy?._active?"active":`hard-bypass:${legacy?._bypassReason||"unknown"}`,
    standardSpatial:owns?"bypass":"available",
    postAtomicStage:postCorrection?"headphone-eq-only":"bypass",
    duplicateAudibleHrtf:Boolean(owns&&legacy?._active),
    interpolation:"continuous-triangle-3tap",
    fullMixReflectionField:true
  };
  return {...a,iir:{available:Boolean(final),enabled:model||calibration,model:s.headphoneModel,modelEnabled:model,modelStrength:model?Number(s.headphoneCorrectionStrength):0,
    calibrationEnabled:calibration,calibrationStrength:calibration?Number(s.headphoneCalibrationStrength):0,calibrationMode:s.headphoneCalibrationMode},
    hrtfRouting,outputPosition:"before-final-output-guard",legacyHrtfSuppressed:owns,legacySpatialSuppressed:owns};
}

function applyHeadphoneCorrection(c,next,active,initial=false){
  const ctx=state.context;if(!c||!ctx)return;
  const profile=HeadphoneProfiles.getProfile(next.headphoneModel); const strength=next.headphoneCorrectionEnabled&&active?Math.max(0,Math.min(1,next.headphoneCorrectionStrength/100)):0;
  FilterSafety?.beginSource?.(ctx,"headphone:correction",{model:next.headphoneModel,preset:next.preset,strength});
  const calEnabled=Boolean(next.headphoneCalibrationEnabled&&next.headphoneCalibrationMode==="measurement"&&active&&AdaptiveV29); const calStrength=calEnabled?Math.max(0,Math.min(1,next.headphoneCalibrationStrength/100)):0;
  const wantsActive=strength>0||calStrength>0;
  // FIX25: when correction is OFF, do not continually rewrite 36 native Biquads.
  // Chromium may emit "state is bad" even for a zero-mix bank if coefficients are
  // repeatedly automated. Neutralize only on the active->inactive edge, then leave it alone.
  if(!wantsActive){
    smooth(c.pre.gain,1,ctx.currentTime,initial?0.04:0.10);if(c.calPre)smooth(c.calPre.gain,1,ctx.currentTime,initial?0.04:0.10);
    if(c._active||!c._neutralized){
      for(let i=0;i<c.filters.length;i++){const f=c.filters[i];FilterSafety?.configure?.(f,{frequency:1000,Q:.7,gain:0,detune:0},ctx,"peaking",false);}
      for(let i=0;i<(c.calibrationFilters||[]).length;i++){const f=c.calibrationFilters[i];const hz=AdaptiveV29.CALIBRATION_FREQUENCIES[i]||1000;FilterSafety?.configure?.(f,{frequency:Math.min(hz,ctx.sampleRate*.44),Q:.95,gain:0,detune:0},ctx,"peaking",false);}
      c._neutralized=true;
    }
    c._active=false;FilterSafety?.endSource?.(ctx);return;
  }
  c._active=true;c._neutralized=false;
  smooth(c.pre.gain,dbToGain(profile.preampDb*strength),ctx.currentTime,initial?0.08:0.18);
  for(let i=0;i<c.filters.length;i++){
    const f=c.filters[i],spec=profile.filters[i]||{type:"peaking",frequency:1000,gain:0,q:0.7};
    const frequency=Math.min(spec.frequency,ctx.sampleRate*0.44),q=(spec.type==="lowpass"||spec.type==="highpass")?webAudioResonanceDb(spec.q):spec.q,gain=(spec.gain||0)*strength;
    // FIX23: a topology change must commit type/frequency/Q/gain as one tuple.
    // Leaving the new filter type alive with the old profile's Q/frequency for even one
    // control tick is exactly the half-updated state Chromium can reject.
    if(FilterSafety?.configure && (initial||f.type!==spec.type))FilterSafety.configure(f,{frequency,Q:q,gain},ctx,spec.type,false);
    else{if(FilterSafety)FilterSafety.setType(f,spec.type,ctx);else f.type=spec.type;smooth(f.frequency,frequency,ctx.currentTime,0.15);smooth(f.Q,q,ctx.currentTime,0.15);smooth(f.gain,gain,ctx.currentTime,0.18);}
  }
  const cal=AdaptiveV29?.safeCalibrationArray(next.headphoneCalibrationGainsDb)||Array(8).fill(0); const preDb=calEnabled?AdaptiveV29.calibrationPrecutDb(cal,next.headphoneCalibrationStrength):0;
  if(c.calPre)smooth(c.calPre.gain,dbToGain(preDb),ctx.currentTime,initial?0.08:0.18);
  for(let i=0;i<(c.calibrationFilters||[]).length;i++){const f=c.calibrationFilters[i],hz=AdaptiveV29.CALIBRATION_FREQUENCIES[i];if(FilterSafety)FilterSafety.setType(f,"peaking",ctx);else f.type="peaking";smooth(f.frequency,Math.min(hz,ctx.sampleRate*0.44),ctx.currentTime,0.12);smooth(f.Q,0.95,ctx.currentTime,0.12);smooth(f.gain,(cal[i]||0)*calStrength,ctx.currentTime,0.18);}
  if(calEnabled)state.headphoneCalibrationLastAppliedAtMs=Date.now();
  FilterSafety?.endSource?.(ctx);
}

function baselineAdaptiveControls() {
  return {
    width: Number(state.settings.width) || 0,
    perspectiveDepth: state.settings.perspectiveEnabled ? Number(state.settings.perspectiveDepth) || 0 : 0,
    detail: Number(state.settings.detail) || 0,
    reality: Number(state.settings.reality) || 0,
    lowCutHz: Number(state.settings.lowCutHz) || 35,
    bassDb: Number(state.settings.bassDb) || 0,
    warmthDb: Number(state.settings.warmthDb) || 0,
    airDb: Number(state.settings.airDb) || 0
  };
}

function resetV26Enhancements(seconds = 0.10) {
  resetSeamNaturalizer(seconds);
  resetTransientValley(seconds);
  resetVoiceMaterial(seconds);
  resetTransientEdge(seconds);
}

function resetAdaptiveRuntime(seconds = 0.10) {
  resetV26Enhancements(seconds);
  state.sparkPulse = 0; state.sparkRawPulse = 0; state.sparkLastAppliedPulse = 0;
  state.sceneRuntime = null;
  resetSparkMakeup(seconds);
  resetImpactLiberation(seconds);
}

function applyOrbitLevel(level, reason = "health") {
  const next = Math.max(0, Math.min(4, Number(level) || 0));
  if (next === state.orbitLevel) return;
  const previous = state.orbitLevel;
  state.orbitLevel = next;
  state.orbitLastChangeAtMs = Date.now();
  state.orbitActions++;
  state.orbitLastAction = `${previous}->${next}:${reason}`;
  state.orbitDegraded = next >= 4;

  if (next >= 1) commitEffectiveLevelGain({ seconds:0.05, force:true });
  if (next >= 2) resetV26Enhancements(0.08);
  if (next >= 3) resetAdaptiveRuntime(0.10);
  if (next >= 4 && state.context && state.nodes) {
    applySceneControls(baselineAdaptiveControls());
    resetSparkMakeup(0.08);
    resetImpactLiberation(0.08);
  }
}

function orbitKeeperTick(nowMs = Date.now()) {
  if (!AdaptiveV26 || !state.context || !state.nodes) return;
  if (state.orbitLastTickAtMs) state.orbitTimerDriftMs = Math.max(0, nowMs - state.orbitLastTickAtMs - 1000);
  state.orbitLastTickAtMs = nowMs;
  if (!state.settings.orbitKeeperEnabled) {
    state.orbitHealthScore = 100; state.orbitStableTicks = 0; state.orbitFaultTicks = 0;
    if (state.orbitLevel !== 0) applyOrbitLevel(0, "disabled");
    return;
  }
  // Ignore startup transients before all monitors have had time to report.
  if (state.startedAt && nowMs - state.startedAt < 3200) { state.orbitHealthScore = 100; return; }

  const expectedEffective = Modular.composeEffectiveLevelDb({
    autoLevelEnabled: state.settings.autoLevelEnabled, autoLevelDb: state.autoLevelDb,
    sparkEnabled: state.settings.sparkEnabled, sparkMakeupDb: state.sparkMakeupDb, minDb:-12, maxDb:6.8
  });
  const fastExpected = fastMonitorNeeded();
  const health = AdaptiveV26.computeOrbitHealth({
    safetyMeterExpected: state.safetyMeterAvailable,
    safetyReportAgeMs: state.safetyLastStatsAtMs ? nowMs - state.safetyLastStatsAtMs : 999999,
    fastMonitorExpected: state.sparkWorkletAvailable && fastExpected,
    sparkReportAgeMs: state.sparkLastReportAtMs ? nowMs - state.sparkLastReportAtMs : 999999,
    sceneExpected: sceneRuntimeNeeded(),
    sceneTickAgeMs: state.sceneLastTickMs ? performance.now() - state.sceneLastTickMs : 999999,
    nonFiniteCount: Number(state.safetyStats?.nonFiniteCount || 0),
    peak: Number(state.safetyStats?.peak || 0),
    limiterReductionDb: Number(state.nodes?.limiter?.reduction || 0),
    effectiveGainErrorDb: state.effectiveLevelDb - expectedEffective,
    timerDriftMs: state.orbitTimerDriftMs,
    contextState: state.context.state,
    invalidNodeState: !Number.isFinite(Number(state.nodes?.autoLevel?.gain?.value)) || !Number.isFinite(Number(state.nodes?.transientValley?.gain?.value))
  });
  state.orbitHealthScore = health.score;
  const desired = AdaptiveV26.desiredOrbitLevel(health.score);
  if (desired > state.orbitLevel) {
    state.orbitFaultTicks++;
    state.orbitStableTicks = 0;
    if (state.orbitFaultTicks >= (desired >= 3 ? 2 : 3)) {
      applyOrbitLevel(desired, health.reasons[0] || "health");
      state.orbitFaultTicks = 0;
    }
  } else if (desired < state.orbitLevel && health.score >= 92) {
    state.orbitStableTicks++;
    state.orbitFaultTicks = 0;
    if (state.orbitStableTicks >= 20) {
      applyOrbitLevel(Math.max(desired, state.orbitLevel - 1), "stable-return");
      state.orbitStableTicks = 0;
    }
  } else {
    state.orbitFaultTicks = Math.max(0, state.orbitFaultTicks - 1);
    state.orbitStableTicks = desired === 0 && state.orbitLevel === 0 ? Math.min(20, state.orbitStableTicks + 1) : 0;
  }
}

function stopOrbitKeeperMonitor() {
  if (state.orbitKeeperTimer) clearInterval(state.orbitKeeperTimer);
  state.orbitKeeperTimer = null;
  state.orbitLastTickAtMs = 0;
  state.orbitTimerDriftMs = 0;
}

function startOrbitKeeperMonitor() {
  orbitKeeperTick(Date.now());
  if (!state.orbitKeeperTimer) state.orbitKeeperTimer = setInterval(() => orbitKeeperTick(Date.now()), 1000);
}

async function createSpatialMetricsNode(ctx) {
  try {
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("spatial-metrics-worklet.js"));
    const node=new AudioWorkletNode(ctx,"yurika-spatial-metrics",{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
    node.port.onmessage=(event)=>{
      const d=event?.data;if(!d||d.type!=="spatial")return;
      const rawCue=Number.isFinite(Number(d.hrtfCueConsistency))?Math.max(0,Math.min(100,Number(d.hrtfCueConsistency))):null;
      let stableCue=rawCue;
      if(rawCue!==null){
        state.hrtfCueHistory.push(rawCue);
        if(state.hrtfCueHistory.length>9)state.hrtfCueHistory.shift();
        const sorted=[...state.hrtfCueHistory].sort((a,b)=>a-b);
        stableCue=sorted[Math.floor(sorted.length/2)];
      }
      state.spatialMetrics={...d,hrtfCueConsistencyRaw:rawCue,hrtfCueConsistency:stableCue};
      state.spatialLastReportAtMs=Date.now();
    };
    const blocks=AdaptiveV28?.spatialReportBlocks?.(ctx.sampleRate,state.cpuProfile?.spatialReportMs||80,128)||24;
    node.port.postMessage({reportEveryBlocks:blocks,maxLagMs:1.2});
    return {node,available:true};
  } catch { return {node:ctx.createGain(),available:false}; }
}

function createReflectionCharacterStage(ctx,input){
  const hp=createFilter(ctx,"highpass",520,0,.7),lp=createFilter(ctx,"lowpass",11800,0,.7),sum=ctx.createGain();
  const delays=[ctx.createDelay(.04),ctx.createDelay(.04),ctx.createDelay(.04)],gains=[ctx.createGain(),ctx.createGain(),ctx.createGain()];
  for(const g of gains)g.gain.value=0;
  input.connect(hp);hp.connect(lp);for(let i=0;i<3;i++){lp.connect(delays[i]);delays[i].connect(gains[i]);gains[i].connect(sum);}
  return {output:sum,stage:{hp,lp,delays,gains,sum}};
}
function applyReflectionCharacter(report={}){
  if(!state.context||!state.nodes?.reflectionCharacter||!AdaptiveV28)return;
  const p=AdaptiveV28.reflectionProfile(state.settings,{...report,seamConfidence:state.seamConfidence},scenePressure());
  const st=state.nodes.reflectionCharacter,now=state.context.currentTime;
  smooth(st.hp.frequency,p.hpHz,now,.08);smooth(st.lp.frequency,Math.min(p.lpHz,state.context.sampleRate*.44),now,.08);
  for(let i=0;i<3;i++){smooth(st.delays[i].delayTime,(p.delaysMs[i]||0)/1000,now,.05);smooth(st.gains[i].gain,p.taps[i]||0,now,(p.taps[i]||0)>st.gains[i].gain.value?.008:.060);}
}
function resetReflectionCharacter(seconds=.06){if(!state.context||!state.nodes?.reflectionCharacter)return;for(const g of state.nodes.reflectionCharacter.gains)smooth(g.gain,0,state.context.currentTime,seconds);}

function createAvSyncStage(ctx,input){
  const direct=ctx.createGain(),delay=ctx.createDelay(.18),delayed=ctx.createGain(),sum=ctx.createGain();direct.gain.value=1;delayed.gain.value=0;delay.delayTime.value=0;
  input.connect(direct);direct.connect(sum);input.connect(delay);delay.connect(delayed);delayed.connect(sum);return {output:sum,stage:{direct,delay,delayed,sum}};
}
function applyAvSync(){
  if(!state.context||!state.nodes?.avSync)return;
  const on=Boolean(state.settings.avSyncEnabled)&&Number(state.settings.avSyncDelayMs)>0;
  const now=state.context.currentTime;
  const requestedSec=Math.max(0,Math.min(150,Number(state.settings.avSyncDelayMs)||0))/1000;
  const effectiveSec=on?requestedSec:0;
  smooth(state.nodes.avSync.direct.gain,on?0:1,now,.025);
  smooth(state.nodes.avSync.delayed.gain,on?1:0,now,.025);
  smooth(state.nodes.avSync.delay.delayTime,requestedSec,now,.04);
  const guardLatency=Number(state.nodes?.outputGuard?.algorithmicLatencyFrames||0)/state.context.sampleRate;
  const atomicFirLatency=Number(state.nodes?.atomicSphere?.fir?.groupDelayFrames||0)/state.context.sampleRate;
  // FIX24 moved direct audio onto Atomic's common-latency lane as well. Its
  // transport delay is audible and must be counted, including the FIX31 lead.
  const atomic=state.nodes?.atomicSphere,core=globalThis.YurikaAtomicCore;
  const atomicTransportLatency=atomic?.enabled&&core?(core.transportDelay?core.transportDelay(state.context.sampleRate):core.WET_DELAY)/state.context.sampleRate:0;
  const base=Number(state.context.baseLatency||0)+Number(state.context.outputLatency||0)+guardLatency+atomicFirLatency+atomicTransportLatency;
  state.avSyncBaseLatencyMs=base*1000;
  state.avSyncAppliedDelayMs=effectiveSec*1000;
  state.avSyncEstimatedAudioLatencyMs=(base+effectiveSec)*1000;
}

function createSafetyIoMeters(ctx,input,output,sink) {
  const make=source=>{
    const split=ctx.createChannelSplitter(2);source.connect(split);
    const analysers=[],buffers=[];
    for(let ch=0;ch<2;ch++) {
      const analyser=ctx.createAnalyser();analyser.fftSize=256;analyser.smoothingTimeConstant=0;
      split.connect(analyser,ch,0);analyser.connect(sink);analysers.push(analyser);buffers.push(new Float32Array(256));
    }
    return {analysers,buffers};
  };
  return {input:make(input),output:make(output)};
}

function sampleSafetyIo() {
  const meters=state.nodes?.safetyIoMeters;
  if(!meters)return;
  const measure=side=>{
    let peak=0,sum=0,count=0;
    for(let ch=0;ch<side.analysers.length;ch++) {
      side.analysers[ch].getFloatTimeDomainData(side.buffers[ch]);
      for(const v of side.buffers[ch]) {if(!Number.isFinite(v))return null;peak=Math.max(peak,Math.abs(v));sum+=v*v;count++;}
    }
    return {peak,rms:Math.sqrt(sum/Math.max(1,count))};
  };
  try {state.safetyIo={input:measure(meters.input),output:measure(meters.output),measuredAtMs:Date.now()};}catch{}
}

function attachSafetyInputObservers(ctx) {
    if(state.nodes.atomicSphere)state.nodes.atomicSphere.onDiagnosticFault=message=>{if(state.context===ctx)recordStageFault(message);};
    for(const [key,label] of [["stemSeparator","before-5stem"],["realityResolution","before-r5"],["virtualAmp","before-virtual-amp"]]) {
      const stage=state.nodes[key];if(!stage)continue;
      stage.onInputFault=message=>{
        if(state.context!==ctx||state.nodes?.[key]!==stage||Number(message.count)<4)return;
        state.safetyFaults+=Number(message.count)||0;
        latchSafetyBypass({reason:"upstream-nonfinite-samples",stage:label,nonFiniteCount:message.count});
      };
    }
}

function recordStageFault(detail={}){
  const item={atMs:Date.now(),frame:Number.isFinite(detail.frame)?detail.frame:null,stage:String(detail.stage||"unknown"),stageOrder:Number.isFinite(detail.stageOrder)?detail.stageOrder:99,reason:String(detail.reason||"non-finite sample"),nonFiniteCount:Number(detail.nonFiniteCount)||1,kind:detail.kind||"safety-fault",observation:detail.observation||"processor boundary"};
  state.stageFaultHistory.push(item);if(state.stageFaultHistory.length>32)state.stageFaultHistory.shift();
  if(item.kind==="gpu-fault"||item.kind==="contained-fault")return;
  const first=state.firstStageFault;
  if(!first||!state.safetyFaultLatched||item.frame!==null&&first.frame!==null&&item.frame<first.frame||item.frame===first.frame&&item.stageOrder<first.stageOrder)state.firstStageFault=item;
  if(state.safetyFaultLatched&&state.firstStageFault===item){state.safetyLastFault={...state.safetyLastFault,...item};if(state.safetyHistory.length)state.safetyHistory[state.safetyHistory.length-1]={...state.safetyLastFault};}
  latchSafetyBypass(item);
}

async function createDspStageMeter(ctx,sources,sink,stageNames=null,{sparseScan=true,sampleStride=64,stateKey="stageMeter",deferred=false}={}){
  try{
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("dsp-stage-meter-worklet.js"));
    const names=Array.isArray(stageNames)&&stageNames.length===sources.length?stageNames:null;
    const node=new AudioWorkletNode(ctx,"yurika-dsp-stage-meter",{numberOfInputs:sources.length,numberOfOutputs:1,channelCount:2,channelCountMode:"explicit",outputChannelCount:[1],processorOptions:{stageNames:names,sampleStride,sparseScan}});
    let connected=false,disableTimer=null;
    const connect=()=>{if(connected)return;try{sources.forEach((source,i)=>source.connect(node,0,i));node.connect(sink);node.port.postMessage({type:"meter-reset"});connected=true;}catch{}};
    const disconnect=()=>{if(!connected)return;for(const source of sources)try{source.disconnect(node);}catch{}try{node.disconnect();}catch{}connected=false;if(stateKey==="stageMeter")state.stageMeterActive=false;else if(stateKey==="deepStageMeter")state.deepStageMeterActive=false;};
    const control={
      enableFor(ms=4000,reason="anomaly"){
        connect();if(disableTimer)clearTimeout(disableTimer);
        if(stateKey==="stageMeter"){state.stageMeterActive=true;state.stageMeterLastReason=String(reason);state.stageMeterLastActivatedAtMs=Date.now();}
        else if(stateKey==="deepStageMeter"){state.deepStageMeterActive=true;state.deepStageMeterLastReason=String(reason);state.deepStageMeterLastActivatedAtMs=Date.now();}
        disableTimer=setTimeout(()=>{if(state.context===ctx)disconnect();},Math.max(1000,Number(ms)||4000));
      },
      disable(){if(disableTimer)clearTimeout(disableTimer);disableTimer=null;disconnect();},
      get active(){return connected;}
    };
    if(!deferred)connect();
    node.port.onmessage=e=>{
      if(state.context!==ctx||state.nodes?.[stateKey]!==node)return;const m=e.data||{};
      if(m.type==="stage-fault"){
        if(stateKey==="deepStageMeter"){state.deepStageFaultHistory.push({atMs:Date.now(),...m,kind:"diagnostic-only"});if(state.deepStageFaultHistory.length>32)state.deepStageFaultHistory.shift();}
        else recordStageFault(m);
      }else if(m.type==="stage-stats"){
        state.stageTelemetry={...state.stageTelemetry,...m.stages};state.stageTelemetryAtMs=Date.now();
      }else if(m.type==="stage-anomaly"&&stateKey==="stageMeter"){
        state.deepStageMeterControl?.enableFor?.(4000,`critical:${m.reason||"anomaly"}:${m.stage||"unknown"}`);
      }
    };
    node.onprocessorerror=()=>{if(state.context===ctx){if(stateKey==="stageMeter")state.stageMeterAvailable=false;else{state.deepStageMeterAvailable=false;state.deepStageMeterActive=false;}}};
    return {node,available:true,control};
  }catch{return {node:null,available:false,control:null};}
}

// FIX72: opt-in quality measurement across all observable DSP boundaries, including
// the ACTUAL feed to AudioContext.destination (post AV-sync and startup handoff).
// Sidechain only: no audio passes through this node toward the listener.
const finalQualityModulePromises=new WeakMap();
async function createFinalQualityMeter(ctx,pairs,sink,kind="full"){
  const isOr=kind==="or",qp=isOr?"orQualityMeter":"qualityMeter";
  let node=null,connected=false,timer=null,backup=null,generation=0;
  const sources=pairs.map(x=>x[1]),sourceOutputs=pairs.map(x=>x[2]||0),names=pairs.map(x=>x[0]);
  const referenceIndex=isOr?0:names.indexOf("Captured input");
  const finalIndex=isOr?1:names.indexOf("Playback feed (after AV sync / startup)");
  try{
    let moduleReady=finalQualityModulePromises.get(ctx);
    if(!moduleReady){
      moduleReady=ctx.audioWorklet.addModule(chrome.runtime.getURL("final-quality-meter-worklet.js"));
      finalQualityModulePromises.set(ctx,moduleReady);
    }
    await moduleReady;
    node=new AudioWorkletNode(ctx,"yurika-final-quality-meter",{
      numberOfInputs:sources.length,numberOfOutputs:1,channelCount:2,
      channelCountMode:"explicit",outputChannelCount:[1],
      processorOptions:{stageNames:names,referenceIndex,finalIndex,stageStride:16,orMode:isOr}
    });
    const disconnect=()=>{
      if(timer)clearTimeout(timer);if(backup)clearTimeout(backup);timer=backup=null;
      if(!connected)return;
      for(const source of sources)try{source.disconnect(node);}catch{}
      try{node.disconnect();}catch{}
      connected=false;
    };
    const control={
      start(ms=6000){
        if(state.context!==ctx||!state.nodes||!state.context||state.context.state!=="running")
          return {ok:false,error:"音声処理が動作していません"};
        if(connected)return {ok:false,error:"測定中です"};
        const other=state[(isOr?"qualityMeter":"orQualityMeter")+"Control"];
        if(other?.active)return {ok:false,error:"他の音質測定中です。完了後に開始してください"};
        generation++;
        const duration=Math.max(2000,Math.min(10000,Number(ms)||(isOr?3000:6000)));
        if(isOr){control.orAtStart={...OrReality.snapshot(state.nodes?.orReality)};control.revisionAtStart=state.lastSettingsRevision;}
        let joined=0;
        try{
          // Ensure the observer is part of a live graph before arming the worklet.
          node.connect(sink);
          for(let i=0;i<sources.length;i++){sources[i].connect(node,sourceOutputs[i],i);joined++;}
          connected=true;
        }catch(error){
          for(let i=0;i<joined;i++)try{sources[i].disconnect(node);}catch{}
          try{node.disconnect();}catch{}
          state[qp+"State"]="error";state[qp+"Error"]=String(error?.message||error);
          return {ok:false,error:state[qp+"Error"]};
        }
        state[qp+"LastResult"]=null;state[qp+"Error"]=null;
        state[qp+"State"]="running";state[qp+"StartedAtMs"]=Date.now();
        const ticket=generation;
        node.port.postMessage({type:"start",generation:ticket});
        timer=setTimeout(()=>{
          if(state.context!==ctx||generation!==ticket)return;
          state[qp+"State"]="finalizing";
          node.port.postMessage({type:"finish",generation:ticket});
          backup=setTimeout(()=>{
            if(state.context!==ctx||generation!==ticket||state[qp+"State"]==="complete")return;
            state[qp+"State"]="error";state[qp+"Error"]="測定レポートの応答なし";
            disconnect();
          },1500);
        },duration);
        return {ok:true,started:true,durationMs:duration,stages:names.length};
      },
      disable(){generation++;disconnect();},
      get active(){return connected;}
    };
    node.port.onmessage=e=>{
      if(state.context!==ctx)return;
      const m=e.data||{};
      if(m.type!=="final-quality-result"||m.generation!==generation)return;
      const settings=state.settings||{};
      state[qp+"LastResult"]={
        ...m,atMs:Date.now(),build:"3.8.4-FIX79",sampleRate:ctx.sampleRate,
        ...(isOr?{orRealityConfig:{atStart:control.orAtStart,atEnd:OrReality.snapshot(state.nodes?.orReality),settingsChanged:Boolean(control.orAtStart&&(control.revisionAtStart!==state.lastSettingsRevision||control.orAtStart.enabled!==state.nodes?.orReality?.enabled||control.orAtStart.amount!==state.nodes?.orReality?.amount))}}:{}),
        ...(!isOr?{atomicWetBalance:{requested:Boolean(settings.atomicWetBalanceEnabled),targetDb:Number(settings.atomicWetTargetDb??-40),runtime:state.nodes?.atomicSphere?.runtime?.wetBalance||null,note:"runtime is the last periodic Atomic status; dry/wet output meters are independent and measured for this interval"}}:{}),
        settingsRevision:state.lastSettingsRevision,mode:state.inputMode,
        preset:settings.preset||null,
        atomicRequested:Boolean(settings.atomicEnabled),atomicActive:Boolean(state.nodes?.atomicSphere?.enabled),
        hrtfSource:state.nodes?.atomicSphere?.runtime?.hrtfSource||null,
        safetyBypass:Boolean(state.safetyFaultLatched),
        limitation:isOr?"OR直前直後の同期・処理後変化の実測。音質の優劣、THD、音源再生成を証明しない。": "入力と出力は別の遅延経路なので波形null測定ではない。4x True Peakは推定値、帯域変化はプログラムスペクトルの比較で伝達関数ではない。録音中の実測信号を比較する記述統計。処理段の通過後信号は上流処理を含むため、個別機能単体の寄与ではない。最終出力はAudioContext.destination直前のデジタル音声であり、OS、DAC、ヘッドホンは対象外。音楽のみではTHD、SNR、定位精度、聴感品質を認定できない。"
      };
      state[qp+"State"]="complete";disconnect();
    };
    node.onprocessorerror=()=>{
      if(state.context!==ctx)return;
      state[qp+"Available"]=false;state[qp+"State"]="error";
      state[qp+"Error"]="計測用AudioWorklet異常";disconnect();
    };
    return {node,available:true,control,names};
  }catch(error){return {node:null,available:false,control:null,names,error:String(error?.message||error)};}
}

async function createFiniteFallbackStage(ctx,processed,fallback){
  try{
    await ctx.audioWorklet.addModule(chrome.runtime.getURL("finite-fallback-worklet.js"));
    const node=new AudioWorkletNode(ctx,"yurika-finite-fallback",{numberOfInputs:2,numberOfOutputs:1,channelCount:2,channelCountMode:"explicit",outputChannelCount:[2]});
    const guarded=ctx.createGain(), emergency=ctx.createGain(), output=ctx.createGain();
    guarded.gain.value=1;emergency.gain.value=0;
    processed.connect(node,0,0);fallback.connect(node,0,1);node.connect(guarded);guarded.connect(output);fallback.connect(emergency);emergency.connect(output);
    const stage={ctx,node,guarded,emergency,output,available:true,error:null,replacements:0,fallbackNonFinite:0,faultActive:false,lastFault:null,lastRecoveredAtMs:0};
    node.port.onmessage=e=>{
      if(state.context!==ctx)return;const m=e.data||{};
      if(m.type==="finite-fallback-fault"){
        stage.replacements=Number(m.replacements)||stage.replacements;stage.fallbackNonFinite=Number(m.fallbackNonFinite)||stage.fallbackNonFinite;stage.faultActive=true;
        stage.lastFault={atMs:Date.now(),count:Number(m.count)||0,replacements:stage.replacements,fallbackNonFinite:stage.fallbackNonFinite};
        state.containedFaults+=Number(m.count)||0;state.preAmpFallbackReplacements=stage.replacements;
        state.lastContainedFault={...stage.lastFault,stage:"Pre-Amp finite containment",reason:"upstream non-finite replaced with clean captured sample"};
        recordStageFault({stage:"Pre-Amp finite containment",stageOrder:1,reason:"upstream non-finite contained before Virtual Amp",nonFiniteCount:Number(m.count)||1,kind:"contained-fault",observation:"processed sample replaced from clean captured fallback; global Safety not latched"});
      } else if(m.type==="finite-fallback-recovered"){
        stage.faultActive=false;stage.lastRecoveredAtMs=Date.now();state.preAmpFallbackRecoveredAtMs=stage.lastRecoveredAtMs;
      }
    };
    node.onprocessorerror=()=>{
      stage.available=false;stage.error="Pre-Amp finite containment worklet failed; clean captured emergency path selected";
      try{guarded.gain.setValueAtTime(0,ctx.currentTime);emergency.gain.setValueAtTime(1,ctx.currentTime);}catch{guarded.gain.value=0;emergency.gain.value=1;}
    };
    return {output,stage};
  }catch(error){
    // Module creation failure selects the clean captured source rather than risking
    // a malformed processed lane or silence. Existing downstream safety still applies.
    return {output:fallback,stage:{ctx,node:null,output:fallback,available:false,error:String(error?.message||error),replacements:0,fallbackNonFinite:0,faultActive:false}};
  }
}

function latchSafetyBypass(detail={}) {
  if (state.safetyFaultLatched || !state.context || !state.nodes?.masterSafety) return;
  if(detail.stageOrder===undefined)state.firstStageFault=null;
  state.safetyFaultLatched = true;
  state.safetyLastFault={atMs:Date.now(),reason:String(detail.reason||"non-finite-dsp-samples"),stage:String(detail.stage||"pre-atomic-dsp"),nonFiniteCount:Number(detail.nonFiniteCount)||0,frame:detail.frame??null,observation:detail.observation||null};
  state.safetyHistory.push({...state.safetyLastFault});if(state.safetyHistory.length>16)state.safetyHistory.shift();
  if(!state.staticIncident)captureStaticIncident("safety-fault",{source:"auto",detail:state.safetyLastFault});
  state.safetyRecoveryReason="waiting-for-healthy-dsp";state.safetyStableFrames=0;
  // FIX44: critical boundary diagnostics are normally disconnected. Arm them only
  // after a real safety event so recovery still receives fresh stage telemetry.
  state.stageMeterControl?.enableFor?.(5000,`safety:${String(detail.reason||"fault")}`);
  if(state.nodes?.atomicSphere&&AtomicSphere){AtomicSphere.apply(state.nodes.atomicSphere,state.settings,{safetyBypass:true});applyHrtfAndHeadphone(state.settings);}
  state.safetyStableReports = 0;
  applyAvSync();
  const now = state.context.currentTime;
  // A malformed DSP sample should fall back to clean captured audio, not silence the listener.
  smooth(state.nodes.masterSafety.gain, 0, now, 0.012);
  if (state.nodes.safetyBypass) smooth(state.nodes.safetyBypass.gain, 1, now, 0.012);
  if(FilterSafety) {
    const ctx=state.context;
    FilterSafety.hold(ctx,true);
    state.safetyFilterResetTimes=state.safetyFilterResetTimes.filter(t=>Date.now()-t<30000);
    if(state.safetyFilterResetTimes.length<3) {
      state.safetyFilterResetTimer=setTimeout(()=>{
        state.safetyFilterResetTimer=null;
        if(state.context!==ctx||!state.safetyFaultLatched)return;
        try {
          const result=FilterSafety.resetContext(ctx);
          state.safetyFilterResets++;state.safetyFilterResetTimes.push(Date.now());
          state.safetyLastFilterReset={atMs:Date.now(),...result};state.safetyStableReports=state.safetyStableFrames=0;
        }catch(error){state.safetyNativeResetBlocked=true;state.safetyRecoveryReason="native-reset-failed";state.safetyLastFilterReset={atMs:Date.now(),error:String(error?.message||error)};}
      },25);
    }else {state.safetyNativeResetBlocked=true;state.safetyRecoveryReason="native-reset-budget-exhausted";}
  }
}

function handleSafetyStats(raw) {
  sampleSafetyIo();
  const finiteNonnegative=v=>Number.isFinite(Number(v))?Math.max(0,Number(v)):0;
  const stats = {
    peak: finiteNonnegative(raw.peak),
    rms: finiteNonnegative(raw.rms),
    correlation: raw.correlation != null && Number.isFinite(Number(raw.correlation)) ? Math.max(-1, Math.min(1, Number(raw.correlation))) : null,
    balanceDb: raw.balanceDb != null && Number.isFinite(Number(raw.balanceDb)) ? Number(raw.balanceDb) : null,
    nonFiniteCount: Math.max(0, Number(raw.nonFiniteCount) || 0),
    clipCount: Math.max(0, Number(raw.clipCount) || 0),
    channels: finiteNonnegative(raw.channels),frames:finiteNonnegative(raw.frames)
  };
  state.safetyStats = stats;
  state.safetyLastStatsAtMs = Date.now();

  const rmsDbfs = linearToDb(stats.rms);
  if (stats.correlation !== null && rmsDbfs > -60) {
    state.stereoCorrelationEma = state.stereoCorrelationEma === null ? stats.correlation : (state.stereoCorrelationEma * 0.90 + stats.correlation * 0.10);
    const bal = stats.balanceDb === null ? 99 : Math.abs(stats.balanceDb);
    if (stats.correlation > 0.9995 && bal < 0.35) state.monoLikeStreak = Math.min(1000, state.monoLikeStreak + 1);
    else state.monoLikeStreak = Math.max(0, state.monoLikeStreak - 2);
  }

  if(state.safetyNativeResetBlocked){state.safetyFaults+=stats.nonFiniteCount;return;}
  if (stats.nonFiniteCount > 0) {
    state.safetyFaults += stats.nonFiniteCount;
    state.safetyStableReports = 0;
    state.safetyStableFrames=0;state.safetyRecoveryReason="non-finite-dsp-samples";
    if (stats.nonFiniteCount >= 4) latchSafetyBypass({...raw,reason:"non-finite-dsp-samples"});
  } else if (state.safetyFaultLatched) {
    if(state.safetyFilterResetTimer||state.safetyNativeResetBlocked)return;
    const stageFresh=state.stageTelemetryAtMs>0&&Date.now()-state.stageTelemetryAtMs<2500;
    const unhealthyStage=stageFresh?Object.entries(state.stageTelemetry).find(([,m])=>m.samples>0&&m.finite===false):null;
    if(unhealthyStage||state.stageMeterAvailable&&!stageFresh){
      state.safetyStableReports=0;state.safetyStableFrames=0;
      state.safetyRecoveryReason=unhealthyStage?"unhealthy-dsp-stage:"+unhealthyStage[0]:"waiting-stage-telemetry";
      return;
    }
    const input=state.safetyIo?.input,ioFresh=Date.now()-state.safetyIo.measuredAtMs<1000;
    if(!state.safetyMeterAvailable||!stats.channels||!stats.frames||(ioFresh&&input?.peak>.0032&&stats.peak<1e-10)) {
      state.safetyStableReports=0;state.safetyStableFrames=0;
      state.safetyRecoveryReason=!state.safetyMeterAvailable?"safety-meter-unavailable":!stats.channels||!stats.frames?"waiting-for-input":"dsp-silent-while-source-active";
      return;
    }
    state.safetyStableReports++;
    state.safetyStableFrames+=stats.frames;state.safetyRecoveryReason="checking-healthy-dsp";
    if (state.safetyStableReports >= 2 && state.context && state.safetyStableFrames>=state.context.sampleRate*.30 && state.nodes?.masterSafety) {
      state.safetyFaultLatched = false;
      state.safetyStableReports = 0;
      state.safetyStableFrames=0;state.safetyRecoveryReason="recovered";
      FilterSafety?.hold(state.context,false);
      state.runtimeRecoveries++;
      if (state.nodes.atomicSphere && AtomicSphere) AtomicSphere.apply(state.nodes.atomicSphere, state.settings, { safetyBypass: false });
      applyHrtfAndHeadphone(state.settings);
      applySpatialLayer();
      applyAvSync();
      const now = state.context.currentTime;
      smooth(state.nodes.masterSafety.gain, 1, now, 0.20);
      if (state.nodes.safetyBypass) smooth(state.nodes.safetyBypass.gain, 0, now, 0.20);
    }
  }
}

function stopSafetyMonitor() {
  if (state.safetyMonitorTimer) clearInterval(state.safetyMonitorTimer);
  state.safetyMonitorTimer = null;
  if(state.safetyFilterResetTimer)clearTimeout(state.safetyFilterResetTimer);
  state.safetyFilterResetTimer=null;
}

function currentAiConcertStrategy() {
  const ai=state.nodes?.aiHiRes;
  if (!state.settings.aiHiResEnabled || !ai?.available || ai.runtime?.active !== true) return null;
  const st=ai.runtime?.strategy;
  if (!st || typeof st!=="object") return null;
  const finite=(v)=>Number.isFinite(Number(v))?Math.max(0,Math.min(1,Number(v))):0;
  return {
    harmonic:finite(st.harmonic), transient:finite(st.transient), texture:finite(st.texture), ambience:finite(st.ambience),
    confidence:finite(st.confidence)
  };
}

function applyAiConcertAdaptation(force=false) {
  const hall=state.nodes?.concertHall;
  if (!hall || !ConcertHall?.apply || !state.context) return;
  const enabled=Boolean(state.settings.concertHallEnabled);
  const ai=currentAiConcertStrategy();
  const active=Boolean(enabled && ai && ai.confidence>=0.08);
  const q=(v)=>Math.round((Number(v)||0)*20)/20; // 0.05 buckets prevent control chatter.
  const key=active?`ai:${q(ai.harmonic)}:${q(ai.transient)}:${q(ai.texture)}:${q(ai.ambience)}:${q(ai.confidence)}`:"base";
  const nowMs=Date.now();
  if (!force && key===state.concertAiLastKey && nowMs-state.concertAiLastApplyAtMs<1000) return;
  if (!force && nowMs-state.concertAiLastApplyAtMs<220) return;
  if (!force && deferHostTransitionForAtomic("hall-adapt",nowMs)) return;
  if (!force && deferHostStructuralTransition("hall-adapt",nowMs)) return;
  armAtomicForHostTransition("hall-adapt");
  beginHostStructuralTransition("hall-adapt",HOST_STRUCTURAL_WINDOWS_MS["hall-adapt"],nowMs);
  state.concertAiLastKey=key;
  state.concertAiLastApplyAtMs=nowMs;
  if (active) state.concertAiUpdates++;
  recordDspTransition("hall-adapt",{active,key});
  ConcertHall.apply(hall,state.settings,state.spatialResolved,{initial:false,aiStrategy:active?ai:null});
}

function safetyMonitorTick() {
  const ctx = state.context, nodes = state.nodes;
  if (!ctx || !nodes) return;
  sampleSafetyIo();
  const nowMs = Date.now();
  if (state.safetyMeterAvailable && state.safetyLastStatsAtMs && nowMs - state.safetyLastStatsAtMs > 3000) state.runtimeWatchdogMisses++;

  if ((ctx.state === "suspended" || ctx.state === "interrupted") && !state.contextResumePending) {
    state.contextResumePending=true;
    ctx.resume().then(() => { if(state.context===ctx&&ctx.state==="running")state.runtimeRecoveries++; }).catch(() => {})
      .finally(()=>{if(state.context===ctx)state.contextResumePending=false;});
  }

  // FIX41: wall-clock callback jitter alone is not proof of an audible dropout. On the
  // target Chrome/Windows build it can accumulate while every DSP boundary remains finite
  // and non-zero, and using it as a trigger kept the 22-boundary observer almost always ON.
  // Arm deep diagnostics only for an actual internal zero or a measured Atomic process overrun.
  // Critical-stage non-finite/8-12 ms zero anomalies still arm the deep scan immediately via
  // the stage-meter message handler above.
  const aw=nodes.atomicSphere?.runtime?.renderWatchdog||{},fw=nodes.outputGuard?.runtime?.renderWatchdog||{};
  const watchNow={aZero:Number(aw.unexpectedZeroEvents)||0,fZero:Number(fw.unexpectedZeroEvents)||0,aOverrun:Number(nodes.atomicSphere?.runtime?.overrunBlocks)||0};
  const prev=state.deepDiagWatch||{aZero:0,fZero:0,aOverrun:0};
  if(watchNow.aZero>prev.aZero||watchNow.fZero>prev.fZero||watchNow.aOverrun>prev.aOverrun){
    state.stageMeterControl?.enableFor?.(4000,"render-watchdog-anomaly");
    state.deepStageMeterControl?.enableFor?.(3000,"confirmed-audio-anomaly");
  }
  state.deepDiagWatch=watchNow;
  // FIX66: common 8-12 ms wall jitter is intentionally excluded from auto-latching.
  maybeAutoLatchStaticIncident();

  // Re-use the existing 250 ms supervisor tick for AI->Concert control. No extra timer,
  // analyser or audio-thread model is created.
  applyAiConcertAdaptation(false);

  const enabled = state.settings.adaptiveSafetyEnabled !== false;
  const limiterReduction = Number(nodes.limiter?.reduction);
  const peak = Number(state.safetyStats?.peak || 0);
  const rmsDbfs = linearToDb(state.safetyStats?.rms || 0);
  const pressure = (Number.isFinite(limiterReduction) && limiterReduction < -1.5) || peak > 0.985;
  const relaxed = (!Number.isFinite(limiterReduction) || limiterReduction > -0.35) && peak < 0.90;
  // v3.3.1: safety attenuation still attacks quickly, but it no longer releases while
  // program audio is active. The old 0.10 dB / 0.8 s release ramp could land inside
  // steady-state measurements (and audible sustained tones) and appear as THD+N.
  const quietForRelease = peak < 0.08 || rmsDbfs < -42;

  if (!enabled) {
    state.limiterPressureStreak = 0; state.limiterRelaxStreak = 0; state.adaptiveTrimQuietStreak = 0;
    state.adaptiveTrimHoldReason = "disabled";
    if (state.adaptiveTrimDb !== 0) { state.adaptiveTrimDb = 0; smooth(nodes.adaptiveTrim.gain, 1, ctx.currentTime, 0.5); }
    return;
  }

  if (pressure) {
    state.limiterPressureStreak++; state.limiterRelaxStreak = 0; state.adaptiveTrimQuietStreak = 0;
    state.adaptiveTrimHoldReason = "pressure"; state.adaptiveTrimLastPressureAtMs = nowMs;
    if (state.limiterPressureStreak >= 3) {
      const next = Math.max(-3, state.adaptiveTrimDb - 0.25);
      if (next !== state.adaptiveTrimDb) { state.adaptiveTrimDb = next; smooth(nodes.adaptiveTrim.gain, dbToGain(next), ctx.currentTime, 0.08); }
      state.limiterPressureStreak = 0;
    }
  } else if (relaxed) {
    state.limiterPressureStreak = Math.max(0, state.limiterPressureStreak - 1);
    if (state.adaptiveTrimDb < 0) {
      if (quietForRelease) {
        state.adaptiveTrimQuietStreak++; state.limiterRelaxStreak++; state.adaptiveTrimHoldReason = "quiet-release-pending";
        if (state.adaptiveTrimQuietStreak >= 8) {
          const next = Math.min(0, state.adaptiveTrimDb + 0.10);
          state.adaptiveTrimDb = next; smooth(nodes.adaptiveTrim.gain, dbToGain(next), ctx.currentTime, 0.45);
          state.adaptiveTrimQuietStreak = 0; state.limiterRelaxStreak = 0; state.adaptiveTrimReleaseCount++;
          state.adaptiveTrimHoldReason = next < 0 ? "quiet-release-step" : "unity";
        }
      } else {
        // Do not leave a transient safety cut parked for the rest of a song.
        // While program audio is active, recover extremely slowly only after sustained
        // limiter calm. 0.10 dB every ~4 s with a 1.2 s ramp is below normal gain-pump
        // audibility, yet eventually restores loudness after a brief hot passage.
        state.adaptiveTrimQuietStreak = 0;
        state.limiterRelaxStreak++;
        state.adaptiveTrimHoldReason = "active-program-recovery-pending";
        if (state.limiterRelaxStreak >= 16) {
          const next = Math.min(0, state.adaptiveTrimDb + 0.10);
          state.adaptiveTrimDb = next; smooth(nodes.adaptiveTrim.gain, dbToGain(next), ctx.currentTime, 1.20);
          state.limiterRelaxStreak = 0; state.adaptiveTrimReleaseCount++;
          state.adaptiveTrimHoldReason = next < 0 ? "active-program-recovery-step" : "unity";
        }
      }
    } else {
      state.adaptiveTrimQuietStreak = 0; state.limiterRelaxStreak = 0; state.adaptiveTrimHoldReason = "unity";
    }
  } else {
    state.limiterPressureStreak = Math.max(0, state.limiterPressureStreak - 1);
    state.limiterRelaxStreak = 0; state.adaptiveTrimQuietStreak = 0;
    state.adaptiveTrimHoldReason = state.adaptiveTrimDb < 0 ? "guard-band-hold" : "unity";
  }
}

function startSafetyMonitor() {
  if (!state.safetyMonitorTimer) state.safetyMonitorTimer = setInterval(safetyMonitorTick, 250);
}

function stopAutoLevelMonitor() {
  if (state.autoLevelTimer) clearInterval(state.autoLevelTimer);
  state.autoLevelTimer = null; state.autoLevelBuffer = null; state.autoLevelRmsEma = null;
}

function commitEffectiveLevelGain({ seconds = 0.02, force = false } = {}) {
  // FIX68 compatibility no-op: AUTO LEVEL and Spark makeup are retired.
  const gain = state.nodes?.autoLevel, ctx = state.context;
  state.autoLevelDb = 0; state.autoLevelMeasuredDbfs = null; state.autoLevelRmsEma = null;
  state.sparkMakeupDb = 0; state.effectiveLevelDb = 0;
  if (gain?.gain && ctx) smooth(gain.gain, 1, ctx.currentTime, Math.max(0.002, Number(seconds) || 0.02));
  void force;
}

function resetSparkMakeup(seconds = 0.045) {
  state.sparkMakeupDb = 0; state.effectiveLevelDb = 0;
  commitEffectiveLevelGain({ seconds, force:true });
}

function autoLevelTick() {
  // FIX68: AUTO LEVEL is removed, not merely switched off.
  state.autoLevelDb = 0; state.autoLevelMeasuredDbfs = null; state.autoLevelRmsEma = null;
  state.autoLevelBuffer = null; state.effectiveLevelDb = 0;
}

function startAutoLevelMonitor() {
  // Legacy entry point retained so older lifecycle code cannot resurrect a timer.
  stopAutoLevelMonitor();
  autoLevelTick();
}


function stopSceneMonitor() {
  if (state.sceneMonitorTimer) clearInterval(state.sceneMonitorTimer);
  state.sceneMonitorTimer = null;
  state.sceneFreqData = null;
  state.sceneTimeData = null;
  state.sceneLastTickMs = 0;
}

function sceneRuntimeNeeded(settings = state.settings) {
  return Boolean(SceneEngine && (settings.sceneEnabled || settings.multiSpeakerEnabled || settings.spatialEnabled || settings.reflectionCharacterEnabled || settings.deviceProfile !== "stereo"));
}

function currentFastSparkPulse() {
  const fresh = state.sparkWorkletAvailable && state.sparkLastReportAtMs > 0 && (Date.now() - state.sparkLastReportAtMs) < 180;
  state.sparkFallbackActive = false;
  return fresh ? state.sparkPulse : undefined;
}

function scenePressure() {
  const nodes = state.nodes;
  const limiterReduction = Number(nodes?.limiter?.reduction || 0);
  const limiterPressure = Math.max(0, Math.min(1, (-limiterReduction - 0.35) / 2.4));
  const peak = Number(state.safetyStats?.peak || 0);
  const peakPressure = Math.max(0, Math.min(1, (peak - 0.90) / 0.075));
  return Math.max(limiterPressure, peakPressure);
}

function applySceneControls(c) {
  const ctx = state.context, nodes = state.nodes;
  if (!ctx || !nodes || !c) return;

  const pressure = scenePressure();
  const blend = (base, dynamic) => base + (dynamic - base) * (1 - 0.78 * pressure);
  const effectiveWidth = blend(state.settings.width, c.width);
  const effectiveDepth = blend(state.settings.perspectiveEnabled ? state.settings.perspectiveDepth : 0, c.perspectiveDepth);
  const effectiveDetail = blend(state.settings.detail, c.detail);
  const effectiveReality = blend(state.settings.reality, c.reality);

  // FIX34: scene analysis may remain fast, but audible native Biquads are limited to
  // 2 Hz and are frozen during the short transient EQ hold. Fast gain/width lanes continue.
  const wallNow=Date.now();
  const sceneEqHeld=wallNow<Number(state.dynamicEqHoldUntilMs||0);
  const sceneAtomicHeld=crossDspAtomicBusy(wallNow);
  const sceneStructuralHeld=hostStructuralBusy(wallNow);
  const sceneBiquadDue=!sceneEqHeld&&wallNow-state.sceneBiquadLastApplyMs>=500;
  const sceneBiquadCommit=sceneBiquadDue&&!sceneAtomicHeld&&!sceneStructuralHeld;
  if(sceneAtomicHeld&&sceneBiquadDue){state.crossDspHostDefers=(Number(state.crossDspHostDefers)||0)+1;state.crossDspLastDeferredType="scene-biquad";}
  if(sceneStructuralHeld&&sceneBiquadDue){state.hostStructuralDefers=(Number(state.hostStructuralDefers)||0)+1;state.hostStructuralLastDeferredType="scene-biquad";}
  if(sceneBiquadCommit){
    armAtomicForHostTransition("scene-biquad");
    beginHostStructuralTransition("scene-biquad",HOST_STRUCTURAL_WINDOWS_MS["scene-biquad"],wallNow);
    state.sceneBiquadLastApplyMs=wallNow;state.sceneBiquadApplies++;recordDspTransition("scene-biquad",{preset:state.settings.preset});
    FilterSafety?.beginSource?.(ctx,"scene:adaptive",{preset:state.settings.preset,cadenceMs:500,mode:"fix34-transient-safe"});
    try{
      applyLowCutRouting(nodes, blend(state.settings.lowCutHz, c.lowCutHz), ctx, 0.28);
      smooth(nodes.bass.gain, blend(state.settings.bassDb, c.bassDb), ctx.currentTime, 0.30,0.035);
      smooth(nodes.warmth.gain, blend(state.settings.warmthDb, c.warmthDb), ctx.currentTime, 0.30,0.035);
      smooth(nodes.air.gain, blend(state.settings.airDb, c.airDb), ctx.currentTime, 0.30,0.035);
    } finally { FilterSafety?.endSource?.(ctx); }
  } else state.sceneBiquadSkipped++;

  smooth(nodes.detailGain.gain, detailMixGain(effectiveDetail), ctx.currentTime, 0.055);
  const reality = realityMixGains(effectiveReality);
  smooth(nodes.realityHarmGain.gain, reality.harmonic, ctx.currentTime, 0.07);
  smooth(nodes.realityReflectionGain.gain, reality.reflection, ctx.currentTime, 0.10);
  applyWidth(nodes.widthMatrix, effectiveWidth, ctx, 0.10);

  const pp = perspectiveProfile(effectiveDepth > 0.05, effectiveDepth);
  smooth(nodes.perspective.direct.gain, dbToGain(pp.directDb), ctx.currentTime, 0.12);
  if(sceneBiquadCommit){
    FilterSafety?.beginSource?.(ctx,"scene:perspective",{preset:state.settings.preset});
    try{
      smooth(nodes.perspective.ambientHp.frequency, pp.highpassHz, ctx.currentTime, 0.28,1.0);
      smooth(nodes.perspective.ambientLp.frequency, Math.min(pp.lowpassHz, ctx.sampleRate * 0.44), ctx.currentTime, 0.28,2.0);
    } finally { FilterSafety?.endSource?.(ctx); }
  }
  smooth(nodes.perspective.ambientDelay.delayTime, pp.predelaySeconds, ctx.currentTime, 0.14);
  smooth(nodes.perspective.wet.gain, pp.wet, ctx.currentTime, 0.16);

  // Slow lane owns the baseline. Spark may only add above this target.
  smooth(nodes.output.gain, dbToGain(computeEffectiveOutputDb(state.settings)), ctx.currentTime, 0.035);
}

function compressorBaseProfile(settings = state.settings) {
  return settings?.compressor
    ? { threshold:-20, knee:8, ratio:2.2, attack:0.012, release:0.16 }
    : { threshold:0, knee:0, ratio:1, attack:0.003, release:0.05 };
}

function applyCompressorEscape(escape = 0, releaseSeconds = 0.075) {
  const ctx = state.context, comp = state.nodes?.compressor;
  if (!ctx || !comp) return;
  const base = compressorBaseProfile();
  const e = state.settings.compressor ? Math.max(0, Math.min(0.92, Number(escape) || 0)) : 0;
  const previousEscape = state.compressorEscape;
  state.compressorEscape = e;
  // Strong hits temporarily become less compressed and get a slower attack window.
  const target = state.settings.compressor ? {
    threshold: base.threshold + 11.5 * e,
    knee: Math.max(2.5, base.knee - 5.5 * e),
    ratio: Math.max(1.22, base.ratio - 1.02 * e),
    attack: Math.min(0.034, base.attack + 0.024 * e),
    release: Math.max(0.095, base.release - 0.055 * e)
  } : base;
  const rising = e >= previousEscape;
  const t = rising ? 0.0035 : Math.max(0.04, releaseSeconds);
  smooth(comp.threshold, target.threshold, ctx.currentTime, t);
  smooth(comp.knee, target.knee, ctx.currentTime, t);
  smooth(comp.ratio, target.ratio, ctx.currentTime, t);
  smooth(comp.attack, target.attack, ctx.currentTime, t);
  smooth(comp.release, target.release, ctx.currentTime, t);
}

function resetImpactLiberation(seconds = 0.075) {
  const ctx = state.context, nodes = state.nodes;
  state.impactGain = 0;
  state.compressorEscape = 0;
  if (!ctx || !nodes) return;
  if (nodes.impactGain) smooth(nodes.impactGain.gain, 0, ctx.currentTime, Math.max(0.02, seconds));
  applyCompressorEscape(0, seconds);
}

function applyFastSparkControls(base, delta) {
  // FIX68: Spark additive width/detail/reality/makeup controls are removed.
  // Only the separately exposed Impact Liberation lane remains.
  const ctx = state.context, nodes = state.nodes;
  if (!ctx || !nodes || !delta) return;
  const transientGate = Math.max(0, Math.min(1, Number(state.transientDriveGate) || 0));
  const nextImpact = state.settings.impactEnabled !== false ? Math.max(0, Number(delta.impactGain) || 0) * transientGate : 0;
  state.impactGain = nextImpact;
  if (nodes.impactGain) smooth(nodes.impactGain.gain, nextImpact, ctx.currentTime, nextImpact >= nodes.impactGain.gain.value ? 0.0060 : 0.075);
  applyCompressorEscape(state.settings.impactEnabled !== false ? (Number(delta.compressorEscape)||0) * transientGate : 0, 0.085);
  state.sparkMakeupDb = 0; state.effectiveLevelDb = 0;
  void base;
}

function sceneTick() {
  const ctx = state.context, nodes = state.nodes, analyser = nodes?.sharedAnalyser;
  if (!ctx || !nodes || !analyser || !SceneEngine || !sceneRuntimeNeeded()) return;
  if (state.orbitDegraded) {
    applySceneControls(baselineAdaptiveControls());
    return;
  }
  if (!state.sceneFreqData || state.sceneFreqData.length !== analyser.frequencyBinCount) state.sceneFreqData = new Float32Array(analyser.frequencyBinCount);
  if (!state.sceneTimeData || state.sceneTimeData.length !== analyser.fftSize) state.sceneTimeData = new Float32Array(analyser.fftSize);
  analyser.getFloatFrequencyData(state.sceneFreqData);
  analyser.getFloatTimeDomainData(state.sceneTimeData);
  const nowMs = performance.now();
  const dt = state.sceneLastTickMs ? Math.max(0.02, Math.min(0.25, (nowMs - state.sceneLastTickMs) / 1000)) : 0.05;
  state.sceneLastTickMs = nowMs;
  state.sceneRuntime = SceneEngine.updateRuntime(
    state.sceneRuntime, state.sceneFreqData, state.sceneTimeData, ctx.sampleRate,
    state.settings, dt
  );
  // FIX26: a manual settings transaction already changes several audible controls at once.
  // Do not stack Scene/Spark/Spatial adaptive rewrites on top of that transition. Keep
  // analysing during the short settle window, but hold the last audible adaptive state.
  const dynamicGuardActive = Date.now() < Number(state.settingsTransitionUntilMs||0);
  if (dynamicGuardActive) { state.dynamicGuardSkips++; return; }
  applySceneControls(state.sceneRuntime.controls);
  // FIX68: no fast Spark audible rewrite is scheduled from the slow Scene loop.

  // Scene-aware spatial/reflection parameters were previously calculated only when settings
  // changed. Re-apply at a deliberately low rate so the adaptive fields actually follow audio
  // without turning the 50 ms monitor into an AudioParam scheduling storm.
  const wallNowMs = Date.now();
  if (state.settings.spatialEnabled && wallNowMs - state.spatialLastAdaptiveApplyMs >= 180) {
    state.spatialLastAdaptiveApplyMs = wallNowMs;
    applySpatialLayer(false, state.settings);
  }
  if (state.settings.reflectionCharacterEnabled && wallNowMs - state.reflectionLastAdaptiveApplyMs >= 120) {
    state.reflectionLastAdaptiveApplyMs = wallNowMs;
    applyReflectionCharacter({ pulse:state.sparkPulse, speechRatio:state.seamSpeechRatio });
  }
}

function startSceneMonitor() {
  if (!sceneRuntimeNeeded()) return;
  sceneTick();
  if (!state.sceneMonitorTimer) state.sceneMonitorTimer = setInterval(sceneTick, 50);
}

function stopDjAutoMix() {
  if (state.djAutoMixTimer) clearInterval(state.djAutoMixTimer);
  state.djAutoMixTimer = null; state.djAutoMixActive = false; state.djAutoMixStartedAt = 0; state.djAutoMixDurationMs = 0; state.djAutoMixDirection = null; state.djAutoMixPosition = null;
}

function startDjAutoMix(direction = "A_TO_B", seconds = 8) {
  if (!state.context || state.context.state === "closed" || !state.streams?.A || !state.streams?.B || !state.deckNodes?.A || !state.deckNodes?.B) {
    return { ok:false, error:"AUTO MIXにはDeck AとDeck Bの両方が必要です。" };
  }
  stopDjAutoMix();
  const dir = direction === "B_TO_A" ? "B_TO_A" : "A_TO_B";
  const start = Number(state.settings.djCrossfader) || 0;
  const target = dir === "A_TO_B" ? 100 : -100;
  const durationMs = Math.max(100, Math.min(60000, Number(seconds || state.settings.djAutoMixSeconds || 8) * 1000));
  state.djAutoMixActive = true; state.djAutoMixPosition = start; state.djAutoMixStartedAt = Date.now(); state.djAutoMixDurationMs = durationMs; state.djAutoMixDirection = dir;
  const tick = () => {
    if (!state.djAutoMixActive || !state.context || state.context.state === "closed") { stopDjAutoMix(); return; }
    const raw = Math.max(0, Math.min(1, (Date.now() - state.djAutoMixStartedAt) / durationMs));
    const eased = raw * raw * (3 - 2 * raw);
    const pos = start + (target - start) * eased;
    state.djAutoMixPosition = pos;
    AudioModules.applyDecks(state.deckNodes, { ...state.settings, djEnabled:true, djCrossfader:pos }, state.context);
    if (raw >= 1) {
      state.settings = sanitizeSettings({ ...state.settings, djCrossfader:target, djEnabled:true });
      stopDjAutoMix();
      AudioModules.applyDecks(state.deckNodes, state.settings, state.context);
    }
  };
  tick(); state.djAutoMixTimer = setInterval(tick, 50);
  return { ok:true, active:true, direction:dir, seconds:durationMs/1000, target };
}

function createWidthMatrix(ctx, input, inputChannels) {
  if (inputChannels === 1) return { output: input, matrix: null };
  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);
  const ll = ctx.createGain(), rl = ctx.createGain(), lr = ctx.createGain(), rr = ctx.createGain();
  input.connect(splitter);
  splitter.connect(ll, 0); splitter.connect(lr, 0);
  splitter.connect(rl, 1); splitter.connect(rr, 1);
  ll.connect(merger, 0, 0); rl.connect(merger, 0, 0);
  lr.connect(merger, 0, 1); rr.connect(merger, 0, 1);
  ll.gain.value = 1; rr.gain.value = 1; lr.gain.value = 0; rl.gain.value = 0;
  return { output: merger, matrix: { splitter, merger, ll, rl, lr, rr } };
}

function applyWidth(matrix, amount, ctx, seconds) {
  if (!matrix) return;
  const m = widthToMatrix(amount);
  const now = ctx.currentTime;
  for (const [param, value] of [
    [matrix.ll.gain, m.same], [matrix.rr.gain, m.same],
    [matrix.lr.gain, m.cross], [matrix.rl.gain, m.cross]
  ]) smooth(param, value, now, seconds);
}

function applyStereoRecovery(matrix, settings, ctx, seconds=0.18) {
  if (!matrix) return;
  const liveAi=state.nodes?.aiHiRes;
  const enabled=Boolean(settings?.aiHiResEnabled) && Number(settings?.aiHiResAmount)>0 &&
    Boolean(liveAi?.available && liveAi?.enabled) && settings?.aiHiResStereoPreserve !== false && !state.headphoneEffectiveMode;
  const db=enabled?Math.max(0,Math.min(1.5,Number(settings?.aiHiResStereoRecoveryDb)||0)):0;
  // M stays at unity, only Side is trimmed. FIX10 final-output A/B calibration is +0.61 dB.
  const width=dbToGain(db), same=(1+width)/2, cross=(1-width)/2, now=ctx.currentTime;
  for (const [param,value] of [
    [matrix.ll.gain,same],[matrix.rr.gain,same],[matrix.lr.gain,cross],[matrix.rl.gain,cross]
  ]) smooth(param,value,now,seconds);
  matrix._recoveryDb=db; matrix._sideGain=width;
}

function createDapCrossfeed(ctx, input, inputChannels) {
  if (inputChannels === 1) return { output: input, matrix: null };
  const splitter = ctx.createChannelSplitter(2);
  const merger = ctx.createChannelMerger(2);
  const directL = ctx.createGain(), directR = ctx.createGain();
  const crossL = createFilter(ctx, "lowpass", 700, 0, 0.7);
  const crossR = createFilter(ctx, "lowpass", 700, 0, 0.7);
  const crossLGain = ctx.createGain(), crossRGain = ctx.createGain();
  input.connect(splitter);
  splitter.connect(directL, 0); directL.connect(merger, 0, 0);
  splitter.connect(directR, 1); directR.connect(merger, 0, 1);
  splitter.connect(crossL, 0); crossL.connect(crossLGain); crossLGain.connect(merger, 0, 1);
  splitter.connect(crossR, 1); crossR.connect(crossRGain); crossRGain.connect(merger, 0, 0);
  crossLGain.gain.value = 0; crossRGain.gain.value = 0;
  directL.gain.value = 1; directR.gain.value = 1;
  return { output: merger, matrix: { splitter, merger, directL, directR, crossL, crossR, crossLGain, crossRGain } };
}

function applyDapCrossfeed(matrix, crossfeed, ctx, seconds = 0.12) {
  if (!matrix) return;
  const c = Math.max(0, Math.min(0.12, Number(crossfeed) || 0));
  const direct = 1 / (1 + c);
  const cross = c / (1 + c);
  const now = ctx.currentTime;
  smooth(matrix.directL.gain, direct, now, seconds);
  smooth(matrix.directR.gain, direct, now, seconds);
  smooth(matrix.crossLGain.gain, cross, now, seconds);
  smooth(matrix.crossRGain.gain, cross, now, seconds);
}


function createSelfDapMsStage(ctx, input, inputChannels) {
  if (inputChannels === 1) return { output: input, stage: null };
  const splitter = ctx.createChannelSplitter(2);
  const midBus = ctx.createGain(), sideBus = ctx.createGain();
  const lMid = ctx.createGain(), rMid = ctx.createGain(), lSide = ctx.createGain(), rSide = ctx.createGain();
  lMid.gain.value = 0.5; rMid.gain.value = 0.5; lSide.gain.value = 0.5; rSide.gain.value = -0.5;
  input.connect(splitter);
  splitter.connect(lMid, 0); splitter.connect(lSide, 0); splitter.connect(rMid, 1); splitter.connect(rSide, 1);
  lMid.connect(midBus); rMid.connect(midBus); lSide.connect(sideBus); rSide.connect(sideBus);
  const sideHpf = createFilter(ctx, "highpass", 5, 0, Math.SQRT1_2);
  const sideDelay = ctx.createDelay(0.005); sideDelay.delayTime.value = 0;
  const sidePresence = createFilter(ctx, "peaking", 6000, 0, 0.55);
  sideBus.connect(sideHpf); sideHpf.connect(sideDelay); sideDelay.connect(sidePresence);
  const merger = ctx.createChannelMerger(2);
  const midL = ctx.createGain(), midR = ctx.createGain(), sideL = ctx.createGain(), sideR = ctx.createGain();
  midL.gain.value = 1; midR.gain.value = 1; sideL.gain.value = 1; sideR.gain.value = -1;
  midBus.connect(midL); midBus.connect(midR); sidePresence.connect(sideL); sidePresence.connect(sideR);
  midL.connect(merger,0,0); sideL.connect(merger,0,0); midR.connect(merger,0,1); sideR.connect(merger,0,1);
  return { output: merger, stage: { splitter,midBus,sideBus,lMid,rMid,lSide,rSide,sideHpf,sideDelay,sidePresence,merger,midL,midR,sideL,sideR } };
}

function createSelfDapStage(ctx, input, inputChannels) {
  const bypassGain = ctx.createGain(); bypassGain.gain.value = 1;
  const processedGain = ctx.createGain(); processedGain.gain.value = 0;
  const outputSum = ctx.createGain();
  input.connect(bypassGain); bypassGain.connect(outputSum);

  const ms = createSelfDapMsStage(ctx, input, inputChannels);
  const pre = ctx.createGain();
  const direct = ctx.createGain();
  const restorationHp = createFilter(ctx, "highpass", 14000, 0, 0.65);
  const restorationShaper = ctx.createWaveShaper();
  restorationShaper.curve = makeSoftSaturationCurve(4096, 1.0);
  const restorationGain = ctx.createGain(); restorationGain.gain.value = 0;
  const restorationSum = ctx.createGain();
  ms.output.connect(pre); pre.connect(direct); direct.connect(restorationSum);
  pre.connect(restorationHp); restorationHp.connect(restorationShaper); restorationShaper.connect(restorationGain); restorationGain.connect(restorationSum);

  const bufferDirect = ctx.createGain();
  const bufferShaper = ctx.createWaveShaper();
  const bufferGain = ctx.createGain(); bufferGain.gain.value = 0;
  const bufferSum = ctx.createGain();
  restorationSum.connect(bufferDirect); bufferDirect.connect(bufferSum);
  restorationSum.connect(bufferShaper); bufferShaper.connect(bufferGain); bufferGain.connect(bufferSum);

  const abDirect = ctx.createGain();
  const abShaper = ctx.createWaveShaper();
  const abGain = ctx.createGain(); abGain.gain.value = 0;
  const abSum = ctx.createGain();
  bufferSum.connect(abDirect); abDirect.connect(abSum);
  bufferSum.connect(abShaper); abShaper.connect(abGain); abGain.connect(abSum);

  // Keep the legacy node for status/backward compatibility, but do not place it in
  // the audible path. The downstream final limiter is stricter (-1 dB vs -0.5 dB)
  // and already provides safety; the extra compressor only added fixed look-ahead latency.
  const selfLimiter = ctx.createDynamicsCompressor();
  abSum.connect(processedGain); processedGain.connect(outputSum);
  const analyser = ctx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.72;
  const analyserSink = ctx.createGain(); analyserSink.gain.value = 0;
  pre.connect(analyser); analyser.connect(analyserSink); analyserSink.connect(ctx.destination);
  return { output:outputSum, stage:{ ms:ms.stage, bypassGain,processedGain,outputSum,pre,direct,restorationHp,restorationShaper,restorationGain,restorationSum,bufferDirect,bufferShaper,bufferGain,bufferSum,abDirect,abShaper,abGain,abSum,selfLimiter,analyser,analyserSink } };
}

function stopSelfDapMonitor({ resetDecision = true } = {}) {
  if (state.selfDapMonitorTimer) clearInterval(state.selfDapMonitorTimer);
  state.selfDapMonitorTimer = null;
  if (resetDecision) {
    state.selfDapBands = null; state.selfDapFreqData = null; state.selfDapRestorationActive = false;
    state.selfDapRestorationReason = "idle"; state.selfDapRestorationScore = 0;
    state.selfDapOnStreak = 0; state.selfDapOffStreak = 0; state.selfDapLastMonitorAtMs = 0;
  }
}

function updateSelfDapRestoration() {
  const ctx = state.context, stage = state.nodes?.selfDap;
  if (!ctx || !stage || !SelfDAP || !state.settings.selfDapEnabled || state.settings.selfDapStrength <= 0) return;
  const tickMs = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
  if (state.selfDapLastMonitorAtMs && tickMs - state.selfDapLastMonitorAtMs > 750) {
    state.selfDapLastMonitorAtMs = tickMs; state.selfDapWatchdogTrips += 1;
    state.selfDapRestorationActive = false; state.selfDapRestorationReason = "watchdog-gap"; state.selfDapRestorationScore = 0;
    state.selfDapOnStreak = 0; state.selfDapOffStreak = 0;
    smooth(stage.restorationGain.gain, 0, ctx.currentTime, 0.010);
    return;
  }
  state.selfDapLastMonitorAtMs = tickMs;
  if (!state.selfDapFreqData || state.selfDapFreqData.length !== stage.analyser.frequencyBinCount) {
    state.selfDapFreqData = new Float32Array(stage.analyser.frequencyBinCount);
  }
  const data = state.selfDapFreqData;
  stage.analyser.getFloatFrequencyData(data);
  const bands = SelfDAP.spectrumBands(data, ctx.sampleRate);
  const mode = state.settings.selfDapRestoration;
  let decision = SelfDAP.restorationDecision(mode, bands);

  // The source design targets a 14–20 kHz detector. Below 44.1 kHz sample rate, AUTO is not reliable.
  if (mode === "auto" && ctx.sampleRate < 44100) decision = { active:false, reason:"sample-rate-too-low", score:0 };

  let active = Boolean(decision.active);
  if (mode === "auto") {
    if (decision.reason === "low-signal" || decision.reason === "sample-rate-too-low") {
      state.selfDapOnStreak = 0; state.selfDapOffStreak = 0; active = false;
    } else if (decision.active) {
      state.selfDapOnStreak += 1; state.selfDapOffStreak = 0;
      active = state.selfDapRestorationActive || state.selfDapOnStreak >= 2;
    } else {
      state.selfDapOffStreak += 1; state.selfDapOnStreak = 0;
      active = state.selfDapRestorationActive && state.selfDapOffStreak < 3;
    }
  } else {
    state.selfDapOnStreak = 0; state.selfDapOffStreak = 0;
  }

  state.selfDapBands = bands;
  state.selfDapRestorationActive = active;
  state.selfDapRestorationReason = decision.reason || "unknown";
  state.selfDapRestorationScore = Number.isFinite(decision.score) ? decision.score : 0;
  const p = SelfDAP.profile(state.settings.selfDapStrength, state.settings.selfDapRestorationCutoffKhz);
  const target = active ? p.restorationWet : 0;
  smooth(stage.restorationGain.gain, target, ctx.currentTime, active ? 0.015 : 0.18);
}

function startSelfDapMonitor() {
  if (!state.settings.selfDapEnabled || state.settings.selfDapStrength <= 0 || !state.nodes?.selfDap) return;
  updateSelfDapRestoration();
  if (!state.selfDapMonitorTimer) state.selfDapMonitorTimer = setInterval(updateSelfDapRestoration, 125);
}

function applySettings(raw, { initial = false, revision = 0, replace = false } = {}) {
  const rev = Number.isFinite(Number(revision)) ? Number(revision) : 0;
  if (!initial && rev > 0 && rev <= state.lastSettingsRevision) {
    return { restartRequired:false, stale:true, applied:false, revision:state.lastSettingsRevision };
  }
  const previous = state.settings;
  if (!initial && state.djAutoMixActive && raw && Object.prototype.hasOwnProperty.call(raw, "djCrossfader")) stopDjAutoMix();
  const candidate = replace ? raw : { ...previous, ...(raw || {}) };
  const next = sanitizeSettings(candidate);
  const contextPolicy=state.contextPolicySettings||previous;
  if(state.context&&!state.contextPolicySettings)state.contextPolicySettings={hiResMode:contextPolicy.hiResMode,aiHiResEnabled:contextPolicy.aiHiResEnabled,spatialOutputTarget:contextPolicy.spatialOutputTarget};
  // FIX42: host rate/latency are fixed at 48 kHz interactive. These DSP toggles no longer
  // require tearing down the AudioContext; sink changes are handled by setSinkId where available.
  const restartRequired=false;
  state.contextRestartRequired=restartRequired;
  state.requestedHiRes=Boolean(next.hiResMode||next.aiHiResEnabled);
  state.settings = next;
  if (rev > 0) state.lastSettingsRevision = Math.max(state.lastSettingsRevision, rev);
  const { context: ctx, nodes } = state;
  if (!ctx || !nodes) return { restartRequired, stale:false, applied:true, revision:state.lastSettingsRevision };
  const now = ctx.currentTime;
  const presetChanged=!initial&&next.preset!==previous.preset;
  const changedKeys=Object.keys(next).filter(k=>next[k]!==previous[k]);
  const changedAny=(...keys)=>initial||keys.some(k=>changedKeys.includes(k));
  if(!initial&&changedKeys.length){
    state.settingsLastChangeAtMs=Date.now();
    state.settingsTransitionUntilMs=state.settingsLastChangeAtMs+1200;
    state.settingsTransitionCount++;
    state.settingsLastChangedKeys=changedKeys.slice(0,32);
  }
  if(presetChanged){state.presetDiagnostics={current:next.preset,previous:previous.preset,lastAppliedAtMs:Date.now(),applyCount:Number(state.presetDiagnostics?.applyCount||0)+1,changedKeys:changedKeys.slice(0,32),hiResRestart:next.hiResMode!==previous.hiResMode};}
  else if(state.presetDiagnostics)state.presetDiagnostics.current=next.preset;
  FilterSafety?.beginSource?.(ctx,presetChanged?`preset:${next.preset}`:"settings:update",{preset:next.preset,changedKeys:changedKeys.slice(0,24),revision:rev});
  try{
    applyLowCutRouting(nodes, next.lowCutHz, ctx, initial ? 0.02 : 0.08);
    smooth(nodes.bass.gain, next.bassDb, now,0.18,0.02);
    smooth(nodes.warmth.gain, next.warmthDb, now,0.18,0.02);
    if(nodes.clarityShadow){programMainClarityShadow(nodes.clarityShadow,next.clarityDb,ctx,{preset:next.preset,source:"settings"});state.seamEqAppliedDb=Number(next.clarityDb)||0;}else smooth(nodes.clarity.gain, next.clarityDb, now,0.18,0.02);
    smooth(nodes.air.gain, next.airDb, now,0.18,0.02);
  } finally { FilterSafety?.endSource?.(ctx); }

  const fill = spectralFillGains(next.spectralFill);
  smooth(nodes.fillBody.gain, fill.bodyDb, now);
  smooth(nodes.fillPresence.gain, fill.presenceDb, now);
  smooth(nodes.fillTop.gain, fill.topDb, now);

  smooth(nodes.detailGain.gain, detailMixGain(next.detail), now, 0.08);
  const reality = realityMixGains(next.reality);
  smooth(nodes.realityHarmGain.gain, reality.harmonic, now, 0.10);
  smooth(nodes.realityReflectionGain.gain, reality.reflection, now, 0.12);

  nodes.detailShaper.oversample = next.hiResMode ? "4x" : "2x";
  nodes.realityShaper.oversample = next.hiResMode ? "4x" : "2x";
  if (nodes.noiseNode?.port) nodes.noiseNode.port.postMessage({ strength: next.noiseReduction });
  if (nodes.sparkMonitor?.port) nodes.sparkMonitor.port.postMessage({ active: fastMonitorNeeded(next), fastEdge: Boolean(next.transientEdgeEnabled) });
  if (!next.seamNaturalizerEnabled) resetSeamNaturalizer(0.10);
  if (!next.transientValleyEnabled) resetTransientValley(0.08);
  if (!next.transientEdgeEnabled) resetTransientEdge(0.04);
  if (!next.voiceMaterialEnabled) resetVoiceMaterial(0.10);
  if (!next.orbitKeeperEnabled && state.orbitLevel !== 0) applyOrbitLevel(0, "disabled");
  // FIX68: Spark enhancement stays retired regardless of legacy persisted settings.
  state.sparkMakeupDb = 0; state.effectiveLevelDb = 0; state.sparkFallbackActive = false;
  resetSparkMakeup(0.06);
  if (!next.impactEnabled) resetImpactLiberation(0.07);

  applyWidth(nodes.widthMatrix, next.width, ctx, initial ? 6.0 : 1.2);

  if (nodes.selfDap && SelfDAP) {
    const sp = SelfDAP.profile(next.selfDapStrength, next.selfDapRestorationCutoffKhz);
    const enabled = Boolean(next.selfDapEnabled) && next.selfDapStrength > 0;
    smooth(nodes.selfDap.bypassGain.gain, enabled ? 0 : 1, now, initial ? 0.06 : 0.04);
    smooth(nodes.selfDap.processedGain.gain, enabled ? 1 : 0, now, initial ? 0.06 : 0.04);
    smooth(nodes.selfDap.pre.gain, dbToGain(enabled ? sp.preGainDb : 0), now, 0.10);
    if (nodes.selfDap.ms) {
      smooth(nodes.selfDap.ms.sideHpf.frequency, sp.sideHpfHz, now, 0.10);
      smooth(nodes.selfDap.ms.sideHpf.Q, webAudioResonanceDb(sp.sideHpfQ), now, 0.10);
      smooth(nodes.selfDap.ms.sideDelay.delayTime, enabled ? sp.sideDelaySeconds : 0, now, 0.10);
      smooth(nodes.selfDap.ms.sidePresence.frequency, sp.sidePresenceHz, now, 0.10);
      smooth(nodes.selfDap.ms.sidePresence.Q, sp.sidePresenceQ, now, 0.10);
      smooth(nodes.selfDap.ms.sidePresence.gain, enabled ? sp.sideGainDb : 0, now, initial ? 0.8 : 0.25);
    }
    smooth(nodes.selfDap.restorationHp.frequency, Math.min(sp.restorationCutoffHz, ctx.sampleRate * 0.42), now, 0.10);
    const selfShapeChanged = initial || next.selfDapStrength !== previous.selfDapStrength || next.hiResMode !== previous.hiResMode;
    if (selfShapeChanged) {
      nodes.selfDap.restorationShaper.curve = makeSoftSaturationCurve(4096, sp.restorationDrive);
      nodes.selfDap.bufferShaper.curve = makeSoftSaturationCurve(4096, sp.bufferDrive);
      nodes.selfDap.abShaper.curve = makeSoftSaturationCurve(4096, sp.abDrive);
      const oversample = next.hiResMode ? "4x" : "2x";
      nodes.selfDap.restorationShaper.oversample = oversample;
      nodes.selfDap.bufferShaper.oversample = oversample;
      nodes.selfDap.abShaper.oversample = oversample;
    }
    smooth(nodes.selfDap.bufferDirect.gain, enabled ? Math.max(0.96, 1 - sp.bufferHarmonic) : 1, now, 0.10);
    smooth(nodes.selfDap.bufferGain.gain, enabled ? sp.bufferHarmonic : 0, now, 0.10);
    smooth(nodes.selfDap.abDirect.gain, enabled ? Math.max(0.95, 1 - sp.abHarmonic) : 1, now, 0.10);
    smooth(nodes.selfDap.abGain.gain, enabled ? sp.abHarmonic : 0, now, 0.10);
    smooth(nodes.selfDap.selfLimiter.threshold, enabled ? sp.limiterThresholdDb : 0, now);
    smooth(nodes.selfDap.selfLimiter.knee, enabled ? 0 : 0, now);
    smooth(nodes.selfDap.selfLimiter.ratio, enabled ? 20 : 1, now);
    smooth(nodes.selfDap.selfLimiter.attack, enabled ? sp.limiterAttackSeconds : 0.003, now);
    smooth(nodes.selfDap.selfLimiter.release, enabled ? sp.limiterReleaseSeconds : 0.05, now);
    const selfMonitorRelevant = initial || enabled !== Boolean(previous.selfDapEnabled) ||
      next.selfDapStrength !== previous.selfDapStrength || next.selfDapRestoration !== previous.selfDapRestoration ||
      next.selfDapRestorationCutoffKhz !== previous.selfDapRestorationCutoffKhz;
    if (enabled) {
      if (!state.selfDapMonitorTimer) startSelfDapMonitor();
      else if (selfMonitorRelevant) updateSelfDapRestoration();
    } else { stopSelfDapMonitor(); smooth(nodes.selfDap.restorationGain.gain, 0, now, 0.08); }
  }

  if (nodes.perspective) {
    const pp = perspectiveProfile(next.perspectiveEnabled, next.perspectiveDepth);
    smooth(nodes.perspective.direct.gain, dbToGain(pp.directDb), now, 0.12);
    smooth(nodes.perspective.ambientHp.frequency, pp.highpassHz, now, 0.12);
    smooth(nodes.perspective.ambientLp.frequency, Math.min(pp.lowpassHz, ctx.sampleRate * 0.44), now, 0.12);
    smooth(nodes.perspective.ambientDelay.delayTime, pp.predelaySeconds, now, 0.16);
    smooth(nodes.perspective.wet.gain, pp.wet, now, 0.18);
  }

  const dap = dapProfile(next.dapMode, next.dapStrength);
  smooth(nodes.dapPre.gain, dbToGain(dap.preDb), now, 0.10);
  smooth(nodes.dapLow.gain, dap.lowDb, now, 0.12);
  smooth(nodes.dapHigh.gain, dap.highDb, now, 0.12);
  smooth(nodes.dapDirect.gain, Math.max(0.88, 1 - dap.harmonic), now, 0.10);
  smooth(nodes.dapHarmGain.gain, dap.harmonic, now, 0.10);
  const dapShapeChanged = initial || next.dapMode !== previous.dapMode || next.dapStrength !== previous.dapStrength || next.hiResMode !== previous.hiResMode;
  if (dapShapeChanged) {
    nodes.dapShaper.curve = makeSoftSaturationCurve(4096, dap.drive);
    nodes.dapShaper.oversample = next.hiResMode ? "4x" : "2x";
  }
  applyDapCrossfeed(nodes.dapCrossfeed, dap.crossfeed, ctx, 0.18);

  // FIX9: apply AI state before the DAC stage so DAC BWE routing follows the live stage,
  // not a potentially stale canonical flag during restart/deferred-setting transitions.
  if (nodes.aiHiRes && AiHiRes?.apply) AiHiRes.apply(nodes.aiHiRes, next);
  if (nodes.orReality && OrReality?.apply) OrReality.apply(nodes.orReality, next);
  YurikaAnalogCut.apply(nodes.analogCut, next);
  AudioModules.applyCartridgeStage(nodes.cartridge, next, ctx);
  AudioModules.applyDacMatrixStage(nodes.dacMatrix, next, ctx, initial, { aiHiResEnabled:Boolean(nodes.aiHiRes?.enabled) });
  AudioModules.applyRoomStage(nodes.room, next, ctx);
  AudioModules.applyIntegrityStage(nodes.integrity, next, ctx);
  const atomicRelated=changedKeys.some(k=>k.startsWith("atomic")||["hrtfProfile","hrtfAmount","spatialDeviceProfile","spatialOutputTarget","deviceProfile","headphoneCorrectionEnabled"].includes(k));
  const headphoneRelated=changedKeys.some(k=>k.startsWith("headphone")||k.startsWith("hrtf")||["deviceProfile","spatialOutputTarget","spatialEnabled","atomicEnabled"].includes(k));
  const spatialRelated=changedKeys.some(k=>k.startsWith("spatial")||k.startsWith("hrtf")||["deviceProfile","atomicEnabled","headphoneCorrectionEnabled"].includes(k));
  if(nodes.atomicSphere&&AtomicSphere&&(initial||atomicRelated))AtomicSphere.apply(nodes.atomicSphere,next,{safetyBypass:state.safetyFaultLatched});
  if(initial||headphoneRelated)applyHrtfAndHeadphone(next, initial, previous);
  if(initial||changedAny("spatialOutputTarget","headphoneOutputDeviceId","deviceProfile"))void applyOutputSink(next, previous, initial);
  if(initial||spatialRelated)applySpatialLayer(initial, previous);
  if (nodes.stemSeparator && StemSeparator?.apply) StemSeparator.apply(nodes.stemSeparator, next);
  if (nodes.realityResolution && RealityResolution?.apply) RealityResolution.apply(nodes.realityResolution, next);
  const hallRelated=changedKeys.some(k=>k.startsWith("concertHall")||k.startsWith("aiHiRes")||["deviceProfile","spatialOutputTarget"].includes(k));
  if (nodes.concertHall && ConcertHall?.apply && (initial||hallRelated)) {
    ConcertHall.apply(nodes.concertHall, next, state.spatialResolved, {initial});
    if (!initial) applyAiConcertAdaptation(true);
  }
  applyStereoRecovery(nodes.densityStereoRecovery, next, ctx, initial ? 0.35 : 0.18);
  if (nodes.virtualAmp && VirtualAmp?.apply) VirtualAmp.apply(nodes.virtualAmp, next);
  if (!next.reflectionCharacterEnabled) resetReflectionCharacter(0.08); else applyReflectionCharacter({pulse:state.sparkPulse,speechRatio:state.seamSpeechRatio});
  applyAvSync();
  if (nodes.spatialMetrics?.port) { const blocks=AdaptiveV28?.spatialReportBlocks?.(ctx.sampleRate,state.cpuProfile?.spatialReportMs||80,128)||24; nodes.spatialMetrics.port.postMessage({active:Boolean(next.spatialTelemetryEnabled),reportEveryBlocks:blocks,maxLagMs:1.2}); }
  AudioModules.applyDecks(state.deckNodes, next, ctx);

  // FIX68: AUTO LEVEL is a detached compatibility node only; keep it pinned to unity.
  if (nodes.autoLevel) {
    state.autoLevelDb = 0; state.autoLevelMeasuredDbfs = null; state.autoLevelRmsEma = null;
    commitEffectiveLevelGain({ seconds: 0.05, force:true });
  }

  if (nodes.adaptiveTrim && !next.adaptiveSafetyEnabled && state.adaptiveTrimDb !== 0) {
    state.adaptiveTrimDb = 0;
    smooth(nodes.adaptiveTrim.gain, 1, now, 0.5);
  }

  if (sceneRuntimeNeeded(next)) {
    if (!state.sceneMonitorTimer) startSceneMonitor();
    else sceneTick();
  } else {
    stopSceneMonitor();
    state.sceneRuntime = null;
    resetSparkMakeup(0.06);
    resetImpactLiberation(0.07);
  }

  const comp = compressorBaseProfile(next);
  const compressorEnabled = Boolean(next.compressor);
  if (nodes.compressorBypass && nodes.compressorProcessed) {
    smooth(nodes.compressorBypass.gain, compressorEnabled ? 0 : 1, now, initial ? 0.02 : 0.03);
    smooth(nodes.compressorProcessed.gain, compressorEnabled ? 1 : 0, now, initial ? 0.02 : 0.03);
  }
  smooth(nodes.compressor.threshold, comp.threshold, now);
  smooth(nodes.compressor.knee, comp.knee, now);
  smooth(nodes.compressor.ratio, comp.ratio, now);
  smooth(nodes.compressor.attack, comp.attack, now);
  smooth(nodes.compressor.release, comp.release, now);
  if (!next.impactEnabled) resetImpactLiberation(0.07);

  smooth(nodes.output.gain, dbToGain(computeEffectiveOutputDb(next)), now);
  smooth(nodes.limiter.threshold, -1.0, now);
  smooth(nodes.limiter.knee, 0, now);
  smooth(nodes.limiter.ratio, 20, now);
  smooth(nodes.limiter.attack, 0.003, now);
  smooth(nodes.limiter.release, 0.10, now);
  nodes.phrase?.noteSettings();
  return { restartRequired, stale:false, applied:true, revision:state.lastSettingsRevision };
}

async function stop() {
  state.nodes?.phrase?.dispose();
  state.qualityMeterControl?.disable?.();
  state.orQualityMeterControl?.disable?.();
  if(state.startupHandoffTimer){clearTimeout(state.startupHandoffTimer);state.startupHandoffTimer=null;}
  stopSelfDapMonitor();
  stopSafetyMonitor();
  stopOrbitKeeperMonitor();
  stopAutoLevelMonitor();
  stopSceneMonitor();
  stopDjAutoMix();
  removeSpatialDeviceMonitoring();
  if(state.nodes?.atomicSphere&&AtomicSphere)AtomicSphere.dispose(state.nodes.atomicSphere);
  if (state.nodes?.spatial3d && SpatialEngine) { try { SpatialEngine.dispose(state.nodes.spatial3d); } catch {} }
  if (state.nodes?.concertHall && ConcertHall) { try { ConcertHall.dispose(state.nodes.concertHall); } catch {} }
  const preserved = { ...state.settings, enabled: false };
  if(state.context)FilterSafety?.disposeContext(state.context);
  if (state.context && state.context.state !== "closed" && state.nodes?.masterSafety) {
    try { smooth(state.nodes.masterSafety.gain, 0, state.context.currentTime, 0.035); await new Promise((resolve) => setTimeout(resolve, 45)); } catch {}
  }
  const seen = new Set();
  for (const stream of [state.stream, state.streams?.A, state.streams?.B, state.streams?.external, ...Object.values(state.tabSessions||{}).map(x=>x?.stream)]) {
    if (!stream || seen.has(stream)) continue; seen.add(stream);
    for (const track of stream.getTracks()) { try { track.stop(); } catch {} }
  }
  if (state.context && state.context.state !== "closed") { try { await state.context.close(); } catch {} }
  state = freshState(preserved, state.lastSettingsRevision);
  return { ok: true, active: false };
}

function beginStartupHandoff(ctx,source,bootstrapGain,startupGain,inputMode) {
  const core=globalThis.YurikaAtomicCore,atomic=state.nodes?.atomicSphere;
  const frames=(atomic?.enabled&&core?(core.transportDelay?core.transportDelay(ctx.sampleRate):core.WET_DELAY):0)+
    Number(atomic?.fir?.groupDelayFrames||0)+Number(state.nodes?.outputGuard?.algorithmicLatencyFrames||0);
  // Extra priming time covers native compressor/lookahead/filter startup. This
  // delays only the handoff; it adds no steady-state delay to the DSP lane.
  const warmSeconds=frames/ctx.sampleRate+(Number(state.avSyncAppliedDelayMs)||0)/1000+.025;
  const now=ctx.currentTime,readyAt=now+warmSeconds,doneAt=readyAt+.050;
  startupGain.gain.cancelScheduledValues(now);startupGain.gain.setValueAtTime(0,now);
  startupGain.gain.setValueAtTime(0,readyAt);startupGain.gain.linearRampToValueAtTime(1,doneAt);
  if(inputMode==="tab") {
    bootstrapGain.gain.cancelScheduledValues(now);bootstrapGain.gain.setValueAtTime(1,now);
    bootstrapGain.gain.setValueAtTime(1,readyAt);bootstrapGain.gain.linearRampToValueAtTime(0,doneAt);
  }
  state.startupHandoff={phase:"priming",warmupMs:warmSeconds*1000,readyAtSeconds:readyAt,completeAtSeconds:doneAt};
  const finish=()=>{
    if(state.context!==ctx||ctx.state==="closed")return;
    // A wall-clock timer may fire while the context is suspended/interrupted.
    // Retire the direct lane only after audio-clock gain automation has finished.
    if(ctx.currentTime<doneAt||ctx.state!=="running") {
      state.startupHandoff.phase=ctx.currentTime<readyAt?"priming":"crossfade";
      state.startupHandoffTimer=setTimeout(finish,40);return;
    }
    if(inputMode==="tab") {try{source.disconnect(bootstrapGain);}catch{}try{bootstrapGain.disconnect();}catch{}}
    state.startupHandoff.phase="complete";state.startupHandoffTimer=null;
  };
  state.startupHandoffTimer=setTimeout(finish,Math.ceil((doneAt-now)*1000)+10);
}

async function start({ tabId, streamId, settings, revision = 0, deck = "A", mediaStream = null, inputMode = "tab", streamIssuedAtMs = 0, captureAttempt = 1 }) {
  const safeDeck = deck === "B" ? "B" : "A";
  if (!mediaStream && (!Number.isInteger(tabId) || tabId < 0 || typeof streamId !== "string" || !streamId)) {
    return { ok: false, error: "invalid start request" };
  }

  // FIX36: tabCapture stream IDs are one-shot and expire after a few seconds. Consume the
  // fresh ID before *any* potentially slow teardown or DSP construction. The previous draft
  // still awaited stop() first, leaving an avoidable expiry window on a busy 96 kHz graph.
  const nextSettings = sanitizeSettings({ ...settings, enabled: true });
  let acquiredStream = mediaStream || null, acquiredContext = null;
  let captureDiag = null;
  let ownsState=false;
  try {
    if (!mediaStream) {
      captureDiag={stage:"consume-stream-id",attempt:Number(captureAttempt)||1,streamIssuedAtMs:Number(streamIssuedAtMs)||0,
        streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):null,lastError:null,lastErrorName:null,lastSuccessAtMs:0};
      acquiredStream = await navigator.mediaDevices.getUserMedia({
        audio: { mandatory: { chromeMediaSource: "tab", chromeMediaSourceId: streamId } },
        video: false
      });
      captureDiag={...captureDiag,stage:"stream-consumed",streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):null,lastSuccessAtMs:Date.now()};
    }

    // Only after the one-shot stream has become a real MediaStream do we retire an old graph.
    // acquiredStream is not yet owned by state, so stop() cannot accidentally stop it.
    await stop();
    ownsState=true;
    state.settings = nextSettings;
    state.contextPolicySettings={hiResMode:nextSettings.hiResMode,aiHiResEnabled:nextSettings.aiHiResEnabled,spatialOutputTarget:nextSettings.spatialOutputTarget};
    if (captureDiag) state.captureDiagnostics={...captureDiag};
    if (Number.isFinite(Number(revision)) && Number(revision) > 0) state.lastSettingsRevision = Math.max(state.lastSettingsRevision, Number(revision));
    state.requestedHiRes = Boolean(state.settings.hiResMode || state.settings.aiHiResEnabled);

    const stream = acquiredStream;
    if(captureDiag)captureDiag={...captureDiag,stage:"build-dsp"};
    // Only after the one-shot ID has been consumed do we construct the heavy render graph.
    const ctx = acquiredContext = await createContext(state.settings);
    if (ctx.state !== "running") { try { await ctx.resume(); } catch {} }
    const audioTrack = stream.getAudioTracks()[0];
    const channelCount = Number(audioTrack?.getSettings?.().channelCount) || 2;
    // The bus can later acquire a stereo tab/deck. A mono first stream must not
    // permanently force AI/stem/R5 inserts to downmix every later source.
    const processingChannels = 2;
    if (ctx.state !== "running") await ctx.resume();

    const source = ctx.createMediaStreamSource(stream);
    // tabCapture silences the tab's normal output as soon as the MediaStream is consumed.
    // Keep a temporary direct lane alive while the worklets/WASM/DSP graph are constructed.
    const bootstrapGain = ctx.createGain(); bootstrapGain.gain.value = inputMode === "tab" ? 1 : 0;
    if (inputMode === "tab") { source.connect(bootstrapGain); bootstrapGain.connect(ctx.destination); }
    const inputBus = ctx.createGain();
    if (inputMode === "tab") {
      const branch=AudioModules.createSessionBranch(ctx,source,inputBus);
      state.tabSessions[String(tabId)]={tabId,stream,source,branch};
    } else {
      const deckBranch = AudioModules.createDeckBranch(ctx, source, inputBus);
      state.deckNodes[safeDeck] = deckBranch;
      if (inputMode === "external") state.streams.external = stream; else { state.streams[safeDeck] = stream; state.deckTabIds[safeDeck] = tabId; }
    }
    const aiHiRes = AiHiRes?.createStage
      ? await AiHiRes.createStage(ctx, inputBus, processingChannels, state.settings)
      : (() => { const bypass=ctx.createGain(); inputBus.connect(bypass); return {output:bypass,stage:{available:false,backend:"bypass",error:"ai-hires-module-unavailable",enabled:Boolean(state.settings.aiHiResEnabled)}}; })();
    const orReality=OrReality?await OrReality.createStage(ctx,aiHiRes.output,state.settings):{output:aiHiRes.output,stage:null};
    const analogCut = await YurikaAnalogCut.createStage(ctx, orReality.output, state.settings);
    const cartridge = AudioModules.createCartridgeStage(ctx, analogCut.output);
    const noise = await createNoiseNode(ctx);
    const lowCut = createFilter(ctx, "highpass", 35, 0, 0.7);
    const lowCutBypass = ctx.createGain(); lowCutBypass.gain.value = 1;
    const lowCutProcessed = ctx.createGain(); lowCutProcessed.gain.value = 0;
    const lowCutSum = ctx.createGain();
    const bass = createFilter(ctx, "lowshelf", 95);
    const warmth = createFilter(ctx, "peaking", 280, 0, 0.8);
    const clarityShadow = createMainClarityShadowStage(ctx, warmth);
    const clarity = clarityShadow.stage.filter;
    const air = createFilter(ctx, "highshelf", 8500);
    const fillBody = createFilter(ctx, "lowshelf", 65);
    const fillPresence = createFilter(ctx, "peaking", 1200, 0, 0.65);
    const fillTop = createFilter(ctx, "highshelf", 10500);
    FilterSafety?.tag?.(lowCut,"main:low-cut");FilterSafety?.tag?.(bass,"main:bass");FilterSafety?.tag?.(warmth,"main:warmth");FilterSafety?.tag?.(air,"main:air");
    FilterSafety?.tag?.(fillBody,"main:fill-body");FilterSafety?.tag?.(fillPresence,"main:fill-presence");FilterSafety?.tag?.(fillTop,"main:fill-top");
    const mixBus = ctx.createGain();
    // One shared side-chain analyser feeds Scene Dynamics / transient telemetry without lengthening the audible DSP path.
    const sharedAnalyser = ctx.createAnalyser(); sharedAnalyser.fftSize = 2048; sharedAnalyser.smoothingTimeConstant = 0.58;
    const sparkMonitor = await createSparkMonitorNode(ctx);
    const spatialMetrics = await createSpatialMetricsNode(ctx);
    const sceneSink = ctx.createGain(); sceneSink.gain.value = 0;
    sharedAnalyser.connect(sceneSink); sparkMonitor.node.connect(sceneSink); spatialMetrics.node.connect(sceneSink); sceneSink.connect(ctx.destination);

    const detailHighpass = createFilter(ctx, "highpass", 1800, 0, 0.65); FilterSafety?.tag?.(detailHighpass,"main:detail-HPF");
    const detailShaper = ctx.createWaveShaper();
    detailShaper.curve = makeSoftSaturationCurve(4096, 1.45);
    const detailGain = ctx.createGain(); detailGain.gain.value = 0;

    const realityShaper = ctx.createWaveShaper();
    realityShaper.curve = makeSoftSaturationCurve(4096, 1.15);
    const realityHarmGain = ctx.createGain(); realityHarmGain.gain.value = 0;
    const convolver = ctx.createConvolver(); convolver.normalize = false; convolver.buffer = createEarlyReflectionBuffer(ctx);
    const realityReflectionGain = ctx.createGain(); realityReflectionGain.gain.value = 0;

    cartridge.output.connect(noise.input);
    noise.output.connect(lowCutBypass); lowCutBypass.connect(lowCutSum);
    noise.output.connect(lowCut); lowCut.connect(lowCutProcessed); lowCutProcessed.connect(lowCutSum);
    lowCutSum.connect(bass); bass.connect(warmth); clarityShadow.output.connect(air);
    air.connect(fillBody); fillBody.connect(fillPresence); fillPresence.connect(fillTop);
    fillTop.connect(mixBus);
    fillTop.connect(detailHighpass); detailHighpass.connect(detailShaper); detailShaper.connect(detailGain); detailGain.connect(mixBus);
    fillTop.connect(realityShaper); realityShaper.connect(realityHarmGain); realityHarmGain.connect(mixBus);
    fillTop.connect(convolver); convolver.connect(realityReflectionGain); realityReflectionGain.connect(mixBus);

    const stemSeparator = StemSeparator?.createStage
      ? await StemSeparator.createStage(ctx, mixBus, processingChannels, state.settings)
      : (() => { const bypass=ctx.createGain(); mixBus.connect(bypass); return {output:bypass,stage:{available:false,backend:"bypass",error:"stem-separator-module-unavailable",enabled:Boolean(state.settings.stemSeparationEnabled)}}; })();
    const realityResolution = RealityResolution?.createStage
      ? await RealityResolution.createStage(ctx, stemSeparator.output, processingChannels, state.settings)
      : (() => { const bypass=ctx.createGain(); stemSeparator.output.connect(bypass); return {output:bypass,stage:{available:false,backend:"bypass",error:"r5-reality-module-unavailable",enabled:Boolean(state.settings.r5RealityEnabled)}}; })();
    const voiceMaterial = createVoiceMaterialStage(ctx, realityResolution.output);
    const selfDap = createSelfDapStage(ctx, voiceMaterial.output, processingChannels);
    const width = createWidthMatrix(ctx, selfDap.output, processingChannels);
    const perspective = createPerspectiveStage(ctx, width.output);

    // Virtual DAP output stage: bounded tonal tilt + subtle harmonic output + low-band crossfeed.
    // This is a browser DSP stage, not an OS virtual audio driver or a hardware DAC emulator.
    const dacMatrix = AudioModules.createDacMatrixStage(ctx, perspective.output);
    const dapPre = ctx.createGain();
    const dapLow = createFilter(ctx, "lowshelf", 120);
    const dapHigh = createFilter(ctx, "highshelf", 12000);
    FilterSafety?.tag?.(dapLow,"dap:low-shelf");FilterSafety?.tag?.(dapHigh,"dap:high-shelf");
    const dapDirect = ctx.createGain();
    const dapShaper = ctx.createWaveShaper();
    dapShaper.curve = makeSoftSaturationCurve(4096, 1.05);
    const dapHarmGain = ctx.createGain(); dapHarmGain.gain.value = 0;
    const dapSum = ctx.createGain();
    dacMatrix.output.connect(dapPre); dapPre.connect(dapLow); dapLow.connect(dapHigh);
    dapHigh.connect(dapDirect); dapDirect.connect(dapSum);
    dapHigh.connect(dapShaper); dapShaper.connect(dapHarmGain); dapHarmGain.connect(dapSum);
    const dapCross = createDapCrossfeed(ctx, dapSum, processingChannels);
    const room = AudioModules.createRoomStage(ctx, dapCross.output);
    const integrity = await AudioModules.createIntegrityStage(ctx, room.output);
    const hrtf = createHrtfStage(ctx, integrity.output, processingChannels);
    const headphoneCorrection = createHeadphoneCorrectionStage(ctx, hrtf.output,"pre-atomic-headphone");
    headphoneCorrection.output.connect(spatialMetrics.node);
    const reflectionCharacter = createReflectionCharacterStage(ctx, headphoneCorrection.output);

    const compressor = ctx.createDynamicsCompressor();
    const compressorBypass = ctx.createGain(); compressorBypass.gain.value = 1;
    const compressorProcessed = ctx.createGain(); compressorProcessed.gain.value = 0;
    const compressorSum = ctx.createGain();
    // Impact Liberation: monitor-controlled parallel transient lane. It bypasses only the broad compressor,
    // stays out of the audible path at gain=0, and rejoins before Output/AutoLevel/Safety/Limiter.
    const impactHighpass = createFilter(ctx, "highpass", 1400, 0, 0.68);
    const impactLowpass = createFilter(ctx, "lowpass", 9000, 0, 0.70);
    FilterSafety?.tag?.(impactHighpass,"transient-impact:HPF");FilterSafety?.tag?.(impactLowpass,"transient-impact:LPF");
    const impactGain = ctx.createGain(); impactGain.gain.value = 0;
    const edgeAccentBand = createFilter(ctx, "bandpass", 4800, 0, 0.88); FilterSafety?.tag?.(edgeAccentBand,"transient-edge:bandpass");
    const edgeAccentShaper = ctx.createWaveShaper(); edgeAccentShaper.curve = makeSoftSaturationCurve(2048, 1.12);
    const edgeAccentGain = ctx.createGain(); edgeAccentGain.gain.value = 0;
    const output = ctx.createGain();
    // v2.6 Transient Valley is a unity GainNode at rest. It adds no look-ahead or fixed delay.
    const transientValley = ctx.createGain(); transientValley.gain.value = 1;
    const spatial3d = SpatialEngine?.createStage ? SpatialEngine.createStage(ctx, transientValley, processingChannels) : { output:transientValley, stage:null };
    const concertHall = ConcertHall?.createStage ? await ConcertHall.createStage(ctx, spatial3d.output) : { output:spatial3d.output, stage:null };
    const autoLevel = ctx.createGain(); autoLevel.gain.value = 1;
    const adaptiveTrim = ctx.createGain(); adaptiveTrim.gain.value = 1;
    // FIX18: contain any upstream native-DSP NaN immediately before Virtual Amp.
    // Healthy samples remain bit-for-bit on the processed lane; malformed samples
    // borrow the clean captured sample instead of poisoning recursive downstream DSP.
    const preAmpFiniteGuard = await createFiniteFallbackStage(ctx, adaptiveTrim, inputBus);
    const virtualAmp = VirtualAmp?.createStage
      ? await VirtualAmp.createStage(ctx, preAmpFiniteGuard.output, processingChannels, state.settings)
      : (() => { const bypass=ctx.createGain(); preAmpFiniteGuard.output.connect(bypass); return {output:bypass,stage:{available:false,backend:"bypass",error:"virtual-amp-module-unavailable",requestedEnabled:Boolean(state.settings.virtualAmpEnabled),effectiveEnabled:false}}; })();
    const limiter = ctx.createDynamicsCompressor();
    // FIX10: place the calibrated M/S recovery after VirtualAmp + Limiter so the requested
    // Side restoration survives the complete processed path. Safety bypass remains untouched.
    const densityStereoRecovery = createWidthMatrix(ctx, limiter, processingChannels);
    const safetyMeter = await createSafetyMeterNode(ctx);
    // Prime the transport/FIR/lookahead from live audio. The final startup gate
    // holds audible DSP until its buffers contain data.
    const masterSafety = ctx.createGain(); masterSafety.gain.value = 1;
    const safetyBypass = ctx.createGain(); safetyBypass.gain.value = 0;
    const finalSafetySum = ctx.createGain();
    const atomicSphere=AtomicSphere?await AtomicSphere.createStage(ctx,masterSafety,()=>{if(state.context===ctx&&state.nodes){applyHrtfAndHeadphone(state.settings);applySpatialLayer();applyAvSync();}}):{output:masterSafety,stage:null};
    if(atomicSphere.stage)atomicSphere.stage.onTransitionEvent=event=>{if(state.context===ctx)noteAtomicTransitionForArbiter(event);};
    const finalHeadphoneCorrection=createHeadphoneCorrectionStage(ctx,atomicSphere.output,"post-atomic-headphone");
    const finalCorrectionDry=ctx.createGain(),finalCorrectionWet=ctx.createGain();finalCorrectionDry.gain.value=1;finalCorrectionWet.gain.value=0;
    atomicSphere.output.connect(finalCorrectionDry);finalCorrectionDry.connect(finalSafetySum);
    finalHeadphoneCorrection.output.connect(finalCorrectionWet);finalCorrectionWet.connect(finalSafetySum);
    finalHeadphoneCorrection.stage.dry=finalCorrectionDry;finalHeadphoneCorrection.stage.wet=finalCorrectionWet;
    headphoneCorrection.output.connect(compressorBypass); compressorBypass.connect(compressorSum);
    headphoneCorrection.output.connect(compressor); compressor.connect(compressorProcessed); compressorProcessed.connect(compressorSum);
    compressorSum.connect(output);
    headphoneCorrection.output.connect(impactHighpass); impactHighpass.connect(impactLowpass); impactLowpass.connect(impactGain); impactGain.connect(output);
    headphoneCorrection.output.connect(edgeAccentBand); edgeAccentBand.connect(edgeAccentShaper); edgeAccentShaper.connect(edgeAccentGain); edgeAccentGain.connect(output);
    reflectionCharacter.output.connect(output);
    output.connect(transientValley);
    transientValley.connect(sharedAnalyser); transientValley.connect(sparkMonitor.node); concertHall.output.connect(adaptiveTrim); virtualAmp.output.connect(limiter); densityStereoRecovery.output.connect(safetyMeter.node); safetyMeter.node.connect(masterSafety); inputBus.connect(safetyBypass); safetyBypass.connect(finalSafetySum);
    const outputGuard = OutputGuard ? await OutputGuard.createStage(ctx,finalSafetySum,applyAvSync) : {output:finalSafetySum,stage:null};
    const criticalStagePairs=[["Captured input",inputBus],["Virtual Amp input (upstream DSP)",preAmpFiniteGuard.output],["Virtual Amp output",virtualAmp.output],["Limiter output",limiter],["Stereo Recovery output",densityStereoRecovery.output],["Atomic Sphere input",masterSafety],["Final FIR/IIR output",finalHeadphoneCorrection.output],["Final guard input",finalSafetySum],["Final output",outputGuard.output]];
    const deepStagePairs=[
      ["AI Hi-Res output",aiHiRes.output],["OR Reality output",orReality.output],["Noise suppressor output",noise.output],["Main EQ output",fillTop],["Main enhancement mix",mixBus],["5-Stem output",stemSeparator.output],
      ["R5 Reality output",realityResolution.output],["Voice Material output",voiceMaterial.output],["Self-DAP output",selfDap.output],["Width output",width.output],["Perspective output",perspective.output],
      ["DAC Matrix output",dacMatrix.output],["DAP crossfeed output",dapCross.output],["Room output",room.output],["Integrity output",integrity.output],["Pre-Atomic HRTF output",hrtf.output],
      ["Pre-Atomic headphone correction",headphoneCorrection.output],["Transient/reflection sum",output],["Transient Valley output",transientValley],["Standard Spatial output",spatial3d.output],["Concert Hall output",concertHall.output],
      ["Adaptive Trim output",adaptiveTrim]
    ];
    const stageMeter=await createDspStageMeter(ctx,criticalStagePairs.map(x=>x[1]),sceneSink,criticalStagePairs.map(x=>x[0]),{sparseScan:true,sampleStride:128,stateKey:"stageMeter",deferred:true});
    const deepStageMeter=await createDspStageMeter(ctx,deepStagePairs.map(x=>x[1]),sceneSink,deepStagePairs.map(x=>x[0]),{sparseScan:true,sampleStride:128,stateKey:"deepStageMeter",deferred:true});
    const safetyIoMeters=createSafetyIoMeters(ctx,inputBus,outputGuard.output,sceneSink);
    const avSync=createAvSyncStage(ctx,outputGuard.output);
    const startupGain=ctx.createGain();startupGain.gain.value=0;avSync.output.connect(startupGain);const liveMonitor=ctx.createGain(), monitorOutput=ctx.createGain();
    startupGain.connect(liveMonitor);liveMonitor.connect(monitorOutput);monitorOutput.connect(ctx.destination);
    const atomicQualityPairs=atomicSphere.stage?.node?[["Atomic direct (delayed, pre-CTC)",atomicSphere.stage.node,1],["Atomic reflection wet (pre-CTC)",atomicSphere.stage.node,2]]:[];
    const qualityPairs=[...criticalStagePairs,...deepStagePairs,...atomicQualityPairs,
      ["AV sync output",avSync.output],
      ["Playback feed (after AV sync / startup)",monitorOutput]
    ];
    const qualityMeter=await createFinalQualityMeter(ctx,qualityPairs,sceneSink);
    // FIX74: opt-in OR-only 2-input full-rate measurement. Avoid loading 35-channel observer.
    const orQualityMeter=await createFinalQualityMeter(ctx,[["OR Reality input (AI Hi-Res output)",aiHiRes.output],["OR Reality output",orReality.output]],sceneSink,"or");

    const phrase=YurikaOrPhrase.create(ctx,{source:[orReality.stage?.base,orReality.output],
      or:[aiHiRes.output,orReality.output],full:[inputBus,startupGain]},sceneSink,liveMonitor,monitorOutput,(includeFull=false)=>{
      const s=state.settings,o=OrReality?.snapshot(orReality.stage);
      const settings={preset:s.preset,orRealityEnabled:s.orRealityEnabled,orRealityAmount:s.orRealityAmount,
        orSourceMode:s.orSourceMode,orSourceTone:s.orSourceTone,orSourceStrength:s.orSourceStrength,orMouthFilm:s.orMouthFilm,
        avSyncMs:state.avSyncAppliedDelayMs??0,handoff:state.startupHandoff?.phase??null,sourceAvailable:!!o?.source?.available,
        safetyBypass:!!state.safetyFaultLatched};
      return {revision:state.lastSettingsRevision,settings,signature:JSON.stringify(settings),
        fullSettings:includeFull?{...s}:undefined,modelRuntime:o?.source?.runtime??null};
    });
    state.tabId = tabId; state.stream = stream; state.context = ctx; state.source = source; state.inputMode = inputMode; state.externalActive = inputMode === "external";
    state.nodes = {
      atomicSphere:atomicSphere.stage,orReality:orReality.stage,finalHeadphoneCorrection:finalHeadphoneCorrection.stage,stageMeter:stageMeter.node,deepStageMeter:deepStageMeter.node,qualityMeter:qualityMeter.node,orQualityMeter:orQualityMeter.node,
      inputBus, phrase, analogCut, aiHiRes: aiHiRes.stage, cartridge: cartridge.stage, noiseNode: noise.node, noiseStage:noise, lowCut, lowCutBypass, lowCutProcessed, lowCutSum, bass, warmth, clarity, clarityShadow:clarityShadow.stage, air, fillBody, fillPresence, fillTop,
      detailHighpass, detailShaper, detailGain, realityShaper, realityHarmGain, convolver,
      realityReflectionGain, mixBus, stemSeparator:stemSeparator.stage, realityResolution:realityResolution.stage, voiceMaterial: voiceMaterial.stage, selfDap: selfDap.stage, widthMatrix: width.matrix, perspective: perspective.stage,
      dacMatrix: dacMatrix.stage, dapPre, dapLow, dapHigh, dapDirect, dapShaper, dapHarmGain, dapSum, dapCrossfeed: dapCross.matrix,
      room: room.stage, integrity: integrity.stage, hrtf: hrtf.stage, headphoneCorrection:headphoneCorrection.stage, reflectionCharacter:reflectionCharacter.stage, compressor, compressorBypass, compressorProcessed, compressorSum, impactHighpass, impactLowpass, impactGain, edgeAccentBand, edgeAccentShaper, edgeAccentGain, output, transientValley, spatial3d:spatial3d.stage, concertHall:concertHall.stage, densityStereoRecovery:densityStereoRecovery.matrix, sharedAnalyser, sparkMonitor: sparkMonitor.node, spatialMetrics:spatialMetrics.node, sceneSink, autoLevel, adaptiveTrim, preAmpFiniteGuard:preAmpFiniteGuard.stage, virtualAmp:virtualAmp.stage, limiter, safetyMeter: safetyMeter.node, safetyIoMeters, masterSafety, safetyBypass, finalSafetySum, outputGuard:outputGuard.stage, bootstrapGain, startupGain, avSync:avSync.stage
    };
    state.noiseWorkletAvailable = noise.available;
    state.safetyMeterAvailable = safetyMeter.available;
    state.qualityMeterAvailable=qualityMeter.available;state.qualityMeterControl=qualityMeter.control;state.qualityMeterState=qualityMeter.available?"idle":"unavailable";state.qualityMeterError=qualityMeter.error||null;
    state.orQualityMeterAvailable=orQualityMeter.available;state.orQualityMeterControl=orQualityMeter.control;state.orQualityMeterState=orQualityMeter.available?"idle":"unavailable";state.orQualityMeterError=orQualityMeter.error||null;
    state.stageMeterAvailable=stageMeter.available; state.stageMeterControl=stageMeter.control; state.stageMeterActive=false; state.deepStageMeterAvailable=deepStageMeter.available; state.deepStageMeterControl=deepStageMeter.control; state.deepStageMeterActive=false;
    if(state.nodes.integrity) state.nodes.integrity.onContainedFault=message=>{
      if(state.context!==ctx)return;const count=Number(message.count)||0;
      state.containedFaults+=count;state.lastContainedFault={atMs:Date.now(),stage:"Integrity DC worklet",reason:"non-finite input/state contained",nonFiniteCount:count,stateResets:Number(message.stateResets)||0};
      recordStageFault({stage:"Integrity DC worklet",stageOrder:1,reason:"non-finite recursive state contained",nonFiniteCount:Math.max(1,count),kind:"contained-fault",observation:"resettable worklet prevented recursive NaN persistence"});
    };
    attachSafetyInputObservers(ctx);
    state.sparkWorkletAvailable = sparkMonitor.available;
    state.spatialMetricsAvailable = spatialMetrics.available;
    state.inputChannels = channelCount;
    state.startedAt = Date.now(); state.onsetGraceUntilMs = state.startedAt + 180; state.error = null;
    installSpatialDeviceMonitoring(ctx);
    applySettings(state.settings, { initial: true, revision: state.lastSettingsRevision, replace: true });
    void handleSpatialDeviceChange("start");
    startSafetyMonitor();
    startOrbitKeeperMonitor();
    // FIX68: AUTO LEVEL monitor intentionally not started.
    startSceneMonitor();
    beginStartupHandoff(ctx,source,bootstrapGain,startupGain,inputMode);

    if (audioTrack) audioTrack.addEventListener("ended", () => {
      if (inputMode === "dj") {
        if (state.replacingDecks?.[safeDeck] || state.streams?.[safeDeck] !== stream) return;
        void stopDeck(safeDeck).then((st) => { if (!st?.active) chrome.runtime.sendMessage({ target:"service-worker", type:"OFFSCREEN_ENDED" }).catch(()=>{}); });
      } else if (inputMode === "tab") {
        if (state.tabSessions?.[String(tabId)]?.stream !== stream) return;
        void stopSession(tabId).then((st)=>{ if(!st?.active) chrome.runtime.sendMessage({target:"service-worker",type:"OFFSCREEN_ENDED"}).catch(()=>{}); });
      } else {
        if (state.stream !== stream) return;
        void stop();
        chrome.runtime.sendMessage({ target: "service-worker", type: "OFFSCREEN_ENDED" }).catch(() => {});
      }
    }, { once: true });

    if (!mediaStream) state.captureDiagnostics={...(state.captureDiagnostics||{}),stage:"active",lastSuccessAtMs:Date.now(),lastError:null,lastErrorName:null};
    return status();
  } catch (error) {
    const message = error?.message || String(error);
    // A failed ID consume has not replaced the old graph. Preserve other live
    // sessions instead of stopping them while retrying this new input.
    if(ownsState)await stop();
    if (acquiredContext && acquiredContext.state !== "closed") { try { await acquiredContext.close(); } catch {} }
    if (acquiredStream) for (const track of acquiredStream.getTracks?.() || []) { try { track.stop(); } catch {} }
    state.error = message;
    if (!mediaStream) state.captureDiagnostics={...(captureDiag||state.captureDiagnostics||{}),stage:captureDiag?.stage==="build-dsp"?"build-dsp-failed":"consume-failed",lastError:message,lastErrorName:error?.name||null,
      streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):(captureDiag?.streamAgeMs??state.captureDiagnostics?.streamAgeMs)};
    return { ok: false, error: message || "audio start failed", errorName:error?.name||null, captureDiagnostics:{...(state.captureDiagnostics||{})} };
  }
}

async function addSession({tabId,streamId,settings,revision=0,streamIssuedAtMs=0,captureAttempt=1}){
  if(!Number.isInteger(tabId)||tabId<0||typeof streamId!=="string"||!streamId)return{ok:false,error:"invalid session request"};
  const key=String(tabId);if(state.tabSessions?.[key])return status();
  const maxSessions=Math.max(1,Number(state.cpuProfile?.maxSessions)||1);if(Object.keys(state.tabSessions||{}).length>=maxSessions)return{ok:false,error:`CPU tier ${state.cpuProfile?.name||"?"}: concurrent session limit ${maxSessions}`};
  if(!state.context||state.context.state==="closed"||!state.nodes?.inputBus)return start({tabId,streamId,settings,revision,inputMode:"tab",streamIssuedAtMs,captureAttempt});
  let stream=null,source=null,branch=null;
  try{
    state.captureDiagnostics={stage:"consume-stream-id",attempt:Number(captureAttempt)||1,streamIssuedAtMs:Number(streamIssuedAtMs)||0,
      streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):null,lastError:null,lastErrorName:null,lastSuccessAtMs:0};
    stream=await navigator.mediaDevices.getUserMedia({audio:{mandatory:{chromeMediaSource:"tab",chromeMediaSourceId:streamId}},video:false});
    state.captureDiagnostics={...state.captureDiagnostics,stage:"stream-consumed",streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):null,lastSuccessAtMs:Date.now()};
    source=state.context.createMediaStreamSource(stream);branch=AudioModules.createSessionBranch(state.context,source,state.nodes.inputBus);
    if(settings)applySettings(settings,{revision,replace:true});
    state.tabSessions[key]={tabId,stream,source,branch};state.stream=state.stream||stream;state.inputMode="multitab";
    const tr=stream.getAudioTracks()[0];const ch=Number(tr?.getSettings?.().channelCount)||2;state.inputChannels=Math.max(Number(state.inputChannels)||1,ch);
    if(tr)tr.addEventListener("ended",()=>{if(state.tabSessions?.[key]?.stream===stream)void stopSession(tabId).then(notifyIfEnded);},{once:true});return status();
  }catch(error){if(stream)for(const t of stream.getTracks?.()||[]){try{t.stop();}catch{}}if(branch)for(const n of [branch.source,branch.gate]){try{n.disconnect();}catch{}}
    state.captureDiagnostics={...(state.captureDiagnostics||{}),stage:"failed",lastError:error?.message||String(error),lastErrorName:error?.name||null,
      streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):state.captureDiagnostics?.streamAgeMs};
    return{ok:false,error:error?.message||String(error),errorName:error?.name||null,captureDiagnostics:{...(state.captureDiagnostics||{})}};}
}
async function stopSession(tabId){
  const key=String(tabId),entry=state.tabSessions?.[key];if(!entry)return status();delete state.tabSessions[key];if(entry.stream)for(const t of entry.stream.getTracks()){try{t.stop();}catch{}}if(entry.branch)for(const n of [entry.branch.source,entry.branch.gate]){try{n.disconnect();}catch{}}
  if(state.stream===entry.stream){const next=Object.values(state.tabSessions||{})[0];state.stream=next?.stream||state.streams.A||state.streams.B||state.streams.external||null;}
  if(!Object.keys(state.tabSessions||{}).length&&!state.streams.A&&!state.streams.B&&!state.streams.external)return stop();return status();
}

function notifyIfEnded(result) {
  if(result?.active===false)chrome.runtime.sendMessage({target:"service-worker",type:"OFFSCREEN_ENDED"}).catch(()=>{});
}

async function promoteSessionToDeck({ deck="A", tabId, settings, revision=0 }) {
  const safeDeck = deck === "B" ? "B" : "A";
  const otherDeck = safeDeck === "A" ? "B" : "A";
  if (!Number.isInteger(tabId) || tabId < 0) return { ok:false, error:"invalid promotion request" };
  if (!state.context || state.context.state === "closed" || !state.nodes?.inputBus) return { ok:false, error:"audio context is not active" };
  const key = String(tabId);
  const entry = state.tabSessions?.[key];
  if (!entry?.stream || !entry?.source) return { ok:false, error:"Multi-Tab session is not active for this tab" };
  if (state.deckTabIds?.[otherDeck] === tabId) return { ok:false, error:`このタブはすでにDeck ${otherDeck}として使用中です。` };

  let branch = null;
  const oldStream = state.streams?.[safeDeck] || null;
  const oldNode = state.deckNodes?.[safeDeck] || null;
  const oldTabId = state.deckTabIds?.[safeDeck] ?? null;
  const previousSettings = state.settings;
  try {
    // Reuse the already-consumed tab MediaStream. No second tabCapture/getUserMedia call occurs here.
    branch = AudioModules.createDeckBranch(state.context, entry.source, state.nodes.inputBus);
    const nextSettings = settings ? sanitizeSettings({ ...state.settings, ...settings, enabled:true, djEnabled:true }) : sanitizeSettings({ ...state.settings, enabled:true, djEnabled:true });

    state.replacingDecks[safeDeck] = true;
    state.streams[safeDeck] = entry.stream;
    state.deckNodes[safeDeck] = branch;
    state.deckTabIds[safeDeck] = tabId;
    state.settings = nextSettings;
    state.inputMode = "dj";
    state.externalActive = false;
    const rev = Number.isFinite(Number(revision)) ? Number(revision) : 0;
    if (rev > state.lastSettingsRevision) state.lastSettingsRevision = rev;
    AudioModules.applyDecks(state.deckNodes, state.settings, state.context);

    // Fade the old Multi-Tab direct lane out, then detach it. The stream/source remain alive as the deck input.
    if (entry.branch?.gate?.gain) smooth(entry.branch.gate.gain, 0, state.context.currentTime, 0.035);
    await new Promise((resolve) => setTimeout(resolve, 45));
    try { entry.branch?.gate?.disconnect(); } catch {}
    delete state.tabSessions[key];

    if (oldStream && oldStream !== entry.stream) for (const track of oldStream.getTracks()) { try { track.stop(); } catch {} }
    if (oldNode && oldNode !== branch) for (const n of [oldNode.source,oldNode.low,oldNode.mid,oldNode.high,oldNode.trim,oldNode.xfade]) { try { n.disconnect(); } catch {} }
    if (state.stream === oldStream || !state.stream) state.stream = entry.stream;
    state.replacingDecks[safeDeck] = false;

    const track = entry.stream.getAudioTracks()[0];
    if (track) track.addEventListener("ended", () => {
      if (!state.replacingDecks?.[safeDeck] && state.streams?.[safeDeck] === entry.stream) void stopDeck(safeDeck).then(notifyIfEnded);
    }, { once:true });
    return { ...status(), promotedSession:true };
  } catch (error) {
    state.replacingDecks[safeDeck] = false;
    state.settings = previousSettings;
    // Roll back target deck ownership; the original Multi-Tab session remains untouched.
    state.streams[safeDeck] = oldStream;
    state.deckNodes[safeDeck] = oldNode;
    state.deckTabIds[safeDeck] = oldTabId;
    if (branch && branch !== oldNode) for (const n of [branch.low,branch.mid,branch.high,branch.trim,branch.xfade]) { try { n.disconnect(); } catch {} }
    return { ok:false, error:error?.message || String(error) };
  }
}

async function addDeck({ deck = "A", tabId, streamId, settings, revision = 0, streamIssuedAtMs = 0, captureAttempt = 1 }) {
  const safeDeck = deck === "B" ? "B" : "A";
  if (!Number.isInteger(tabId) || tabId < 0 || typeof streamId !== "string" || !streamId) return { ok:false, error:"invalid deck request" };
  if (!state.context || state.context.state === "closed" || !state.nodes?.inputBus) {
    return start({ tabId, streamId, settings, revision, deck:safeDeck, inputMode:"dj", streamIssuedAtMs, captureAttempt });
  }
  let stream = null, source = null, branch = null;
  try {
    state.captureDiagnostics={stage:"deck-consume-stream-id",attempt:Number(captureAttempt)||1,streamIssuedAtMs:Number(streamIssuedAtMs)||0,
      streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):null,lastError:null,lastErrorName:null,lastSuccessAtMs:0};
    // Build the replacement completely before touching the live deck. Consume the one-shot
    // tabCapture ID first so a busy live DSP graph cannot age it out before getUserMedia().
    stream = await navigator.mediaDevices.getUserMedia({ audio:{ mandatory:{ chromeMediaSource:"tab", chromeMediaSourceId:streamId } }, video:false });
    state.captureDiagnostics={...state.captureDiagnostics,stage:"deck-stream-consumed",streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):null,lastSuccessAtMs:Date.now()};
    source = state.context.createMediaStreamSource(stream);
    branch = AudioModules.createDeckBranch(state.context, source, state.nodes.inputBus);
    const nextSettings = settings ? sanitizeSettings({ ...state.settings, ...settings, enabled:true, djEnabled:true }) : state.settings;
    const oldStream = state.streams?.[safeDeck];
    const old = state.deckNodes?.[safeDeck];

    state.replacingDecks[safeDeck] = true;
    state.streams[safeDeck] = stream; state.deckNodes[safeDeck] = branch; state.deckTabIds[safeDeck] = tabId;
    if (state.stream === oldStream) state.stream = stream;
    state.settings = nextSettings; state.inputMode = "dj"; state.externalActive = false;
    const rev = Number.isFinite(Number(revision)) ? Number(revision) : 0;
    if (rev > state.lastSettingsRevision) state.lastSettingsRevision = rev;
    AudioModules.applyDecks(state.deckNodes, state.settings, state.context);

    // Only after the new branch is valid and fading in do we retire the old branch.
    if (oldStream && oldStream !== stream) for (const track of oldStream.getTracks()) { try { track.stop(); } catch {} }
    if (old && old !== branch) for (const n of [old.source,old.low,old.mid,old.high,old.trim,old.xfade]) { try { n.disconnect(); } catch {} }
    state.replacingDecks[safeDeck] = false;
    const track = stream.getAudioTracks()[0];
    if (track) track.addEventListener("ended", () => { if (!state.replacingDecks?.[safeDeck] && state.streams?.[safeDeck] === stream) void stopDeck(safeDeck).then(notifyIfEnded); }, { once:true });
    return status();
  } catch (error) {
    state.captureDiagnostics={...(state.captureDiagnostics||{}),stage:"deck-failed",lastError:error?.message||String(error),lastErrorName:error?.name||null,
      streamAgeMs:Number(streamIssuedAtMs)>0?Math.max(0,Date.now()-Number(streamIssuedAtMs)):state.captureDiagnostics?.streamAgeMs};
    if (state.replacingDecks) state.replacingDecks[safeDeck] = false;
    if (stream && state.streams?.[safeDeck] !== stream) for (const track of stream.getTracks?.() || []) { try { track.stop(); } catch {} }
    if (branch && state.deckNodes?.[safeDeck] !== branch) for (const n of [branch.source,branch.low,branch.mid,branch.high,branch.trim,branch.xfade]) { try { n.disconnect(); } catch {} }
    return { ok:false, error:error?.message || String(error) };
  }
}

async function stopDeck(deck = "A") {
  const safeDeck = deck === "B" ? "B" : "A";
  const stream = state.streams?.[safeDeck];
  const n = state.deckNodes?.[safeDeck];
  // Invalidate identity first so a synchronous/queued `ended` event cannot re-enter and stop a replacement deck.
  state.streams[safeDeck] = null; state.deckNodes[safeDeck] = null; state.deckTabIds[safeDeck] = null;
  if (state.stream === stream) state.stream = state.streams.A || state.streams.B || state.streams.external || null;
  if (stream) for (const track of stream.getTracks()) { try { track.stop(); } catch {} }
  if (n) for (const x of [n.source,n.low,n.mid,n.high,n.trim,n.xfade]) { try { x.disconnect(); } catch {} }
  if (!Object.keys(state.tabSessions||{}).length && !state.streams.A && !state.streams.B && !state.streams.external) return stop();
  return status();
}

async function startExternal({ settings, revision = 0 }) {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio:{ channelCount:{ideal:2}, echoCancellation:false, noiseSuppression:false, autoGainControl:false }, video:false });
    return start({ tabId:-1, streamId:"external", settings, revision, deck:"A", mediaStream:stream, inputMode:"external" });
  } catch (error) { return { ok:false, error:`External input failed: ${error?.message || error}` }; }
}

function status() {
  const reduction = state.nodes?.compressor?.reduction;
  const limiterReduction = state.nodes?.limiter?.reduction;
  const sampleRate = state.context?.sampleRate || null;
  return {
    runtimeBuild:"3.8.4-FIX79",
    crossOriginIsolated: globalThis.crossOriginIsolated === true,
    sharedArrayBufferAvailable: typeof SharedArrayBuffer !== "undefined",
    ok: true,
    active: Boolean((Object.keys(state.tabSessions||{}).length || state.stream || state.streams?.A || state.streams?.B || state.streams?.external) && state.context && state.context.state !== "closed"),
    tabId: state.tabId,
    audioContextState: state.context?.state || "not-created",
    sampleRate,
    contextLatencyPolicy: state.contextLatencyPolicy,
    contextRestartRequired:state.contextRestartRequired,startupHandoff:state.startupHandoff?{...state.startupHandoff}:null,
    noiseProcessor:state.nodes?.noiseStage?{available:state.nodes.noiseStage.available,failed:state.nodes.noiseStage.failed,error:state.nodes.noiseStage.error,stateResets:state.nodes.noiseStage.stateResets}:null,
    captureDiagnostics:{...(state.captureDiagnostics||{})},
    audioContextBaseLatencyMs: Number.isFinite(Number(state.context?.baseLatency)) ? Number(state.context.baseLatency)*1000 : null,
    audioContextOutputLatencyMs: Number.isFinite(Number(state.context?.outputLatency)) ? Number(state.context.outputLatency)*1000 : null,
    requestedHiRes: state.requestedHiRes,
    hiResActive: Boolean(state.requestedHiRes && sampleRate && sampleRate >= 44100),
    hostRatePolicy: "48k-native-output",
    internalOversampling: state.requestedHiRes ? "2x/4x stage-local" : "normal",
    ultrasonicBweOutput: Boolean(state.requestedHiRes && sampleRate && sampleRate >= 88200),
    noiseWorkletAvailable: state.noiseWorkletAvailable,
    inputChannels: state.inputChannels,
    preset: state.settings.preset,
    dapMode: state.settings.dapMode,
    dapStrength: state.settings.dapStrength,
    dapCrossfeedActive: Boolean(state.nodes?.dapCrossfeed && state.settings.dapMode !== "off" && state.settings.dapStrength > 0),
    selfDapEnabled: Boolean(state.settings.selfDapEnabled),
    selfDapStrength: state.settings.selfDapStrength,
    selfDapRestoration: state.settings.selfDapRestoration,
    selfDapRestorationActive: Boolean(state.selfDapRestorationActive),
    selfDapRestorationReason: state.selfDapRestorationReason,
    selfDapRestorationScore: Number(state.selfDapRestorationScore.toFixed(3)),
    selfDapRestorationCutoffKhz: state.settings.selfDapRestorationCutoffKhz,
    selfDapWatchdogTrips: state.selfDapWatchdogTrips,
    selfDapBands: state.selfDapBands,
    selfDapBypassGain: state.nodes?.selfDap?.bypassGain ? Number(state.nodes.selfDap.bypassGain.gain.value.toFixed(3)) : null,
    selfDapProcessedGain: state.nodes?.selfDap?.processedGain ? Number(state.nodes.selfDap.processedGain.gain.value.toFixed(3)) : null,
    selfDapInternalLimiterBypassed: true,
    lowCutBypassed: Boolean(state.nodes?.lowCutBypass && state.nodes.lowCutBypass.gain.value > 0.5),
    perspectiveEnabled: Boolean(state.settings.perspectiveEnabled),
    perspectiveDepth: state.settings.perspectiveDepth,
    perspectiveWet: state.nodes?.perspective?.wet ? Number(state.nodes.perspective.wet.gain.value.toFixed(4)) : null,
    masterSafetyGain: state.nodes?.masterSafety ? Number(state.nodes.masterSafety.gain.value.toFixed(3)) : null,
    safetyMeterAvailable: state.safetyMeterAvailable,
    sparkWorkletAvailable: state.sparkWorkletAvailable,
    spatialMetricsAvailable:state.spatialMetricsAvailable, spatialMetrics:state.spatialMetrics, spatialLastReportAtMs:state.spatialLastReportAtMs,
    spatial3d: SpatialDiagnostics?.snapshot ? SpatialDiagnostics.snapshot({settings:state.settings,resolved:state.spatialResolved,params:state.spatialParams,runtime:{fallbackStatus:state.spatialFallbackStatus,wetConnected:state.nodes?.spatial3d?.wetConnected,sinkApplied:state.spatialSinkApplied,sinkError:state.spatialSinkError,outputLabel:state.spatialRuntimeOutputLabel},context:state.context,inputChannels:state.inputChannels}) : null,

    audioContextTiming:{
      baseLatencyMs:Number.isFinite(Number(state.context?.baseLatency))?Number(state.context.baseLatency)*1000:null,
      outputLatencyMs:Number.isFinite(Number(state.context?.outputLatency))?Number(state.context.outputLatency)*1000:null,
      policy:state.contextLatencyPolicy||null,
      sampleRate:state.context?.sampleRate||null
    },
    spatialRouting:{
      requested3d:Boolean(state.settings.spatialEnabled),
      atomicRequested:Boolean(state.settings.atomicEnabled),
      atomicAvailable:Boolean(state.nodes?.atomicSphere?.available),
      atomicEnabled:Boolean(state.nodes?.atomicSphere?.enabled),
      atomicOwnsSpatial:Boolean(state.settings.atomicEnabled&&state.nodes?.atomicSphere?.available&&!state.safetyFaultLatched),
      standardSpatialEffective:Boolean(state.settings.spatialEnabled&&!(state.settings.atomicEnabled&&state.nodes?.atomicSphere?.available&&!state.safetyFaultLatched)),
      atomicInputConnected:Boolean(state.nodes?.masterSafety&&state.nodes?.atomicSphere?.node),
      atomicOutputConnected:Boolean(state.nodes?.atomicSphere?.node&&state.nodes?.finalSafetySum),
      finalOutputConnected:Boolean(state.nodes?.outputGuard&&state.nodes?.avSync?.sum&&state.context?.destination),
      owner:(state.settings.atomicEnabled&&state.nodes?.atomicSphere?.available&&!state.safetyFaultLatched)?"atomic-sphere":(state.settings.spatialEnabled?"standard-spatial":"none"),
      standardSpatialBypassParamSkips:Number(state.nodes?.spatial3d?.bypassParamSkips)||0,
      standardSpatialLastParamCommitAtMs:Number(state.nodes?.spatial3d?.lastParamCommitAtMs)||0
    },    concertHall: ConcertHall?.snapshot ? ConcertHall.snapshot(state.nodes?.concertHall) : null,
    realityResolution: RealityResolution?.snapshot ? RealityResolution.snapshot(state.nodes?.realityResolution) : null,
    aiHiRes: AiHiRes?.snapshot ? AiHiRes.snapshot(state.nodes?.aiHiRes) : null,
    analogCut: YurikaAnalogCut.snapshot(state.nodes?.analogCut),
    orReality: OrReality?.snapshot ? OrReality.snapshot(state.nodes?.orReality) : null,
    stemSeparation: StemSeparator?.snapshot ? StemSeparator.snapshot(state.nodes?.stemSeparator) : null,
    virtualAmp: VirtualAmp?.snapshot ? VirtualAmp.snapshot(state.nodes?.virtualAmp) : null,
    integrityRuntime: state.nodes?.integrity ? {available:Boolean(state.nodes.integrity.available),error:state.nodes.integrity.error||null,profile:state.nodes.integrity._profile||null,nonFiniteInputs:Number(state.nodes.integrity.nonFiniteInputs)||0,nonFiniteStateResets:Number(state.nodes.integrity.nonFiniteStateResets)||0,lastContainedFault:state.nodes.integrity.lastContainedFault||null} : null,
    finiteContainment: state.nodes?.preAmpFiniteGuard ? {available:Boolean(state.nodes.preAmpFiniteGuard.available),error:state.nodes.preAmpFiniteGuard.error||null,faultActive:Boolean(state.nodes.preAmpFiniteGuard.faultActive),replacements:Number(state.nodes.preAmpFiniteGuard.replacements)||0,fallbackNonFinite:Number(state.nodes.preAmpFiniteGuard.fallbackNonFinite)||0,lastFault:state.nodes.preAmpFiniteGuard.lastFault||null,lastRecoveredAtMs:Number(state.nodes.preAmpFiniteGuard.lastRecoveredAtMs)||0,totalContainedFaults:state.containedFaults,lastContainedFault:state.lastContainedFault} : null,
    outputGuard: OutputGuard?.snapshot ? OutputGuard.snapshot(state.nodes?.outputGuard,sampleRate||48000) : null,
    atomicSphere:atomicDiagnosticsSnapshot(),
    filterSafety: state.context&&FilterSafety?.snapshot ? FilterSafety.snapshot(state.context) : null,
    presetDiagnostics:{...(state.presetDiagnostics||{}),sceneBiquadApplies:Number(state.sceneBiquadApplies)||0,sceneBiquadSkipped:Number(state.sceneBiquadSkipped)||0,sceneBiquadCadenceMs:500},
    settingsTransition:{active:Date.now()<Number(state.settingsTransitionUntilMs||0),remainingMs:Math.max(0,Number(state.settingsTransitionUntilMs||0)-Date.now()),lastChangeAgeMs:state.settingsLastChangeAtMs?Math.max(0,Date.now()-state.settingsLastChangeAtMs):null,count:Number(state.settingsTransitionCount)||0,dynamicGuardSkips:Number(state.dynamicGuardSkips)||0,changedKeys:Array.isArray(state.settingsLastChangedKeys)?state.settingsLastChangedKeys.slice():[]},
    crossDspArbiter:{active:crossDspAtomicBusy(),atomicGuardRemainingMs:crossDspAtomicRemainingMs(),atomicGuardEvents:Number(state.crossDspAtomicGuardEvents)||0,hostDefers:Number(state.crossDspHostDefers)||0,lastDeferredType:state.crossDspLastDeferredType||"none",lastHostGuardType:state.crossDspLastHostGuardType||"none",lastHostGuardSources:[...(state.crossDspLastHostGuardSources||[])],atomicDefers:Number(state.nodes?.atomicSphere?.runtime?.crossDspArbiter?.hostWaitHops)||0,hostHoldHops:Number(state.nodes?.atomicSphere?.runtime?.crossDspArbiter?.hostHoldHops)||0,hostStructuralRemainingMs:hostStructuralRemainingMs(),hostStructuralOwner:state.hostStructuralOwner||"none",hostStructuralCommits:Number(state.hostStructuralCommits)||0,hostStructuralDefers:Number(state.hostStructuralDefers)||0,hostStructuralLastDeferredType:state.hostStructuralLastDeferredType||"none",hostStructuralLastDurationMs:Number(state.hostStructuralLastDurationMs)||0,transientGuardRemainingMs:crossDspTransientRemainingMs(),transientDefers:Number(state.crossDspTransientDefers)||0,transientReleases:Number(state.crossDspTransientReleases)||0,transientStaleDrops:Number(state.crossDspTransientStaleDrops)||0,lastTransientAction:state.crossDspLastTransientAction||"none",transientReverseGuardMs:CROSS_DSP_TRANSIENT_TO_ATOMIC_MS,transientReverseGuards:Number(state.crossDspTransientReverseGuards)||0,lastTransientReverseGuardType:state.crossDspLastTransientReverseGuardType||"none"},
    recentDspTransitions:(state.dspTransitionEvents||[]).slice(-24).map(e=>({...e,ageMs:Math.max(0,Date.now()-Number(e.atMs||Date.now()))})),
    staticIncident:state.staticIncident?incidentPlainClone(state.staticIncident):null,
    dynamicEqStability:{held:Date.now()<Number(state.dynamicEqHoldUntilMs||0),holdRemainingMs:Math.max(0,Number(state.dynamicEqHoldUntilMs||0)-Date.now()),holdEvents:Number(state.dynamicEqHoldEvents)||0,lastHoldReason:state.dynamicEqLastHoldReason||"none",voiceCommitMs:VOICE_EQ_COMMIT_MS,seamCommitMs:SEAM_EQ_COMMIT_MS,voiceEqCommits:Number(state.voiceEqCommits)||0,voiceEqSkipped:Number(state.voiceEqSkipped)||0,seamEqCommits:Number(state.seamEqCommits)||0,seamEqSkipped:Number(state.seamEqSkipped)||0,voiceEqAppliedDb:{...(state.voiceEqAppliedDb||{})},voiceEqDesiredDb:{...(state.voiceEqDesiredDb||{})},voiceEqBankSwitches:Number(state.voiceEqBankSwitches)||0,voiceEqBrightHolds:Number(state.voiceEqBrightHolds)||0,seamEqAppliedDb:Number.isFinite(Number(state.seamEqAppliedDb))?Number(state.seamEqAppliedDb):null,clarityShadow:state.nodes?.clarityShadow?{activeBank:state.nodes.clarityShadow.activeBank,transitioning:Date.now()<Number(state.nodes.clarityShadow.transitionUntilMs||0),settleMs:CLARITY_BANK_SETTLE_MS,xfadeMs:CLARITY_BANK_XFADE_MS,commits:Number(state.nodes.clarityShadow.commits)||0,deferred:Number(state.nodes.clarityShadow.deferred)||0}:null},
    sparkPulse: Number(state.sparkPulse.toFixed(3)),
    sparkReports: state.sparkReports,
    sparkFallbackActive: Boolean(state.sparkFallbackActive),
    safetyPeak: state.safetyStats?.peak ?? null,
    safetyRms: state.safetyStats?.rms ?? null,
    safetyClipCount: state.safetyStats?.clipCount ?? 0,
    safetyFaults: state.safetyFaults,
    safetyFaultLatched: state.safetyFaultLatched,
    safetySupervisor:{latched:state.safetyFaultLatched,lastFault:state.safetyLastFault,history:state.safetyHistory.slice(),recoveryReason:state.safetyRecoveryReason,stableReports:state.safetyStableReports,stableFrames:state.safetyStableFrames,io:state.safetyIo,meterAvailable:state.safetyMeterAvailable,nativeFilterResets:state.safetyFilterResets,lastNativeFilterReset:state.safetyLastFilterReset,stage:"pre-atomic-dsp"},
    orQuality:{available:state.orQualityMeterAvailable,state:state.orQualityMeterState,startedAtMs:state.orQualityMeterStartedAtMs,error:state.orQualityMeterError,report:state.orQualityMeterLastResult,scope:"FIX77: OR input/output, two full-rate taps, 3s opt-in; synchronized residual, not a subjective quality score"},
    finalQuality:{available:state.qualityMeterAvailable,state:state.qualityMeterState,startedAtMs:state.qualityMeterStartedAtMs,error:state.qualityMeterError,report:state.qualityMeterLastResult,scope:"FIX77: read-only 6s opt-in, complete 2ch playback feed at AudioContext.destination; all stage taps are sparse-sampled"},
    dspStages:{available:state.stageMeterAvailable,active:state.stageMeterActive,lastReason:state.stageMeterLastReason,lastActivatedAtMs:state.stageMeterLastActivatedAtMs,deepAvailable:state.deepStageMeterAvailable,deepActive:state.deepStageMeterActive,deepLastReason:state.deepStageMeterLastReason,deepLastActivatedAtMs:state.deepStageMeterLastActivatedAtMs,measuredAtMs:state.stageTelemetryAtMs,stages:state.stageTelemetry,firstFault:state.firstStageFault,history:state.stageFaultHistory.slice(),deepHistory:state.deepStageFaultHistory.slice(),scope:"FIX44: 48 kHz host; critical/deep stage observers are disconnected during healthy playback and armed only by confirmed safety/render anomalies."},
    adaptiveSafetyEnabled: state.settings.adaptiveSafetyEnabled !== false,
    adaptiveTrimDb: Number(state.adaptiveTrimDb.toFixed(2)),
    adaptiveTrimHoldReason: state.adaptiveTrimHoldReason,
    adaptiveTrimQuietStreak: state.adaptiveTrimQuietStreak,
    adaptiveTrimLastPressureAtMs: state.adaptiveTrimLastPressureAtMs,
    adaptiveTrimReleaseCount: state.adaptiveTrimReleaseCount,
    stereoCorrelation: state.stereoCorrelationEma === null ? null : Number(state.stereoCorrelationEma.toFixed(6)),
    stereoClass: classifyStereo({ inputChannels:state.inputChannels, correlation:state.stereoCorrelationEma, balanceDb:state.safetyStats?.balanceDb, rmsDbfs:linearToDb(state.safetyStats?.rms), monoLikeStreak:state.monoLikeStreak }),
    runtimeRecoveries: state.runtimeRecoveries,
    runtimeWatchdogMisses: state.runtimeWatchdogMisses,
    compressorReductionDb: Number.isFinite(reduction) ? Number(reduction.toFixed(2)) : null,
    limiterReductionDb: Number.isFinite(limiterReduction) ? Number(limiterReduction.toFixed(2)) : null,
    autoLevelEnabled: false, autoLevelRemoved:true,
    autoLevelProfile: "removed",
    autoLevelMeasuredDbfs: null,
    autoLevelDb: 0,
    sparkMakeupDb: 0, sparkFeatureRemoved:true,
    impactEnabled: state.settings.impactEnabled !== false,
    impactAmount: state.settings.impactAmount,
    impactGain: Number(state.impactGain.toFixed(4)),
    compressorEscape: Number(state.compressorEscape.toFixed(3)),
    impactBandHz: [1400, 9000],
    seamNaturalizerEnabled: state.settings.seamNaturalizerEnabled !== false,
    seamNaturalizerAmount: state.settings.seamNaturalizerAmount,
    seamConfidence: Number(state.seamConfidence.toFixed(3)),
    seamDiscontinuity: Number(state.seamDiscontinuity.toFixed(3)),
    seamSpeechRatio: Number(state.seamSpeechRatio.toFixed(3)),
    seamEvents: state.seamEvents,
    transientValleyEnabled: state.settings.transientValleyEnabled !== false,
    transientValleyAmount: state.settings.transientValleyAmount,
    transientValleyDepthDb: Date.now() - state.transientValleyLastTriggerAtMs < 150 ? Number(state.transientValleyDepthDb.toFixed(3)) : 0,
    transientValleyTriggers: state.transientValleyTriggers,
    transientValleyRejects: state.transientValleyRejects,
    transientContinuityProtects: state.transientContinuityProtects,
    transientContinuityLastReason: state.transientContinuityLastReason,
    concertAiUpdates: state.concertAiUpdates,
    concertAiLastApplyAtMs: state.concertAiLastApplyAtMs,
    transientEdgeEnabled: Boolean(state.settings.transientEdgeEnabled),
    transientEdgeAmount: state.settings.transientEdgeAmount,
    transientEdgeWet: Date.now()-state.transientEdgeLastTriggerAtMs<120 ? Number(state.transientEdgeWet.toFixed(4)) : 0,
    transientEdgeTriggers: state.transientEdgeTriggers,
    transientEdgeRejects: state.transientEdgeRejects,
    transientDriveGate: Number(state.transientDriveGate.toFixed(3)),
    transientDriveScore: Number(state.transientDriveScore.toFixed(3)),
    transientDriveReason: state.transientDriveReason,
    voiceMaterialEnabled: Boolean(state.settings.voiceMaterialEnabled), voiceDepthMode: state.settings.voiceDepthMode,
    voiceConfidence: Number(state.voiceConfidence.toFixed(3)), voiceConfidenceRaw:Number(state.voiceConfidenceRaw.toFixed(3)), voiceSyntheticTendency: Number(state.voiceSyntheticTendency.toFixed(3)), voiceSyntheticTendencyRaw:Number(state.voiceSyntheticTendencyRaw.toFixed(3)), voiceEvents: state.voiceEvents,
    headphoneCorrectionEnabled: Boolean(state.settings.headphoneCorrectionEnabled), headphoneModel: state.settings.headphoneModel, headphoneCorrectionStrength: state.settings.headphoneCorrectionStrength,
    headphoneCalibrationEnabled:Boolean(state.settings.headphoneCalibrationEnabled), headphoneCalibrationStrength:state.settings.headphoneCalibrationStrength, headphoneCalibrationGainsDb:[...(state.settings.headphoneCalibrationGainsDb||[])], headphoneCalibrationMode:state.settings.headphoneCalibrationMode,
    headphoneOutputLabel:state.spatialRuntimeOutputLabel||state.settings.spatialOutputLabel||state.settings.headphoneOutputLabel||"", headphoneOutputDeviceSelected:Boolean(state.settings.headphoneOutputDeviceId||state.settings.spatialOutputDeviceId), headphoneOutputSinkApplied:Boolean(state.headphoneOutputSinkApplied), headphoneOutputSinkError:state.headphoneOutputSinkError,
    headphoneEffectiveMode:Boolean(state.headphoneEffectiveMode),
    hrtfEnabled: Boolean(state.settings.hrtfEnabled), hrtfProfile: state.settings.hrtfProfile, hrtfAmount: state.settings.hrtfAmount,
    hrtfEffectiveEnabled:Boolean(state.hrtfEffectiveActive),
    hrtfEffectiveProfile:state.hrtfEffectiveProfile||state.settings.hrtfProfile,
    hrtfDatasetFreeParametric:Boolean(state.settings.spatialEnabled && state.settings.spatialOutputTarget==="sonobus-mobile-headphones"),
    orbitKeeperEnabled: state.settings.orbitKeeperEnabled !== false,
    orbitHealthScore: Number(state.orbitHealthScore.toFixed(1)),
    orbitLevel: state.orbitLevel,
    orbitTimerDriftMs: Number(state.orbitTimerDriftMs.toFixed(1)),
    orbitDegraded: Boolean(state.orbitDegraded),
    orbitActions: state.orbitActions,
    orbitLastAction: state.orbitLastAction,
    effectiveLevelDb: Number(state.effectiveLevelDb.toFixed(3)),
    effectiveLevelWrites: state.effectiveLevelWrites,
    dacMatrixMode: state.settings.dacMatrixMode,
    dacMatrixStrength: state.settings.dacMatrixStrength,
    aiHiResDensityProfile: "HIGH",
    aiHiResStereoPreserve: state.settings.aiHiResStereoPreserve !== false,
    aiHiResStereoRecoveryDb: Number(state.settings.aiHiResStereoRecoveryDb||0),
    aiHiResStereoSideGain: Number(state.nodes?.densityStereoRecovery?._sideGain||1),
    dacMatrixBwePassThrough: Boolean(state.nodes?.dacMatrix?._bwePassThrough),
    dacMatrixBwePassEligible: Boolean(state.nodes?.dacMatrix?._bwePassEligible),
    dacMatrixBwePassMode: state.nodes?.dacMatrix?._bwePassMode || "unknown",
    dacMatrixEnabled: Boolean(state.nodes?.dacMatrix?._dacEnabled),
    dacMatrixProfileCutoffHz: Number(state.nodes?.dacMatrix?._profileCutoffHz||0),
    dacMatrixTargetCutoffHz: Number(state.nodes?.dacMatrix?._targetCutoffHz||0),
    dacMatrixEffectiveCutoffHz: Number(state.nodes?.dacMatrix?._effectiveCutoffHz||0),
    roomEnabled: Boolean(state.settings.roomEnabled), roomMode: state.settings.roomMode, roomAmount: state.settings.roomAmount,
    integrityEnabled: Boolean(state.settings.integrityEnabled), integrityMode: state.settings.integrityMode,
    cartridgeEnabled: Boolean(state.settings.cartridgeEnabled), cartridgeMode: state.settings.cartridgeMode,
    inputMode: state.inputMode, externalActive: state.externalActive,
    sessionTabIds:Object.keys(state.tabSessions||{}).map(Number), sessionCount:Object.keys(state.tabSessions||{}).length, cpuLogical:state.cpuProfile?.logicalProcessors||1, schedulerTier:state.cpuProfile?.name||"conservative", maxSessions:state.cpuProfile?.maxSessions||1, avSyncEnabled:Boolean(state.settings.avSyncEnabled), avSyncDelayMs:state.settings.avSyncDelayMs, avSyncBaseLatencyMs:state.avSyncBaseLatencyMs, avSyncAppliedDelayMs:state.avSyncAppliedDelayMs, avSyncEstimatedAudioLatencyMs:state.avSyncEstimatedAudioLatencyMs, videoTelemetry:state.videoTelemetry,
    reflectionCharacterEnabled:Boolean(state.settings.reflectionCharacterEnabled), reflectionCharacterAmount:state.settings.reflectionCharacterAmount, reflectionCharacterMode:state.settings.reflectionCharacterMode,
    djEnabled: Boolean(state.settings.djEnabled), djCrossfader: state.djAutoMixActive ? state.djAutoMixPosition : state.settings.djCrossfader,
    djAutoMixActive: state.djAutoMixActive, djAutoMixDirection: state.djAutoMixDirection,
    djAutoMixProgress: state.djAutoMixActive && state.djAutoMixDurationMs > 0 ? Math.max(0,Math.min(100,((Date.now()-state.djAutoMixStartedAt)/state.djAutoMixDurationMs)*100)) : 0,
    deckAActive: Boolean(state.streams?.A), deckBActive: Boolean(state.streams?.B),
    deckATabId: state.deckTabIds?.A ?? null, deckBTabId: state.deckTabIds?.B ?? null,
    sceneEnabled: Boolean(state.settings.sceneEnabled), sceneStrength: state.settings.sceneStrength, sceneExponent: state.settings.sceneExponent,
    sparkEnabled: false, sparkAmount: 0, deviceProfile: state.settings.deviceProfile,
    multiSpeakerEnabled: Boolean(state.settings.multiSpeakerEnabled), multiSpeakerAmount: state.settings.multiSpeakerAmount,
    scenePatternId: state.sceneRuntime?.patternId ?? null, sceneAccent: state.sceneRuntime?.accent ?? null, sceneDna: state.sceneRuntime?.dna ?? null,
    sceneWeight: state.sceneRuntime?.controls ? Number(state.sceneRuntime.controls.sceneWeight.toFixed(3)) : 0,
    virtualSpeakerMap: state.sceneRuntime?.controls?.virtualMulti ?? null,
    startedAt: state.startedAt,
    error: state.error,
    settingsRevision: state.lastSettingsRevision
  };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || message.target !== "offscreen") return false;
  (async () => {
    switch (message.type) {
      case "PING": sendResponse({ok:true,ready:true,runtimeBuild:"3.8.4-FIX79"});break;
      case "START": sendResponse(await start(message)); break;
      case "ADD_SESSION": sendResponse(await addSession(message)); break;
      case "STOP_SESSION": sendResponse(await stopSession(message.tabId)); break;
      case "PROMOTE_SESSION_TO_DECK": sendResponse(await promoteSessionToDeck(message)); break;
      case "VIDEO_TELEMETRY": {
        const key=String(message.tabId ?? message.payload?.tabId ?? state.tabId ?? "active"),p=message.payload||{},previous=state.videoTelemetry[key];
        if(state.settings.atomicNgEnabled&&previous&&Number.isFinite(p.mediaTime)&&Number.isFinite(previous.mediaTime)){const dt=(Number(p.wallTimeMs)-Number(previous.wallTimeMs))/1000,expected=previous.mediaTime+(previous.paused?0:dt*(Number(previous.playbackRate)||1));if(dt>0&&dt<2.5&&Math.abs(p.mediaTime-expected)>1.2)AtomicSphere?.resetNextgen?.(state.nodes?.atomicSphere,"video-seek");}
        state.videoTelemetry[key]=p;sendResponse({ok:true});break; }
      case "ADD_DECK": sendResponse(await addDeck(message)); break;
      case "STOP_DECK": sendResponse(await stopDeck(message.deck)); break;
      case "START_EXTERNAL": sendResponse(await startExternal(message)); break;
      case "AUTO_MIX": sendResponse(startDjAutoMix(message.direction, message.seconds)); break;
      case "STOP": sendResponse(await stop()); break;
      case "UPDATE_SETTINGS": {
        const result = applySettings(message.settings || {}, { revision: message.revision || 0, replace: Boolean(message.replace) });
        sendResponse({ ...status(), ...result });
        break;
      }
      case "STATUS": sendResponse(status()); break;
      case "RUN_OR_QUALITY": {const r=state.orQualityMeterControl?.start?.(message.durationMs||3000)||{ok:false,error:"OR専用メーター未起動"};sendResponse({...r,orQuality:status().orQuality});break;}
      case "CANCEL_OR_QUALITY": {state.orQualityMeterControl?.disable?.();state.orQualityMeterState="cancelled";sendResponse({ok:true,orQuality:status().orQuality});break;}
      case "RUN_FINAL_QUALITY": {const r=state.qualityMeterControl?.start?.(message.durationMs)||{ok:false,error:"最終音質メーターを初期化できませんでした"};sendResponse({...r,finalQuality:status().finalQuality});break;}
      case "CANCEL_FINAL_QUALITY": {state.qualityMeterControl?.disable?.();state.qualityMeterState="cancelled";sendResponse({ok:true,finalQuality:status().finalQuality});break;}
      case "CAPTURE_STATIC_INCIDENT": { const r=captureStaticIncident("manual-user-report",{source:"manual"}); sendResponse({...r,...status()}); break; }
      case "CLEAR_STATIC_INCIDENT": { const r=clearStaticIncident(); sendResponse({...r,...status()}); break; }
      case "RETEST_ATOMIC_GPU": sendResponse({accepted:Boolean(AtomicSphere?.retryGPU?.(state.nodes?.atomicSphere)),...status()}); break;
      default: sendResponse({ ok: false, error: "unknown offscreen message" });
    }
  })().catch((error) => sendResponse({ ok: false, error: error?.message || String(error) }));
  return true;
});
