/** Freeze and verify observed qualification evidence. This command makes no provider calls. */
import { readFile, writeFile } from 'node:fs/promises';
import {
  evaluateCohort, evaluateDrill, requireEvidence, sha256File, validateFreeze,
  type CoreSignOff, type Drill, type QualificationPlan, type Sample,
} from './paid-team-evidence.js';

const usage = [
  'node --import tsx/esm scripts/qualify-paid-teams.ts freeze SIGN_OFF PLAN MANIFEST',
  'node --import tsx/esm scripts/qualify-paid-teams.ts baseline MANIFEST SINGLE_RUNS REPORT',
  'node --import tsx/esm scripts/qualify-paid-teams.ts compare MANIFEST RUNS pro|team|both REPORT',
  'node --import tsx/esm scripts/qualify-paid-teams.ts release MANIFEST RUNS DRILL REPORT',
].join('\n');
const readJson = async <T>(file: string): Promise<T> => JSON.parse(await readFile(file, 'utf8')) as T;
const save = (file: string, value: unknown) => writeFile(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx' });

try {
  const [command, ...args] = process.argv.slice(2);
  if (['--help', '-h'].includes(command)) {
    console.log(usage);
  } else if (command === 'freeze' && args.length === 3) {
    const [signOffPath, planPath, output] = args;
    const signOff = await readJson<CoreSignOff>(signOffPath);
    const plan = await readJson<QualificationPlan>(planPath);
    await validateFreeze(signOff, plan);
    const frozenAt = new Date().toISOString();
    requireEvidence(Date.parse(signOff.signedAt) <= Date.parse(frozenAt), 'C09 sign-off cannot be in the future.');
    await save(output, { schemaVersion: 1, frozenAt, signOff, plan });
    console.log('Frozen manifest SHA-256 ' + await sha256File(output));
  } else if ((command === 'baseline' && args.length === 3) || (['compare', 'release'].includes(command) && args.length === 4)) {
    const [manifestPath, samplesPath, option] = args;
    const output = args.at(-1)!;
    const manifest = await readJson<{ schemaVersion: number; frozenAt: string; signOff: CoreSignOff; plan: QualificationPlan }>(manifestPath);
    requireEvidence(manifest.schemaVersion === 1, 'Unsupported qualification manifest version.');
    const manifestSha256 = await sha256File(manifestPath);
    const samples = await readJson<Sample[]>(samplesPath);
    const modes: Sample['mode'][] = ['single'];
    if (command === 'compare') {
      requireEvidence(['pro', 'team', 'both'].includes(option), 'Choose pro, team or both.');
      if (option !== 'team') modes.push('pro');
      if (option !== 'pro') modes.push('team');
    }
    if (command === 'release') modes.push('pro', 'team');
    const cohort = await evaluateCohort(manifest, manifestSha256, samples, modes);
    if (command === 'release') {
      const drill = await evaluateDrill(await readJson<Drill>(option), manifestSha256, manifest.plan.candidateRevision);
      const qualifiedRoles = cohort.roles.filter(role => role.qualified);
      const report = {
        ...cohort,
        ...drill,
        supportedWorkersPerBuild: { pro: 2, team: drill.peakWorkersPerBuild },
        qualifiedRoles,
        eligibleForSignOff: cohort.complete && qualifiedRoles.length === cohort.roles.length
          && qualifiedRoles.some(role => role.tier === 'pro') && qualifiedRoles.some(role => role.tier === 'team'),
      };
      await save(output, report);
      if (!report.eligibleForSignOff) process.exitCode = 3;
    } else {
      await save(output, cohort);
      if (!cohort.complete) process.exitCode = 3;
    }
  } else {
    throw new Error(usage);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Qualification evidence could not be processed.');
  process.exitCode = 2;
}
