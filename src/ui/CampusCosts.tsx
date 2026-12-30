import { useMemo, useState } from 'react';
import { campusCostStudy, type DecisionCampaign, type DecisionResult } from '../twin/decision';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

interface Props {
  campaign: DecisionCampaign;
  result: DecisionResult;
  assumption: string;
  onExport: (json: string) => void;
}

export function CampusCosts({ campaign, result, assumption, onExport }: Props) {
  const study = useMemo(() => campusCostStudy(campaign, result), [campaign, result]);
  const [serverId, setServer] = useState('server-10u');
  const [switchgearId, setGear] = useState('automatic');
  if (!study) return <p>Cost study unavailable. Both designs need complete inventory and service evidence.</p>;

  const { prices, terms, electricity } = study;
  const selected = (row: typeof study.pairs[number] | typeof study.cases[number]) =>
    row.sensitivityId === assumption && row.serverId === serverId && row.switchgearId === switchgearId;
  const { transferPremiumUSD } = study.pairs.find(selected)!;
  const cases = study.cases.filter(selected);
  const transfer = cases.find(c => c.candidateId === 'transfer-5128')!;
  const inventory = study.inventory.find(i => i.candidateId === transfer.candidateId && i.sensitivityId === assumption)!;
  const rows = [
    ['Equipment', 'equipmentUSD'], ['Installation', 'installationUSD'], ['Contingency', 'contingencyUSD'],
    ['Estimated capital', 'capitalUSD'], ['Electricity per year', 'energyUSDPerYear'],
    ['Maintenance per year', 'maintenanceUSDPerYear'], ['Pump replacement in year 3', 'replacementUSD'],
    ['Five-year subtotal', 'undiscountedUSD'], ['Present value of subtotal', 'presentValueUSD'],
  ] as const;

  return <section className="campus-costs" aria-label="Campus ownership costs">
    <div className="campus-switch">
      <h3>Equipment prices and ownership</h3>
      <button type="button" onClick={() => onExport(JSON.stringify(study, null, 2))}>Export cost study</button>
    </div>
    <p><strong>Full ownership cost is unknown.</strong> Site works, downtime and other unpriced items prevent a budget verdict. The campaign ranks designs using its original assumed capital costs.</p>
    <p>{terms.site} · {terms.date} · {terms.years} years</p>
    <div className="cost-choices">
      <label>Server starting price
        <select value={serverId} onChange={e => setServer(e.target.value)}>
          {prices.filter(p => p.type === 'server').map(p =>
            <option key={p.id} value={p.id}>{p.configuration.split(' ')[0]} · {p.model}</option>)}
        </select>
      </label>
      <label>Switchgear bid · 2023
        <select value={switchgearId} onChange={e => setGear(e.target.value)}>
          {prices.filter(p => p.type === 'switchgear').map(p =>
            <option key={p.id} value={p.id}>{p.id === 'automatic' ? 'S&C · Automatic transfer' : 'ABB · ' + p.configuration}</option>)}
        </select>
      </label>
    </div>
    <output>Transfer adds <strong>{money.format(transferPremiumUSD)}</strong> in this price case.
      {switchgearId !== 'automatic' && ' The ABB bid does not establish automatic transfer capability.'}
    </output>
    <p>Server starting prices may exclude accelerators or required options. Hardware compatibility and delivered prices remain unverified.</p>
    {study.provenance === 'imported-supplied-evidence' && <p>Using supplied meter readings. Recompute the imported campaign to verify them.</p>}
    <table>
      <caption>Partial costs in USD · {assumption === 'central' ? 'Central' : 'Joint stress'} · 5% annual discount</caption>
      <thead><tr><th scope="col">Cost</th><th scope="col">Radial</th><th scope="col">Transfer</th></tr></thead>
      <tbody>{rows.map(([label, field]) => <tr key={field} className={field === 'capitalUSD' || field === 'undiscountedUSD' ? 'cost-subtotal' : undefined}>
        <th scope="row">{label}</th>
        {cases.map(c => <td key={c.candidateId}>{money.format(c[field])}</td>)}
      </tr>)}</tbody>
    </table>
    <details>
      <summary>Inventory and price sources</summary>
      <p>{terms.compatibility} Server and cabinet prices replace the original lines. One transfer assembly replaces the tie, isolator and receiving bus together. Radial supply uses none.</p>
      {transfer.lines.map(line => {
        const price = prices.find(p => p.id === line.recordId)!;
        return <div key={line.recordId} className="cost-source">
          <strong><a href={price.url} target="_blank" rel="noreferrer">{price.model}</a> · {line.count} × {money.format(line.unitUSD)} per {price.unit}</strong>
          <p>{price.publisher} · {price.priceDate} · {price.configuration}</p>
          <p>{price.locator}. {price.basis} {price.limitations}</p>
        </div>;
      })}
      <p>Remaining equipment uses reference assumptions from {inventory.assumedDate}. Installation adds 20% of equipment. Contingency adds 25% of equipment plus installation.</p>
      <ul>{inventory.retained.filter(item => item.count > 0).map(item =>
        <li key={item.scope}>{item.scope} · {item.count} × {money.format(item.unitUSD)}</li>)}</ul>
      <p>Export includes all price combinations, both operating assumptions and yearly payments.</p>
    </details>
    <details>
      <summary>Energy, recurring costs and exclusions</summary>
      <p>{terms.service} {terms.downtime}</p>
      <p><a href={electricity.url} target="_blank" rel="noreferrer">{electricity.locator}</a> · {electricity.centsPerKWh} US cents/kWh. {electricity.limitations}</p>
      {cases.map(c => <p key={c.candidateId}>{c.candidateId === transfer.candidateId ? 'Transfer' : 'Radial'} · {whole.format(c.gridKWhPerYear)} kWh/year</p>)}
      <p>{terms.maintenance} {terms.replacement}</p>
      <p>{terms.timing} {terms.basis}</p>
      <p><strong>Unpriced and excluded from the subtotal</strong></p>
      <ul>{study.gaps.map(g => <li key={g.scope}>{g.scope} · {g.unit}</li>)}</ul>
    </details>
  </section>;
}
