import test from 'node:test';
import assert from 'node:assert/strict';
import { buildAssignments, decodeTeamPatch } from '../../platform/teams/worker.js';

const pro = { navigation: 'routes', accessibility: 'semantics', forms: 'validation', state: 'riverpod', persistence: 'sqlite', api: 'pagination', layout: 'breakpoints', search: 'filters' };
const team = { localization: 'RTL', offline: 'offline', performance: 'jank', authentication: 'login', media: 'camera', notifications: 'reminders', payments: 'checkout', charts: 'charts', animations: 'motion', streaming: 'websocket' };

for (const [role, brief] of Object.entries({ ...pro, ...team })) {
  test('route an admitted build to ' + role, () => {
    const plan = role in pro ? 'pro' : 'team';
    const assignments = buildAssignments(2, plan, brief);
    assert.deepEqual(assignments.map(item => item.role), [role, 'verification']);
    if (plan === 'team') assert.equal(buildAssignments(2, 'pro', brief)[0].role, 'implementation');
    assert.equal(buildAssignments(4, 'team', brief).length, 4);
    const patch = (path: string) => JSON.stringify({ summary: 'Change feature', files: [{ path, content: 'example' }] });
    assert.equal(decodeTeamPatch(patch('lib/screen.dart'), role).files.length, 1);
    assert.throws(() => decodeTeamPatch(patch('test/example_test.dart'), role), /outside/);
  });
}

test('mixed briefs preserve request order and share the coverage with verification', () => {
  const assignments = buildAssignments(2, 'team', 'Add search to the offline inventory screen');
  assert.deepEqual(assignments.map(item => item.role), ['search', 'verification']);
  for (const assignment of assignments) assert.match(assignment.task, /search, offline/);
  const proAssignments = buildAssignments(2, 'pro', 'Add search to the offline inventory screen');
  for (const assignment of proAssignments) assert.doesNotMatch(assignment.task, /offline/);
});

test('explicit team size is enforced before dispatch', () => {
  const tasks = buildAssignments(4, 'team', 'Use three agents to implement search and tests');
  assert.deepEqual(tasks.map(task => task.role), ['search', 'domain', 'verification']);
  assert.throws(() => buildAssignments(2, 'pro', 'Use three agents to implement search'), /up to 2/);
});

test('descriptions and negative instructions do not resize a team', () => {
  for (const brief of ['Build a dashboard for two agents', 'Do not use two agents']) {
    assert.equal(buildAssignments(4, 'team', brief).length, 4);
  }
});
