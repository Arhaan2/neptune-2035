import { initialize, initializeExperimentFromState, advanceWithStep, summarize } from '../engine/simulation';
import { createExperimentDefinition, disturbanceFootprints } from '../experiment/definition';
import { experimentRecoveryReport } from '../experiment/report';
import { experimentFinished, setExperimentStatus } from '../experiment/runtime';
import { constraints } from '../analysis/reports';
import { identity } from '../persistence/structure';
import { CONTRACT } from '../persistence/limits';
import { diagnosticFor } from '../safety';
import { applyDecisionSensitivity } from './sensitivity';
import { decisionCampaignIdentity, validateDecisionCampaign } from './contract';
import { evaluateCandidate, rankCampaign } from './evaluate';
import { DECISION_VERSION, type DecisionCampaign, type DecisionPlan, type PlannedDecisionRun, type DecisionRunEvidence, type DecisionRunOptions, type DecisionResult } from './types';

export function planDecisionCampaign(campaign:DecisionCampaign):DecisionPlan {
  validateDecisionCampaign(campaign);const runs:PlannedDecisionRun[]=[];
  // Reject oversized matrices before building a physical checkpoint for every cell.
  const modules = campaign.candidates.reduce((n, c) => n + c.design.modules.length, 0);
  const intervals = campaign.scenarios.reduce((n, s) => n + s.durationS / campaign.execution.integrationStepS, 0);
  const estimatedModuleSteps = modules * intervals * campaign.sensitivities.length;
  if(estimatedModuleSteps>campaign.execution.maxModuleSteps)throw Error(`Campaign needs ${estimatedModuleSteps} module steps, above the declared execution envelope.`);
  for(const candidate of campaign.candidates)for(const sensitivity of campaign.sensitivities){
    const design=applyDecisionSensitivity(candidate.design,sensitivity);
    for(const scenario of campaign.scenarios){
      const route=design.transfer?.routes.find(r=>r.recipientPlatformId==='platform-002');const recipient=design.modules.find(m=>m.platformId==='platform-002');
      const assetId=scenario.kind==='common-source'?'shore/grid':scenario.kind==='eligible-feeder'?(route?.originalFeederId??recipient?.powerDomainId):scenario.kind==='receiving-bus'?(route?.receivingBusId??recipient?.powerDomainId):null;
      const disturbances = scenario.disturbances ?? (assetId ? [{
        id: `fault-${scenario.id}`, assetId, kind: 'trip' as const, timeS: scenario.disturbanceTimeS!,
      }] : []);
      if (scenario.disturbanceTimeS !== null && !disturbances.length)
        throw Error(`Unresolved required disturbance target: ${candidate.id}/${scenario.id}`);
      const id = `${candidate.id}:${sensitivity.id}:${scenario.id}`;
      const baseline = campaign.scenarios.find(s => s.kind === 'nominal' && s.durationS === scenario.durationS);
      const definition = createExperimentDefinition(design, {
        id: (campaign.fixture === 'campus' ? 'campus-v1:' : 'p6:') + id,
        name: `${candidate.label} · ${scenario.label}`, durationS: scenario.durationS,
        integrationStepS: campaign.execution.integrationStepS, requiredAccelerators: candidate.workload,
        disturbances, initial: {mode:'cold'}, recovery: {dwellS: campaign.requirements.recoveryDwellS},
        note: 'Phase6 policy evaluated separately from the preserved Phase4/5 zero-outage success criterion. Actual cold physical checkpoint retained; no settling or long-term adequacy claimed.',
      });
      const initialized=initialize(design,definition),initialState=initialized.experiment!.initialState;
      runs.push({id,candidateId:candidate.id,scenarioId:scenario.id,sensitivityId:sensitivity.id,baselineId:disturbances.length&&baseline?`${candidate.id}:${sensitivity.id}:${baseline.id}`:null,design,definition,initialState,initialStateIdentity:identity(initialState),footprints:disturbanceFootprints(design,definition)});
    }
  }
  const plan = {campaignIdentity:decisionCampaignIdentity(campaign),candidates:campaign.candidates.length,scenarios:campaign.scenarios.length,sensitivities:campaign.sensitivities.length,totalRuns:runs.length,sharedBaselines:runs.filter(r=>r.baselineId).length,estimatedModuleSteps,runs};
  if (campaign.fixture === 'campus' && campusModuleWork(plan) > campaign.execution.maxModuleSteps)
    throw Error('Campus scope exceeds the module-step budget including command and transfer boundaries.');
  return plan;
}
/** Nominal steps include their ordinary endpoints. Reserve one cold boundary,
 * every external command and a possible split for each enabled feeder trip.
 * Restarting a chunk only re-observes an already committed boundary. */
export function campusModuleWork(plan: DecisionPlan): number {
  return plan.runs.reduce((work, { design, definition }) => {
    const transfer = design.transfer;
    const splits = transfer?.enabled ? definition.disturbances.filter(event =>
      event.kind === 'trip' && transfer.routes.some(route => route.originalFeederId === event.assetId)
    ).length : 0;
    return work + design.modules.length * (1 + definition.disturbances.length + splits);
  }, plan.estimatedModuleSteps);
}
function baseEvidence(run:PlannedDecisionRun):DecisionRunEvidence{return {id:run.id,candidateId:run.candidateId,scenarioId:run.scenarioId,sensitivityId:run.sensitivityId,status:'incomplete',reason:null,state:null,peakSupply:null,hardConstraints:[],recovery:null,incrementalShortfallAcceleratorS:null};}
const yieldTask=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
/** Canonical engine, exact saved initialization, isolated per call, and every physical dispatch observed. */
export async function executeDecisionRun(run:PlannedDecisionRun,settings:DecisionCampaign['execution'],signal?:AbortSignal):Promise<DecisionRunEvidence> {
  const evidence=baseEvidence(run);let state:DecisionRunEvidence['state']=null;
  const started=performance.now();let work=0;
  try{
    if(identity(run.initialState)!==run.initialStateIdentity)throw Error('Actual initial checkpoint identity mismatch.');
    state=initializeExperimentFromState(run.design,structuredClone(run.initialState),run.definition);evidence.state=state;
    evidence.hardConstraints=constraints(run.design,state).filter(c=>['EL-01','GE-01','NW-03'].includes(c.id));
    if(evidence.hardConstraints.some(c=>c.status==='unsupported')){evidence.status='unsupported';evidence.reason='Unsupported installed topology or required model screen.';return evidence;}
    evidence.peakSupply={value:summarize(run.design,state).gridW,timeS:0,assetId:'shore/grid',samples:1};
    while(!experimentFinished(state)&&state.timeS<run.definition.durationS){
      await yieldTask();if(signal?.aborted){state=setExperimentStatus(state,'cancelled','Decision campaign cancelled.');break;}
      const chunkS=Math.min(CONTRACT.maxChunkS,run.definition.durationS-state.timeS),chunkWork=chunkS*run.design.modules.length/settings.integrationStepS;
      if(work+chunkWork>settings.maxModuleSteps||performance.now()-started>=CONTRACT.maxJobWallMs){state=setExperimentStatus(state,'resource-limited','Bounded decision run reached its work or wall-clock limit.');break;}
      state=advanceWithStep(run.design,state,chunkS,[],settings.integrationStepS,observation=>{const peak=evidence.peakSupply!;peak.samples++;if(!Number.isFinite(observation.gridW))throw Error('Nonfinite upstream dispatch observation.');if(observation.gridW>peak.value){peak.value=observation.gridW;peak.timeS=observation.timeS;}});
      work+=chunkWork;
    }
    evidence.state=state;evidence.recovery=experimentRecoveryReport(state);
    evidence.status=state.experiment?.status==='completed'?'completed':state.experiment?.status==='cancelled'?'cancelled':state.experiment?.status==='resource-limited'?'resource-limited':state.experiment?.status==='numerical-failed'?'numerical-failure':'incomplete';
    evidence.reason=state.experiment?.reason??null;
  }catch(error){const d=diagnosticFor(error);evidence.status=d.kind==='unsupported-configuration'?'unsupported':d.kind==='invalid-input'?'invalid':d.kind==='resource-limit'?'resource-limited':'numerical-failure';evidence.reason=d.message;evidence.state=state;}
  // Keep the last committed checkpoint bounded even when a later chunk fails.
  const metrics=evidence.state?.experiment?.metrics;
  if(metrics&&metrics.trace.length>settings.traceSamples){const original=metrics.trace;metrics.trace=Array.from({length:settings.traceSamples},(_,i)=>original[Math.round(i*(original.length-1)/(settings.traceSamples-1))]);metrics.traceTruncated=true;}
  return evidence;
}
export function assembleDecisionResult(campaign:DecisionCampaign,plan:DecisionPlan,runs:DecisionRunEvidence[],cancelled=false):DecisionResult {
  const paired=runs.map(run=>{const planned=plan.runs.find(r=>r.id===run.id),baseline=runs.find(r=>r.id===planned?.baselineId);return {...run,incrementalShortfallAcceleratorS:run.status==='completed'&&baseline?.status==='completed'&&run.state?.experiment&&baseline.state?.experiment?run.state.experiment.metrics.shortfallAcceleratorS-baseline.state.experiment.metrics.shortfallAcceleratorS:null};});
  const evaluations=campaign.sensitivities.flatMap(s=>campaign.candidates.map(c=>evaluateCandidate(campaign,c.id,paired,s.id)));
  const sensitivityRankings=campaign.sensitivities.map(s=>rankCampaign(campaign,evaluations,s.id));
  const ranking={...sensitivityRankings.find(r=>r.sensitivityId==='central')!};
  const completed=paired.filter(r=>r.status==='completed').length,complete=paired.length===plan.totalRuns&&paired.every(r=>r.status==='completed')&&evaluations.every(e=>e.execution==='completed');
  if(!complete){ranking.scopeComplete=false;if(ranking.status==='recommended')ranking.status='provisional';else if(ranking.status==='no-feasible-evaluated-candidate')ranking.status='evaluation-incomplete';}
  const central=sensitivityRankings.find(r=>r.sensitivityId==='central')!;
  const changedWinners=sensitivityRankings.filter(r=>identity(r.winnerIds)!==identity(central.winnerIds)).map(r=>r.sensitivityId),changedSets=sensitivityRankings.filter(r=>identity(r.feasibleCandidateIds)!==identity(central.feasibleCandidateIds)).map(r=>r.sensitivityId);
  if (campaign.fixture === 'campus' && !complete) {
    // A completed central subset must never look like a final campus decision.
    for (const row of [ranking, ...sensitivityRankings]) {
      row.scopeComplete = false;
      row.winnerIds = [];
      if (row.status !== 'numerical-execution-failed') row.status = 'evaluation-incomplete';
    }
  }
  const sensitivityConclusion=!complete?'Sensitivity assessment incomplete; no final whole-search recommendation.':campaign.fixture === 'campus'
    ? changedWinners.length || changedSets.length
      ? 'The joint power and cooling case changes the feasible designs or the recommendation. Review both rankings.'
      : central.winnerIds.length
        ? 'The same designs qualify and the selection holds under the joint power and cooling assumptions.'
        : 'Neither design meets the limits under central or joint stress assumptions.'
    :campaign.sensitivities.length===1?'Central assumptions only; no paired sensitivity robustness assessed.':`Across the ${campaign.sensitivities.length} declared OFAT cases: ${changedWinners.length?`changed winners in ${changedWinners.join(', ')}`:'unchanged winner set'}; ${changedSets.length?`changed feasible sets in ${changedSets.join(', ')}`:'unchanged feasible set'}. ${sensitivityRankings.some(r=>r.ties.length)?'Ties occur within declared tolerance. ':''}Joint combinations untested; bounds are exploratory.`;
  return {version:DECISION_VERSION,campaignIdentity:plan.campaignIdentity,provenance:'executed',status:complete?'completed':cancelled?'cancelled':'incomplete',plan,runs:paired,evaluations,ranking,sensitivityRankings,sensitivityConclusion,coverage:{completed,planned:plan.totalRuns,fullyEvaluatedCandidates:campaign.candidates.filter(c=>evaluations.filter(e=>e.candidateId===c.id).every(e=>e.execution==='completed')).length}};
}
export async function runDecisionCampaign(campaign:DecisionCampaign,options:DecisionRunOptions={}):Promise<DecisionResult> {
  const start = performance.now();
  // Freeze this invocation's complete input; caller edits cannot leak into an active run.
  const frozen=structuredClone(campaign),plan=planDecisionCampaign(frozen),runs:DecisionRunEvidence[]=[];
  const executor=options.executor??executeDecisionRun,concurrency=options.concurrency??frozen.execution.concurrency;
  if(![1,2].includes(concurrency))throw Error('Decision worker pool supports one or two workers.');
  // One campus clock covers planning and both lanes together. A fresh cell
  // cannot reset the deadline. Legacy campaigns retain their per-cell limits.
  const deadline = frozen.fixture === 'campus' ? start + CONTRACT.maxJobWallMs : Infinity;
  const scope = new AbortController();
  const cancel = () => scope.abort('cancelled');
  const expire = () => scope.abort('resource-limited');
  const stopped = new Promise<void>(resolve => scope.signal.addEventListener('abort', () => resolve(), { once: true }));
  options.signal?.addEventListener('abort', cancel, { once: true });
  if (options.signal?.aborted) cancel();
  const timer = Number.isFinite(deadline) ? setTimeout(expire, Math.max(0, Math.ceil(deadline - performance.now()))) : undefined;
  const stoppedNow = () => {
    // A busy event loop can deliver a worker reply before an overdue timer.
    if (performance.now() >= deadline) expire();
    return scope.signal.aborted;
  };
  let cursor = 0;
  const current = () => assembleDecisionResult(frozen, plan, runs, scope.signal.reason === 'cancelled');
  const lane = async () => {
    while (cursor < plan.totalRuns && !stoppedNow()) {
      const run = plan.runs[cursor++];
      let evidence: DecisionRunEvidence;
      try {
        evidence = await executor(run, frozen.execution, scope.signal);
      } catch (error) {
        evidence = { ...baseEvidence(run), status: 'numerical-failure', reason: String(error) };
      }
      if (stoppedNow()) return;
      if (evidence.id !== run.id || evidence.candidateId !== run.candidateId ||
          evidence.scenarioId !== run.scenarioId || evidence.sensitivityId !== run.sensitivityId)
        throw Error('Late or mismatched decision worker response rejected.');
      runs.push(evidence);
      options.onProgress?.(current());
    }
  };
  try {
    options.onProgress?.(current());
    // Real workers terminate on abort. Even an executor that never responds
    // must release the caller and cannot contribute evidence after this point.
    await Promise.race([stopped, Promise.all(Array.from({ length: concurrency }, lane))]);
    if (scope.signal.aborted) {
      const limited = scope.signal.reason === 'resource-limited';
      const received = new Set(runs.map(run => run.id));
      for (const run of plan.runs.slice(0, limited ? plan.totalRuns : cursor)) {
        if (!received.has(run.id)) runs.push({
          ...baseEvidence(run), status: limited ? 'resource-limited' : 'cancelled',
          reason: limited ? `Campus campaign reached its ${CONTRACT.maxJobWallMs / 1000} s wall-clock limit.` : 'Decision campaign cancelled.',
        });
      }
    }
    return current();
  } catch (error) {
    scope.abort();
    throw error;
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
  }
}
