// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateProjectWizard } from './CreateProjectWizard';

const { createProjectMock, toastMock } = vi.hoisted(() => ({
  createProjectMock: vi.fn(),
  toastMock: vi.fn(),
}));

vi.mock('@/stores/project.store', () => ({
  useProjectStore: Object.assign(
    vi.fn(() => ({ createProject: createProjectMock })),
    { getState: () => ({ error: null }) },
  ),
}));

vi.mock('@/components/ui/toast-events', () => ({ toast: toastMock }));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location-state">{JSON.stringify({ pathname: location.pathname, state: location.state })}</output>;
}

describe('CreateProjectWizard generation handoff', () => {
  afterEach(() => cleanup());

  beforeEach(() => {
    createProjectMock.mockReset();
    toastMock.mockReset();
  });

  it('passes the project and initial prompt into workspace navigation', async () => {
    createProjectMock.mockResolvedValueOnce({ id: 'project-1' });
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <CreateProjectWizard open onClose={vi.fn()} />
        <LocationProbe />
      </MemoryRouter>,
    );

    await user.type(screen.getByPlaceholderText(/Describe your Flutter app/i), 'A local habit tracker');
    await user.click(screen.getAllByRole('button', { name: 'Generate App' })[0]);

    await waitFor(() => expect(screen.getByTestId('location-state').textContent).toContain('/project/project-1'));
    const handoff = JSON.parse(screen.getByTestId('location-state').textContent ?? '{}');
    expect(handoff.state.initialPrompt).toBe('A local habit tracker');
    expect(handoff.state.richPrompt).toContain('Description: A local habit tracker');
  });

  it('honors explicit SDK-only and light theme requirements in the handoff', async () => {
    createProjectMock.mockResolvedValueOnce({ id: 'small' });
    const user = userEvent.setup();
    render(<MemoryRouter><CreateProjectWizard open onClose={vi.fn()} /><LocationProbe /></MemoryRouter>);
    await user.type(screen.getByPlaceholderText(/Describe your Flutter app/i), 'Single-screen counter, light theme, no packages');
    await user.click(screen.getByRole('button', { name: 'Generate App' }));
    await waitFor(() => expect(screen.getByTestId('location-state').textContent).toContain('/project/small'));
    const { state } = JSON.parse(screen.getByTestId('location-state').textContent ?? '{}');
    expect(createProjectMock).toHaveBeenCalledWith(expect.objectContaining({ starter: 'empty' }));
    expect(state.stateManagement).toBe('setState');
    expect(state.themeMode).toBe('light');
    expect(state.richPrompt).not.toMatch(/provider|shared_preferences/i);
  });

  it('uses a named app and displays the actual settings for an SDK-only handoff', async () => {
    render(<MemoryRouter><CreateProjectWizard open onClose={vi.fn()}
      initialDescription="Build ScoreBloom, a single-screen score keeper with no packages and a light theme." /></MemoryRouter>);
    expect(screen.getByDisplayValue('ScoreBloom')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: /Flutter SDK · Light · Web · Local/ }));
    expect(screen.getByText(/setState/)).toBeTruthy();
    expect(screen.getByText(/Light .*from prompt/)).toBeTruthy();
  });

  it('shows create failures and unlocks the form for retry', async () => {
    createProjectMock.mockRejectedValueOnce(new Error('Network unavailable'));
    const user = userEvent.setup();

    render(
      <MemoryRouter>
        <CreateProjectWizard open onClose={vi.fn()} />
      </MemoryRouter>,
    );

    const prompt = screen.getAllByPlaceholderText(/Describe your Flutter app/i)[0];
    await user.type(prompt, 'A local habit tracker');
    await user.click(screen.getAllByRole('button', { name: 'Generate App' })[0]);

    await waitFor(() => expect(toastMock).toHaveBeenCalledWith('error', 'Network unavailable'));
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: 'Generate App' }).every((button) => !button.hasAttribute('disabled'))).toBe(true);
    });
    expect((prompt as HTMLTextAreaElement).value).toBe('A local habit tracker');
  });
});