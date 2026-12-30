/** Recompute portable decision evidence through the real engine in this checkout. */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createServer } from 'vite';
const root = fileURLToPath(new URL('../../', import.meta.url));
const argument = key => process.argv.find(value => value.startsWith(`--${key}=`))?.slice(key.length+3);
const input = argument('input'), fixture = argument('fixture');
if(Boolean(input) === Boolean(fixture))throw Error('Use exactly one of --input=export.json or --fixture=campus|transfer|nominal|sizing|sensitivity|no-benefit-bus|no-benefit-source.');
const output = path.resolve(argument('out') ?? 'artifacts/phase-6-reproduction');
const server = await createServer({root,configFile:false,server:{middlewareMode:true,ws:false},appType:'custom',optimizeDeps:{noDiscovery:true}});
try {
 const api = await server.ssrLoadModule('/src/twin/decision/index.ts');
 let supplied = null;
 if(input){const stat=await fs.stat(input);if(stat.size>64*1024*1024)throw Error('Input exceeds 64 MiB.');supplied=api.importDecisionCampaign(await fs.readFile(input,'utf8'));}
 const budget=argument('budget'),basis=argument('budget-basis');
 if(supplied&&(budget!==undefined||basis!==undefined))throw Error('Reproduction cannot override imported campaign inputs.');
 const campaign = supplied?.campaign ?? api.createDecisionCampaign(fixture,{objective:{...(budget!==undefined?{budgetUSD:Number(budget)}:{}),...(basis!==undefined?{budgetBasis:basis}:{})}});
 api.validateDecisionCampaign(campaign);
 const plan = api.planDecisionCampaign(campaign);
 console.log(`Recomputing ${plan.totalRuns} declared runs: ${plan.candidates} candidates, ${plan.scenarios} scenarios, ${plan.sensitivities} cases. No stored winner is trusted.`);
 const result = await api.runDecisionCampaign(campaign,{concurrency:1});
 const comparison = supplied ? api.compareReproduction(supplied,result) : null;
 const git = (...args) => execFileSync('git',['-C',root,...args],{encoding:'utf8'}).trim();
 const sourceIdentity={commit:git('rev-parse','HEAD'),sourceTree:git('rev-parse','HEAD^{tree}')};
 await fs.mkdir(output,{recursive:true});
 const costs = api.campusCostStudy(campaign, result);
 const costPath = path.join(output, 'campus-costs.json');
 // The default directory is reusable. Never leave a prior campus estimate
 // alongside an unrelated or incomplete replay, or remove a user's own file.
 const previous = await fs.readFile(costPath, 'utf8').catch(error => {
   if (error.code !== 'ENOENT') throw error;
   return null;
 });
 if (previous !== null) {
   if (JSON.parse(previous)?.version !== 'campus-costs-1')
     throw Error('Unrecognized campus-costs.json. Choose a different output directory.');
   if (!costs) await fs.unlink(costPath);
 }
 await fs.writeFile(path.join(output,'campaign.json'),api.exportDecisionCampaign(campaign,result,sourceIdentity));
 await fs.writeFile(path.join(output,'report.md'),api.decisionReport(campaign,result,sourceIdentity));
 if (costs) await fs.writeFile(costPath,JSON.stringify(costs,null,2)+'\n');
 const receipt={kind:'neptune-decision-reproduction',version:1,sourceIdentity,executedAt:new Date().toISOString(),inputKind:supplied?'imported-supplied-evidence':'named-fixture',coverage:result.coverage,status:result.status,ranking:result.ranking,sensitivityConclusion:result.sensitivityConclusion,comparison};
 if (campaign.fixture === 'campus') {
   receipt.costStudy = costs ? { version: costs.version, studyIdentity: costs.studyIdentity } : null;
   if (!costs) process.exitCode = 1;
 }
 await fs.writeFile(path.join(output,'reproduction.json'),JSON.stringify(receipt,null,2)+'\n');
 console.log(JSON.stringify(receipt,null,2));
 if(result.status!=='completed'||(comparison&&!comparison.matches))process.exitCode=1;
} finally { await server.close(); }
