import test from 'node:test';
import assert from 'node:assert/strict';
import { nonRootWorkspaceOwner } from '../../platform/sandbox/dockerRunner.js';
test('root group does not discard a non-root workspace owner', () => {
 assert.deepEqual(nonRootWorkspaceOwner({uid:501,gid:0}),{uid:501,gid:1000});
 assert.deepEqual(nonRootWorkspaceOwner({uid:501,gid:20}),{uid:501,gid:20});
 assert.deepEqual(nonRootWorkspaceOwner({uid:0,gid:0}),{uid:1000,gid:1000});
});
