import { useState } from 'react';
import { CampusCosts } from './CampusCosts';
import { campusComparison, type DecisionCampaign, type DecisionResult } from '../twin/decision';

const number = (value: number | null | undefined) =>
  value == null ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 3 });
const confirmations = (times?: (number | null)[]) =>
  times?.length ? times.map(t => t === null ? 'pending' : number(t) + ' s').join(' and ') : 'unavailable';

export function CampusComparison({ campaign, result, onExport }: {
  campaign: DecisionCampaign; result: DecisionResult; onExport: (json: string) => void;
}) {
  const [assumption, setAssumption] = useState('central');
  const { rows, additionalIncludedUSD } = campusComparison(campaign, result, assumption);
  const paired = rows.find(row => row.scenario.kind === 'sequential')!;
  const thermal = rows.find(row => row.scenario.kind === 'thermal')!;
  const conditions = result.plan.runs.find(run => run.sensitivityId === assumption)!.design.config;
  const thermalSummary = (measurement: typeof thermal.without) => measurement ?
    `${number(measurement.peakSupplyW)} W upstream, ${number(measurement.peakCoolantK)} K coolant and ${number(measurement.peakAirK)} K air` : 'unavailable';
  return <section className="campus-pair" aria-label="Campus transfer comparison">
    <div className="campus-switch">
      <h3>Unmet demand</h3>
      <fieldset aria-label="Campus result assumptions">
        {campaign.sensitivities.map(item => <button key={item.id} type="button"
          aria-pressed={assumption === item.id} onClick={() => setAssumption(item.id)}>
          {item.parameter === 'central' ? 'Central' : 'Joint stress'}
        </button>)}
      </fieldset>
    </div>
    <p>{number(conditions.idleFraction * 100)}% idle power · {number(conditions.exchangerUAWPerK / 1000)} kW/K exchanger</p>
    <table>
      <caption>Unmet accelerator-seconds per observation. Avoided demand is radial minus transfer.</caption>
      <thead><tr><th scope="col">Observation</th><th scope="col">Radial</th><th scope="col">Transfer</th><th scope="col">Avoided</th></tr></thead>
      <tbody>{rows.map(({scenario, without, withTransfer, avoidedAcceleratorS}) =>
        <tr key={scenario.id} data-testid={`campus-${scenario.id}`}>
          <th scope="row">{scenario.label}<small>{scenario.durationS} s</small></th>
          <td>{number(without?.unmetAcceleratorS)}</td>
          <td>{number(withTransfer?.unmetAcceleratorS)}</td>
          <td>{number(avoidedAcceleratorS)}</td>
        </tr>)}</tbody>
    </table>
    <div aria-live="polite">
      {paired.without && paired.withTransfer && <p>Confirmed recovery in the combined case · radial {confirmations(paired.without.confirmationsS)} · transfer {confirmations(paired.withTransfer.confirmationsS)}</p>}
      {additionalIncludedUSD !== null && <p>Transfer adds <strong>${number(additionalIncludedUSD)}</strong> in equipment, installation and contingency at the original assumed prices.</p>}
      {result.status !== 'completed' && <p>Coverage is incomplete. A dash indicates unavailable evidence.</p>}
    </div>
    <details>
      <summary>Peak power and temperatures over {thermal.scenario.durationS} s</summary>
      <p>Radial supply · {thermalSummary(thermal.without)}</p>
      <p>Feeder transfer · {thermalSummary(thermal.withTransfer)}</p>
      <p>Cold start with no faults. These peaks cover the full window. Temperatures may still be changing.</p>
    </details>
    <CampusCosts campaign={campaign} result={result} assumption={assumption} onExport={onExport} />
  </section>;
}
