import { billOfEquipment, COST_ASSUMPTIONS } from '../analysis/reports';
import { CAMPUS_PRICES, ELECTRICITY, PRICE_VERSION, STUDY_DATE } from '../catalog/campus-prices';
import { identity } from '../persistence/structure';
import { decisionCampaignIdentity, validateDecisionCampaign } from './contract';
import type { CandidateEvaluation, DecisionCampaign, DecisionResult } from './types';

const terms = {
  site: 'Hampton Roads, Virginia, US · hypothetical shore connection',
  date: STUDY_DATE, currency: 'USD', years: 5, hoursPerYear: 8_760, discountRate: 0.05,
  maintenanceRate: 0.02, replacementYear: 3,
  installationRate: COST_ASSUMPTIONS.installationFraction,
  contingencyRate: COST_ASSUMPTIONS.contingencyFraction,
  allowanceDate: COST_ASSUMPTIONS.date,
  basis: 'Illustrative flat USD. Carry source prices as observed without escalation, inflation rebasing, exchange or volume adjustments. Round each charge and each discounted year to cents.',
  service: '5,128 accelerators at 80% utilization. Repeat the mean metered grid load from the unfaulted 600 s cold observation for 8,760 hours each year. No second utilization or PUE factor.',
  downtime: 'Continuous service is a costing assumption. The injected outages have no assigned frequency or dollar value. Neither the cold run nor this assumption establishes annual availability.',
  maintenance: 'Assume 2% of base cooling and base electrical equipment each year for routine work only. Parts replacements and compute support are separate.',
  replacement: 'Assume one additional set of standby pumps at reference equipment prices in year 3. Replacement labor and other refreshes are unknown.',
  timing: 'Pay capital at year 0 and recurring charges at each year end. Assume a 5% annual discount rate, independent of financing terms.',
  compatibility: 'Price comparisons only. Keep the simulated equipment, geometry, power, cooling and service unchanged. Vendor qualification and the cost of equivalent hardware are unknown.',
} as const;

// Unknowns have neither a dollar value nor an implied zero. Timing here is the
// unit of the outstanding estimate, not a claim about a supplier contract.
const gaps = [
  ['Qualified servers, options, switchgear controls, freight and integration', 'USD upfront'],
  ['Site rights, permits, grid interconnection, onshore works and shore cable', 'USD upfront'],
  ['Marine design, mooring, anchoring, installation vessels and commissioning beyond allowances', 'USD upfront'],
  ['Utility contract adjustments, leases, staffing, insurance, taxes, compute support and marine service', 'USD/year'],
  ['Refreshes, other spares and replacement labor', 'USD/event'],
  ['Outage frequency and value of lost service', 'events/year and USD/accelerator-s'],
  ['Debt terms, financing fees and other capital charges', 'USD and %/year'],
  ['Decommissioning, disposal and residual value', 'USD at horizon'],
].map(([scope, unit]) => ({ scope, unit, date: STUDY_DATE, status: 'unknown', amount: null }));

type Bill = CandidateEvaluation['includedCost'];
type Price = typeof CAMPUS_PRICES[number];
const cents = (usd: number) => Math.round(usd * 100);
const dollars = (amount: number) => amount / 100;

function inventory(bill: Bill, routes: number) {
  if (!bill.completeWithinIncludedScope || bill.missingCostAssetIds.length ||
      bill.rows.some(row => row.count > 0 && (!(row.unitUSD > 0) || !Number.isFinite(row.totalUSD)))) return null;
  const transfer = bill.rows.filter(row => row.scope.startsWith('Transfer:'));
  const retained = bill.rows.filter(row => row.scope !== 'Compute' && row.scope !== 'Racks' && !transfer.includes(row));
  const standby = retained.find(row => row.scope === 'Optional standby pumps');
  const cooling = retained.find(row => row.scope.startsWith('Cooling base'));
  const electrical = retained.find(row => row.scope.startsWith('Electrical base'));
  if (!standby || !cooling || !electrical || transfer.length !== routes * 3) return null;
  return {
    retained, transfer, standby, cooling, electrical,
    retainedCents: retained.reduce((sum, row) => sum + cents(row.totalUSD), 0),
  };
}

function flowSchedule(capital: number, energy: number, maintenance: number, replacement: number) {
  // All inputs and the two sums stay in cents. Discount the combined year once.
  let subtotal = 0, discounted = 0;
  const flows = Array.from({ length: terms.years + 1 }, (_, year) => {
    const amount = year === 0 ? capital : energy + maintenance + (year === terms.replacementYear ? replacement : 0);
    const pv = Math.round(amount / (1 + terms.discountRate) ** year);
    subtotal += amount;
    discounted += pv;
    return { year, amountUSD: dollars(amount), presentValueUSD: dollars(pv) };
  });
  return { flows, undiscountedUSD: dollars(subtotal), presentValueUSD: dollars(discounted) };
}

function priceLine(price: Price, count: number) {
  return { recordId: price.id, count, unit: price.unit, unitUSD: price.unitUSD,
    totalUSD: dollars(count * cents(price.unitUSD)) };
}

function priceCases(candidate: DecisionCampaign['candidates'][number], row: CandidateEvaluation, result: DecisionResult) {
  const { id: candidateId, design } = candidate;
  const { sensitivityId } = row;
  const run = result.runs.find(r => r.candidateId === candidateId && r.sensitivityId === sensitivityId && r.scenarioId === 'thermal');
  const state = run?.state, experiment = state?.experiment;
  if (row.execution !== 'completed' || !state || !experiment || run?.status !== 'completed' ||
      experiment.status !== 'completed' || experiment.metrics.elapsedS !== 600 || experiment.metrics.unavailableS ||
      experiment.metrics.shortfallAcceleratorS || experiment.definition.disturbances.length) return null;
  const gridWh = state.gridEnergyWh - experiment.initialState.gridEnergyWh;
  const facilityWh = state.facilityEnergyWh - experiment.initialState.facilityEnergyWh;
  const itWh = state.itEnergyWh - experiment.initialState.itEnergyWh;
  // No storage or secondary feed in this version. A low meter cannot turn
  // inconsistent supplied evidence into an apparent saving.
  if (![gridWh, facilityWh, itWh].every(n => Number.isFinite(n) && n > 0) ||
      Math.abs(gridWh - facilityWh) > 1e-6 || gridWh + 1e-6 < itWh || !run.peakSupply ||
      gridWh > run.peakSupply.value * experiment.metrics.elapsedS / 3600 + 1e-6) return null;
  const gridKWhPerYear = gridWh * (3600 / experiment.metrics.elapsedS) * terms.hoursPerYear / 1000;
  const energy = Math.round(gridKWhPerYear * ELECTRICITY.centsPerKWh);
  const routes = design.transfer?.routes ?? [];
  const bill = row.includedCost;
  const items = inventory(bill, routes.length);
  if (!items) return null;
  const maintenance = Math.round(cents(items.cooling.totalUSD + items.electrical.totalUSD) * terms.maintenanceRate);
  const replacement = cents(items.standby.totalUSD);
  const cabinet = CAMPUS_PRICES.find(p => p.type === 'cabinet')!;
  const choices = CAMPUS_PRICES.filter(p => p.type === 'switchgear');
  const cases = CAMPUS_PRICES.filter(p => p.type === 'server').flatMap(server => choices.map(gear => {
    const lines = [priceLine(server, design.nodeCount), priceLine(cabinet, design.rackCount), priceLine(gear, routes.length)];
    const equipment = items.retainedCents + lines.reduce((sum, line) => sum + cents(line.totalUSD), 0);
    const installation = Math.round(equipment * terms.installationRate);
    const contingency = Math.round((equipment + installation) * terms.contingencyRate);
    const capital = equipment + installation + contingency;
    return {
      serverId: server.id, switchgearId: gear.id, candidateId, sensitivityId, lines,
      equipmentUSD: dollars(equipment), installationUSD: dollars(installation),
      contingencyUSD: dollars(contingency), capitalUSD: dollars(capital),
      energyRunId: run.id, gridWh, elapsedS: experiment.metrics.elapsedS, gridKWhPerYear,
      energyUSDPerYear: dollars(energy), maintenanceUSDPerYear: dollars(maintenance),
      replacementUSD: dollars(replacement), ...flowSchedule(capital, energy, maintenance, replacement),
    };
  }));
  return {
    cases,
    inventory: {
      candidateId, sensitivityId, physicalIdentity: candidate.physicalIdentity, resolvedIdentity: state.designIdentity,
      referenceIdentity: bill.economicIdentity,
      referenceCapitalUSD: bill.totalUSD, assumedDate: bill.date, retained: items.retained,
      replaced: bill.rows.filter(r => !items.retained.includes(r)),
      routes: routes.map(r => [r.tieId, r.isolatorId, r.receivingBusId]),
    },
  };
}

/** A deterministic companion to validated evidence. Never change the budget,
 * catalog, solver, stored decision, or winner for a previously executed design. */
export function campusCostStudy(campaign: DecisionCampaign, result: DecisionResult) {
  if (campaign.fixture !== 'campus' || result.status !== 'completed' || !result.ranking.scopeComplete ||
      result.plan.totalRuns !== campaign.candidates.length * campaign.scenarios.length * campaign.sensitivities.length ||
      result.coverage.completed !== result.plan.totalRuns || result.runs.length !== result.plan.totalRuns ||
      result.runs.some(r => r.status !== 'completed') || result.campaignIdentity !== decisionCampaignIdentity(campaign)) return null;
  validateDecisionCampaign(campaign);
  if (CAMPUS_PRICES.some(p => !Number.isSafeInteger(cents(p.unitUSD)) || !(p.unitUSD > 0)) ||
      !(ELECTRICITY.centsPerKWh > 0) || !Number.isFinite(ELECTRICITY.centsPerKWh)) return null;
  const studies = [];
  for (const candidate of campaign.candidates) {
    // Neither allowed sensitivity changes costs. An omitted or changed bill
    // line must not look like a reduction in the retained scope.
    const expected = identity(billOfEquipment(candidate.design));
    for (const assumption of campaign.sensitivities) {
      const evaluation = result.evaluations.find(e => e.candidateId === candidate.id && e.sensitivityId === assumption.id);
      if (!evaluation || identity(evaluation.includedCost) !== expected) return null;
      const study = priceCases(candidate, evaluation, result);
      if (!study) return null;
      studies.push(study);
    }
  }
  const cases = studies.flatMap(s => s.cases);
  const pairs = cases.filter(c => c.candidateId === 'radial-5128').map(radial => {
    const transfer = cases.find(c => c.candidateId === 'transfer-5128' && c.sensitivityId === radial.sensitivityId &&
      c.serverId === radial.serverId && c.switchgearId === radial.switchgearId)!;
    return { serverId: radial.serverId, switchgearId: radial.switchgearId, sensitivityId: radial.sensitivityId,
      transferPremiumUSD: dollars(cents(transfer.capitalUSD) - cents(radial.capitalUSD)) };
  });
  const data = {
    version: 'campus-costs-1', priceVersion: PRICE_VERSION, campaignIdentity: result.campaignIdentity,
    solver: campaign.versions.solver, currency: terms.currency, terms, prices: CAMPUS_PRICES, electricity: ELECTRICITY,
    inventory: studies.map(s => s.inventory), cases, pairs,
    gaps, ownershipTotalUSD: null, ownershipBudgetStatus: 'unresolved', ownershipWinner: null,
    budgetScope: 'Only the original assumed included capital determines the campaign ranking and budget. These partial estimates cannot establish ownership affordability or a cheaper design.',
  } as const;
  return { ...data, studyIdentity: identity(data), provenance: result.provenance };
}

export type CampusCostStudy = NonNullable<ReturnType<typeof campusCostStudy>>;
