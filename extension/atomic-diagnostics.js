/* Read-only UI and export for Atomic Sphere. No DSP settings are written here. */
(() => {
  "use strict";
  const number=v=>v!==null&&v!==undefined&&Number.isFinite(Number(v))?Number(v):null;
  const fixed=(v,n=2)=>number(v)===null?"--":Number(v).toFixed(n);
  const count=v=>number(v)===null?"--":String(Math.max(0,Math.round(Number(v))));
  const db=v=>number(v)===null?"--":Number(v)>0?`${(20*Math.log10(Number(v))).toFixed(1)} dBFS`:"−∞ dBFS";
  const gains=a=>Array.isArray(a)?a.map(x=>`${number(x)>0?"+":""}${fixed(x,1)}`).join(" / ")+" dB":"--";
  let latest=null;
  function view(status={},settings={}){
    status=status||{};settings=settings||{};
    const a=status.atomicSphere,r=a?.runtime||{},requested=Boolean(settings.atomicEnabled),known=Boolean(a?.runtimeReceived),fresh=Boolean(a?.runtimeFresh);
    let state="OFF",level="info";
    if(requested&&!a)state="DSP待機 / 未開始";
    else if(a?.safetyBypass||status.safetyFaultLatched){state="安全バイパス / 自動復帰待ち";level="warn";}
    else if(requested&&a?.available===false){state="モジュール異常 / 通常出力";level="error";}
    else if(a?.enabled){
      if(!requested)state="停止切替中";
      else if(a.contextState!=="running")state=`コンテキスト待機 (${a.contextState||"不明"})`;
      else if(!known)state="ON / 音声段の応答待ち";
      else if(!fresh){state="ON / 診断通信が古い";level="warn";}
      else if(!r.enabled)state="ON / 有効化待ち";
      else{state="ON / 動作中";level=a.error||a.hrtfError?"warn":"ok";}
    }else if(requested)state="有効化待ち";
    const gpuUsed=Boolean(a?.enabled&&a.gpuAudio&&!a.gpuFaultLatched&&fresh&&r.enabled&&r.gpuAudio&&r.reportGpuBlocks>0);
    const audio=!a?.enabled?"待機":!known?"応答待ち":!fresh?"未確認（診断通信が古い）":gpuUsed?"GPU音声 + CPU継続経路":a.gpuAudio&&!a.gpuFaultLatched&&r.gpuAudio?"GPU受付中 / この区間はCPU":"CPU音声";
    const source=a?.hrtfSource==="browser-native-hrtf"?"ブラウザー内蔵HRTF":a?.hrtfSource==="legacy-parametric-directional"?"既存近似HRTF":"未取得";
    const hrtfState={capturing:"内蔵取得中",fallback:"内蔵取得失敗 / 近似へ切替",parametric:"近似を選択","native-ready":"内蔵取得済み",idle:"待機"}[a?.hrtfStatus]||"--";
    const i=a?.iir,sp=a?.spread,field=a?.fieldDiagnostics,g=a?.gpuInfo||{},ctcFresh=known&&fresh&&(a?.ctcRevision===undefined||r.ctcRevision===a.ctcRevision),ct=ctcFresh?r.ctc||a?.ctc:a?.ctc||r.ctc;
    const reasons={"fft-parity-and-throughput-passed":"FFT一致・実時間予算を通過","readback-or-compute-exceeds-real-time-budget":"GPU計算・読戻しが実時間予算を超過","initialization-or-self-test-failed":"初期化または自己検証に失敗","cpu-selected":"CPUを選択","device-lost":"GPU接続を喪失","gpu-error":"GPUエラー","live-audio-error":"音声GPU処理で異常","field-build-failed":"GPU係数生成に失敗"};
    Object.assign(reasons,{"safety-bypass":"音声側の安全バイパス / 正常なGPU・Workerは維持","compute-too-slow":"GPU computeが採用予算を超過","readback-too-slow":"computeは予算内 / 読戻し・待機を含む合計が超過","total-too-slow":"読戻し込み合計が予算超過（compute未測定）","deadline-miss":"継続的な期限遅れ / CPUへ一時降格・再試験待ち","transport-calibrating":"実通信を校正中 / 音声はCPU継続","transport-too-slow":"Worklet↔GPU Worker実通信が期限超過 / CPU継続","queue-pressure":"GPU配送キュー圧迫 / CPU継続","stream-desync":"GPUストリーム同期喪失 / CPU継続","transport-unavailable":"GPU実通信経路を確立できず / CPU継続","validation-failure":"GPU数値・API検証で異常","shader-error":"シェーダー検証・コンパイル失敗","user-disabled":"CPUまたはOFFを選択","benchmarking":"ウォームアップ・性能再試験中","standby":"GPU待機"});
    Object.assign(reasons,{"audio-processor-fault":"空間音声段の異常 / 通常音声で継続・DSP再起動が必要","worker-fault":"Worker自身の異常 / CPU経路で継続"});
    const gpuReason=g.gpuFault||(a?.available===false?"audio-processor-fault":a?.safetyBypass?"safety-bypass":g.audioEligibilityReason);
    const gpuState=g.gpuFault?"rejected / "+g.gpuFault:a?.available===false?"standby / audio-processor-fault":a?.safetyBypass?"standby / safety-bypass":gpuUsed?"active":g.gpuAudio?"standby / 検証済み・CPU継続中":"rejected / "+(gpuReason||"未取得");
    const live=g.liveTiming,compute=live?.compute||{medianMs:g.computeMedianMs,p95Ms:g.computeP95Ms},readback=live?.readback||{medianMs:g.readbackMedianMs,p95Ms:g.readbackP95Ms},total=live?.total||{medianMs:g.totalMedianMs,p95Ms:g.totalP95Ms},timingWindow=live?" / 直近64 batch":" / 起動・再試験";
    const transport=a?.transportRows||[],tp95=key=>{const x=transport.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b);return x.length?x[Math.ceil(x.length*.95)-1]:null;};
    const probe=r.gpuTransportProbe||a?.gpuTransportCalibration||null;
    const stageText=m=>!m||!m.samples?"未取得 / この区間のサンプルなし":`${m.finite?"finite":"NON-FINITE"} / Peak ${db(m.peak)} / RMS ${db(m.rms)} / Clip ${count(m.clipping)} / NaN ${count(m.nanCount)} / Inf ${count(m.infinityCount)} / 8-12ms zero ${count(m.zeroRuns8to12ms)} / MaxStep ${fixed(m.maxStep,4)}`;
    const stages=status.dspStages?.stages||{},am=r.stageDiagnostics||{};
    const tenMsZeroStages=Object.entries(stages).filter(([,m])=>Number(m?.zeroRuns8to12ms||0)>0).sort((a,b)=>Number(b[1]?.zeroRuns8to12ms||0)-Number(a[1]?.zeroRuns8to12ms||0));
    const stepStages=Object.entries(stages).filter(([,m])=>Number.isFinite(Number(m?.maxStep))).sort((a,b)=>Number(b[1]?.maxStep||0)-Number(a[1]?.maxStep||0));
    const deepStageText=`${status.dspStages?.deepAvailable?(status.dspStages?.deepActive?"深部22境界 ON（異常追跡中）":"深部22境界 待機（異常時のみ起動）"):"深部境界 未取得"} / 重要9境界 ${status.dspStages?.available?"軽量監視 ON":"未取得"} / 10ms zero ${tenMsZeroStages.length?tenMsZeroStages.slice(0,8).map(([n,m])=>`${n}:${count(m.zeroRuns8to12ms)}`).join(" → "):"検出なし"} / 最大段差 ${stepStages.length?stepStages.slice(0,5).map(([n,m])=>`${n}:${fixed(m.maxStep,4)}`).join(" → "):"未取得"}`;
    const axis=v=>number(v)===null?"--":`${fixed(v,1)} / 100（配置RMS）`;
    const ctcReason={"speaker-model-active":"スピーカー部分キャンセル","headphones-do-not-have-acoustic-speaker-crosstalk":"ヘッドホン / HRTFを使用","output-class-unknown":"機器不明 / CTC停止","disabled":"CTC OFF","zero-amount":"量 0"};
    const errors=a?.errors?Object.entries(a.errors).filter(([,v])=>v).map(([k,v])=>`${k}: ${v}`).join("\n"):[a?.error,a?.hrtfError].filter(Boolean).join("\n");
    const routing=status.spatialRouting||{},ctxTiming=status.audioContextTiming||{};
    const atomicWatch=r.renderWatchdog||{},finalWatch=status.outputGuard?.renderWatchdog||{};
    const aGaps=Number(atomicWatch.renderGapCount||0),fGaps=Number(finalWatch.renderGapCount||0),aZero=Number(atomicWatch.unexpectedZeroQuanta||0),fZero=Number(finalWatch.unexpectedZeroQuanta||0);
    const aGapThreshold=number(atomicWatch.wallGapThresholdMs),fGapThreshold=number(finalWatch.wallGapThresholdMs);
    const gapThresholdText=aGapThreshold!==null&&fGapThreshold!==null
      ?(Math.abs(aGapThreshold-fGapThreshold)<.05?`render gap >${fixed(aGapThreshold,1)}ms`:`render gap Atomic >${fixed(aGapThreshold,1)}ms / Final >${fixed(fGapThreshold,1)}ms`)
      :(aGapThreshold!==null?`render gap Atomic >${fixed(aGapThreshold,1)}ms`:(fGapThreshold!==null?`render gap Final >${fixed(fGapThreshold,1)}ms`:"render gap 閾値未取得"));
    let dropoutText="監視データ待ち";
    if(atomicWatch.wallClockSupported||finalWatch.wallClockSupported){
      if(aZero>0||fZero>0)dropoutText=`DSP内部ゼロ疑い / Atomic ${aZero}q (最大${count(atomicWatch.maxUnexpectedZeroRun)}q/${fixed(atomicWatch.maxUnexpectedZeroMs,1)}ms)・Final ${fZero}q (最大${count(finalWatch.maxUnexpectedZeroRun)}q/${fixed(finalWatch.maxUnexpectedZeroMs,1)}ms) / 8-12ms wall A${count(atomicWatch.wallGap10msCount)} F${count(finalWatch.wallGap10msCount)} / ${gapThresholdText} A${aGaps} F${fGaps}`;
      else if(aGaps>0||fGaps>0||Number(atomicWatch.wallGap10msCount||0)>0||Number(finalWatch.wallGap10msCount||0)>0)dropoutText=`wall jitter観測（単独ではdropout判定しない） / 8-12ms Atomic ${count(atomicWatch.wallGap10msCount)}・Final ${count(finalWatch.wallGap10msCount)} / ${gapThresholdText} Atomic ${aGaps}・Final ${fGaps} / 最大 ${fixed(Math.max(Number(atomicWatch.maxWallGapMs||0),Number(finalWatch.maxWallGapMs||0)),1)} ms / 内部zero 0`;
      else dropoutText=`内部zero 0 / 有意render gap 0 / ${gapThresholdText} / 外部録音で10ms無音が続く場合はChrome・OS・出力/捕捉側を疑う`;
      if(tenMsZeroStages.length)dropoutText+=` / 8-12ms完全zero境界 ${tenMsZeroStages.slice(0,4).map(([n,m])=>`${n}:${count(m.zeroRuns8to12ms)}`).join(" → ")}`;
      if(number(ctxTiming.baseLatencyMs)!==null||number(ctxTiming.outputLatencyMs)!==null)dropoutText+=` / Context base ${fixed(ctxTiming.baseLatencyMs,1)}・out ${fixed(ctxTiming.outputLatencyMs,1)} ms / ${ctxTiming.policy||"--"}`;
    }
    const fs=status.filterSafety||{},suspects=Array.isArray(fs.suspicious)&&fs.suspicious.length?fs.suspicious:(Array.isArray(fs.highChurn)&&fs.highChurn.length?fs.highChurn:(Array.isArray(fs.recent)?fs.recent.slice(0,3):[]));
    const biquadText=suspects.length?suspects.slice(0,4).map(x=>`${x.label||`Biquad #${x.id}`} / ${x.type||"?"} ${fixed(x.frequency,0)}Hz Q${fixed(x.Q,2)} G${fixed(x.gain,1)}dB / ${count(x.writes2s)}更新/2s / 元:${x.lastSource||"不明"}${x.lastSourceDetails?.preset?`(${x.lastSourceDetails.preset})`:""}${x.creationSite?` / ${String(x.creationSite).replace(/^at\s+/,"")}`:""}`).join("\n"):`登録 ${count(fs.count)} / 直近5秒の係数更新なし`;
    const sourceRank=Array.isArray(fs.sourceRanking)?fs.sourceRanking:[];
    const topSource=sourceRank[0];
    const warningRisk=topSource&&Number(topSource.writes2s)>=8?"高":topSource&&Number(topSource.writes2s)>=4?"中":"低";
    const biquadWarningText=`Chromium警告は直接捕捉不可 / 推定リスク ${warningRisk}${topSource?` / 最多更新元 ${topSource.source} ${count(topSource.writes2s)}回/2s`:" / 高頻度更新なし"}`;
    const deq=status.dynamicEqStability||{};
    const cs=deq.clarityShadow||{};
    const dynamicEqText=`${deq.held?`TRANSIENT HOLD / 残り ${fixed((Number(deq.holdRemainingMs)||0)/1000,2)}秒`:`安定 / holdなし`} / Voice ${count(deq.voiceEqCommits)} commit・${count(deq.voiceEqSkipped)} skip (${count(deq.voiceCommitMs)}ms) / Seam ${count(deq.seamEqCommits)} commit・${count(deq.seamEqSkipped)} skip (${count(deq.seamCommitMs)}ms)${deq.clarityShadow?` / Clarity shadow ${cs.activeBank||"--"}${cs.transitioning?" XFADE":""} ${count(cs.settleMs)}+${count(cs.xfadeMs)}ms / ${count(cs.commits)} switch・${count(cs.deferred)} defer`:""} / hold ${count(deq.holdEvents)}回${deq.lastHoldReason&&deq.lastHoldReason!=="none"?` / ${deq.lastHoldReason}`:""}`;
    const hostEvents=Array.isArray(status.recentDspTransitions)?status.recentDspTransitions:[];
    // FIX64: prefer Atomic events stamped on host receipt so all displayed event ages
    // use the same Date.now() domain as Hall/Scene/Valley/Edge. Retain the Worklet-age
    // stream in runtime for low-level audits, but do not mix clock domains in one list.
    const atomicHostEvents=Array.isArray(r.recentTransitionEventsHostClock)?r.recentTransitionEventsHostClock:[];
    const atomicEvents=atomicHostEvents.length?atomicHostEvents:(Array.isArray(r.recentTransitionEvents)?r.recentTransitionEvents:[]);
    const eventLabel=e=>{
      const age=fixed((Number(e.ageMs)||0)/1000,2)+"s前";
      if(e.type==="atomic-commit")return `${age} Atomic commit v${count(e.version)} ${e.mode||"?"} ${fixed(e.fadeMs,0)}ms α${fixed(e.alpha,2)} Δ${fixed(e.rawDeltaPercent,1)}→${fixed(e.stableDeltaPercent,1)}%${e.reason?` / ${e.reason}`:""}${Number(e.hostWaitHops)>0?` / hostWait ${count(e.hostWaitHops)}hop`:""}`;
      if(e.type==="atomic-morph-end")return `${age} Atomic morph end v${count(e.version)} ${e.mode||"?"}`;
      if(e.type==="clarity-shadow")return `${age} Clarity ${e.bank||"?"} ${fixed(e.targetDb,2)}dB ${e.source||""}`;
      if(e.type==="scene-biquad")return `${age} Scene Biquad ${e.preset||""}`;
      if(e.type==="voice-shadow")return `${age} Voice shadow ${e.mode||""}`;
      if(e.type==="seam")return `${age} Seam ${fixed(e.targetDb,2)}dB`;
      if(e.type==="valley")return `${age} Valley ${fixed(e.depthDb,2)}dB${Number(e.reverseGuardMs)>0?` / →Atomic guard ${fixed(e.reverseGuardMs,0)}ms`:""}`;
      if(e.type==="edge")return `${age} Edge wet ${fixed(e.wet,3)}${Number(e.reverseGuardMs)>0?` / →Atomic guard ${fixed(e.reverseGuardMs,0)}ms`:""}`;
      if(e.type==="hall-adapt")return `${age} Hall ${e.active?"AI":"base"}`;
      if(e.type==="transient-hold")return `${age} ${e.kind||"transient"} ${e.action||"hold"}${Number(e.holdAgeMs)>0?` ${fixed(e.holdAgeMs,0)}ms`:""}`;
      return `${age} ${e.type||"event"}`;
    };
    const recentTransitionText=[...hostEvents,...atomicEvents].filter(e=>Number(e?.ageMs)<=2500).sort((a,b)=>Number(a.ageMs)-Number(b.ageMs)).slice(0,10).map(eventLabel).join("\n")||"直近2.5秒に遷移イベントなし";
    const pd=status.presetDiagnostics||{};
    const presetText=`現在 ${pd.current||settings.preset||"--"}${pd.previous?` / 前 ${pd.previous}`:""}${number(pd.lastAppliedAtMs)?` / ${fixed(Math.max(0,Date.now()-pd.lastAppliedAtMs)/1000,1)}秒前`:""} / 適用 ${count(pd.applyCount)}回 / Scene Biquad ${count(pd.sceneBiquadApplies)}回・抑制 ${count(pd.sceneBiquadSkipped)}回${Array.isArray(pd.changedKeys)&&pd.changedKeys.length?` / 変更 ${pd.changedKeys.slice(0,8).join(",")}`:""}`;
    const st=status.settingsTransition||{};
    const settingsTransitionText=st.active?`SETTLING / 残り ${fixed((Number(st.remainingMs)||0)/1000,2)}秒 / 動的更新を一時保持 / 変更 ${Array.isArray(st.changedKeys)?st.changedKeys.slice(0,8).join(","):"--"}`:`安定 / 最終変更 ${number(st.lastChangeAgeMs)===null?"--":fixed(Number(st.lastChangeAgeMs)/1000,1)+"秒前"} / 遷移 ${count(st.count)}回 / 動的抑止 ${count(st.dynamicGuardSkips)} tick`;
    const xa=status.crossDspArbiter||{};
    const crossDspText=Object.keys(xa).length
      ?`${xa.active?"Atomic保護中":"idle"} / Atomic残り ${fixed(Number(xa.atomicGuardRemainingMs)||0,0)}ms / Atomic guard ${count(xa.atomicGuardEvents)} / host defer ${count(xa.hostDefers)} (${xa.lastDeferredType||"none"}) / Atomic defer ${count(xa.atomicDefers)}hop / host hold ${count(xa.hostHoldHops)}hop / last host ${xa.lastHostGuardType||"none"}${Array.isArray(xa.lastHostGuardSources)&&xa.lastHostGuardSources.length?` [${xa.lastHostGuardSources.join("+")}]`:""} / host構造 ${fixed(Number(xa.hostStructuralRemainingMs)||0,0)}ms ${xa.hostStructuralOwner||"none"} / struct commit ${count(xa.hostStructuralCommits)} defer ${count(xa.hostStructuralDefers)} (${xa.hostStructuralLastDeferredType||"none"}) / transient残り ${fixed(Number(xa.transientGuardRemainingMs)||0,0)}ms / V/E hold ${count(xa.transientDefers)}・release ${count(xa.transientReleases)}・stale ${count(xa.transientStaleDrops)} / reverse ${count(xa.transientReverseGuards)}×${fixed(Number(xa.transientReverseGuardMs)||0,0)}ms (${xa.lastTransientReverseGuardType||"none"}) / ${xa.lastTransientAction||"none"}`
      :"未取得";
    // FIX66: immutable incident text. Every displayed number is taken from the frozen snapshot.
    const inc=status.staticIncident||null;
    const incidentClock=ms=>{if(!Number.isFinite(Number(ms)))return "--";const d=new Date(Number(ms)),z=n=>String(n).padStart(2,"0"),m=String(d.getMilliseconds()).padStart(3,"0");return `${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}.${m}`;};
    const incidentOffset=ms=>{const n=Number(ms)||0;return `${n>=0?"+":""}${Math.round(n)}ms`;};
    const incidentEvent=e=>{if(!e)return "";const o=incidentOffset(e.offsetMs);if(e.type==="atomic-commit")return `${o} Atomic v${count(e.version)} ${e.mode||"?"} ${fixed(e.fadeMs,0)}ms Δ${fixed(e.rawDeltaPercent,1)}→${fixed(e.stableDeltaPercent,1)}%`;if(e.type==="atomic-morph-end")return `${o} Atomic end v${count(e.version)} ${e.mode||"?"}`;if(e.type==="valley")return `${o} Valley ${fixed(e.depthDb,2)}dB`;if(e.type==="edge")return `${o} Edge ${fixed(e.wet,3)}`;if(e.type==="hall-adapt")return `${o} Hall ${e.active?"AI":"base"}`;if(e.type==="scene-biquad")return `${o} Scene ${e.preset||""}`;if(e.type==="seam")return `${o} Seam ${fixed(e.targetDb,2)}dB`;if(e.type==="clarity-shadow")return `${o} Clarity ${e.bank||"?"}`;if(e.type==="voice-shadow")return `${o} Voice ${e.mode||""}`;return `${o} ${e.type||"event"}`;};
    let staticIncidentText="未固定 / 実測zero・render gap・Safety異常は自動固定 / 耳で感じたノイズ・音切れは「今の異常を固定」で保存";
    if(inc){const ia=inc.atomic||{},iw=ia.renderWatchdog||{},fw=inc.final?.renderWatchdog||{},it=ia.temporalHrtf||{},ib=ia.bassGuard||{},ix=inc.crossDsp||{},ic=inc.cause||{},lc=ia.latestCommit||null;const confidence={confirmed:"確定異常",measured:"実測異常",candidate:"原因候補",unknown:"原因未確定"}[ic.confidence]||ic.confidence||"原因候補";const cause=`${confidence}: ${ic.text||"未分類"}${number(ic.separationMs)!==null?` / 間隔 ${fixed(ic.separationMs,0)}ms`:""}`;const atomicLine=`Atomic v${count(ia.version)}${lc?` / ${lc.mode||"?"} ${fixed(lc.fadeMs,0)}ms`:""} / α${fixed(it.alpha,2)} / FIRΔ ${fixed(it.rawDeltaPercent,2)}→${fixed(it.stableDeltaPercent,2)}% / RT ${count(ia.realtimePressure)}/2 / overrun ${count(ia.overrunBlocks)} / fault ${count(ia.audioFaultCount)}`;const dropoutLine=`render gap A${count(iw.renderGapCount)} F${count(fw.renderGapCount)} / 閾値 A>${fixed(iw.wallGapThresholdMs,1)}ms F>${fixed(fw.wallGapThresholdMs,1)}ms / max A${fixed(iw.maxWallGapMs,1)} F${fixed(fw.maxWallGapMs,1)}ms / zero event A${count(iw.unexpectedZeroEvents)} F${count(fw.unexpectedZeroEvents)}`;const guardLine=`Bass ${ib.active?"HOLD":"idle"} ${count(ib.holdHops)}hop / safe ${count(ib.safeCommits)} force ${count(ib.forcedCommits)} / hostWait ${count(ib.lastCommitHostWaitHops)}hop / CrossDSP guard残 ${fixed(ix.atomicGuardRemainingMs,0)}ms / host構造 ${fixed(ix.hostStructuralRemainingMs,0)}ms ${ix.hostStructuralOwner||"none"} / reverse ${count(ix.transientReverseGuards)}×${fixed(ix.transientReverseGuardMs,0)}ms`;const ev=(Array.isArray(inc.transitions)?inc.transitions:[]).slice(-8).map(incidentEvent).filter(Boolean).join(" | ")||"遷移記録なし";staticIncidentText=`固定 #${count(inc.id)} / ${incidentClock(inc.atMs)} / ${inc.source==="manual"?"手動":"自動"} / trigger ${inc.trigger||"--"}\n${cause}\n${atomicLine}\n${dropoutLine}\n${guardLine}\n直近固定イベント: ${ev}`;}
    const motion=Number(settings.atomicSpeed||0),motionRisk=motion>2.5?"高motion":motion>1.5?"中motion":"通常",th=a?.temporalHrtf||{};
    const temporalText=number(th.effectiveMotion)!==null?` / 音響motion ${fixed(th.requestedMotion,2)}→${fixed(th.effectiveMotion,2)} / anchor α${fixed(th.alpha,2)}${number(th.baseAlpha)!==null&&Math.abs(Number(th.baseAlpha)-Number(th.alpha))>.005?`/${fixed(th.baseAlpha,2)}`:""}${number(th.softTargetPercent)!==null?` / Δsoft ${fixed(th.softTargetPercent,1)}%${th.softLimited?" ACTIVE":""}`:""}${number(th.minAlpha)!==null?` / αfloor ${fixed(th.minAlpha,2)}${th.floorActive?" ACTIVE":""}`:""}${th.anchored?` / FIRΔ ${fixed(th.rawDeltaPercent,2)}→${fixed(th.stableDeltaPercent,2)}%`:""}`:"";
    const rtPressure=Number(a?.realtimePressure||0),commit=r.kernelCommitTiming||{},bassGuard=r.bassTransitionGuard||{},ks=r.kernelScheduler||{};
    const bassGuardText=Object.keys(bassGuard).length?` / BassGuard ${bassGuard.active?"HOLD":"idle"} ${count(bassGuard.holdHops)}hop / low ${fixed((Number(bassGuard.lowRatio)||0)*100,1)}% / RMS ${fixed(Number(bassGuard.rms)||0,3)} / slope ${fixed(Number(bassGuard.slopeDbPerHop)||0,2)}dB/hop / crest ${fixed(Number(bassGuard.crest)||0,2)} / safe ${count(bassGuard.safeCommits)}・defer ${count(bassGuard.deferredForceHops)}・force ${count(bassGuard.forcedCommits)} / last ${bassGuard.lastCommitMode||"--"}${bassGuard.lastCommitReason?`(${bassGuard.lastCommitReason})`:""} / bass-age ${count(bassGuard.eligibleAgeHops)}hop / last host-wait ${count(bassGuard.lastCommitHostWaitHops)}hop${bassGuard.lastForcedReason&&bassGuard.lastForcedReason!=="none"?` / last force ${bassGuard.lastForcedReason}`:""}`:"";
    const schedulerText=Object.keys(ks).length?` / Scheduler ${ks.mode||"--"} / gap ${fixed(Number(ks.minCommitGapMs)||0,0)}ms / coalesce ${count(ks.coalescedUpdates)} / morph待ち ${count(ks.morphWaitHops)}hop・gap待ち ${count(ks.minGapWaitHops)}hop / commit age ${fixed(Number(ks.lastCommitAgeHops)||0,1)}hop`:"";
    const atomicMotionText=!known?"未取得":`${r.kernelTransition||"--"} / FIR v${count(a?.activeVersion)} / 係数切替 ${r.coefficientsChanging?"中":"なし"}${r.kernelUpdatePending?" / 更新待ち":""} / motion ${motion.toFixed(2)} (${motionRisk}) / 再生成 ${count(a?.motionUpdateIntervalMs)}ms周期${temporalText}${bassGuardText}${schedulerText} / RT pressure ${count(rtPressure)}/2・throttle ${count(a?.motionThrottleCount)} / kernel commit ${fixed(commit.lastMs,3)}ms (max ${fixed(commit.maxMs,3)}ms) / host検証 ${count(commit.hostValidated)}`;
    const routingText=!Object.keys(routing).length?"未取得":`要求3D ${routing.requested3d?"ON":"OFF"} / 所有 ${routing.owner||"none"} / Standard ${routing.standardSpatialEffective?"実効":"BYPASS"} / Atomic IN ${routing.atomicInputConnected?"OK":"?"} OUT ${routing.atomicOutputConnected?"OK":"?"} / Final ${routing.finalOutputConnected?"OK":"?"}${number(routing.standardSpatialBypassParamSkips)!==null?` / Standard隠れ更新抑止 ${count(routing.standardSpatialBypassParamSkips)}`:""}`;
    const hr=a?.hrtfRouting||{};
    const hrtfRoutingText=!a?"未取得":`所有 ${hr.owner||"--"} / Atomic ${hr.atomicHrtf||"--"} / pre-HRTF ${hr.preAtomicHrtf||"--"} / Standard ${hr.standardSpatial||"--"} / post ${hr.postAtomicStage||"--"} / 二重HRTF ${hr.duplicateAudibleHrtf?"疑い":"なし"} / 補間 ${hr.interpolation||"--"}${a?.temporalHrtf?` / temporal-anchor α${fixed(a.temporalHrtf.alpha,2)}`:""}`;
    const compositeText=!a?"未取得":`2×2 FIRは線形重ね合わせ / 複数周波数を同時処理可 / Atomic反射場は完成ミックスへ適用${hr.fullMixReflectionField?" / full-mix reflection":""}`;
    const sup=status.safetySupervisor||{},io=sup.io||{};
    const recoveryReasons={"none":"正常","waiting-for-healthy-dsp":"健全なDSPを待機","waiting-for-input":"音声入力を待機","safety-meter-unavailable":"監視段の故障 / 再起動が必要","dsp-silent-while-source-active":"入力あり・DSP無音 / バイパス継続","non-finite-dsp-samples":"DSPの非有限値を検出","checking-healthy-dsp":"健全なDSPを確認中","recovered":"復帰済み","native-reset-budget-exhausted":"異常の再発 / 通常音声で継続 / DSP再起動が必要","native-reset-failed":"IIR再初期化に失敗 / DSP再起動が必要"};
    recoveryReasons["waiting-stage-telemetry"]="各DSP段の新しい診断を待機";
    const recoveryReason=sup.recoveryReason?.startsWith("unhealthy-dsp-stage:")?"非有限値が残る段: "+sup.recoveryReason.slice(20):recoveryReasons[sup.recoveryReason]||"未取得";
    const safetyReason=sup.lastFault?`${sup.lastFault.stage}: ${sup.lastFault.reason} / 非有限 ${count(sup.lastFault.nonFiniteCount)}`:"記録なし";
    const current=v=>known?count(v):"--";
    const rows={
      diagAtomicState:`${requested?"要求ON":"要求OFF"} / ${state}`,
      diagSafetyReason:safetyReason,
      diagSafetyIo:`入力 ${db(io.input?.peak)} / 出力 ${db(io.output?.peak)}${number(io.measuredAtMs)>0?` / ${fixed(Math.max(0,Date.now()-io.measuredAtMs)/1000,2)}秒前`:" / 未取得"}`,
      diagSafetyRecovery:`${recoveryReason}${sup.latched?` / 健全 ${count(sup.stableReports)}報告`:""}${number(sup.nativeFilterResets)!==null?` / IIR再初期化 ${count(sup.nativeFilterResets)}回`:""}`,
      diagAudioStageFaults:[["AI",status.aiHiRes],["5-Stem",status.stemSeparation],["R5",status.realityResolution],["Amp",status.virtualAmp]].filter(([,m])=>m).map(([name,m])=>`${name}: ${m.error||m.faultReason||"正常"}${number(m.nonFiniteInputs)!==null?` / 非有限入力 ${count(m.nonFiniteInputs)}`:""}`).join("\n")||"未取得",
      diagAtomicBackend:audio,
      diagAtomicGpuCapability:!a?"未初期化":g.gpuFault?"GPU異常 / CPUで継続":a.safetyBypass&&a.workerStatus==="ready"?"正常なWorkerを維持 / 音声は安全バイパス":a.workerStatus==="stopped"?"停止":a.workerStatus==="failed"?"空間計算の異常 / CPUで継続":a.workerStatus==="initializing"?"初期化・自己検証中":a.gpuFaultLatched?"GPU異常 / 音声採用停止":a.gpuInfo?.backend==="webgpu"?a.gpuInfo.gpuAudio?"自己検証済み / 音声利用可能":"空間FIRのみ / 音声はCPU":settings.atomicBackend==="cpu"?"CPUを選択":"CPU / GPU利用不可または未確認",
      diagAtomicGpuReason:reasons[gpuReason]||gpuReason||(!a?.enabled?"待機":a.workerStatus==="initializing"?"自己検証中":"--"),
      diagAtomicWebgpu:g.webgpuAvailable===true?"available":g.webgpuAvailable===false?"unavailable":"未取得",
      diagAtomicDevice:g.deviceState||"未取得",diagAtomicGpuAudio:gpuState,
      diagAtomicCompute:`中央値 ${fixed(compute.medianMs)} / P95 ${fixed(compute.p95Ms)} ms${g.timestampSupported===false?" / timestamp-query非対応":""}${timingWindow}`,
      diagAtomicReadback:`中央値 ${fixed(readback.medianMs)} / P95 ${fixed(readback.p95Ms)} ms（queue・copy・map・JSを含む残差） / map待機 P95 ${fixed(g.mapWaitP95Ms)} ms${timingWindow}`,
      diagAtomicTotal:`中央値 ${fixed(total.medianMs)} / P95 ${fixed(total.p95Ms)} ms / 実時間予算 ${fixed(g.admissionBudgetMs)} ms${timingWindow}`,
      diagAtomicTransport:probe&&Number(probe.samples)>0?`実通信校正 P50 ${fixed(probe.p50Ms)} / P95 ${fixed(probe.p95Ms)} ms + GPU P95 ${fixed(probe.benchmarkP95Ms)} / 合成P95 ${fixed(probe.combinedP95Ms)} / lead ${fixed(probe.leadMs)} ms / ${count(probe.samples)} samples`:r.gpuDirectTransport?.active?`${r.gpuDirectTransport.mode==="shared-ring"?"SharedArrayBuffer GPU ring":"AudioWorklet↔GPU Worker直結"} P50 ${fixed(r.gpuDirectTransport.p50Ms)} / P95 ${fixed(r.gpuDirectTransport.p95Ms)} ms / ${count(r.gpuDirectTransport.samples)} samples`:`offscreen relay / Host↔Worker P95 ${fixed(tp95("communicationMs"))} ms / 通信予約 ${fixed(g.communicationReserveMs)}・Worklet余裕 ${fixed(g.workletReserveMs)} ms`,
      diagAtomicFdl:g.audioAlgorithm?`${g.selectedFFT||"--"} / 定常入力FFT ${count(g.inputFftsPerSteadyBatch)}回 / readback ${count(g.readbackSlots)}本 / f32`:"未取得",
      diagAtomicDeadlineWindow:r.deadlineWindow?`累積 ${count(r.gpuDeadlineMisses)} / ${count(r.deadlineWindow.misses)} / 直近 ${count(r.deadlineWindow.blocks)} batch（最大64） / 一時降格 ${count(r.deadlineDemotions)}回`:"未取得",
      diagAtomicAdoptionIndex:`benchmark ${count(g.gpuAdoptionIndex)}/100 / live ${number(r.gpuAdoptionIndex)===null?"N/A":fixed(r.gpuAdoptionIndex,1)+"/100"} / ${r.gpuAssistState||(!g.gpuAudio?"inactive":"--")} / ${g.gpuAudio?"CPU WASM hot + GPU speculative":"GPU音声不採用・CPU hot laneのみ"} / lead ${fixed(r.gpuLeadMs??g.gpuLeadMs,2)} ms`,
      diagAtomicSafety:status.safetyFaultLatched?`${sup.recoveryReason==="checking-healthy-dsp"?"recovery":"bypass"} / ${sup.recoveryReason||"waiting"}`:"normal",
      diagStageAmpInput:stageText(stages["Virtual Amp input (upstream DSP)"]),diagStageAmp:stageText(stages["Virtual Amp output"]),diagStageLimiter:stageText(stages["Limiter output"]),diagStageStereo:stageText(stages["Stereo Recovery output"]),diagStageAtomicInput:stageText(stages["Atomic Sphere input"]||am.atomicInput),diagStageAtomicCpu:stageText(am.atomicCpuOutput),diagStageAtomicGpu:stageText(a?.gpuOutputMetrics||am.atomicGpuOutput)+(number(a?.gpuOutputMetrics?.measuredAtMs)!==null?` / ${fixed(Math.max(0,Date.now()-a.gpuOutputMetrics.measuredAtMs)/1000,2)}秒前`:""),diagStageFinalCorrection:stageText(stages["Final FIR/IIR output"]),diagStageFinalInput:stageText(stages["Final guard input"]),diagStageFinal:stageText(stages["Final output"]),
      diagAtomicGpuDeadline:number(g.audioBenchmarkP95Ms)===null?"--":`読戻し込み 中央 ${fixed(g.audioBenchmarkP50Ms,2)} / P95 ${fixed(g.audioBenchmarkP95Ms,2)} ms / 採用予算 ${fixed(g.admissionBudgetMs,2)} ms / 残り期限 ${fixed(g.remainingDeadlineMs,2)} ms`,
      diagAtomicStereo:a?.stereoEnabled===false?"OFF":a?.stereoEnabled?`${gpuUsed?"GPU FFT":"CPU継続経路"} / 2×2 FIR / Side ×${fixed(a.stereoSideGain,3)}`:"--",
      diagAtomicHorizontal:axis(sp?.horizontalPercent),diagAtomicFrontBack:axis(sp?.frontBackPercent),diagAtomicVertical:axis(sp?.verticalPercent),
      diagAtomicDirectionalBalance:sp?`前 ${fixed(sp.frontPercent,1)} / 後 ${fixed(sp.rearPercent,1)}% · 上 ${fixed(sp.upperPercent,1)} / 下 ${fixed(sp.lowerPercent,1)}% · 仰角 ${fixed(sp.elevationMinDeg,1)}〜${fixed(sp.elevationMaxDeg,1)}°`:"--",
      diagAtomicWet:known?`Mix ${fixed(number(r.mix)===null?null:r.mix*100,1)}% / Wet +${fixed(r.wetGainDb,1)} dB / RMS ${db(r.wetRms)}${r.wetBalance?.enabled?` / FIX75 Wet/Dry目標 ${fixed(r.wetBalance.targetDb,0)} dB・補正 +${fixed(r.wetBalance.correctionDb,1)} dB`:""}`:"未測定",
      diagAtomicCtc:ct?`要求 ${a?.ctc?.requestedEnabled===false?"OFF":"ON"} / ${ct.faultBypass?"異常 / CTCバイパス":ctcReason[ct.reason]||"--"} / ${ct.outputClass||"--"}${a?.ctc?.profile?" / "+a.ctc.profile:""}${!ctcFresh?" / 実行反映待ち":""}`:"--",
      diagAtomicCtcModel:ct?.enabled?`${a?.enabled?"CPU IIR":"実行停止"} / 交差遅延 ${fixed(ct.delayMs,3)} ms / Feedback ${fixed(ct.appliedFeedback??ct.feedback,3)} / 3.2 kHz LPFモデル（未実測）`:ct?`非適用 / ${ctcReason[ct.reason]||ct.reason}`:"非適用",
      diagAtomicWorker:!a?"未開始":`${a.workerStatus||"--"}${a.workerBusy?" / 計算中":""}${a.pendingBuild?" / 最新設定の反映待ち":""}`,
      diagSpatialRouting:routingText,
      diagAudioDropout:dropoutText,
      diagStaticIncident:staticIncidentText,
      diagDeepStageScan:deepStageText,
      diagBiquadCause:biquadText,
      diagBiquadWarning:biquadWarningText,
      diagDynamicEqStability:dynamicEqText,
      diagPresetBiquad:presetText,
      diagSettingsTransition:settingsTransitionText,
      diagDspTransitionEvents:recentTransitionText,
      diagCrossDspArbiter:crossDspText,
      diagAtomicMotion:atomicMotionText,
      diagAtomicAdapter:a?.gpuInfo?.adapter?`${["stopped","failed"].includes(a.workerStatus)||a.gpuInfo.backend!=="webgpu"?"直近: ":""}${a.gpuInfo.adapter}${g.powerPreferenceStatus==="windows-browser-selected"?" / Windows: ブラウザーが選択":""}`:"未取得",
      diagAtomicRate:a?`${count(a.sampleRate)} Hz / ${a.contextState||"--"}`:"未開始",
      diagAtomicRuntime:!known?"音声段の報告なし":`${fresh?"更新あり":"更新停止"} / ${fixed(number(a.runtimeAgeMs)===null?null:number(a.runtimeAgeMs)/1000,2)}秒前 / run ${count(r.runGeneration)}`,
      diagAtomicHrtf:`${source} / ${hrtfState}${a?.hrtfRouting?.interpolation?` / ${a.hrtfRouting.interpolation}`:""}`,
      diagAtomicHrtfRouting:hrtfRoutingText,
      diagAtomicComposite:compositeText,
      diagAtomicShells:"+79e / K 2 · L 8 · M 18 · N 32 · O 18 · P 1",
      diagAtomicFieldTime:field?`${count(field.sourceCount)}音源 / 反射開始 ${fixed(field.requestedFirstDelayMs?.min,2)}〜${fixed(field.requestedFirstDelayMs?.max,2)}ms / 加重平均 ${fixed(field.requestedFirstDelayMs?.weightedMean,2)}ms / σ${fixed(field.requestedFirstDelayMs?.weightedStd,2)}ms` : "未計算（係数生成待ち）",
      diagAtomicFieldStereo:field?.impulse?`FIR L/R相関 ${fixed(field.impulse.earCorrelationMono,4)} / Side-Mid ${fixed(field.impulse.sideMidDb,2)}dB / 右-左 立上り差 ${fixed(field.impulse.rightMinusLeftOnsetMs,3)}ms / 独立差分 ${fixed(100*field.impulse.independentEnergyFraction,2)}%` : "未計算（係数生成待ち）",
      diagAtomicKernel:a?`${count(a.kernelLength)} tap / v${count(a.activeVersion)} / L1 ${fixed(a.l1Bound,4)} / 係数倍率 ${fixed(a.normalization,4)}`:"未作成",
      diagAtomicFir:a?`${a.firAvailable===false&&a.firRequestedEnabled?"FIR利用不可 / 空間処理は継続":a.firEnabled?"ON / 257 tap":"OFF"}${a.firPending?" / 更新待ち":""} / ${fixed(a.firGroupDelayMs,3)} ms`:"未開始",
      diagAtomicFirGains:a?`${gains(a.firGainsDb)}${a.firPending?`（要求 ${gains(a.firRequestedGainsDb)}）`:""}`:"--",
      diagAtomicIir:!i?"未確認":!i.enabled?"OFF / 補正なし":`${i.modelEnabled?`${i.model} ${count(i.modelStrength)}%`:""}${i.modelEnabled&&i.calibrationEnabled?" + ":""}${i.calibrationEnabled?`実測補正 ${count(i.calibrationStrength)}%`:""}`,
      diagAtomicLatency:a?`直音の共通遅延 ${fixed((a.directSpatialLatencyFrames||0)*1000/Math.max(1,a.sampleRate||48000),3)} / FIR ${fixed(a.firGroupDelayMs,3)} / 反射場transport ${fixed(a.wetTransportLatencyMs,3)} ms`:"--",
      diagAtomicCounts:`GPU ${current(r.gpuBlocksUsed)} / CPU ${current(r.cpuBlocksUsed)} / 最新区間 GPU ${current(r.reportGpuBlocks)}・CPU ${current(r.reportCpuBlocks)}`,
      diagAtomicRejects:`期限遅れ ${current(r.lateGpuBlocks)} / 不正 ${current(r.invalidGpuBlocks)} / 旧版 ${current(r.staleGpuBlocks)} / 重複 ${current(r.duplicateGpuBlocks)} / 待ち ${current(r.gpuQueueDrops)}`,
      diagAtomicQueue:known?`${count(r.inFlight)} / 2 件、係数切替 ${r.coefficientsChanging?"中":"なし"}${r.kernelUpdatePending?" / 最新係数の反映待ち":""}`:"--",
      diagAtomicLevels:known?`入力 ${db(r.inputPeak)} / 出力 ${db(r.outputPeak)} / RMS ${db(r.outputRms)}`:"未測定",
      diagAtomicTiming:!known?"未取得":r.timingSupported?`${r.cpuConvolverBackend||"CPU FIR"} / 直近 ${fixed(r.lastProcessMs,3)} / 平均 ${fixed(r.emaProcessMs,3)} / 最大 ${fixed(r.maxProcessMs,3)} ms`:`${r.cpuConvolverBackend||"CPU FIR"} / AudioWorklet壁時計は取得不可`,
      diagAtomicBudget:!known?"未測定":r.timingSupported?`1ブロック ${fixed(r.quantumBudgetMs,3)} ms / 超過 ${count(r.overrunBlocks)} / 非有限入力 ${count(r.nonFiniteInputs)}`:`処理時間 未測定 / 非有限入力 ${count(r.nonFiniteInputs)}`,
      diagAtomicRecovery:status.safetyFaultLatched?"全体DSPの安全バイパス / 通常音声の経路へ":!known?"--":`音声異常 ${count(r.audioFaultCount)} / ${r.audioFaultLatched?"空間処理を停止 / 通常音声で継続":"継続中"}${a?.gpuFaultLatched||r.gpuFaultLatched?" / GPU採用停止":""}`,
      diagAtomicAi:a?.ai===false?"非AI / 推論・学習なし":a?"状態未確認":"非AIモジュール / 未開始",
      diagAtomicErrors:[errors,status.safetyFaultLatched?`Supervisor: ${safetyReason}`:""].filter(Boolean).join("\n")||(a?"なし":"未取得"),
      diagAtomicEvents:[...(a?.events||[]),...(sup.history||[]).map(e=>({...e,scope:"supervisor",message:`${e.stage}: ${e.reason}`}))].sort((x,y)=>x.atMs-y.atMs).slice(-6).map(e=>`${new Date(e.atMs).toLocaleTimeString("ja-JP")} ${e.scope}: ${e.message}`).join("\n")||"記録なし"
    };
    const summary=a?.enabled?`+79e / 79仮想音源 / ${audio} / ${source}${a.firEnabled?` / FIR ${fixed(a.firGroupDelayMs,2)} ms`:""}${level==="warn"?" / 要確認":""}`:requested?`Atomic Sphere: ${state}`:"Atomic Sphere: OFF";
    return {state,level,summary,rows};
  }
  function render(status,settings){
    latest={status,settings};const result=view(status,settings);
    for(const [id,value] of Object.entries(result.rows)){const node=document.getElementById(id);if(node&&node.textContent!==value)node.textContent=value;}
    for(const [id,key] of [["diagAtomicHorizontal","horizontalPercent"],["diagAtomicFrontBack","frontBackPercent"],["diagAtomicVertical","verticalPercent"]]){
      const meter=document.getElementById(`${id}Meter`),value=number(status?.atomicSphere?.spread?.[key]);if(meter){meter.value=value??0;meter.hidden=value===null;}
    }
    const summary=document.getElementById("atomicState");if(summary){summary.textContent=result.summary;summary.dataset.state=result.level;summary.title=result.rows.diagAtomicErrors;}
    const health=document.getElementById("atomicDiagnosticHealth");if(health){health.textContent=result.state;health.dataset.state=result.level;}
    const button=document.getElementById("atomicExportDiagnostics");if(button)button.disabled=!latest;
    const freeze=document.getElementById("atomicCaptureIncident");if(freeze)freeze.disabled=Boolean(status?.staticIncident);
    const clear=document.getElementById("atomicClearIncident");if(clear)clear.disabled=!status?.staticIncident;
    return result;
  }
  function exportReport(){
    if(!latest)return null;
    const settings=Object.fromEntries(Object.entries(latest.settings).filter(([k])=>k.startsWith("atomic")||k.startsWith("headphone")&&!/Device|Label|Sink/i.test(k)||["hrtfProfile","hrtfAmount","hrtfEnabled","hiResMode","aiHiResEnabled"].includes(k)));
    return JSON.parse(JSON.stringify({version:globalThis.chrome?.runtime?.getManifest?.().version||null,date:new Date().toISOString(),
      scope:"Live Atomic Sphere diagnostics. Atomic levels precede final FIR/IIR; supervisor I/O meters cover captured input and final-guard output in short stereo windows. Timing covers Atomic only; no listening, physical device or full-system performance verdict.",
      active:latest.status?.active||false,safetyFaultLatched:Boolean(latest.status?.safetyFaultLatched),supervisor:latest.status?.safetySupervisor||null,settings,atomicSphere:latest.status?.atomicSphere||null,outputGuard:latest.status?.outputGuard||null,
      audioContextTiming:latest.status?.audioContextTiming||null,spatialRouting:latest.status?.spatialRouting||null,filterSafety:latest.status?.filterSafety||null,presetDiagnostics:latest.status?.presetDiagnostics||null,settingsTransition:latest.status?.settingsTransition||null,staticIncident:latest.status?.staticIncident||null,
      dspStages:latest.status?.dspStages||null,audioFaults:{hiRes:{faultBypass:latest.status?.aiHiRes?.faultBypass??null,faultCount:latest.status?.aiHiRes?.faultCount??null,faultReason:latest.status?.aiHiRes?.faultReason??null,error:latest.status?.aiHiRes?.error??null},hall:{audioFaultCount:latest.status?.concertHall?.audioFaultCount??null,lastAudioFault:latest.status?.concertHall?.lastAudioFault??null,error:latest.status?.concertHall?.error??null},realityResolution:latest.status?.realityResolution||null,stemSeparation:latest.status?.stemSeparation||null,virtualAmp:latest.status?.virtualAmp||null,virtualAmpError:latest.status?.virtualAmp?.error??null}}));
  }
  globalThis.YurikaAtomicDiagnostics=Object.freeze({view,render,exportReport});
})();
