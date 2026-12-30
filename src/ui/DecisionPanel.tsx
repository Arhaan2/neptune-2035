import { CampusComparison } from './CampusComparison';
import { createResultWalkthrough } from '../twin/presentation/walkthrough';
import { DecisionRunExplanation, DecisionTimeComparison, type InspectDecisionEvidence } from './DecisionExplanation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  PAIRED_SENSITIVITIES, createDecisionCampaign, validateDecisionCampaign, planDecisionCampaign, runDecisionCampaign,
  createDecisionWorkerExecutor, exportDecisionCampaign, importDecisionCampaign, decisionReport, compareReproduction,
  historicalDecisionInputs, deriveDecisionInputs,
} from '../twin/decision';
import type { DecisionCampaign, DecisionFixture, DecisionResult, DecisionExport, PlannedDecisionRun } from '../twin/decision/types';
import type { Design, SimulationState } from '../twin/types';
import { SOLVER_VERSION } from '../twin/types';
import { identity } from '../twin/persistence/structure';
import { readDecisionDraft, writeDecisionDraft } from './decisionStorage';
import './visuals/panels-v4.css';
import './visuals/decision.css';

function scenarioSummary(scenarios: DecisionCampaign['scenarios']) {
  return scenarios.map(({ label, durationS }) => {
    const duration = `${format(durationS)} s`;
    return label.includes(` · ${duration}`) ? label : `${label} (${duration})`;
  }).join(' / ');
}

const format = (value: number | null | undefined, digits = 3) => value == null ? 'unavailable' : value.toLocaleString('en-US', {maximumFractionDigits: digits});
function download(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], {type}));
  const link = document.createElement('a'); link.href = url; link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const fixtures: [DecisionFixture, string][] = [
  ['campus', 'Campus · 5,128 accelerators'],
  ['transfer', 'A · Eligible feeder fault'], ['no-benefit-bus', 'B · Include receiving-bus failure'],
  ['no-benefit-source', 'B · Include common-source failure'], ['nominal', 'C · Nominal only'],
  ['sizing', 'D · Discrete workload sizing'], ['sensitivity', 'E · Paired sensitivity and thermal observation'],
];
export function DecisionPanel({hidden, activeDesign, state, busy, onLoad, onRun, onInspectEvidence, onWalkthrough}: {
  hidden: boolean; activeDesign: Design; state: SimulationState | null; busy: boolean;
  onLoad: (run: PlannedDecisionRun) => void; onRun: (run: PlannedDecisionRun) => void;
  onInspectEvidence: InspectDecisionEvidence; onWalkthrough: (campaign: DecisionCampaign, result: DecisionResult) => void;
}) {
  const [campaign, setCampaign] = useState(() => createDecisionCampaign('transfer'));
  const [result, setResult] = useState<DecisionResult | null>(null);
  const [resultCampaign, setResultCampaign] = useState<DecisionCampaign | null>(null);
  const [running, setRunning] = useState(false), [problem, setProblem] = useState('');
  const [storage, setStorage] = useState('Recovering local decision draft…'), [recovered, setRecovered] = useState(false);
  const [archive, setArchive] = useState<{solver: string; inputs: DecisionCampaign; original: string | null} | null>(null);
  const [saveBlocked, setSaveBlocked] = useState(false);
  const [selected, setSelected] = useState<string | null>(null), [scenarioId, setScenarioId] = useState(''), [sensitivityId, setSensitivityId] = useState('central');
  const [imported, setImported] = useState<DecisionExport | null>(null), [reproduction, setReproduction] = useState('');
  const sourceIdentity = useRef({commit:'unpackaged-development',sourceTree:'unpackaged-development'});
  const resultSource = useRef({commit:'unpackaged-development',sourceTree:'unpackaged-development'});
  const abort = useRef<AbortController | null>(null), epoch = useRef(0), edited = useRef(false);
  const invalidate = useCallback(() => { abort.current?.abort(); epoch.current++; }, []);
  const current = useMemo(() => {
    try { return {plan: planDecisionCampaign(campaign), error: ''}; }
    catch (error) { return {plan: null, error: String(error)}; }
  }, [campaign]);
  const campus = campaign.fixture === 'campus';
  const stale = Boolean(result && result.campaignIdentity !== current.plan?.campaignIdentity);
  // Workers retain failures as evidence instead of throwing. Keep those outcomes
  // visible outside Compare without treating completed infeasibility as an error.
  const executionIssues = [...new Set(result?.runs
    .filter(run => run.status !== 'completed' && run.status !== 'cancelled')
    .map(run => run.status) ?? [])];
  const executionNeedsAttention = executionIssues.length > 0 || (!running && result?.status === 'incomplete');
  const evidenceCampaign = resultCampaign ?? campaign;
  const preparedWalkthrough = useMemo(() => {
    if (!result || running || stale) return null;
    try { return createResultWalkthrough(evidenceCampaign, result); } catch { return null; }
  }, [evidenceCampaign, result, running, stale]);
  // Result rows belong to their evaluated campaign, including when the editable
  // inputs change. Never attach a historical row to a newly planned experiment.
  const inspectedPlan = result ? result.plan : current.plan;
  const inspectedCampaign = result ? resultCampaign : campaign;
  const candidate = inspectedCampaign?.candidates.find(item => item.id === selected);
  const choices = candidate ? inspectedPlan?.runs.filter(run => run.candidateId === candidate.id) ?? [] : [];
  const selectedRun = choices.find(run => run.scenarioId === scenarioId && run.sensitivityId === sensitivityId) ?? choices[0];
  const loaded = Boolean(selectedRun && state?.experiment && identity(activeDesign) === identity(selectedRun.design) && identity(state.experiment.definition) === identity(selectedRun.definition) && identity(state.experiment.initialState) === identity(selectedRun.initialState));
  const inspect = (id: string) => {
    setSelected(id);
    const runs = inspectedPlan?.runs.filter(run => run.candidateId === id) ?? [];
    setScenarioId(runs.find(run => run.definition.disturbances.length > 0)?.scenarioId ?? runs[0]?.scenarioId ?? '');
    setSensitivityId('central');
  };
  const edit = (next: DecisionCampaign) => {
    edited.current = true;
    if (running) abort.current?.abort();
    setCampaign(next); setImported(null); setProblem(''); setReproduction('');
  };
  useEffect(() => {
    let active = true;
    // The unversioned slot belongs to earlier releases, including rollback.
    // A draft can differ from the last evaluated inputs. Keep both intact.
    void readDecisionDraft('current').then(text => {
      if (!active || edited.current || !text) return;
      const draft = JSON.parse(text);
      if (draft.version !== 1) return;
      const inputs = deriveDecisionInputs(draft.campaign);
      setArchive({solver: draft.campaign.versions.solver, inputs, original: typeof draft.evidence === 'string' ? draft.evidence : null});
    }).catch(() => { if (active) setProblem('An earlier local draft could not be read. Its original record is unchanged.'); });
    void fetch(new URL('release.json', window.location.href), {cache:'no-store'}).then(response => response.json()).then((release: {sourceSha?:string;sourceTree?:string}) => {if(active && /^[a-f0-9]{40}$/.test(release.sourceSha ?? '') && /^[a-f0-9]{40}$/.test(release.sourceTree ?? ''))sourceIdentity.current={commit:release.sourceSha!,sourceTree:release.sourceTree!};}).catch(() => {});
    void readDecisionDraft().then(text => {
      if (!active || edited.current || !text) return;
      const draft = JSON.parse(text) as {version: number; campaign: DecisionCampaign; evidence: string | null};
      if (draft.version !== 1) throw Error('Unsupported saved decision draft version.');
      validateDecisionCampaign(draft.campaign);
      if (draft.evidence) {
        const saved = importDecisionCampaign(draft.evidence);
        setResult(saved.result); setResultCampaign(saved.campaign); setImported(saved); resultSource.current=saved.sourceIdentity;
      }
      setCampaign(draft.campaign);
      setStorage('Recovered local decision draft. Stored outcomes are supplied evidence; rerun to verify.');
    }).catch(error => { if (active) {setSaveBlocked(true); setStorage(`Saved draft retained but not loaded: ${String(error)}`);} })
      .finally(() => { if (active) {setRecovered(true); setStorage(value => value === 'Recovering local decision draft…' ? 'Decision draft stored on this device.' : value);} });
    return () => {active = false; invalidate();};
  }, [invalidate]);
  useEffect(() => {
    if (!recovered || running || saveBlocked) return;
    const timer = setTimeout(() => {
      let text: string;
      try { text = JSON.stringify({version: 1, campaign, evidence: result && resultCampaign ? exportDecisionCampaign(resultCampaign, result, resultSource.current) : null}); }
      catch (error) { setStorage(`Evidence not saved: ${String(error)}`); return; }
      void writeDecisionDraft(text).then(() => setStorage('Decision draft and bounded evidence stored on this device.')).catch(error => setStorage(`Local storage unavailable: ${String(error)} Export the campaign to retain it.`));
    }, 250);
    return () => clearTimeout(timer);
  }, [campaign, result, resultCampaign, recovered, running, saveBlocked]);
  async function start(compare = false) {
    if (!current.plan || running) return;
    const snapshot = structuredClone(campaign), controller = new AbortController(), runEpoch = ++epoch.current;
    abort.current?.abort(); abort.current = controller; resultSource.current=sourceIdentity.current; setRunning(true); setProblem(''); setReproduction(''); setResult(null); setResultCampaign(snapshot);
    const executor = createDecisionWorkerExecutor();
    try {
      const completed = await runDecisionCampaign(snapshot, {signal: controller.signal, executor, onProgress: progress => {if (runEpoch === epoch.current) setResult(progress);}});
      if (runEpoch !== epoch.current) return;
      setResult(completed);
      if (compare && imported) {
        const check = compareReproduction(imported, completed);
        setReproduction(check.matches ? 'Reproduction matched: real engine reran all declared cells; metrics and ranking agree within declared tolerances.' : `Reproduction mismatch: ${check.differences.join('; ')}`);
      }
    } catch (error) { if (runEpoch === epoch.current) setProblem(String(error)); }
    finally { executor.dispose(); if (runEpoch === epoch.current) setRunning(false); }
  }
  async function importFile(file: File | undefined) {
    if (!file) return;
    try {
      if (file.size > 64 * 1024 * 1024) throw Error('Decision import exceeds 64 MiB.');
      const text = await file.text();
      let evidence: DecisionExport;
      try {
        evidence = importDecisionCampaign(text);
      } catch (error) {
        const historical = historicalDecisionInputs(text);
        if (!historical) throw error;
        edited.current = true;
        setProblem('');
        setArchive({ ...historical, original: text });
        return;
      }
      abort.current?.abort(); epoch.current++; edited.current = true; setRunning(false);
      setCampaign(evidence.campaign); setResult(evidence.result); setResultCampaign(evidence.campaign); setImported(evidence); resultSource.current=evidence.sourceIdentity;
      setSelected(null); setProblem(''); setReproduction('Imported supplied evidence; outcomes have not been independently rerun in this session.');
    } catch (error) { setProblem(`Import rejected; current campaign retained. ${String(error)}`); }
  }
  const req = (key: keyof DecisionCampaign['requirements'], value: number) => edit({...campaign, requirements: {...campaign.requirements, [key]: value}});
  return <section className="twin-card decision-panel" aria-label="Phase 6 decision support" hidden={hidden && !running && !problem && !executionNeedsAttention} data-background={hidden}>
    <header className="decision-heading">
      <h2>Compare designs</h2>
      <p>Simulated, design-stage prototype; physical validation pending.</p>
    </header>
    <section className="decision-setup decision-presets" aria-label="Decision campaign setup">
      <div className="experiment-fields">
        <label>Scenario preset<select aria-label="Decision fixture" aria-describedby="decision-reset-note" value={campaign.fixture} onChange={event => edit(createDecisionCampaign(event.target.value as DecisionFixture))}>{fixtures.map(([id,label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <label>Objective<select aria-label="Decision objective" aria-describedby="decision-reset-note" value={campaign.objective.mode} onChange={event => edit(createDecisionCampaign(event.target.value === 'maximum-passing-workload' ? 'sizing' : 'transfer'))}><option value="minimum-included-cost">Lowest included cost for fixed workload</option><option value="maximum-passing-workload">Largest passing requested workload</option></select></label>
        {campus ? <label>Assumption cases<select aria-label="Decision assumption cases" disabled>
          <option>Central and joint stress</option>
        </select></label> : <label>Assumption cases<select aria-label="Decision assumption cases" value={campaign.sensitivities.length === 1 ? 'central' : 'paired'} onChange={event => edit({...campaign,sensitivities:structuredClone(event.target.value === 'central' ? PAIRED_SENSITIVITIES.slice(0,1) : PAIRED_SENSITIVITIES)})}><option value="central">Central estimate only</option><option value="paired">Central and eight paired OFAT cases</option></select></label>}
      </div>
      <p id="decision-reset-note">Changing the preset or objective resets campaign settings to their defaults.</p>
      <p className="decision-planned-scope">
        <strong>{campaign.candidates.length} candidates × {campaign.scenarios.length} {campaign.scenarios.length === 1 ? 'scenario' : 'scenarios'} × {campaign.sensitivities.length} assumption {campaign.sensitivities.length === 1 ? 'case' : 'cases'}</strong>
        {campus ? <>
          <span>Gen III · 5,128 accelerators · 5 modules · 80% utilization · 30 MW · no storage</span>
          <span>Radial supply and feeder transfer share a cluster core. Each design runs four 60 s cases and a 600 s cold thermal observation.</span>
          <span>Nominal, feeder loss at 5–15 s, core loss at 30–40 s, then both outages in sequence. Temperatures may still be changing at 600 s.</span>
          <span>After the run, compare published equipment prices and five years of partial costs. Budget and ranking use assumed capital only.</span>
        </> : <span>{scenarioSummary(campaign.scenarios)}</span>}
      </p>
    </section>
    <section className="decision-run-controls" aria-label="Decision campaign controls and progress">
    <div className="twin-actions"><button className="primary" disabled={running || !current.plan || !recovered} onClick={() => void start()}>Start decision campaign</button><button disabled={!running} onClick={() => abort.current?.abort()}>Cancel decision campaign</button></div>
    {(current.error || problem) && <p role="alert">{current.error || problem}</p>}
    {executionNeedsAttention && <output className="decision-execution-warning" data-testid="decision-execution-warning">Campaign execution requires attention: {executionIssues.length ? executionIssues.map(status => status.replaceAll('-', ' ')).join(', ') : 'incomplete coverage'}. {running ? 'Evaluation continues; coverage is unresolved.' : 'No final whole-campaign recommendation is available.'} {stale && 'This concerns retained results; campaign inputs have changed. '}Open Compare for scenario evidence and execution reasons.</output>}
    {/unavailable|not saved|retained but not loaded/i.test(storage) && <output className="decision-storage-warning">{storage}</output>}
    <output data-testid="decision-coverage" data-status={running ? 'running' : result?.status ?? 'ready'} data-completed={result?.coverage.completed ?? 0} data-planned={result?.coverage.planned ?? current.plan?.totalRuns ?? 0} aria-live="polite">{result ? `${running ? 'Running' : result.status[0].toUpperCase() + result.status.slice(1)} · ${result.coverage.completed}/${result.coverage.planned} runs · ${result.coverage.fullyEvaluatedCandidates}/${result.plan.candidates} candidates fully evaluated` : `Ready: ${current.plan?.totalRuns ?? 0} planned runs.`}</output>
    {running && current.plan && <progress aria-label="Decision campaign progress" value={result?.coverage.completed ?? 0} max={current.plan.totalRuns} />}
    {stale && <output data-testid="decision-stale">Results are stale: campaign inputs changed. Export retains the original evaluated definitions. Rerun the current inputs before using a recommendation.</output>}
    </section>
    <section className="decision-results" aria-label="Decision results and coverage evidence">
    {result && <>
      <div className="decision-evaluated-scope">
        <h3>{evidenceCampaign.name}</h3>
        <p>Evaluated coverage · {scenarioSummary(evidenceCampaign.scenarios)} · {result.plan.sensitivities} declared assumption {result.plan.sensitivities === 1 ? 'case' : 'cases'}</p>
      </div>
      <div data-testid="decision-recommendation" data-ranking-status={stale ? 'stale' : result.ranking.status} className="decision-recommendation">
        <strong>{stale ? 'Historical result — inputs changed' : result.ranking.status.replaceAll('-', ' ')}</strong>
        <p>{result.provenance === 'imported-supplied-evidence' && 'Imported supplied evidence. '}
          {evidenceCampaign.objective.mode === 'minimum-included-cost' ? 'Lowest included cost' : 'Largest passing requested workload'} across {result.plan.candidates} declared candidates and {result.plan.scenarios} {result.plan.scenarios === 1 ? 'scenario' : 'scenarios'}.
          {evidenceCampaign.fixture === 'campus' && ' Based on assumed capital only. Full ownership cost remains unknown.'}
          {!result.ranking.scopeComplete && ' Evaluation is incomplete. Any preferred candidates are provisional within completed coverage.'}
        </p>
        {result.ranking.winnerIds.length ? <p className="decision-preferred">
          {result.ranking.winnerIds.length > 1 ? 'Preferred evaluated candidates (tie)' : 'Preferred evaluated candidate'} · <strong>
            {result.ranking.winnerIds.map(id => evidenceCampaign.candidates.find(item => item.id === id)?.label ?? id).join(', ')}
          </strong>
        </p> : <p>No compliant recommendation is available.</p>}
        {result.ranking.winnerIds.map(id => {
          const row = result.evaluations.find(item => item.candidateId === id && item.sensitivityId === 'central');
          const limits = row?.requirements.filter(item => item.class === 'operating');
          return <details className="decision-assessed-limits" key={id}>
            <summary>Assessed limits for {evidenceCampaign.candidates.find(item => item.id === id)?.label ?? id}</summary>
            {limits?.length ? <ul>{limits.map((item, index) => <li key={index}>
              {item.scenarioId} · {item.id} · {format(item.actual)} {item.operator === '<=' ? '≤' : item.operator} {format(item.threshold)} {item.unit} · margin {format(item.margin)} ({item.status})
            </li>)}</ul> : <p>No operating limits recorded for this candidate.</p>}
          </details>;
        })}
        <p>{result.sensitivityConclusion}</p>{evidenceCampaign.scenarios.every(item => item.kind === 'nominal') && <p>Nominal-only coverage: this is not a fault-resilience recommendation.</p>}
      </div>
      {evidenceCampaign.fixture === 'campus' && !running && <CampusComparison
        key={result.campaignIdentity} campaign={evidenceCampaign} result={result}
        onExport={text => download('neptune-campus-costs.json', text)}
      />}
      <div className="decision-walkthrough">
        <div className="twin-actions"><button disabled={running || busy || !preparedWalkthrough} onClick={() => {try{onWalkthrough(evidenceCampaign,result);setProblem('');}catch(error){setProblem(String(error));}}}>Start result walkthrough</button></div>
        <p>{preparedWalkthrough ? <>Ready to load <strong>{preparedWalkthrough.designSummary.candidateLabel}</strong> · {preparedWalkthrough.designSummary.scenarioLabel} · run <code>{preparedWalkthrough.run.id}</code>. </> : 'Complete the declared campaign to prepare a walkthrough. '}Starting saves your project in Compare and loads the evaluated result. Choose chapters or Play presentation. Default saves exclude private observations and stream URLs. A design revision resets observation mappings.</p>
      </div>
      {/* Keyboard users need to scroll the complete candidate evidence table. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section className="decision-table-scroll" aria-label="Scrollable decision candidate comparison" tabIndex={0}><table className="decision-table"><caption>Central assumptions · full-run operating evidence</caption><thead><tr><th>Candidate / requested capacity</th><th>Included cost, USD</th><th>Feasibility / coverage</th><th>Worst unmet accelerator-s</th><th>Total / longest interruption, s</th><th>Confirmed recovery, absolute s</th><th>Thermal duration, s / upstream peak, W</th><th>Reasons and limiting requirements</th></tr></thead><tbody>{result.evaluations.filter(row => row.sensitivityId === 'central').map(row => <tr key={row.candidateId} data-testid={`decision-row-${row.candidateId}`}><th scope="row">{evidenceCampaign.candidates.find(item => item.id === row.candidateId)?.label ?? row.candidateId}<br/>{format(row.workload,0)} requested<button aria-pressed={selected === row.candidateId} onClick={() => inspect(row.candidateId)}>Inspect candidate</button></th><td>{row.includedCost.completeWithinIncludedScope ? format(row.rankingCostUSD,2) : `Unknown total; known subtotal ${format(row.includedCost.totalUSD,2)}`}<br/>{evidenceCampaign.objective.rankingCostBasis}<details><summary>Included cost breakdown</summary><p>Equipment {format(row.includedCost.equipment,2)}; installation {format(row.includedCost.installation,2)}; contingency {format(row.includedCost.contingency,2)} USD. Budget cost {format(row.budgetCostUSD,2)} USD. {row.includedCost.exclusions}</p><pre>{JSON.stringify(row.includedCost.rows,null,2)}</pre></details></td><td>{row.feasibility}<br/>{row.execution}<br/>{row.completedRuns}/{row.requiredRuns} runs</td><td>{format(row.worst.shortfallAcceleratorS)}</td><td>{format(row.worst.totalInterruptionS)} / {format(row.worst.longestInterruptionS)}</td><td>{format(row.worst.recoveryConfirmationS)}</td><td>{format(row.worst.thermalViolationS)} / {format(row.worst.peakSupplyW)}</td><td>{row.reasons.length ? <details><summary>{row.reasons.length} reported requirement issues</summary>{row.reasons.map((reason,index)=><p key={index}>{reason}</p>)}</details> : 'All evaluated requirements satisfied.'}<details><summary>Exact constraint margins</summary>{row.requirements.map((item,index) => <p key={`${item.id}-${index}`}>{item.class} · {item.id}: {item.status}; {format(item.actual,8)} {item.operator} {format(item.threshold,8)} {item.unit}, margin {format(item.margin,8)}, tolerance {item.tolerance}. {item.scenarioId ?? 'design'} / {item.sensitivityId}; {item.assetIds.join(', ')} {item.timeS === null ? '' : `at ${item.timeS} s`}. {item.reason}</p>)}</details></td></tr>)}</tbody></table></section>
      <details><summary>Paired sensitivity rankings and feasible sets</summary>{result.sensitivityRankings.map(ranking => <p key={ranking.sensitivityId}>{ranking.sensitivityId}: {ranking.status}; preferred {ranking.winnerIds.join(', ') || 'none'}; feasible {ranking.feasibleCandidateIds.join(', ') || 'none'}; unresolved {ranking.unresolvedCandidateIds.join(', ') || 'none'}.</p>)}</details>
    </>}
    {!result && <div className="decision-section-heading">
      <h3>Candidate designs</h3>
      <p>Inspect a design without changing your active project.</p>
    </div>}
    </section>
    {!result && <div className="twin-actions decision-candidates" data-campus={campus}>{campaign.candidates.map(item => {
      const [name, ...description] = item.label.split(' · ');
      return <button key={item.id} aria-label={`Inspect candidate · ${item.label}`} aria-pressed={selected === item.id} onClick={() => inspect(item.id)}>
        <span>{name}{description.length > 0 && <small>{description.join(' · ')}</small>}</span>
        <span>Inspect</span>
      </button>;
    })}</div>}
    {candidate && <section className="decision-inspection" aria-label="Decision candidate inspection"><h3>{candidate.label}</h3>
      <p>{result ? `Inspecting the original evaluated campaign: ${inspectedCampaign!.name}. ${stale ? 'These historical results are stale for the edited inputs. Loading or running here uses the original evaluated definition; start a new campaign to evaluate the current inputs.' : 'Scenario and assumption choices use the definitions retained with these results.'}` : 'Inspecting the current campaign plan; no evaluated result is selected.'}</p>
      {!selectedRun && <output>No matching declared run is available for this candidate. Loading and running are unavailable.</output>}
      <label>Scenario<select aria-label="Decision scenario" value={selectedRun?.scenarioId ?? ''} onChange={event => setScenarioId(event.target.value)}>{Array.from(new Set(choices.map(run => run.scenarioId))).map(id => <option key={id} value={id}>{id}</option>)}</select></label>
      <label>Assumption case<select aria-label="Decision sensitivity" value={selectedRun?.sensitivityId ?? ''} onChange={event => setSensitivityId(event.target.value)}>{Array.from(new Set(choices.map(run => run.sensitivityId))).map(id => <option key={id} value={id}>{id}</option>)}</select></label>
      <p>Inspection does not replace the active project. Loading preserves its checkpoint in Compare. Running uses this exported scenario and actual initial conditions.</p>
      <div className="twin-actions"><button disabled={!selectedRun || busy || running} onClick={() => {try{onLoad(selectedRun!);setProblem('');}catch(error){setProblem(String(error));}}}>Load selected candidate</button><button disabled={!selectedRun || !loaded || busy || running} onClick={() => {try{onRun(selectedRun!);setProblem('');}catch(error){setProblem(String(error));}}}>Run selected experiment</button><button onClick={() => setSelected(null)}>Close candidate inspection</button></div>
      {result && selectedRun && <DecisionRunExplanation campaign={evidenceCampaign} result={result} run={selectedRun} disabled={busy||running||stale} onInspect={onInspectEvidence} />}
      {result && selectedRun && <DecisionTimeComparison campaign={evidenceCampaign} result={result} scenarioId={selectedRun.scenarioId} sensitivityId={selectedRun.sensitivityId} />}
      <details><summary>Resolved design, fault targets and actual initialization</summary><pre>{JSON.stringify(selectedRun ?? candidate,null,2)}</pre></details>
    </section>}
    <section className="decision-setup decision-limits" aria-label="Campaign limits and execution plan">
    <details className="decision-requirements" open><summary>Requirements and included-cost assumptions</summary><div className="experiment-fields">
      <label>Budget, USD<input placeholder="No budget set" aria-label="Decision budget USD" type="number" min="0" value={campaign.objective.budgetUSD ?? ''} onChange={event => edit({...campaign, objective:{...campaign.objective, budgetUSD: event.target.value === '' ? null : Number(event.target.value)}})}/></label>
      <label>Budget basis<select aria-label="Decision budget basis" value={campaign.objective.budgetBasis} onChange={event => edit({...campaign, objective:{...campaign.objective, budgetBasis:event.target.value as 'central'|'upper-bound'}})}><option value="central">Central included cost</option><option value="upper-bound">Upper included-cost bound</option></select></label>
      <label>Ranking cost basis<select aria-label="Decision ranking cost basis" value={campaign.objective.rankingCostBasis} onChange={event => edit({...campaign, objective:{...campaign.objective, rankingCostBasis:event.target.value as 'central'|'upper-bound'}})}><option value="central">Central included cost</option><option value="upper-bound">Upper included-cost bound</option></select></label>
      <label>Upstream supply ceiling, W<input placeholder="No ceiling set" aria-label="Decision supply ceiling W" type="number" min="0" value={campaign.objective.supplyCeilingW ?? ''} onChange={event => edit({...campaign, objective:{...campaign.objective, supplyCeilingW:event.target.value === '' ? null : Number(event.target.value)}})}/></label>
      <label>Fault unmet demand limit, accelerator-s<input aria-label="Decision fault unmet accelerator seconds" type="number" min="0" value={campaign.requirements.faultUnmetAcceleratorS} onChange={event => req('faultUnmetAcceleratorS', Number(event.target.value))}/></label>
      <label>Total service interruption limit, s<input aria-label="Decision interruption seconds" type="number" min="0" value={campaign.requirements.totalInterruptionS} onChange={event => req('totalInterruptionS', Number(event.target.value))}/></label>
      <label>Confirmed recovery deadline, absolute s<input aria-label="Decision recovery deadline seconds" type="number" min="0" value={campaign.requirements.recoveryConfirmationDeadlineS} onChange={event => req('recoveryConfirmationDeadlineS', Number(event.target.value))}/></label>
      <label>Continuous recovery dwell, s<input aria-label="Decision recovery dwell seconds" type="number" min="0" value={campaign.requirements.recoveryDwellS} onChange={event => req('recoveryDwellS', Number(event.target.value))}/></label>
      <label>Thermal-limit duration allowance, s<input aria-label="Decision thermal violation seconds" type="number" min="0" value={campaign.requirements.thermalViolationS} onChange={event => req('thermalViolationS', Number(event.target.value))}/></label>
    </div>
    {campus && <p>Default fault limits allow one ten-second shared outage plus 24 unmet accelerator-seconds and 3 seconds of feeder interruption. Recovery must include the full dwell. These are study assumptions.</p>}
    <p>Included cost covers estimated equipment, installation and contingency in USD. Excluded costs remain unassessed.</p>
    <p>Nominal unmet demand must be zero. Requested useful accelerators, installed capacity and utilization are distinct. Recovery requires continuous dwell after interruption, measured against an absolute deadline.</p>
    </details>
    {campus && <p>{campaign.sensitivityNote} The 120 s execution limit covers the full campaign.</p>}
    <details><summary>Inspect candidate menu, scenarios, sensitivities and execution plan</summary>
      <p>{current.plan ? `${current.plan.candidates} candidates × ${current.plan.scenarios} scenarios × ${current.plan.sensitivities} assumption cases; ${current.plan.totalRuns} planned runs, ${current.plan.sharedBaselines} baseline references shared. At most ${campaign.execution.concurrency} concurrent workers.` : 'No valid execution plan.'}</p>
      <p>{campaign.sensitivityNote}</p><p>Only the declared observation horizon is assessed. Thermal settling is not requested; the 12-second transfer fixture does not establish long-term thermal adequacy.</p>
      <pre>{JSON.stringify({objective:campaign.objective, requirements:campaign.requirements,candidates:campaign.candidates.map(item => ({id:item.id,label:item.label,workload:item.workload,physicalIdentity:item.physicalIdentity,specificationIdentity:item.specificationIdentity,topology:item.topology,controllerPolicy:item.controllerPolicy})),scenarios:campaign.scenarios,sensitivities:campaign.sensitivities,execution:campaign.execution,costPolicy:campaign.costPolicy,tolerances:campaign.tolerances,versions:campaign.versions},null,2)}</pre>
    </details>
    </section>
    <section className="decision-files" aria-label="Decision campaign import and exports"><h3>Campaign files and recovery</h3>
    {archive && <div className="decision-archive">
      <output>Solver {archive.solver} · {archive.inputs.name}. The original stays separate. Preparing inputs replaces the current draft and clears its results. Run the campaign again to evaluate it with {SOLVER_VERSION}.</output>
      <div className="twin-actions">
        {archive.original && <button onClick={() => download('neptune-original-campaign.json', archive.original!)}>Download original campaign</button>}
        <button disabled={running || !recovered} onClick={() => {
          edit(archive.inputs); setSelected(null); setResult(null); setResultCampaign(null);
          setReproduction('Earlier inputs prepared. Start a new decision campaign to calculate results.');
        }}>Prepare earlier inputs</button>
      </div>
    </div>}
    <div className="twin-actions"><button disabled={!result || !resultCampaign || running} onClick={() => download('neptune-decision-campaign.json',exportDecisionCampaign(resultCampaign!,result!,resultSource.current))}>Export decision campaign</button><button disabled={!result || !resultCampaign || running} onClick={() => download('neptune-decision-report.md',decisionReport(resultCampaign!,result!,resultSource.current),'text/markdown')}>Export decision report</button><label className="decision-import">Import decision campaign<input aria-label="Import decision campaign" type="file" accept=".json,application/json" onChange={event => {void importFile(event.target.files?.[0]);event.target.value='';}}/></label>{imported && <button disabled={running || stale || !current.plan} onClick={() => void start(true)}>Recompute imported campaign</button>}</div>
    <p className="muted">{storage}</p>
    </section>
    {reproduction && <output data-testid="decision-reproduction">{reproduction}</output>}
    <details><summary>Unassessed conditions and excluded search space</summary><ul>{campaign.exclusions.map(item => <li key={item}>{item}</li>)}</ul><p>No global optimality, failure probability, real-world availability or physical validation is inferred from these deterministic scenarios.</p></details>
  </section>;
}
