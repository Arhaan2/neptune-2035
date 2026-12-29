import type { DecisionCampaign, DecisionResult } from './types';

/** Match within a single scenario and assumption. The engine's incremental
 * shortfall uses a nominal baseline, a different comparison. */
export function campusComparison(campaign: DecisionCampaign, result: DecisionResult, sensitivityId: string) {
  const radial = campaign.candidates.find(candidate => !candidate.design.transfer);
  const transfer = campaign.candidates.find(candidate => candidate.design.transfer?.enabled);
  if (campaign.fixture !== 'campus' || !radial || !transfer ||
      !campaign.sensitivities.some(item => item.id === sensitivityId)) throw Error('Unknown campus comparison.');

  function includedCost(id: string) {
    const row = result.evaluations.find(item => item.candidateId === id && item.sensitivityId === sensitivityId);
    return row?.includedCost.completeWithinIncludedScope ? row.includedCost.totalUSD : null;
  }
  const from = includedCost(radial.id), to = includedCost(transfer.id);
  const rows = campaign.scenarios.map(scenario => {
    function measurement(candidateId: string) {
      const run = result.runs.find(item => item.candidateId === candidateId &&
        item.sensitivityId === sensitivityId && item.scenarioId === scenario.id);
      const experiment = run?.state?.experiment;
      if (run?.status !== 'completed' || experiment?.status !== 'completed' ||
          experiment.metrics.elapsedS !== scenario.durationS || experiment.metrics.unavailableS !== 0) return null;
      const metrics = experiment.metrics;
      return {
        unmetAcceleratorS: metrics.shortfallAcceleratorS,
        interruptionS: metrics.serviceViolationS,
        peakSupplyW: run.peakSupply?.value ?? null,
        peakCoolantK: metrics.maxCoolant?.value ?? null,
        peakAirK: metrics.maxAir?.value ?? null,
        confirmationsS: metrics.recoveryEpisodes.map(episode => episode.confirmationTimeS),
      };
    }
    const without = measurement(radial.id), withTransfer = measurement(transfer.id);
    return {
      scenario, without, withTransfer,
      avoidedAcceleratorS: without?.unmetAcceleratorS == null || withTransfer?.unmetAcceleratorS == null
        ? null : without.unmetAcceleratorS - withTransfer.unmetAcceleratorS,
    };
  });
  return { rows, additionalIncludedUSD: from === null || to === null ? null : to - from };
}

export function campusReport(campaign: DecisionCampaign, result: DecisionResult): string {
  if (campaign.fixture !== 'campus') return '';
  const display = (value: number | null | undefined) => value ?? 'unavailable';
  const tables = campaign.sensitivities.map(sensitivity => {
    const {rows, additionalIncludedUSD} = campusComparison(campaign, result, sensitivity.id);
    return `### ${sensitivity.label}

Additional included cost of transfer at the modeled equipment prices, USD ${display(additionalIncludedUSD)}. This includes installation and contingency.

| Observation | Seconds | Radial unmet | Transfer unmet | Avoided | Radial interruption (s) | Transfer interruption (s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
${rows.map(row => `| ${row.scenario.label} | ${row.scenario.durationS} | ${display(row.without?.unmetAcceleratorS)} | ${display(row.withTransfer?.unmetAcceleratorS)} | ${display(row.avoidedAcceleratorS)} | ${display(row.without?.interruptionS)} | ${display(row.withTransfer?.interruptionS)} |`).join('\n')}`;
  });
  return `
## 5,128 accelerators · radial supply and feeder transfer

Both Generation III designs use five modules, 80% utilization, a 30 MW source, no stored energy and the same required cluster network. The transfer design adds a tie, isolator and receiving bus. Every observation starts cold. The 600 s thermal observation may still be transient. Unmet and avoided demand are in accelerator-seconds. Avoided demand is radial minus transfer for the same observation. Scenarios are separate and should not be summed.

${tables.join('\n\n')}
`;
}
