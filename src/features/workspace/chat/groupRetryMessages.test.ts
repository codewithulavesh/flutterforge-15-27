import { describe, expect, it } from 'vitest';
import { groupRetryMessages } from './groupRetryMessages';
describe('retry grouping', () => {
  it('groups adjacent user retries without mutating saved history', () => {
    const messages = [{ id: 'a', role: 'user', content: 'Build a campus' }, { id: 'b', role: 'user', content: 'Build a campus' }];
    expect(groupRetryMessages(messages)).toEqual([{ ...messages[0], repeatCount: 2 }]);
    expect(messages).toHaveLength(2);
    expect(messages[0]).not.toHaveProperty('repeatCount');
  });
  it('preserves repeated requests separated by a response and repeated assistant messages', () => {
    const messages = [{ role: 'user', content: 'Continue' }, { role: 'assistant', content: 'Done' }, { role: 'assistant', content: 'Done' }, { role: 'user', content: 'Continue' }];
    expect(groupRetryMessages(messages)).toHaveLength(4);
  });
});
