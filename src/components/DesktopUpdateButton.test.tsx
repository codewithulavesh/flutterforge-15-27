import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { DesktopUpdateButton } from './DesktopUpdateButton';
afterEach(() => { cleanup(); delete window.flutterforgeDesktop; });
it('stays hidden without a newer release', async () => {
  window.flutterforgeDesktop = { checkUpdates: vi.fn().mockResolvedValue(null) } as unknown as FlutterForgeDesktopBridge;
  render(<DesktopUpdateButton />);
  await waitFor(() => expect(window.flutterforgeDesktop?.checkUpdates).toHaveBeenCalled());
  expect(screen.queryByRole('button')).toBeNull();
});
it('shows the version and opens the release through the desktop bridge', async () => {
  const openUpdate = vi.fn().mockResolvedValue(true);
  window.flutterforgeDesktop = { checkUpdates: vi.fn().mockResolvedValue({ version: '0.4.0' }), openUpdate } as unknown as FlutterForgeDesktopBridge;
  render(<DesktopUpdateButton />);
  fireEvent.click(await screen.findByRole('button', { name: /Update available · v0.4.0/ }));
  await waitFor(() => expect(openUpdate).toHaveBeenCalledOnce());
});
