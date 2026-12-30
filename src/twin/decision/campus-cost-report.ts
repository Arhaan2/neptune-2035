import { campusCostStudy } from './campus-costs';
import type { DecisionCampaign, DecisionResult } from './types';

export function campusCostReport(campaign: DecisionCampaign, result: DecisionResult): string {
  if (campaign.fixture !== 'campus') return '';
  const study = campusCostStudy(campaign, result);
  if (!study) return '\n## Ownership costs unavailable\n\nComplete service, inventory and grid evidence are required. No ownership budget or ranking is available.\n';
  const { terms, electricity } = study;
  return `
## Equipment prices and partial ownership costs

**Full ownership cost is unknown.** ${study.budgetScope}

${terms.site} · ${terms.date} · ${terms.years} years · ${study.version} · ${study.studyIdentity}

${terms.compatibility} ${terms.basis}

### Published prices

${study.prices.map(p => `- **${p.id}** · [${p.model}](${p.url}) · ${p.unitUSD.toFixed(2)} USD/${p.unit} · ${p.priceDate} · ${p.configuration}. ${p.publisher}, ${p.locator}, checked ${p.checked}. ${p.basis} ${p.limitations}${'specificationUrl' in p ? ' [System specifications](' + p.specificationUrl + ')' : ''}`).join('\n')}

### Inventory and capital

Each case replaces the original server and rack lines and, for transfer only, all three switchgear lines with one assembly. Each case retains the other assumed costs itemized below. The original campaign bill remains separate. Installation adds 20% of equipment and contingency adds 25% of equipment plus installation (assumed ${terms.allowanceDate}).

${study.inventory.filter(i => i.sensitivityId === 'central').map(i =>
    `- ${i.candidateId} · original assumed capital ${i.referenceCapitalUSD.toFixed(2)} USD. Replaced lines include ${i.replaced.map(r => r.count + ' × ' + r.scope).join(', ')}.`).join('\n')}

| Server | Assembly | Operating case | Radial capital USD | Transfer capital USD | Added capital USD |
| --- | --- | --- | ---: | ---: | ---: |
${study.pairs.map(p => {
    const rows = study.cases.filter(c => p.sensitivityId === c.sensitivityId && p.serverId === c.serverId && p.switchgearId === c.switchgearId);
    return `| ${p.serverId} | ${p.switchgearId} | ${p.sensitivityId} | ${rows.map(r => r.capitalUSD.toFixed(2)).join(' | ')} | ${p.transferPremiumUSD.toFixed(2)} |`;
  }).join('\n')}

### Five-year illustration

${terms.service} ${terms.downtime}

[${electricity.publisher}](${electricity.url}) · ${electricity.locator} · ${electricity.centsPerKWh} ${electricity.unit}, published ${electricity.published}, checked ${electricity.checked}. ${electricity.basis} ${electricity.limitations}

${terms.maintenance} ${terms.replacement} ${terms.timing}

| Server | Assembly | Design | Operating case | Grid kWh/year | Electricity USD/year | Maintenance USD/year | Replacement USD | Subtotal USD | Discounted subtotal USD |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
${study.cases.map(c => `| ${c.serverId} | ${c.switchgearId} | ${c.candidateId} | ${c.sensitivityId} | ${c.gridKWhPerYear.toFixed(2)} | ${c.energyUSDPerYear.toFixed(2)} | ${c.maintenanceUSDPerYear.toFixed(2)} | ${c.replacementUSD.toFixed(2)} | ${c.undiscountedUSD.toFixed(2)} | ${c.presentValueUSD.toFixed(2)} |`).join('\n')}

### Unpriced and excluded from these subtotals

${study.gaps.map(g => '- ' + g.scope + ' · ' + g.unit + ' · unknown as of ' + g.date).join('\n')}
`;
}
