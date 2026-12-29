import { storageTiming } from '../twin/experiment/report';
import { presentationDiagnostic, presentationDiagnosticChange, presentationDiagnosticIdentity, presentationDiagnosticsEnabled } from '../twin/presentation/diagnostics';
import { WalkthroughPanel } from './WalkthroughPanel';
import { createResultWalkthrough, walkthroughSourceIdentity, walkthroughShots, type WalkthroughDefinition } from '../twin/presentation/walkthrough';
import { initialPlayback, playbackReducer } from '../twin/presentation/playback';
import type { PresentationSceneReadiness } from '../scene/presentationCamera';
import type { InspectDecisionEvidence } from './DecisionExplanation';
import type { DecisionCampaign, DecisionResult } from '../twin/decision/types';
import { useInspection } from './useInspection';
import type { OperatorEvent } from '../twin/presentation/history';
import { AssetContext, WorkspaceGuide, InspectionContext, OperatorTimeline } from './OperatorExperience';
import { assetOperatingStatus } from '../twin/presentation/assets';
import { DecisionPanel } from './DecisionPanel';
import { TransferPanel } from './TransferPanel';
import { activePowerDesign } from '../twin/transfer/topology';
import type { ExperimentDefinition } from '../twin/experiment/types';
import { ExperimentPanel, ExperimentReport, ExperimentComparison, CounterfactualReport } from './ExperimentPanel';
import { signatureDemonstration, referenceExperiment } from '../twin/experiment/demonstrations';
import { counterfactualDefinition } from '../twin/experiment/runner';
import { createExperimentDefinition } from '../twin/experiment/definition';
import { REFERENCE_CATALOG, resolveSpecification, roleForAsset, equipmentFor, updateEconomicAssumptions, installedEquipmentIdentity, engineeringIdentity } from '../twin/catalog/equipment';
import { lazy, Suspense, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import {
  Activity,
  ArrowRightLeft,
  Blocks,
  BookOpen,
  ChevronDown,
  ChevronUp,
  CircleHelp,
  Compass,
  Database,
  Folder,
  Maximize2,
  Minimize2,
  PanelsTopLeft,
  Ruler,
  ScanLine,
  SlidersHorizontal,
  StepForward,
  UnfoldHorizontal,
  Play,
  Pause,
  RotateCcw,
  Layers,
  Box,
  Droplets,
  X,
} from 'lucide-react';
import {
  buildDesign,
  replaceEquipment,
  reconfigureDesign,
  DEFAULT_CONFIG,
  moduleAssets,
  resolveAsset,
  withNetworkPreset,
  withNetworkConnectionEnabled,
} from '../twin/assets/design';
import type { NetworkPreset } from '../twin/network-contract';
import { TwinNetworkPanel } from './TwinNetworkPanel';
import {
  billOfEquipment,
  conservationResiduals,
  engineeringReport,
  inventoryCSV,
  resultsCSV,
  signatureEvents,
  topologyForSelection,
} from '../twin/analysis/reports';
import { summarize, initializeExperimentFromState } from '../twin/engine/simulation';
import {
  compatibilityFor,
  parseProject,
  projectFile,
  recalculateProject,
  serializeProject,
} from '../twin/persistence/project';
import type {
  CurrentProject,
  ProjectFile,
  ProjectProvenance,
} from '../twin/persistence/types';
import { CONTRACT, type IntegrationStep } from '../twin/persistence/limits';
import type {
  Design,
  DesignConfig,
  OperationEvent,
  SimulationState,
} from '../twin/types';
import { DataPanel, EvidencePanel, Trend } from './TwinPanels';
import { runWorkerExperiment, useTwin } from './useTwin';
import { upstreamConnections } from '../scene/twinGeometry';
import {
  preflightJSON,
  validateStructure,
} from '../twin/persistence/structure';
import './twin.css';
import './visuals/shell-v4.css';
import './visuals/workspace.css';
import './visuals/walkthrough-v5.css';
const TwinScene = lazy(() => import('../scene/TwinScene'));
const romans = ['I', 'II', 'III'],
  titles = ['Shore-connected pilot', 'Modular campus', 'Segmented archipelago'];
const num = (v: number, d = 1) =>
  Number.isFinite(v)
    ? v.toLocaleString('en-US', { maximumFractionDigits: d })
    : 'Unknown';
function download(name: string, text: string, type = 'application/json') {
  const u = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
type Focus =
  | 'campus'
  | 'selection'
  | 'cooling'
  | 'top'
  | 'platform'
  | 'module'
  | 'rack';
function NumberField({
  label,
  value,
  unit,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  unit: string;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null),
    [error, setError] = useState('');
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    if (!draft.trim() || !Number.isFinite(v) || v < min || v > max) {
      setError(`Use ${min}–${max} ${unit}`);
      setDraft(null);
      return;
    }
    onChange(v);
    setDraft(null);
    setError('');
  };
  return (
    <label className="twin-number">
      <span>{label}</span>
      <span>
        <input
          aria-label={label}
          type="number"
          min={min}
          max={max}
          step={step}
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              commit();
              e.currentTarget.blur();
            }
          }}
        />
        <small>{unit}</small>
      </span>
      {error && <small role="alert">{error}</small>}
    </label>
  );
}
function readSavedScenarios(): {
  items: { name: string; project: ProjectFile }[];
  error?: string;
} {
  try {
    const text = localStorage.getItem('neptune-v2-scenarios') ?? '[]';
    preflightJSON(text);
    const raw: unknown = JSON.parse(text);
    validateStructure(raw);
    if (!Array.isArray(raw) || raw.length > CONTRACT.maxSavedScenarios)
      throw Error('Saved scenario collection has an invalid count.');
    const items = raw.map((item) => {
      if (
        !item ||
        typeof item !== 'object' ||
        typeof item.name !== 'string' ||
        item.name.length > 60
      )
        throw Error('Saved scenario name is invalid.');
      return {
        name: item.name,
        project: parseProject(JSON.stringify(item.project)),
      };
    });
    return { items };
  } catch (problem) {
    return {
      items: [],
      error: `Saved scenario recovery failed: ${String(problem)}. Stored data was retained.`,
    };
  }
}
interface Compared {
  role?: 'faulted' | 'unfaulted';
  provenance?: ProjectProvenance;
  label: string;
  design: Design;
  state: SimulationState;
}
const workspaces = { Explore: Compass, Operate: Activity, Compare: ArrowRightLeft };
const panels = [
  { id: 'inspection', title: 'Inspector', short: 'Inspect', icon: ScanLine },
  { id: 'assets', title: 'Assets', short: 'Assets', icon: Blocks },
  { id: 'design', title: 'Design', short: 'Design', icon: SlidersHorizontal },
  { id: 'data', title: 'Data & replay', short: 'Data', icon: Database },
  { id: 'evidence', title: 'Constraints & sources', short: 'Sources', icon: BookOpen },
] as const;

export default function TwinApp() {
  const [config, setConfig] = useState<DesignConfig>(DEFAULT_CONFIG),
    [designOverride, setDesignOverride] = useState<Design | null>(null),
    [workspace, setWorkspace] = useState<'Explore' | 'Operate' | 'Compare'>(
      'Explore',
    ),
    [detail, setDetail] = useState<(typeof panels)[number]['id']>('inspection');
  // UI density lives outside project persistence and never changes engine inputs.
  const [presentationFocus, setPresentationFocus] = useState(false);
  const [streamSummary, setStreamSummary] = useState('');
  const activeOverlay = useRef<HTMLDetailsElement | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [panelExpanded, setPanelExpanded] = useState(false);
  const panelNav = useRef<HTMLElement>(null);
  const dockHeading = useRef<HTMLElement>(null);
  const dockBody = useRef<HTMLDivElement>(null);
  const closePanel = () => {
    setPanelOpen(false);
    panelNav.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  };
  const openPanel = (panel: typeof detail) => {
    if (detail !== panel) dockBody.current?.scrollTo(0, 0);
    setDetail(panel);
    setPanelOpen(true);
    setPanelExpanded(true);
  };
  const panelTitle = panels.find(panel => panel.id === detail)!.title;
  const design = useMemo(
      () => designOverride ?? buildDesign(config),
      [config, designOverride],
    ),
    sim = useTwin(design),
    { state, replay: replaySimulation, setRunning: setSimulationRunning } = sim;
  const [selectedId, setSelectedId] = useState(
      'platform-001/module-01/pump-duty',
    ),
    [focus, setFocus] = useState<Focus>('campus'),
    [resetId, setResetId] = useState(0),
    [xray, setXray] = useState(false),
    [exploded, setExploded] = useState(false),
    [dimensions, setDimensions] = useState(false),
    [inside, setInside] = useState(false),
    [notice, setNotice] = useState(''),
    [search, setSearch] = useState(''),
    [sceneReady, setSceneReady] = useState(false),
    [demo, setDemo] = useState(false),
    [inspectedEventId, setInspectedEventId] = useState<string | null>(null),
    [walkthroughSession, setWalkthrough] = useState<(WalkthroughDefinition & { sourceIdentity: string; runGeneration: number }) | null>(null),
    [pendingEvidenceView, setPendingEvidenceView] = useState<{definitionId:string; assetId:string; timeS:number; boundary:'post'|'at-or-after'} | null>(null);
  const [playback, dispatchPlayback] = useReducer(playbackReducer, initialPlayback);
  const [presentationScene, setPresentationScene] = useState<PresentationSceneReadiness | null>(null);
  const appliedWalkthroughNavigation = useRef('');
  const [appliedPresentationToken, setAppliedPresentationToken] = useState(-1);
  const temporaryPresentation = useRef<{ focus: boolean; xray: boolean; exploded: boolean; focusOwned: boolean; appearanceOwned: boolean } | null>(null);
  const pauseWalkthrough = useCallback((reason = 'Paused for inspection.') => dispatchPlayback({ type: 'pause', reason }), []);
  const releasePresentation = useCallback(() => {
    const owned = temporaryPresentation.current;
    const restored = {
      focus: owned?.focusOwned ? owned.focus : presentationFocus,
      xray: owned?.appearanceOwned ? owned.xray : xray,
      exploded: owned?.appearanceOwned ? owned.exploded : exploded,
    };
    if (owned?.focusOwned) setPresentationFocus(owned.focus);
    if (owned?.appearanceOwned) { setXray(owned.xray); setExploded(owned.exploded); }
    temporaryPresentation.current = null;
    return restored;
  }, [presentationFocus, xray, exploded]);
  const sourceIdentity = useMemo(() => walkthroughSession ? walkthroughSourceIdentity(design, state) : null, [walkthroughSession, design, state]);
  const walkthrough = walkthroughSession?.runGeneration === sim.runGeneration && walkthroughSession.sourceIdentity === sourceIdentity ? walkthroughSession : null;
  // Retire invalid guidance before rendering or scheduling another historical seek.
  // The user's replacement/modified experiment remains the active source.
  if (walkthroughSession && !walkthrough) {
    setWalkthrough(null);
    dispatchPlayback({ type: 'invalidate', reason: 'Original completed source changed.' });
    setNotice('Walkthrough ended because its original completed experiment is no longer active. Your current experiment is retained; start a result walkthrough explicitly to reload its original evidence.');
  }
  useEffect(() => { if (!walkthroughSession) releasePresentation(); }, [walkthroughSession, releasePresentation]);
  const shots = useMemo(() => walkthrough ? walkthroughShots(walkthrough) : [], [walkthrough]);
  const shot = shots[playback.shotIndex];
  const walkthroughIndex = shot?.stepIndex ?? 0;
  const sourceOrigin = sim.sourceOrigin;
  const inspection = useInspection(design, state, selectedId, sim.runGeneration);
  const displayState = inspection.displayState;
  // Preserve the single renderer/cache while an exact history worker resolves.
  // The resolving caption never presents this retained frame as the next result.
  const [retainedScene, setRetainedScene] = useState<{ generation: number; state: SimulationState } | null>(null);
  if (displayState && (retainedScene?.state !== displayState || retainedScene.generation !== sim.runGeneration)) setRetainedScene({ generation: sim.runGeneration, state: displayState });
  const sceneState = displayState ?? (retainedScene?.generation === sim.runGeneration ? retainedScene.state : state?.designIdentity === engineeringIdentity(design) ? state : null);
  const inspectionController = useRef(inspection);
  useEffect(()=>{inspectionController.current=inspection;},[inspection]);
  const [comparison, setComparison] = useState<Compared[]>([]),
    [comparisonDescription, setComparisonDescription] = useState(
      'Full load at 0s → selected duty pump trip at 30s → restore at 180s. Both runs use the same parameters through 240s.',
    ),
    [compareBusy, setCompareBusy] = useState(false),
    [savedRead] = useState(readSavedScenarios),
    [saved, setSaved] = useState(savedRead.items),
    [pendingProject, setPendingProject] = useState<{project:CurrentProject;definition:ExperimentDefinition} | null>(null),
    [inspectionProject, setInspectionProject] = useState<ProjectFile | null>(
      null,
    ),
    [replacementSpec, setReplacementSpec] = useState('pump-efficient'),
    [replayTimeS, setReplayTimeS] = useState(0);
  const [pendingPhase5,setPendingPhase5]=useState<ExperimentDefinition|null>(null);
  useEffect(()=>{if(pendingPhase5&&state?.designRevision===pendingPhase5.designRevision&&!sim.busy){const timer=setTimeout(()=>{sim.prepareExperiment(pendingPhase5);setPendingPhase5(null);},0);return()=>clearTimeout(timer);}},[pendingPhase5,state?.designRevision,sim]);
  const costScale=equipmentFor(design).economics.unitCostScale;
  const setCostScale=(value:number)=>setDesignOverride(updateEconomicAssumptions(design,{unitCostScale:value}));
  const [reducedMotion, setReducedMotion] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const changed = () => { setReducedMotion(media.matches); pauseWalkthrough('Motion preference changed. Resume explicitly.'); };
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, [pauseWalkthrough]);
  const asset = resolveAsset(design, selectedId),
    selectedModule =
      design.modules.find(
        (m) => selectedId === m.id || selectedId.startsWith(`${m.id}/`),
      ) ?? design.modules[0],
    selectedState = displayState?.modules.find((m) => m.id === selectedModule.id);
  const selectedModuleId = selectedModule.id;
  const computeSpec=resolveSpecification(design,'compute');
  const installedSpec=asset&&roleForAsset(asset.id)?resolveSpecification(design,asset.id):null;
  const proposedSpec=REFERENCE_CATALOG.find(spec=>spec.id===replacementSpec)!;
  const details = useMemo(
      () => moduleAssets(design, selectedModuleId),
      [design, selectedModuleId],
    ),
    platform = selectedModule.platformId,
    summary = inspection.mode === 'history' ? inspection.resolution?.summary ?? null : displayState ? summarize(design, displayState) : null,
    residuals = inspection.mode === 'history' ? inspection.resolution?.residuals ?? null : displayState ? conservationResiduals(design, displayState) : null,
    cost = useMemo(
      () => billOfEquipment(design, costScale),
      [design, costScale],
    );
  const topology = useMemo(
    () => topologyForSelection(displayState?activePowerDesign(design,displayState):design, selectedId),
    [design, selectedId, displayState],
  );
  const powerPaths = upstreamConnections(
    topology.filter((e) => e.medium === 'power'),
    [`${selectedModule.id}/distribution`],
  );
  const direct = topology.filter(
    (e) => e.from === selectedId || e.to === selectedId,
  );
  const select = (id: string, view: Focus = 'selection') => {
    if (!resolveAsset(design, id)) { setNotice('Unsupported asset ID. Select an installed asset from the asset list.'); return; }
    setSelectedId(id);
    if (walkthrough) pauseWalkthrough('Equipment selected for inspection.');
    setFocus(view);
    setResetId((v) => v + 1);
    setDemo(false);
  };
  const inspectEvent = (event: OperatorEvent, boundary: 'post' | 'previous' = 'post') => { select(event.assetId); setInspectedEventId(event.id); setWorkspace('Operate'); inspection.inspect(event.timeS, boundary); };
  const retainBeforeRevision = (label: string) => {
    if (!state || sim.busy) throw Error('Wait for the current worker operation to complete before changing the design.');
    const history = [...saved.slice(-(CONTRACT.maxSavedScenarios - 1)), {name: `${label} · ${state.timeS}s`, project: sim.captureProject()}];
    const serialized = JSON.stringify(history.map(item => ({name: item.name, project: JSON.parse(serializeProject(item.project))})));
    preflightJSON(serialized); validateStructure(history);
    localStorage.setItem('neptune-v2-scenarios', serialized);
    setSaved(history); sim.cancel(); setPendingProject(null);
  };
  const inspectDecisionEvidence: InspectDecisionEvidence = (run, evidence, provenance, context) => {
    if (!evidence.state || evidence.status !== 'completed') throw Error('No completed scenario is available for inspection.');
    retainBeforeRevision('Before completed decision inspection'); inspection.returnToCurrent(); setWalkthrough(null);
    const next = sim.restore(projectFile(run.design, evidence.state), provenance === 'executed' ? 'executed simulated campaign' : 'imported supplied simulated campaign evidence'); setDesignOverride(next); setConfig(next.config); setDemo(false); setWorkspace('Operate');
    const assetId = context?.assetId ?? `${next.modules[0].id}/pump-duty`;
    setSelectedId(assetId); setFocus('selection'); setResetId(value=>value+1);
    setPendingEvidenceView({definitionId:run.definition.id,assetId,timeS:context?.timeS ?? evidence.state.timeS,boundary:context?.boundary ?? 'post'});
    setNotice('Completed scenario loaded explicitly; previous active project saved in Compare. Event/history inspection does not modify the loaded result.');
  };
  const startResultWalkthrough = (campaign: DecisionCampaign, result: DecisionResult) => {
    const prepared = createResultWalkthrough(campaign,result);
    retainBeforeRevision('Before result walkthrough'); inspection.returnToCurrent(); setPendingEvidenceView(null);
    const next = sim.restore(projectFile(prepared.run.design,prepared.evidence.state), result.provenance === 'executed' ? 'executed simulated campaign' : 'imported supplied simulated campaign evidence'); setDesignOverride(next); setConfig(next.config);
    const restored = releasePresentation();
    temporaryPresentation.current = { ...restored, focusOwned: false, appearanceOwned: true };
    setWalkthrough({...prepared,sourceIdentity:walkthroughSourceIdentity(prepared.run.design,prepared.evidence.state)!,runGeneration:sim.runGeneration+1});
    dispatchPlayback({ type: 'load', sourceKey: `${sim.runGeneration + 1}:${prepared.evidenceIdentity}` });
    setPresentationScene(null); setDemo(false); setInside(false);
    setNotice('Completed scenario loaded. The prior project is saved in Compare without private observations or stream URLs. Design revisions may reset observation mappings. Play presentation starts pacing; manual chapters remain available.');
  };
  const exitWalkthrough = () => {
    dispatchPlayback({ type: 'invalidate', reason: 'Walkthrough exited.' });
    setWalkthrough(null); setPresentationScene(null); setPendingEvidenceView(null); inspection.returnToCurrent(); releasePresentation();
    setFocus('campus'); setResetId(value => value + 1);
  };
  const playPresentation = () => {
    if (!walkthrough) return;
    if (temporaryPresentation.current && !temporaryPresentation.current.focusOwned) { temporaryPresentation.current.focus = presentationFocus; temporaryPresentation.current.focusOwned = !presentationFocus; }
    setPresentationFocus(true); dispatchPlayback({ type: 'play' });
  };
  const navigateWalkthrough = (index: number) => {
    const shotIndex = shots.findIndex(item => item.stepIndex === index);
    if (shotIndex >= 0) dispatchPlayback({ type: 'navigate', shotIndex });
  };
  const displayedShotMatches = Boolean(shot && inspection.status === 'resolved' && inspection.resolution?.boundary === shot.boundary && inspection.requestedTimeS === shot.timeS && selectedId === shot.assetId);
  const historyMatches = appliedPresentationToken === playback.token && displayedShotMatches;
  const guided = Boolean(walkthrough && shot && !['paused', 'error', 'invalidated'].includes(playback.phase));
  useEffect(() => {
    if (!walkthrough || !shot || !guided || sim.busy || state?.experiment?.definition.id !== walkthrough.run.definition.id) return;
    const key = `${playback.sourceKey}:${playback.token}`;
    if (appliedWalkthroughNavigation.current === key) return;
    appliedWalkthroughNavigation.current = key;
    setAppliedPresentationToken(playback.token);
    setPresentationScene(null);
    setSelectedId(shot.assetId); setFocus(shot.kind === 'campus' || shot.kind === 'summary' ? 'campus' : shot.kind === 'cooling' ? 'cooling' : 'selection');
    setXray(!['campus', 'summary'].includes(shot.kind)); setExploded(false); setInside(false);
    if (temporaryPresentation.current && !temporaryPresentation.current.appearanceOwned) { temporaryPresentation.current.xray = xray; temporaryPresentation.current.exploded = exploded; temporaryPresentation.current.appearanceOwned = true; }
    // Keep the summary beside its scene; Review evidence explicitly opens Compare.
    setResetId(value => value + 1); setInspectedEventId(shot.eventId); setWorkspace('Operate');
    inspectionController.current.inspect(shot.timeS, shot.boundary);
  }, [walkthrough, shot, guided, playback.token, playback.sourceKey, playback.automatic, sim.busy, state?.experiment?.definition.id, xray, exploded]);
  useEffect(() => {
    if (!presentationDiagnosticsEnabled()) return;
    const blockers = [!guided && 'unguided', appliedPresentationToken !== playback.token && 'unapplied-token', !displayedShotMatches && 'history-selection'].filter(Boolean).join(',');
    presentationDiagnosticChange('history', JSON.stringify([playback.token, playback.phase, appliedPresentationToken, inspection.status, inspection.requestedTimeS, inspection.resolution?.boundary, displayState?.timeS, selectedId, blockers]), 'history', {
      source: presentationDiagnosticIdentity(playback.sourceKey), evidence: presentationDiagnosticIdentity(walkthrough?.evidenceIdentity), token: playback.token, appliedToken: appliedPresentationToken ?? -1,
      step: shot?.stepId ?? '', shot: shot?.kind ?? '', phase: playback.phase, requestedTimeS: shot?.timeS ?? -1, historyRequestedTimeS: inspection.requestedTimeS ?? -1,
      displayedTimeS: displayState?.timeS ?? -1, boundary: shot?.boundary ?? '', displayedBoundary: inspection.resolution?.boundary ?? '', historyStatus: inspection.status,
      selectedId, blockers, visible: !document.hidden,
    });
  }, [playback.token, playback.phase, playback.sourceKey, appliedPresentationToken, inspection.status, inspection.requestedTimeS, inspection.resolution?.boundary, displayState?.timeS, selectedId, guided, displayedShotMatches, shot, walkthrough?.evidenceIdentity]);
  const onPresentationReadiness = useCallback((report: PresentationSceneReadiness) => {
    // A late frame can neither authorize a new chapter nor replace its record.
    const rejection = !guided ? 'unguided' : report.token !== String(playback.token) ? 'token' : report.sourceKey !== playback.sourceKey ? 'source' : !historyMatches ? 'history' : report.selectedId !== shot?.assetId ? 'selection' : report.timeS !== displayState?.timeS ? 'time' : '';
    if (presentationDiagnosticsEnabled()) presentationDiagnostic('readiness', { outcome: rejection ? 'rejected' : 'accepted', reason: rejection, token: report.token, currentToken: playback.token, source: presentationDiagnosticIdentity(report.sourceKey), step: report.stepId, shot: report.shot, phase: playback.phase, status: report.status, renderEpoch: report.renderEpoch, displayedTimeS: displayState?.timeS ?? -1, reportTimeS: report.timeS });
    if (rejection) return false;
    setPresentationScene(report);
    dispatchPlayback({ type: 'scene', token: playback.token, sourceKey: playback.sourceKey, ready: report.status !== 'settling', last: playback.shotIndex === shots.length - 1 });
    return true;
  }, [guided, playback.token, playback.sourceKey, playback.shotIndex, playback.phase, historyMatches, shot?.assetId, displayState?.timeS, shots.length]);
  useEffect(() => {
    if (guided && appliedPresentationToken === playback.token && inspection.status === 'unavailable-history') dispatchPlayback({ type: 'error', token: playback.token, reason: inspection.resolution?.reason ?? 'The requested history is unavailable.' });
  }, [guided, appliedPresentationToken, inspection.status, inspection.resolution?.reason, playback.token]);
  useEffect(() => {
    if (!walkthrough || !['playing', 'resolving'].includes(playback.phase)) return;
    let previous = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now(), deltaMs = now - previous; previous = now;
      if (document.hidden) return;
      dispatchPlayback({ type: 'tick', deltaMs, dwellMs: shot?.dwellMs ?? 4000, count: shots.length });
    }, 100);
    return () => clearInterval(timer);
  }, [walkthrough, shot?.dwellMs, shots.length, playback.token, playback.phase]);
  useEffect(() => {
    if(!pendingEvidenceView||sim.busy||state?.experiment?.definition.id!==pendingEvidenceView.definitionId)return;
    const timer=setTimeout(()=>{inspectionController.current.inspect(pendingEvidenceView.timeS,pendingEvidenceView.boundary);setPendingEvidenceView(null);},0);return()=>clearTimeout(timer);
  },[pendingEvidenceView,sim.busy,state?.experiment?.definition.id]);
  useEffect(() => {const hide=()=>{presentationDiagnostic('visibility', { visible: !document.hidden });if(document.hidden)pauseWalkthrough('Document hidden. Resume explicitly to continue.');};document.addEventListener('visibilitychange',hide);return()=>document.removeEventListener('visibilitychange',hide);},[pauseWalkthrough]);
  const setDesign = (patch: Partial<DesignConfig>, nominalPreset = false) => {
    try {
      const next = { ...config, ...patch };
      if(Object.keys(patch).every(key=>key==='budgetUSD')) {
        setConfig(next);setDesignOverride({...design,config:next});setNotice('Economic budget updated. Physical state and engineering identity retained.');return;
      }
      const startingDesign = nominalPreset && !equipmentFor(design).networkDesign ? withNetworkPreset(design, 'scalable-reference') : design;
      const nextDesign = reconfigureDesign(startingDesign, patch);
      retainBeforeRevision('Before design change');
      if (!resolveAsset(nextDesign, selectedId))
        setSelectedId(`${nextDesign.modules[0].id}/pump-duty`);
      setDesignOverride(nextDesign);
      setConfig(next);
      setInside(false);
      setDemo(false);
      setNotice(
        'Design revision changed. Previous experiment saved in Compare. Clock, stored energy and thermal state reinitialized; simulation paused.',
      );
    } catch (e) {
      setNotice(String(e));
    }
  };
  const applyNetwork = (preset: NetworkPreset) => {
    try {
      const next = withNetworkPreset(design, preset);
      retainBeforeRevision('Before network change');
      setDesignOverride(next); setConfig(next.config); select('shore/cluster-core');
      setNotice('Network applied as a new design revision. Prior checkpoint and events saved in Compare; new run paused at 0 s. Old observation mappings remain incompatible.');
    } catch (problem) { setNotice(`Network change was not applied; current run retained. ${String(problem)}`); }
  };
  const changeNetworkConnection = (id: string, enabled: boolean) => {
    try {
      const next = withNetworkConnectionEnabled(design, id, enabled);
      retainBeforeRevision('Before network link change');
      setDesignOverride(next); setConfig(next.config); setDemo(false);
      setNotice(`Network link ${enabled ? 'enabled' : 'disabled'} in a new design revision. Prior run saved in Compare; new run paused at 0 s. No alternate routing is modeled.`);
    } catch (problem) { setNotice(`Link change was not applied; current run retained. ${String(problem)}`); }
  };
  useEffect(() => {
    if (state && pendingProject && !sim.busy && state.designIdentity===engineeringIdentity(pendingProject.project.designSnapshot)) {
      const timer = setTimeout(() => {
        replaySimulation(
          pendingProject.project.events,
          pendingProject.project.timeS,
          pendingProject.project.provenance,
          pendingProject.definition.integrationStepS,
          pendingProject.definition,
        );
        setPendingProject(null);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [state, pendingProject, replaySimulation, sim.busy]);
  const effectiveFocus: Focus = demo
    ? (state?.timeS ?? 0) < 10
      ? 'campus'
      : (state?.timeS ?? 0) < 25
        ? 'module'
        : (state?.timeS ?? 0) < 180
          ? 'cooling'
          : (state?.timeS ?? 0) < 220
            ? 'platform'
            : 'campus'
    : focus;
  const viewTitle = inside ? 'Module interior'
    : effectiveFocus === 'campus' ? 'Campus overview'
    : effectiveFocus === 'top' ? 'Plan view'
    : effectiveFocus === 'cooling' ? 'Cooling system'
    : effectiveFocus === 'platform' ? 'Platform view'
    : effectiveFocus === 'module' ? 'Module view'
    : asset?.name ?? selectedId;
  const effectiveXray = xray || (demo && (state?.timeS ?? 0) >= 10);
  const sceneRegion = useRef<HTMLDivElement>(null);
  const storyRegion = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!walkthrough || !playback.automatic || !presentationFocus) return;
    const frame = requestAnimationFrame(() => storyRegion.current?.scrollIntoView({ block: 'start', behavior: 'instant' }));
    return () => cancelAnimationFrame(frame);
  }, [walkthrough, playback.automatic, presentationFocus]);
  const comparisonRegion = useRef<HTMLElement>(null);
  const cinematicStage =
    demo && (state?.timeS ?? 0) >= 180 && (state?.timeS ?? 0) < 220
      ? 'comparison'
      : 'scene';
  useEffect(() => {
    if (!demo) return;
    const timer = setTimeout(() => {
      (cinematicStage === 'comparison'
        ? comparisonRegion.current
        : sceneRegion.current
      )?.scrollIntoView({
        behavior: reducedMotion ? 'instant' : 'smooth',
        block: 'start',
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [demo, cinematicStage, reducedMotion]);
  useEffect(() => {
    if (!demo || !state || state.timeS !== 0 || sim.busy || sim.running) return;
    const timer = setTimeout(() => setSimulationRunning(true), 0);
    return () => clearTimeout(timer);
  }, [demo, state, sim.busy, sim.running, setSimulationRunning]);
  const showComparison =
    workspace === 'Compare' ||
    (demo && (state?.timeS ?? 0) >= 180 && (state?.timeS ?? 0) < 220);
  const endpointTimes=comparison.map(item=>item.state.experiment?.metrics.elapsedS??item.state.timeS);
  const endpointModules=comparison.map(item=>item.state.modules.find(module=>module.id===selectedModule.id));
  const comparableEndpoint=comparison.length===2&&Boolean(comparison[0].state.experiment)===Boolean(comparison[1].state.experiment)&&endpointTimes[0]===endpointTimes[1]&&endpointModules.every(module=>module!==undefined);
  useEffect(() => {
    if (!demo || !state || state.timeS < 220 || sim.busy) return;
    const timer = setTimeout(() => {
      setSimulationRunning(false);
      setDemo(false);
      setFocus('campus');
      sceneRegion.current?.scrollIntoView({
        behavior: reducedMotion ? 'instant' : 'smooth',
        block: 'start',
      });
    }, 0);
    return () => clearTimeout(timer);
  }, [demo, state, sim.busy, reducedMotion, setSimulationRunning]);
  const command = (
    kind: OperationEvent['kind'],
    id = selectedId,
    value?: number,
  ) => {
    if (inspection.mode === 'history') { setNotice('Return to current state before issuing a simulated command.'); return; }
    sim.command(kind, id, value);
    setNotice(`${kind} recorded at ${state?.timeS ?? 0}s for ${id}.`);
  };
  const inspectOrRestore = (project: ProjectFile) => {
    inspection.returnToCurrent();
    const compatibility = compatibilityFor(project);
    if (!compatibility.canResume) {
      setInspectionProject(project);
      setNotice(compatibility.explanation);
      return;
    }
    const restored = sim.restore(project);
    setConfig(restored.config);
    setDesignOverride(restored);
    setPendingProject(null);
    if (!resolveAsset(restored, selectedId))
      setSelectedId(`${restored.modules[0].id}/pump-duty`);
    setDemo(false);
    setNotice(
      `Restored exact checkpoint at ${project.timeS}s. ${compatibility.explanation}`,
    );
  };
  const recalculateInspected = () => {
    if (!inspectionProject) return;
    try {
      const derived = recalculateProject(inspectionProject);
      const savedRun=inspectionProject.schemaVersion===3?inspectionProject.checkpoint?.state.experiment:undefined;
      const originS=savedRun?.originTimeS??0;
      // The replay target is a checkpoint, not the end of its retained future scenario.
      const durationS=derived.events.reduce((end,event)=>Math.max(end,event.timeS),Math.max(derived.timeS,originS+(savedRun?.definition.durationS??0)));
      const definition = createExperimentDefinition(derived.designSnapshot, {
        name:'Explicit derived whole experiment',durationS,disturbances:derived.events,
        ...(savedRun?{integrationStepS:savedRun.definition.integrationStepS,requiredAccelerators:savedRun.definition.workload.requiredAccelerators,requiredCapacitySchedule:savedRun.definition.workload.requiredCapacitySchedule.map(point=>({...point,timeS:point.timeS+originS})),recovery:savedRun.definition.recovery,success:savedRun.definition.success,parentDefinitionId:savedRun.definition.id}:{}),
        note:'Separate current-model cold recalculation of recorded absolute event times. Saved workload, recovery and success criteria are retained when present; this new evaluation includes any original pre-evaluation interval. Original historical evidence and parent project remain unchanged.',
      });
      sim.cancel();
      setConfig(derived.design);
      setDesignOverride(derived.designSnapshot);
      setPendingProject({project:derived,definition});
      setNotice(
        `Separate derived experiment: recalculating ${inspectionProject.solverVersion} with ${derived.solverVersion}. The original remains available for export.`,
      );
    } catch (problem) {
      setNotice(String(problem));
    }
  };
  const saveCurrentScenario = () => {
    if (!state) return;
    const next = [
      ...saved.slice(-(CONTRACT.maxSavedScenarios - 1)),
      {
        name: `${romans[config.generation - 1]} · ${state.timeS}s · ${config.standbyPumps} standby`,
        project: sim.captureProject(),
      },
    ];
    try {
      const serialized = JSON.stringify(
        next.map((item) => ({
          name: item.name,
          project: JSON.parse(serializeProject(item.project)),
        })),
      );
      preflightJSON(serialized);
      validateStructure(next);
      localStorage.setItem('neptune-v2-scenarios', serialized);
      setSaved(next);
      setNotice(`Scenario saved locally at ${state.timeS}s.`);
    } catch {
      setNotice(
        'Local storage unavailable. Export a project file to preserve this scenario.',
      );
    }
  };
  const applyReplacement = () => {
    if(!state||sim.busy||!asset||asset.type!=='pump')return;
    try {
      const nextDesign=replaceEquipment(design,asset.id,replacementSpec);
      const oldProject=sim.captureProject();
      const history=[...saved.slice(-(CONTRACT.maxSavedScenarios-1)),{name:`Before replacement · ${state.timeS}s`,project:oldProject}];
      const serialized=JSON.stringify(history.map(item=>({name:item.name,project:JSON.parse(serializeProject(item.project))})));
      preflightJSON(serialized);validateStructure(history);
      localStorage.setItem('neptune-v2-scenarios',serialized);
      sim.cancel();setSaved(history);setDesignOverride(nextDesign);setDemo(false);setPendingProject(null);
      setNotice('Replacement applied as a new physical design revision. Simulation paused and reset to declared initial conditions. The prior project and its event history are saved in Compare. Observation mappings from the old revision are incompatible and have been cleared.');
    } catch(problem) {
      setNotice(`Replacement was not applied; current run retained. ${String(problem)} Export the current project if local history storage is unavailable.`);
    }
  };
  const makeComparison = async () => {
    setCompareBusy(true);
    setComparison([]);
    setComparisonDescription(
      'Full load at 0s → selected duty pump trip at 30s → restore at 180s. Both runs use the same parameters through 240s.',
    );
    setNotice(
      'Running the same pump trip and restoration with zero and one standby pump. Installed specifications are preserved; the separate no-standby design omits any removed standby slot override.',
    );
    try {
      const result: Compared[] = [];
      for (const standbyPumps of [0, 1] as const) {
        const d = reconfigureDesign(design,{standbyPumps},{removedOverrides:'omit-in-derived-design'});
        const s = await runWorkerExperiment(
          d,
          signatureEvents(d, selectedModule.id),
          240,
        );
        result.push({
          label: standbyPumps ? 'One standby pump' : 'No standby pump',
          design: d,
          state: s,
        });
      }
      setComparison(result);
      setNotice(
        'Compared identical load and fault events through 240s. Differences follow the modeled capacity and controls.',
      );
    } catch (e) {
      setNotice(String(e));
    } finally {
      setCompareBusy(false);
    }
  };
  const comparePhase4 = async (kind: 'signature' | 'pair') => {
    setDemo(false); setCompareBusy(true); setComparison([]);
    setNotice('0/2 experiments completed. Running canonical worker execution.');
    setComparisonDescription(kind === 'signature'
      ? 'Signature: 1,280 requested accelerators, full workload, cold start, duty pump trip at 30 s and restore at 300 s; 1,800 s evaluation. Supported designs differ only by an installed standby pump. Close final coolant means ≤0.01 K difference; close final air means ≤0.1 K. Both absolute histories use identical disturbance scope; each design needs its own unfaulted baseline for incremental attribution.'
      : 'Faulted and unfaulted pair: identical initial physical state, workload, environment, policy and numerical settings. Core trip at 5 s and restore at 15 s; baseline suppresses only those declared faults. Both evaluate 20 s.');
    try {
      const result: Compared[] = [];
      if (kind === 'signature') {
        for (const item of signatureDemonstration()) {
          const state=await runWorkerExperiment(item.design, [], item.definition.durationS, item.definition.integrationStepS, item.definition, progress=>setNotice(`${result.length}/2 experiments completed. ${item.definition.name}: ${progress.completedTimeS}/${progress.targetTimeS} physical seconds committed.`));
          result.push({label:item.definition.name,design:item.design,state});
          setComparison([...result]);
          setNotice(`${result.length}/2 experiments completed. Validated whole-run reports appear as each worker finishes.`);
        }
      } else {
        const faulted = referenceExperiment(design), baseline = counterfactualDefinition(design, faulted);
        for (const [role, definition] of [['faulted', faulted], ['unfaulted', baseline]] as const) result.push({ role, label: role === 'faulted' ? 'Faulted experiment' : 'Unfaulted baseline', design, state: await runWorkerExperiment(design, [], definition.durationS, definition.integrationStepS, definition) });
      }
      setComparison(result); setNotice('Real worker execution complete. Compare the final state with authoritative whole-run interruption and recovery metrics.');
    } catch (error) { setNotice(String(error)); } finally { setCompareBusy(false); }
  };
  const compareSaved = async (mode: 'saved' | 'idle' | 'ua' | 'family') => {
    setCompareBusy(true);
    setComparison([]);
    setComparisonDescription(
      mode === 'family'
        ? 'Same demand: first distribution feeder trips at 30s in each family. These separate runs show the affected power domain and finite UPS response at 240s.'
        : mode === 'saved'
          ? 'The last two saved designs and recorded events are replayed to the same simulated time.'
          : 'Paired assumptions under identical full-load, pump-trip and restoration events, evaluated at 240s. These bounds are not confidence intervals.',
    );
    try {
      if (mode === 'saved' && saved.length >= 2 && saved.slice(-2).every(item => item.project.schemaVersion === 3 && item.project.checkpoint?.state.experiment)) {
        setComparison(saved.slice(-2).map(item => { const project = item.project as CurrentProject; return { label: item.name, design: project.designSnapshot, state: project.checkpoint!.state, provenance: project.provenance }; }));
        setComparisonDescription('Saved whole experiments retain their original observed windows, definitions, lifecycle and metrics. Axes align at evaluation origin. Unequal durations or cross-design disturbance footprints are separate absolute observations; they do not form an equivalent faulted/unfaulted pair.');
        return;
      }
      const runs: {
        label: string;
        design: Design;
        events: OperationEvent[];
        timeS: number;
        integrationStepS?: IntegrationStep;
        provenance?: ProjectProvenance;
      }[] = [];
      if (mode === 'saved') {
        if (saved.length < 2)
          throw Error('Save at least two scenarios to compare.');
        const timeS = Math.max(...saved.slice(-2).map((s) => s.project.timeS));
        for (const item of saved.slice(-2)) {
          if (
            item.project.schemaVersion !== 3 ||
            !compatibilityFor(item.project).canResume
          )
            throw Error(
              'Inspect and explicitly recalculate legacy or incompatible saved scenarios before comparing under the current model.',
            );
          runs.push({
            label: item.name,
            design: item.project.designSnapshot,
            events: item.project.events,
            timeS,
            integrationStepS: item.project.checkpoint!.state.integrationStepS,
            provenance: item.project.provenance,
          });
        }
      } else {
        for (let variant = 0; variant < 2; variant++) {
          const patch: Partial<DesignConfig> =
            mode === 'idle'
              ? {
                  idleFraction: Math.min(
                    0.8,
                    config.idleFraction + variant * 0.1,
                  ),
                }
              : mode === 'ua'
                ? {
                    exchangerUAWPerK: Math.max(
                      10000,
                      config.exchangerUAWPerK * (variant ? 0.7 : 1),
                    ),
                  }
                : { generation: (variant + 1) as 1 | 2 };
          const d = reconfigureDesign(design,patch);
          const label =
            mode === 'idle'
              ? `Idle ${num(d.config.idleFraction * 100, 0)}%`
              : mode === 'ua'
                ? `UA ${num(d.config.exchangerUAWPerK / 1000)} kW/K`
                : `Family ${romans[variant]} feeder fault`;
          const events: OperationEvent[] =
            mode === 'family'
              ? [
                  {
                    id: 'feeder-fault',
                    kind: 'trip',
                    assetId: d.modules[0].powerDomainId,
                    timeS: 30,
                  },
                ]
              : signatureEvents(d);
          runs.push({ label, design: d, events, timeS: 240 });
        }
      }
      const result: Compared[] = [];
      for (const r of runs)
        result.push({
          label: r.label,
          design: r.design,
          ...(r.provenance ? { provenance: r.provenance } : {}),
          state: await runWorkerExperiment(
            r.design,
            r.events,
            r.timeS,
            r.integrationStepS,
          ),
        });
      setComparison(result);
      setNotice(
        mode === 'saved'
          ? 'Last two saved scenarios replayed to the same simulated time. Their recorded design and events remain separate.'
          : 'Paired assumptions and identical disturbance semantics; differences follow the same solver. Parameter bounds are not confidence intervals.',
      );
    } catch (e) {
      setNotice(String(e));
    } finally {
      setCompareBusy(false);
    }
  };
  const sceneProps = sceneState
    ? {
        design,
        state: sceneState,
        selectedId,
        onSelect: (id: string) => select(id),
        xray: effectiveXray,
        exploded,
        dimensions,
        inside,
        onExitInterior: () => setInside(false),
        focus: effectiveFocus,
        resetId,
        reducedMotion,
        onManual: () => {setDemo(false);pauseWalkthrough('Camera taken over. Resume reapplies guidance.');},
        presentation: guided && historyMatches && shot ? { token: String(playback.token), sourceKey: playback.sourceKey, stepId: shot.stepId, shot: shot.kind, selectedId: shot.assetId, timeS: displayState!.timeS, transitionMs: playback.automatic ? shot.transitionMs : 0, authoredKind: shot.authoredKind } : undefined,
        presentationPending: guided && !historyMatches,
        onPresentationReadiness,
        onPresentationTakeover: (reason: string) => pauseWalkthrough(`Presentation paused: ${reason}.`),
        onReady: () => setSceneReady(true),
      }
    : null;
  const inspectionContext = <InspectionContext current={state} display={displayState} mode={inspection.mode} status={inspection.status} requestedTimeS={inspection.requestedTimeS} resolution={inspection.resolution} origin={sourceOrigin} onReturn={() => {pauseWalkthrough('Returned to the loaded current checkpoint.');inspection.returnToCurrent();setInspectedEventId(null);}} onCancel={() => {pauseWalkthrough('Historical inspection cancelled.');inspection.returnToCurrent(true);}} />;
  return (
    <main
      className="twin-app"
      data-presentation-focus={presentationFocus}
      data-walkthrough-active={Boolean(walkthrough)}
      data-panel-open={panelOpen && !presentationFocus}
      data-panel-expanded={panelExpanded}
      data-ready={state !== null}
      data-scene-ready={sceneReady}
      data-selected={selectedId}
      data-workspace={workspace}
      data-time={state?.timeS ?? 0}
      data-display-time={displayState?.timeS ?? ''}
      data-inspection-mode={inspection.mode}
      data-inspection-status={inspection.status}
      onClickCapture={(event) => {
        const overlay = (event.target as HTMLElement).closest('summary')?.parentElement;
        if (overlay?.matches('details[data-ui-overlay]')) activeOverlay.current = overlay as HTMLDetailsElement;
      }}
      onKeyDownCapture={(event) => {
        if (event.key !== 'Escape') return;
        const visible = (element: HTMLDetailsElement | null) => element?.open && element.getClientRects().length > 0 ? element : null;
        const overlay = visible((event.target as HTMLElement).closest<HTMLDetailsElement>('details[data-ui-overlay][open]'))
          ?? visible(activeOverlay.current)
          ?? Array.from(event.currentTarget.querySelectorAll<HTMLDetailsElement>('details[data-ui-overlay][open]')).reverse().find(element => visible(element));
        if (overlay) {
          event.preventDefault(); event.stopPropagation(); overlay.open = false;
          overlay.querySelector<HTMLElement>('summary')?.focus();
        } else if (!(event.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]') && walkthrough) { event.preventDefault(); event.stopPropagation(); exitWalkthrough(); }
      }}
      onPointerDownCapture={(event) => {if (walkthrough && !(event.target as HTMLElement).closest('[data-testid="operator-walkthrough"], [data-layout-control]')) pauseWalkthrough('Paused for inspection.');}}
      onFocusCapture={(event) => { if (walkthrough && playback.phase === 'playing' && !(event.target as HTMLElement).closest('[data-testid="operator-walkthrough"], [data-layout-control]')) pauseWalkthrough('Paused while reading or using a control.'); }}
      onWheelCapture={() => {
        if (demo) setDemo(false);
      }}
    >
      <header className="twin-header">
        <h1 className="twin-wordmark">
          <a className="twin-brand" href="./" title="NEPTUNE · Blue Hour">
            <svg aria-hidden="true" width="34" height="34" viewBox="0 0 36 36" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2.5">
              <path d="M3 17a15 15 0 0 1 30 0M5 25c6 10 20 11 26 0" />
              <path d="M2 21c7 0 8-8 16-5s9 6 16 1M9 24c9-6 10 5 18 0" />
            </svg>
            NEPTUNE
          </a>
        </h1>
        <nav aria-label="Workspaces">
          {(['Explore', 'Operate', 'Compare'] as const).map(w => {
            const Icon = workspaces[w];
            return (
              <button
                className={workspace === w ? 'active' : ''}
                aria-pressed={workspace === w}
                key={w}
                onClick={() => {
                  setWorkspace(w);
                  setDemo(false);
                }}
              >
                <Icon size={17} aria-hidden="true" /><span>{w}</span>
              </button>
            );
          })}
        </nav>
        <span className="twin-header-status" data-state={sim.error ? 'error' : sim.busy ? 'busy' : sim.running ? 'running' : 'paused'}>{sim.error ? 'Simulation error' : sim.busy ? 'Solving' : sim.running ? 'Running' : 'Paused'} · {state?.timeS ?? 0} s</span>
        <div className="twin-header-end">
          <details className="twin-project-menu" data-ui-overlay data-layout-control>
            <summary title="Project actions"><Folder size={17} aria-hidden="true" /><span>Project actions</span><ChevronDown size={14} aria-hidden="true" /></summary>
        <div className="twin-project-content">
          <label className="twin-file">
            Import project
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                try {
                  if (e.target.files?.[0]) {
                    if (e.target.files[0].size > CONTRACT.maxProjectBytes)
                      throw Error(
                        `Project exceeds ${CONTRACT.maxProjectBytes} UTF-8 bytes.`,
                      );
                    const p = parseProject(await e.target.files[0].text());
                    inspectOrRestore(p);
                  }
                } catch (err) {
                  setNotice(String(err));
                }
                e.target.value = '';
              }}
            />
          </label>
          <select
            aria-label="Export artifact"
            defaultValue=""
            disabled={!state}
            onChange={async (e) => {
              if (!state) return;
              const kind = e.target.value;
              e.target.value = '';
              try {
                if (kind === 'project')
                  download(
                    'neptune-v3-project.json',
                    serializeProject(sim.captureProject()),
                  );
                if (kind === 'events')
                  download(
                    'neptune-v2-events.json',
                    JSON.stringify(
                      {
                        schemaVersion: 2,
                        designRevision: design.revision,
                        solverVersion: state.solverVersion,
                        events: state.events,
                      },
                      null,
                      2,
                    ),
                  );
                if (kind === 'results')
                  download(
                    'neptune-v2-results.csv',
                    resultsCSV(design, state),
                    'text/csv',
                  );
                if (kind === 'inventory')
                  download(
                    'neptune-v2-inventory.csv',
                    inventoryCSV(design),
                    'text/csv',
                  );
                if (kind === 'report')
                  download(
                    'neptune-v2-engineering.md',
                    engineeringReport(design, state, costScale),
                    'text/markdown',
                  );
                if (kind === 'gltf') {
                  const { geometryGLTF } = await import('../scene/TwinScene');
                  download(
                    'neptune-v2-dimensioned.gltf',
                    JSON.stringify(await geometryGLTF(design)),
                  );
                }
              } catch (err) {
                setNotice(String(err));
              }
            }}
          >
            <option value="" disabled>
              Export…
            </option>
            <option value="project">Versioned project JSON</option>
            <option value="events">Experiment events JSON</option>
            <option value="results">Results CSV</option>
            <option value="inventory">Equipment inventory CSV</option>
            <option value="report">Engineering report</option>
            <option value="gltf">Dimensioned glTF</option>
          </select>

        </div>
          </details>
          <button className="twin-focus-toggle" type="button" data-layout-control title={presentationFocus ? 'Exit presentation focus' : 'Presentation focus'} aria-pressed={presentationFocus} onClick={(event) => {
            if (!presentationFocus) event.currentTarget.closest('main')?.querySelectorAll<HTMLDetailsElement>('details[data-ui-overlay][open]').forEach(element => { element.open = false; });
            if (temporaryPresentation.current) temporaryPresentation.current.focusOwned = false;
            setPresentationFocus(value => !value);
          }}>
            {presentationFocus ? <Minimize2 size={17} aria-hidden="true" /> : <Maximize2 size={17} aria-hidden="true" />}
            <span>{presentationFocus ? 'Exit presentation focus' : 'Presentation focus'}</span>
          </button>
        </div>
      </header>
      <div className="twin-mode">
        <span><i />Simulated, design-stage prototype; physical validation pending.</span>
        <span>{design.revision}</span>
      </div>
      {compareBusy && <output className="twin-stream-status" aria-live="polite">Paired scenario comparison is evaluating · active project retained.</output>}
      {streamSummary && <output className="twin-stream-status" data-testid="stream-summary" aria-live="polite">{streamSummary}</output>}
      <div className="twin-layout">
        <nav ref={panelNav} className="twin-panel-nav" aria-label="Working panels" hidden={presentationFocus} data-layout-control>
          {panels.map(({ id, title, short, icon: Icon }) =>
            <button type="button" key={id} aria-label={title} title={title} aria-pressed={panelOpen && detail === id} aria-controls={`panel-${id}`} onClick={(event) => {
              if (event.detail !== 0) return openPanel(id);
              // Reveal the heading before moving focus. Deferring to the next frame
              // can steal the user's next keystroke from a panel control.
              flushSync(() => openPanel(id));
              dockHeading.current?.focus();
            }}>
              <Icon size={20} aria-hidden="true" /><span>{short}</span>
            </button>)}
          <details className="twin-workspace-help" data-ui-overlay>
            <summary title="Workspace help"><CircleHelp size={20} aria-hidden="true" /><span className="help-label"><span className="visually-hidden">Workspace </span>help</span></summary>
            <WorkspaceGuide workspace={workspace} onAssets={() => openPanel('assets')} onEquipment={() => openPanel('inspection')} onCampus={() => {setInside(false);setFocus('campus');setResetId(value=>value+1);setDemo(false);}} />
          </details>
        </nav>
        <section className="twin-center">
          <div data-workspace-panel="Compare" className="twin-comparison-workspace">
          <DecisionPanel hidden={!showComparison} activeDesign={design} state={state} busy={sim.busy||compareBusy} onInspectEvidence={inspectDecisionEvidence} onWalkthrough={startResultWalkthrough}
            onLoad={run=>{retainBeforeRevision('Before Phase 6 candidate');const prepared=initializeExperimentFromState(run.design,run.initialState,run.definition);const next=sim.restore(projectFile(run.design,prepared), 'simulated initialization from evaluated campaign definition');setDesignOverride(next);setConfig(next.config);setDemo(false);select(next.modules[0].id);setNotice('Selected decision candidate loaded with its exact scenario and physical initial state. Previous project saved in Compare; run explicitly when ready.');}}
            onRun={run=>{retainBeforeRevision('Before running Phase 6 selected experiment');const prepared=initializeExperimentFromState(run.design,run.initialState,run.definition);const next=sim.restore(projectFile(run.design,prepared), 'simulated initialization from evaluated campaign definition');setDesignOverride(next);setConfig(next.config);setDemo(false);sim.replay([],run.definition.durationS,undefined,run.definition.integrationStepS,run.definition);setWorkspace('Operate');}} />
          {showComparison && (
            <section className="twin-compare" ref={comparisonRegion} aria-busy={compareBusy}>
              <div className="twin-section-line">
                <h2>
                  {demo
                    ? 'Generation topology comparison'
                    : 'Compare reproducible scenarios'}
                </h2>
                <button
                  disabled={compareBusy}
                  onClick={() => void makeComparison()}
                >
                  {compareBusy ? 'Evaluating…' : 'Compare pump experiment'}
                </button>
              </div>
              <div className="twin-actions"><button disabled={compareBusy} onClick={() => void comparePhase4('signature')}>Run signature demonstration</button><button disabled={compareBusy} onClick={() => void comparePhase4('pair')}>Run faulted / unfaulted pair</button></div>
              <p>{comparisonDescription}</p>
              {comparison.some(item => item.state.experiment) && <ExperimentComparison runs={comparison} />}
              {comparison[0]?.role === 'faulted' && comparison[1]?.role === 'unfaulted' && <CounterfactualReport faulted={comparison[0].state} baseline={comparison[1].state} />}
              <div className="twin-comparison-grid">
                {comparison.map((c) => {
                  const s = summarize(c.design, c.state),
                    m = c.state.modules.find((m) => m.id === selectedModule.id);
                  return (
                    <article className="twin-card" key={c.label}>
                      <h3>{c.label}</h3>
                      <div className="twin-comparison-scene">
                        <Suspense fallback={null}>
                          <TwinScene
                            {...sceneProps!}
                            design={c.design}
                            state={c.state}
                            selectedId={`${selectedModule.id}/pump-duty`}
                            focus={
                              c.label.startsWith('Family')
                                ? 'platform'
                                : 'cooling'
                            }
                            xray
                            inside={false}
                            onManual={() => setDemo(false)}
                            onReady={() => {}}
                          />
                        </Suspense>
                      </div>
                      {m ? <p>
                        {num(m.coolantK - 273.15, 2)} °C ·{' '}
                        {num(m.technicalFlowM3S * 1000, 2)} L/s
                      </p> : <p>Selected module {selectedModule.id} is not installed in this design; its endpoint temperature and flow are unavailable.</p>}
                      <p>
                        {num(s.availableAccelerators, 0)} available /{' '}
                        {num(c.design.provisionedAccelerators, 0)}
                      </p>
                      <p>
                        {num(s.facilityW / 1e6, 2)} MW ·{' '}
                        {
                          c.state.experiment?.metrics.controllerTransitionCount ?? c.state.log.filter((e) => e.kind === 'controller').length
                        }{' '}
                        controller actions
                      </p>
                      <p>
                        {num(s.gridW / 1e6, 2)} MW grid import ·{' '}
                        {num(s.batteryWh / 1000, 1)} kWh stored
                      </p>
                      <ExperimentReport state={c.state} compact />
                      <button
                        onClick={() =>
                          download(
                            `experiment-${c.design.config.standbyPumps}-standby.json`,
                            serializeProject(
                              projectFile(
                                c.design,
                                c.state,
                                c.provenance
                                  ? { provenance: c.provenance }
                                  : {},
                              ),
                            ),
                          )
                        }
                      >
                        Export reproducible run
                      </button>
                    </article>
                  );
                })}
              </div>
              {comparableEndpoint && (
                <p className="twin-delta">
                  {comparison[1].label} minus {comparison[0].label} at{' '}
                  {comparison[0].state.experiment?'evaluation time ':'physical time '}{endpointTimes[0]}s:{' '}
                  {num(
                    endpointModules[1]!.coolantK-endpointModules[0]!.coolantK,
                    3,
                  )}{' '}
                  K coolant;{' '}
                  {num(
                    summarize(comparison[1].design, comparison[1].state)
                      .availableAccelerators -
                      summarize(comparison[0].design, comparison[0].state)
                        .availableAccelerators,
                    0,
                  )}{' '}
                  available accelerators.
                </p>
              )}
              {comparison.length===2&&!comparableEndpoint&&<p role="note">Endpoint difference unavailable: matching observation times and the selected installed module in both designs are required. Each run retains its own time and full-run report.</p>}
              <div className="twin-actions">
                <button
                  disabled={!state}
                  onClick={() => {
                    saveCurrentScenario();
                  }}
                >
                  Save current scenario locally
                </button>
                <button
                  disabled={compareBusy || saved.length < 2}
                  onClick={() => void compareSaved('saved')}
                >
                  Compare last two saved
                </button>
                <button
                  disabled={compareBusy}
                  onClick={() => void compareSaved('family')}
                >
                  Compare family feeder fault
                </button>
                {saved.map((s, i) => (
                  <button
                    key={i}
                    onClick={() => {
                      inspectOrRestore(s.project);
                    }}
                  >
                    {s.name}
                  </button>
                ))}
              </div>
              <p className="muted">The earlier endpoint sizing tool is superseded by Phase 6 decision support above. Its recommendations assess every declared whole experiment in the bounded candidate menu.</p>
              <details>
                <summary>Cost scope and assumption sensitivity</summary>
                <div className="twin-actions">
                  <button
                    disabled={compareBusy}
                    onClick={() => void compareSaved('idle')}
                  >
                    Paired idle-draw sensitivity
                  </button>
                  <button
                    disabled={compareBusy}
                    onClick={() => void compareSaved('ua')}
                  >
                    Paired exchanger-UA sensitivity
                  </button>
                </div>
                <NumberField
                  label="Equipment cost multiplier"
                  value={costScale}
                  unit="× assumed price"
                  min={0.5}
                  max={2}
                  step={0.1}
                  onChange={setCostScale}
                />
                <p>
                  {cost.completeWithinIncludedScope ? 'Included-scope estimate' : 'Known included-scope subtotal'} ${num(cost.totalUSD / 1e6, 1)} million
                  · dated {cost.date}. Editable cost multiplier explores
                  sensitivity; range {num(cost.rangeUSD[0] / 1e6)}–
                  {num(cost.rangeUSD[1] / 1e6)} million is not a confidence
                  interval.
                </p>
                {!cost.completeWithinIncludedScope && <p>Missing declared prices: {cost.missingCostAssetIds.join(', ')}. This subtotal is incomplete.</p>}
                <p>{cost.networkAccounting}</p>
                <table>
                  <thead>
                    <tr>
                      <th>Scope</th>
                      <th>Quantity</th>
                      <th>Assumed USD</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cost.rows.map((r, index) => (
                      <tr key={`${index}:${r.scope}`}>
                        <td>{r.scope}</td>
                        <td>{num(r.count, 0)}</td>
                        <td>{num(r.totalUSD, 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Installation assumption</td>
                      <td>20%</td>
                      <td>{num(cost.installation, 0)}</td>
                    </tr>
                    <tr>
                      <td>Contingency assumption</td>
                      <td>25%</td>
                      <td>{num(cost.contingency, 0)}</td>
                    </tr>
                  </tfoot>
                </table>
                <p>{cost.exclusions}</p>
                <p>
                  Change idle fraction or exchanger UA in Design assumptions,
                  run the same experiment, then save both scenarios for paired
                  sensitivity comparisons.
                </p>
              </details>
            </section>
          )}

          </div>
          {inspection.mode === 'history' && inspectionContext}
          <div className="twin-story-stage" ref={storyRegion}>
          {walkthrough && shot && <WalkthroughPanel walkthrough={walkthrough} index={walkthroughIndex} shot={shot} shotIndex={playback.shotIndex} shotCount={shots.length} playback={playback} scene={presentationScene} reducedMotion={reducedMotion} historyMatches={displayedShotMatches} displayedModule={selectedState ?? null} displayTimeS={displayState?.timeS ?? null}
            onStep={navigateWalkthrough} onShot={shotIndex => dispatchPlayback({type:'navigate',shotIndex})} onPlay={playPresentation} onPause={() => pauseWalkthrough()} onResume={() => dispatchPlayback({type:'resume'})} onRestart={() => dispatchPlayback({type:'restart'})} onExit={exitWalkthrough}
            onReview={() => { pauseWalkthrough('Reviewing original campaign evidence.'); setPresentationFocus(false); if (temporaryPresentation.current) temporaryPresentation.current.focusOwned = false; setWorkspace('Compare'); }}
            onPreviousBoundary={() => {pauseWalkthrough('Inspecting the boundary before the metric marker.'); inspection.inspect(shot.timeS,'previous');}} />}

          <div className="twin-scene-shell" ref={sceneRegion}
            data-detail-view={!inside && (effectiveFocus === 'cooling' || (effectiveFocus === 'selection' && ['pump', 'exchanger', 'cdu'].includes(asset?.type ?? '')))}>
            <div className="twin-scene-caption">
              <div className="twin-view-title">
                <strong>{viewTitle}</strong>
                <span>{design.modules.length} {design.modules.length === 1 ? 'module' : 'modules'} · {num(design.rackCount, 0)} {design.rackCount === 1 ? 'rack' : 'racks'}</span>
              </div>
              <div className="twin-scene-selected" data-testid="scene-selected-identity">
                <code>{selectedId}</code>
                <span className={`twin-scene-state ${assetOperatingStatus(displayState, selectedId)}`}>
                  {assetOperatingStatus(displayState, selectedId)} · simulated
                </span>
              </div>
            </div>
            {sceneProps ? (
              <Suspense
                fallback={
                  <div className="twin-loading">
                    Loading the dimensioned scene. Asset inspection and
                    calculations remain available.
                  </div>
                }
              >
                <TwinScene {...sceneProps} />
              </Suspense>
            ) : (
              <div className="twin-loading">
                {inspection.mode === 'history' ? (inspection.resolution?.reason ?? 'Resolving exact historical scene…') : `Initializing the simulation worker… ${sim.error}`}
              </div>
            )}
            <div className="twin-scene-toolbar" aria-label="Scene controls">
              <button aria-pressed={xray} onClick={() => {if (temporaryPresentation.current) temporaryPresentation.current.appearanceOwned = false; setXray(!xray);}}>
                <Layers size={15} /> X-ray
              </button>
              <button
                aria-pressed={exploded}
                onClick={() => {if (temporaryPresentation.current) temporaryPresentation.current.appearanceOwned = false; setExploded(!exploded);}}
              >
                <UnfoldHorizontal size={16} aria-hidden="true" /> Explode
              </button>
              <button
                aria-label="Dimensions"
                aria-pressed={dimensions}
                onClick={() => setDimensions(!dimensions)}
              >
                <Ruler size={16} aria-hidden="true" />
                <span className="wide-label">Dimensions</span><span className="compact-label">Size</span>
              </button>
              <button
                aria-label="Cooling close-up"
                title="Inspect the selected module’s cooling system"
                aria-pressed={effectiveFocus === 'cooling' && !inside}
                onClick={() => {
                  setInside(false);
                  setFocus('cooling');
                  setXray(true);
                  setResetId((v) => v + 1);
                  setDemo(false);
                }}
              >
                <Droplets size={15} /> <span>Cooling<span className="wide-label"> close-up</span></span>
              </button>
              <button
                aria-label={inside ? 'Exit interior' : 'Inside module'}
                aria-pressed={inside}
                onClick={() => {
                  setInside(!inside);
                  setXray(true);
                  setDemo(false);
                }}
              >
                <Box size={16} aria-hidden="true" />
                <span>{inside ? 'Exit' : 'Inside'}<span className="wide-label">{inside ? ' interior' : ' module'}</span></span>
              </button>
              <button
                aria-label="Campus view"
                aria-pressed={!inside && effectiveFocus === 'campus'}
                onClick={() => {
                  setInside(false);
                  setFocus('campus');
                  setResetId((v) => v + 1);
                  setDemo(false);
                }}
              >
                <RotateCcw size={15} /> <span>Campus<span className="wide-label"> view</span></span>
              </button>
              <button
                aria-pressed={!inside && effectiveFocus === 'top'}
                onClick={() => {
                  setInside(false);
                  setDemo(false);
                  setFocus('top');
                  setDimensions(true);
                  setResetId((v) => v + 1);
                }}
              >
                <PanelsTopLeft size={16} aria-hidden="true" /> Plan
              </button>
            </div>
          </div>
          </div>
          <div className="twin-clock" aria-label="Current simulation controls">
            <button
              className="primary"
              disabled={inspection.mode === 'history' || !state || (!sim.running && sim.busy)}
              onClick={() => {
                setDemo(false);
                sim.setRunning(!sim.running);
              }}
            >
              {sim.running ? <Pause size={16} /> : <Play size={16} />}{' '}
              {sim.running ? 'Pause' : 'Start'}
            </button>
            <span>Current clock</span><strong data-testid="sim-time">{state?.timeS ?? 0}s</strong>
            <label>
              Speed
              <select
                aria-label="Simulation speed"
                value={sim.speed}
                onChange={(e) => sim.setSpeed(Number(e.target.value))}
              >
                {[1, 5, 20, 60].map((v) => (
                  <option key={v} value={v}>
                    {v}×
                  </option>
                ))}
              </select>
            </label>
            <button
              disabled={inspection.mode === 'history' || sim.busy || !state}
              onClick={() => sim.advance(10)}
            >
              <StepForward size={16} aria-hidden="true" /> Step 10s
            </button>
            <details className="twin-execution-details" data-ui-overlay><summary>Execution &amp; replay <ChevronDown size={14} aria-hidden="true" /></summary><div className="twin-actions">
            <button
              disabled={sim.busy || !state}
              onClick={() => {
                sim.reset();
                setDemo(false);
              }}
            >
              Reset state
            </button>
            <button
              disabled={sim.busy || !state}
              onClick={() => {
                setDemo(false);
                if (state && sim.replay(state.events, state.timeS, undefined, state.integrationStepS, state.experiment?.definition)) setNotice('Replay created an explicit derived experiment containing all recorded interactive inputs and the saved physical initial state.');
              }}
            >
              Replay
            </button>
            <label>
              Execution replay to
              <input
                aria-label="Replay time in seconds"
                type="number"
                min={0}
                max={CONTRACT.horizonS}
                step={1}
                value={replayTimeS}
                onChange={(e) => setReplayTimeS(Number(e.target.value))}
                style={{ width: 76 }}
              />
              s
            </label>
            <button
              disabled={
                sim.busy ||
                !state ||
                !Number.isInteger(replayTimeS) ||
                replayTimeS < 0 ||
                replayTimeS > CONTRACT.horizonS
              }
              onClick={() => {
                if (state) {
                  inspection.returnToCurrent();
                  setDemo(false);
                  if(sim.replay(state.events, replayTimeS, undefined, state.integrationStepS, state.experiment?.definition))setNotice('Seek created an explicit derived experiment containing all recorded interactive inputs and the saved physical initial state.');
                }
              }}
            >
              Seek time
            </button>
            </div></details>
            {sim.busy && (
              <button
                onClick={() => {
                  setDemo(false);
                  sim.cancel();
                }}
              >
                Cancel run
              </button>
            )}
            {!sim.busy &&
              sim.resumeTarget !== null &&
              state &&
              sim.resumeTarget > state.timeS && (
                <button onClick={() => sim.resume()}>
                  Resume to {sim.resumeTarget}s
                </button>
              )}
            <span>
              {sim.busy ? 'Solving…' : sim.running ? 'Running' : 'Paused'} ·
              fixed {state?.integrationStepS ?? 1}s steps
            </span>
          </div>
          {inspection.mode === 'history'
            ? <div className="twin-metric-context">Campus metrics · displayed historical boundary · {displayState ? `${displayState.timeS} s` : 'unavailable'} · {sourceOrigin}</div>
            : inspectionContext}
          <div className="twin-metrics">
            {[
              [
                'Provisioned',
                `${num(design.provisionedAccelerators, 0)}`,
                `${design.nodeCount} whole servers`,
              ],
              [
                'Facility draw',
                summary ? `${num(summary.facilityW / 1e6, 2)} MW` : 'Unknown',
                'IT + cooling + conversion',
              ],
              [
                'Workload available',
                num(summary?.availableAccelerators ?? NaN, 0),
                `${num(summary?.energizedAccelerators ?? NaN, 0)} energized`,
              ],
              [
                'Bulk coolant',
                summary ? `${num(summary.maxCoolantK - 273.15, 2)} °C` : '—',
                'Maximum modeled module',
              ],
            ].map(([label, value, note]) => (
              <div key={label}>
                <span>{label}</span>
                <strong
                  data-testid={
                    label === 'Facility draw'
                      ? 'twin-power'
                      : label === 'Bulk coolant'
                        ? 'twin-temperature'
                        : undefined
                  }
                >
                  {value}
                </strong>
                <small>{note}</small>
              </div>
            ))}
          </div>
          {sim.progress && sim.busy && (
            <output>
              Replay progress: {sim.progress.completedTimeS}s /{' '}
              {sim.progress.targetTimeS}s. Completed checkpoints can be exported
              while running.
            </output>
          )}
          {savedRead.error && <output>{savedRead.error}</output>}
          {sim.storageStatus && (
            <output data-testid="checkpoint-storage">
              {sim.storageStatus}
              {sim.durableTimeS !== null &&
                ` Last successful local checkpoint: ${sim.durableTimeS}s.`}
            </output>
          )}
          {sim.recoveryBlocked && (
            <div className="twin-notice">
              Automatic saving is paused because the previous recovery data
              could not be read. The stored value has been retained.
              <button onClick={() => sim.dismissRecovery()}>
                Clear unavailable recovery and enable saving
              </button>
            </div>
          )}
          {sim.recovery && (
            <div className="twin-notice" data-testid="checkpoint-recovery">
              Local checkpoint available at {sim.recovery.timeS}s. Progress
              after that saved checkpoint may have been lost. Recovery is
              paused.
              <button
                disabled={sim.busy}
                onClick={() => {
                  try {
                    inspectOrRestore(sim.recovery!);
                  } catch (problem) {
                    setNotice(String(problem));
                  }
                }}
              >
                Recover saved checkpoint
              </button>
              <button
                onClick={() =>
                  download(
                    'neptune-recovery-project.json',
                    serializeProject(sim.recovery!),
                  )
                }
              >
                Export recovery project
              </button>
              <button onClick={() => sim.dismissRecovery()}>
                Discard recovery and keep current session
              </button>
            </div>
          )}
          {inspectionProject && (
            <div className="twin-notice" data-testid="project-compatibility">
              <p>{compatibilityFor(inspectionProject).explanation}</p>
              <p>
                Saved scenario: {inspectionProject.timeS}s,{' '}
                {inspectionProject.events.length} events, solver{' '}
                {inspectionProject.solverVersion}. Exact continuation is{' '}
                {compatibilityFor(inspectionProject).canResume
                  ? 'available'
                  : 'unavailable'}
                .
              </p>
              <button
                onClick={() =>
                  download(
                    'neptune-original-project.json',
                    serializeProject(inspectionProject),
                  )
                }
              >
                Export original project
              </button>
              <button
                disabled={!compatibilityFor(inspectionProject).canRecalculate}
                onClick={recalculateInspected}
              >
                Recalculate with current model
              </button>
              <button onClick={() => setInspectionProject(null)}>
                Close project inspection
              </button>
            </div>
          )}
          {(notice || sim.error) && (
            <div className={`twin-notice ${sim.error ? 'error' : ''}`}>
              {sim.error || notice}
              <button aria-label="Dismiss notice" onClick={() => setNotice('')}>
                <X size={14} />
              </button>
            </div>
          )}
          {summary?.warnings.length !== 0 && (
            <div className="twin-warnings">
              {summary?.warnings.map((w, i) => (
                <p key={i}>{w}</p>
              ))}
            </div>
          )}
          <section className="twin-operations" data-workspace-panel="Operate" hidden={workspace !== 'Operate' || presentationFocus}>
          {state && <OperatorTimeline design={design} source={state} display={displayState} assetId={selectedId} selectedEventId={inspectedEventId} resolution={inspection.resolution} onInspect={(timeS,boundary) => {pauseWalkthrough('Manual history navigation.');setDemo(false);inspection.inspect(timeS,boundary);}} onEvent={inspectEvent} />}
          <TransferPanel design={design} state={displayState} busy={sim.busy||compareBusy||inspection.mode==='history'} onSelect={select} onRun={definition=>sim.startExperiment(definition)} onLoad={(next,definition)=>{try{retainBeforeRevision('Before Phase 5 reference');setDesignOverride(next);setConfig(next.config);setPendingPhase5(definition);setDemo(false);setWorkspace('Operate');select(next.transfer!.routes[0].tieId);}catch(e){setNotice(String(e));}}}/>
          {state && !showComparison && <p className="operator-evidence-label">Active experiment controls and full-run evidence · current checkpoint {state.timeS} s. History inspection does not change this evidence.</p>}
          {state && <ExperimentPanel design={design} state={state} busy={sim.busy||inspection.mode==='history'} hidden={showComparison} onStart={(definition) => { setDemo(false); sim.startExperiment(definition); }} onPrepare={(definition) => { setDemo(false); sim.prepareExperiment(definition); }} onPause={() => sim.setRunning(false)} onStep={() => sim.advance(1)} onCancel={() => sim.cancel()} />}
          {state && !showComparison && inspection.mode==='current' && <Trend history={sim.history} />}

          </section>
        </section>

        <aside className="twin-dock" aria-label={panelTitle} hidden={!panelOpen || presentationFocus}>
          <div className="twin-dock-header" data-layout-control>
            <strong ref={dockHeading} tabIndex={-1}>{panelTitle}<small className="twin-dock-selection">{asset?.name ?? selectedId}</small></strong>
            <button className="twin-panel-expand" type="button" aria-expanded={panelExpanded} aria-controls="twin-dock-body" onClick={() => setPanelExpanded(value => !value)}>
              {panelExpanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
              <span>{panelExpanded ? 'Collapse inspector' : 'Expand inspector'}</span>
            </button>
            <button className="twin-panel-close" type="button" aria-label="Close panel" onClick={closePanel}><X size={18} /></button>
          </div>
          <div ref={dockBody} className="twin-dock-body" id="twin-dock-body">
          <section className="twin-design" data-panel="design" id="panel-design" hidden={detail !== 'design'}>
          <p className="twin-edit-context">Physical design edits save the previous project, reset operation and pause the new run.</p>
          <div className="twin-eyebrow">
            Reference design
          </div>
          <h2>NEPTUNE {romans[config.generation - 1]}</h2>
          <p>{titles[config.generation - 1]}</p>
          <div className="twin-generations">
            {[1, 2, 3].map((g) => (
              <button
                key={g}
                className={config.generation === g ? 'active' : ''}
                disabled={sim.busy || !state}
                onClick={() => setDesign({ generation: g as 1 | 2 | 3 })}
                aria-label={`Design family ${romans[g - 1]}`}
              >
                {romans[g - 1]}
              </button>
            ))}
          </div>
          <label className="twin-preset">
            Starting scenario
            <select
              aria-label="Starting scenario"
              disabled={sim.busy || !state}
              value=""
              onChange={(e) => {
                const count = Number(e.target.value);
                setDesign({
                  requestedAccelerators: count,
                  supplyW:
                    count <= 10000
                      ? 30e6
                      : count === 100000
                        ? 300e6
                        : count === 500000
                          ? 1.2e9
                          : 10e9,
                }, true);
              }}
            >
              <option value="" disabled>
                Choose capacity…
              </option>
              <option value="8">8 accelerator fast reference</option>
              <option value="1280">1,280 accelerator module</option>
              <option value="10000">10,000 accelerator pilot</option>
              <option value="100000">100,000 campus</option>
              <option value="500000">500,000 archipelago</option>
              <option value="1000000">1,000,000 bounded scale test</option>
            </select>
          </label>
          <NumberField
            label="Requested accelerators"
            value={config.requestedAccelerators}
            unit="units"
            min={8}
            max={1000000}
            onChange={(v) => setDesign({ requestedAccelerators: v })}
          />
          <NumberField
            label="Supply ceiling"
            value={config.supplyW / 1e6}
            unit="MW"
            min={0}
            max={10000}
            onChange={(v) => setDesign({ supplyW: v * 1e6 })}
          />
          <label className="twin-number">
            <span>Standby cooling</span>
            <select
              aria-label="Standby cooling"
              value={config.standbyPumps}
              onChange={(e) =>
                setDesign({ standbyPumps: Number(e.target.value) as 0 | 1 })
              }
            >
              <option value={0}>No standby</option>
              <option value={1}>One standby / module</option>
            </select>
          </label>
          <details className="twin-assumptions">
            <summary>Design assumptions</summary>
            <NumberField
              label="Initial seawater"
              value={Number((config.seawaterK - 273.15).toFixed(2))}
              unit="°C"
              min={2}
              max={38}
              onChange={(v) => setDesign({ seawaterK: v + 273.15 })}
            />
            <NumberField
              label="Initial workload"
              value={config.workload}
              unit="fraction"
              min={0}
              max={1}
              step={0.05}
              onChange={(v) => setDesign({ workload: v })}
            />
            <NumberField
              label="Idle draw"
              value={config.idleFraction}
              unit="fraction"
              min={0.1}
              max={0.8}
              step={0.05}
              onChange={(v) => setDesign({ idleFraction: v })}
            />
            <NumberField
              label="Exchanger UA"
              value={config.exchangerUAWPerK / 1000}
              unit="kW/K"
              min={10}
              max={2000}
              onChange={(v) => setDesign({ exchangerUAWPerK: v * 1000 })}
            />
            <NumberField
              label="Storage per module"
              value={config.batteryWhPerModule / 1000}
              unit="kWh"
              min={0}
              max={2000}
              onChange={(v) => setDesign({ batteryWhPerModule: v * 1000 })}
            />
            <p data-testid="storage-timing">{storageTiming(state?.integrationStepS ?? 1)}</p>
            <label className="twin-checkbox">
              <input
                type="checkbox"
                checked={config.requireExternalNetwork}
                onChange={(e) =>
                  setDesign({ requireExternalNetwork: e.target.checked })
                }
              />{' '}
              Workload requires external access
            </label>
            <label className="twin-checkbox">
              <input
                type="checkbox"
                checked={config.requireClusterNetwork}
                onChange={(e) =>
                  setDesign({ requireClusterNetwork: e.target.checked })
                }
              />{' '}
              Workload requires cluster connectivity
            </label>
            <p>
              Changing physical design reinitializes operation. Installed whole-server reference: {num(computeSpec.ratings.capacityW/1000)} kW / {computeSpec.ratings.accelerators} accelerators, {computeSpec.name} v{computeSpec.version}; hardware envelopes are assumed.
            </p>
          </details>
          </section>
          <section className="twin-tree" data-panel="assets" id="panel-assets" hidden={detail !== 'assets'}>
            <h2>Asset hierarchy</h2>
            <label>
              Platform
              <select
                aria-label="Select platform"
                value={platform}
                onChange={(e) =>
                  select(
                    design.modules.find((m) => m.platformId === e.target.value)!
                      .id,
                    'platform',
                  )
                }
              >
                {design.assets
                  .filter((a) => a.type === 'platform')
                  .map((a) => (
                    <option key={a.id}>{a.id}</option>
                  ))}
              </select>
            </label>
            <div role="tree" aria-label="Asset hierarchy">
              {design.modules
                .filter((m) => m.platformId === platform)
                .map((m) => (
                  <button
                    role="treeitem"
                    aria-selected={m.id === selectedModule.id}
                    key={m.id}
                    onClick={() => select(m.id, 'module')}
                  >
                    <Box size={14} /> {m.id.split('/').at(-1)}{' '}
                    <small>{m.rackCount} racks</small>
                  </button>
                ))}
            </div>
            <label>
              Exact equipment
              <select
                aria-label="Select equipment"
                value={
                  selectedId.startsWith(selectedModule.id + '/')
                    ? selectedId
                    : ''
                }
                onChange={(e) => select(e.target.value)}
              >
                <option value="">Module assembly</option>
                {details
                  .filter((a) => a.type !== 'compute')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} · {a.type}
                    </option>
                  ))}
                {details
                  .filter(
                    (a) =>
                      a.type === 'compute' &&
                      (selectedId === a.id || selectedId === a.parentId),
                  )
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.id.split('/').slice(-2).join('/')} · compute
                    </option>
                  ))}
              </select>
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (resolveAsset(design, search)) select(search);
                else
                  setNotice(
                    'Unknown asset ID. Exact IDs are available in the inventory export.',
                  );
              }}
            >
              <input
                aria-label="Find asset ID"
                placeholder="Resolve exact asset ID"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <button type="submit">Find</button>
            </form>
          </section>
        <section className="twin-inspector" data-panel="inspection" id="panel-inspection" hidden={detail !== 'inspection'}>
          <div className="twin-inspector-identity">
            <h2>{asset?.name ?? 'Select an asset'}</h2>
            <code className="twin-id">{selectedId}</code>
            <p className="twin-installed-summary" data-testid="installed-spec">{installedSpec ? `${installedSpec.name} · ${installedSpec.id} · v${installedSpec.version}` : `${asset?.catalogId ?? 'Unknown'} · v${asset?.revision ?? 'unknown'}`} · assumed</p>
          </div>
          <div className="twin-inspector-actions">
            <button
              className="danger"
              disabled={sim.busy || !state || inspection.mode === 'history'}
              onClick={() => command('trip')}
            >
              Trip selected asset
            </button>
            <button
              disabled={sim.busy || !state || inspection.mode === 'history'}
              onClick={() => command('restore')}
            >
              Restore selected asset
            </button>
            <button
              onClick={() =>
                select(`${selectedModule.id}/pump-duty`, 'cooling')
              }
            >
              Inspect duty pump
            </button>
          </div>
          {workspace === 'Operate' && (
            <>
              <h3>Boundary commands</h3>
              <div className="twin-actions twin-boundary-actions">
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('workload', 'shore/grid', 1)}
                >
                  Full load
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('seawater', 'shore/grid', 305.15)}
                >
                  Seawater 32°C
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('fouling', 'shore/grid', 0.00001)}
                >
                  Foul exchanger
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('trip', selectedModule.powerDomainId)}
                >
                  Lose feeder
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() =>
                    command('restore', selectedModule.powerDomainId)
                  }
                >
                  Restore feeder
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('maintenance', selectedModule.id)}
                >
                  Isolate module
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('restore', selectedModule.id)}
                >
                  Return module
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() =>
                    command('trip', selectedModule.networkDomainId)
                  }
                >
                  Lose cluster link
                </button>
                <button
                  disabled={sim.busy || inspection.mode === 'history'}
                  onClick={() => command('trip', 'shore/fiber')}
                >
                  Lose external link
                </button>
              </div>
            </>
          )}
          <AssetContext design={design} state={displayState} assetId={selectedId} onSelect={select} origin={sourceOrigin} />
          {selectedState && (
            <details open={asset?.type !== 'pump'}><summary>Module operating point · {selectedModule.id}</summary>
              <dl className="twin-properties twin-readings">
                <dt>Technical / seawater flow</dt>
                <dd data-testid="selected-flow">
                  {num(selectedState.technicalFlowM3S * 1000, 2)} /{' '}
                  {num(selectedState.seawaterFlowM3S * 1000, 2)} L/s
                </dd>
                <dt>Hydraulic pressure</dt>
                <dd>{num(selectedState.pressurePa / 1000)} kPa</dd>
                <dt>Coolant / residual air</dt>
                <dd>
                  {num(selectedState.coolantK - 273.15, 2)} /{' '}
                  {num(selectedState.airK - 273.15, 2)} °C
                </dd>
                <dt>Stored battery energy</dt>
                <dd>{num(selectedState.batteryWh / 1000, 2)} kWh</dd>
                <dt>Instantaneous / energy PUE</dt>
                <dd>
                  {summary?.instantaneousPUE === null
                    ? 'Undefined'
                    : num(summary?.instantaneousPUE ?? NaN, 3)}{' '}
                  /{' '}
                  {summary?.energyPUE === null
                    ? 'Undefined'
                    : num(summary?.energyPUE ?? NaN, 3)}
                </dd>
              </dl>
            </details>
          )}
          {asset && (
            <details><summary>Specifications</summary><dl className="twin-properties">
              <dt>Envelope (W × H × D)</dt>
              <dd>{asset.dimensionsM.map((v) => num(v, 3)).join(' × ')} m</dd>
              <dt>Operational mass</dt>
              <dd>
                {asset.operationalMassKg === null
                  ? 'Unknown / outside floating boundary'
                  : `${num(asset.operationalMassKg)} kg`}
              </dd>
              <dt>Catalog / evidence</dt>
              <dd>{installedSpec?`${installedSpec.name} · ${installedSpec.id} · v${installedSpec.version}`:`${asset.catalogId} · v${asset.revision}`} · assumed</dd>
              <dt>Failure domain</dt>
              <dd>
                <button
                  className="twin-text-button"
                  onClick={() => select(asset.failureDomain)}
                >
                  {asset.failureDomain}
                </button>
              </dd>
              {asset.type === 'rack' && (
                <>
                  <dt>Occupancy</dt>
                  <dd>
                    {asset.ratings.occupiedU} U / {asset.ratings.slotsU} U ·{' '}
                    {asset.ratings.nodes} whole servers
                  </dd>
                </>
              )}
            </dl></details>
          )}
          <details><summary>Network design & connections</summary><TwinNetworkPanel design={design} state={displayState} busy={sim.busy||inspection.mode==='history'} selectedId={selectedId} onSelect={select} onApply={applyNetwork} onConnection={changeNetworkConnection} /></details>
          {asset?.type==='pump'&&installedSpec&&(
            <details aria-label="Replace installed pump"><summary>Replace installed pump</summary>
              <label className="twin-preset">Replacement specification
                <select aria-label="Replacement specification" value={replacementSpec} onChange={event=>setReplacementSpec(event.target.value)}>
                  {REFERENCE_CATALOG.filter(spec=>spec.type==='pump'&&spec.compatibility===installedSpec.compatibility).map(spec=><option key={spec.id} value={spec.id}>{spec.name} · v{spec.version}</option>)}
                </select>
              </label>
              <div data-testid="proposed-spec-details">
                <p><strong>{proposedSpec.name} · v{proposedSpec.version}</strong></p>
                <p>Compatible reference water-loop interfaces. Shutoff {num(proposedSpec.ratings.shutoffPa/1000)} kPa; free flow {num(proposedSpec.ratings.freeFlowM3S*1000)} L/s; efficiency {num(proposedSpec.ratings.efficiency*100)}%; motor rating {num(proposedSpec.ratings.capacityW/1000)} kW.</p>
                <p>Envelope {proposedSpec.dimensionsM?.map(v=>num(v,3)).join(' × ')} m; declared mass {num(proposedSpec.operationalMassKg??NaN)} kg. Included assumed price USD {num(equipmentFor(design).economics.specificationUnitUSD[`${proposedSpec.id}@${proposedSpec.version}`]??NaN,0)}.</p>
                <p>{proposedSpec.assumptions}</p>
                <p>Applying creates a new physical design revision and resets the clock, temperatures, stored energy, controller state and event history to declared initial conditions. The old project stays in saved scenarios; old telemetry mappings are incompatible.</p>
                <button disabled={sim.busy||!state||installedSpec.id===replacementSpec} onClick={applyReplacement}>Apply and reset</button>
              </div>
              <details><summary>Installed equipment identity</summary><code className="twin-id">{installedEquipmentIdentity(design,asset.id)}</code><p>The asset ID remains the logical slot. The specification and design revision identify this installation.</p></details>
            </details>
          )}
          {asset && (
            <details>
              <summary>Ratings and ports</summary>
              <table>
                <tbody>
                  {Object.entries(asset.ratings).map(([key, value]) => (
                    <tr key={key}>
                      <td>{key}</td>
                      <td>{num(value, 6)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <table>
                <thead>
                  <tr>
                    <th>Port</th>
                    <th>Capacity</th>
                  </tr>
                </thead>
                <tbody>
                  {asset.ports.map((port) => (
                    <tr key={port.id}>
                      <td>
                        {port.medium} · {port.direction}
                      </td>
                      <td>
                        {num(port.capacity, 3)} {port.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>
                Assumption records: {asset.provenance.join(', ')}. Position:{' '}
                {asset.positionM.map((v) => num(v, 3)).join(', ')} m in the
                canonical model.
              </p>
            </details>
          )}
          {workspace === 'Operate' && (
            <>
              <button
                className="twin-demo"
                disabled={sim.busy || !state}
                onClick={() => {
                  if (demo) {
                    setDemo(false);
                    sim.setRunning(false);
                  } else {
                    void compareSaved('family');
                    sim.replay(signatureEvents(design, selectedModule.id), 0);
                    setDemo(true);
                    sim.setSpeed(20);
                  }
                }}
              >
                {demo ? 'Stop cinematic' : 'Play pump-failure cinematic'}
              </button>
              <h3>Causal event log</h3>
              <ol className="twin-log">
                {displayState?.log
                  .slice(-18)
                  .reverse()
                  .map((e, i) => (
                    <li key={`${e.timeS}-${i}`}>
                      <span>
                        {e.timeS}s · {e.kind}
                      </span>
                      <button onClick={() => {select(e.assetId);inspection.inspect(e.timeS);}}>
                        {e.assetId}
                      </button>
                      <p>{e.message}</p>
                    </li>
                  ))}
              </ol>
            </>
          )}
          <details>
            <summary>Supporting paths & connections</summary>
            <div className="twin-path">
              {powerPaths.map((edge) => (
                <div key={edge.id}>
                  <button onClick={() => select(edge.from)}>{edge.from}</button>
                  <span>
                    {edge.enabled ? '↓' : 'open tie ·'}{' '}
                    {num(edge.capacity / 1000, 0)} kW capacity
                  </span>
                  <button onClick={() => select(edge.to)}>{edge.to}</button>
                </div>
              ))}
            </div>
            <div className="twin-connections">
              {direct.length ? (
                direct.slice(0, 14).map((e) => (
                  <button
                    key={e.id}
                    className={e.medium}
                    onClick={() =>
                      select(e.from === selectedId ? e.to : e.from)
                    }
                  >
                    <span>
                      {e.medium} {e.enabled ? '→' : 'tie open'}
                    </span>
                    {e.from === selectedId ? e.to : e.from}
                  </button>
                ))
              ) : (
                <p>
                  Select a component to trace its ports. All shared domains
                  remain explicit.
                </p>
              )}
            </div>
            <p className="muted">
              Technical coolant and seawater exchange heat across the HX; fluids
              do not mix. Colored paths are connectivity, not CFD.
            </p>
          </details>
          {summary && (
            <details><summary>Solver diagnostics</summary><p className="twin-residuals">
              Residuals · electrical {num(summary.electricalResidualW, 5)} W ·
              thermal {num(summary.thermalResidualW, 5)} W · solver{' '}
              {num(displayState?.solverMs ?? NaN, 2)} ms
              <br />
              Normalized · electrical{' '}
              {residuals?.electricalNormalized.toExponential(2)} · thermal{' '}
              {residuals?.thermalNormalized.toExponential(2)}
            </p></details>
          )}

        </section>
          {state && (
            <section data-panel="data" id="panel-data" hidden={detail !== 'data'}>
              <p>Observation data panel · active current checkpoint {state.timeS} s; separate from historical scene inspection.</p><DataPanel key={design.revision} design={design} state={state} onStreamSummary={setStreamSummary} />
            </section>
          )}
          {state && (
            <section data-panel="evidence" id="panel-evidence" hidden={detail !== 'evidence'}><p>Engineering constraints for the active current checkpoint at {state.timeS} s; separate from the historical scene.</p><EvidencePanel design={design} state={state} /></section>
          )}
          </div>
        </aside>
      </div>
      <footer className="twin-footer">
        <span>Arhaan Aggarwal · Calibration / physical validation pending</span>

      </footer>
    </main>
  );
}
