import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { GeneratorPanel } from './GeneratorPanel';
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/agent/engineClient', () => ({ engineerRequest: request, EngineerRequestError: class extends Error {} }));
vi.mock('./ProjectConnectors', () => ({ ProjectConnectors: () => null }));
vi.mock('./ProductPlan', () => ({ ProductPlan: () => null }));
describe('single engineer configuration', () => {
  it('keeps project skills editable without offering delegation', async () => {
    request.mockResolvedValue({ revision: 0, skills: [], specialists: [] });
    render(<GeneratorPanel projectId="project-one" />);
    expect(screen.queryByRole('tab', { name: 'Agents' })).toBeNull();
    const switches = await screen.findAllByRole('switch');
    await userEvent.click(switches[0]);
    await waitFor(() => expect(request).toHaveBeenCalledWith('project-one', 'generator-settings', expect.objectContaining({ specialists: [], skills: expect.any(Array) }), expect.any(AbortSignal)));
    expect(await screen.findByText('Saved for the next run.')).toBeTruthy();
  });
});
