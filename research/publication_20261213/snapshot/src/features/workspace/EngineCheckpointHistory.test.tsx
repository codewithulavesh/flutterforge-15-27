import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EngineCheckpointHistory } from './EngineCheckpointHistory';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/agent/engineClient', () => ({ engineerRequest: request }));
beforeEach(() => { request.mockReset(); });
afterEach(cleanup);

it('waits for the accepted restore run before refreshing source and reporting completion', async () => {
  const restored = vi.fn(); const user = userEvent.setup();
  let complete: ((value: unknown) => void) | undefined;
  request.mockImplementation((_id, operation) => {
    if (operation === 'checkpoints') return Promise.resolve({ checkpoints: [{ id: 'cp1', label: 'Before edit', files: 3, createdAt: 1000 }] });
    if (operation === 'restore-checkpoint') return Promise.resolve({ accepted: true, runId: 'restore-run' });
    return new Promise(resolve => { complete = resolve; });
  });
  render(<EngineCheckpointHistory projectId="p" disabled={false} onRestored={restored} onClose={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: 'Restore Before edit' }));
  await user.click(screen.getByRole('button', { name: 'Restore source' }));
  expect(restored).not.toHaveBeenCalled();
  expect(screen.getByText('Restoring source, verifying, and rebuilding preview…')).toBeTruthy();
  complete?.({ runId: 'restore-run', status: 'completed' });
  await waitFor(() => expect(restored).toHaveBeenCalledOnce());
  expect(await screen.findByText('Checkpoint restored and preview rebuilt.')).toBeTruthy();
});
it('does not report another run as successful restoration', async () => {
  const restored = vi.fn(); const user = userEvent.setup();
  request.mockResolvedValueOnce({ checkpoints: [{ id: 'cp1', label: 'Before edit', files: 3, createdAt: 1000 }] })
    .mockResolvedValueOnce({ accepted: true, runId: 'restore-run' })
    .mockResolvedValueOnce({ runId: 'unrelated-run', status: 'completed' });
  render(<EngineCheckpointHistory projectId="p" disabled={false} onRestored={restored} onClose={vi.fn()} />);
  await user.click(await screen.findByRole('button', { name: 'Restore Before edit' }));
  await user.click(screen.getByRole('button', { name: 'Restore source' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('different execution');
  expect(restored).not.toHaveBeenCalled();
});
