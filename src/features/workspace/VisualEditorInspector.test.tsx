import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { VisualEditorInspector } from './VisualEditorInspector';
import type { VisualSession } from '@/agent/visualEditorClient';

afterEach(cleanup);
const session: VisualSession = { sessionId: 's', revision: 'r', previewUrl: 'http://localhost:6000/app', canUndo: true, canRedo: false,
  widgets: [{ id: 'w', path: 'lib/main.dart', line: 10, widget: 'Text', properties: [{ name: 'text', kind: 'text', value: 'Hello' }] }],
  change: { path: 'lib/main.dart', before: "Text('Before')", after: "Text('Hello')" } };
const props = () => ({ session, selected: session.widgets[0], busy: false, blocked: false, error: '', conflicted: false,
  onApply: vi.fn().mockResolvedValue(undefined), onHistory: vi.fn().mockResolvedValue(undefined), onReload: vi.fn().mockResolvedValue(undefined), onClose: vi.fn(), onOpenSource: vi.fn() });
it('edits selected widget properties and exposes the actual source diff and undo', async () => {
  const callbacks = props(); const user = userEvent.setup(); render(<VisualEditorInspector {...callbacks} />);
  expect(screen.getByLabelText('Visual edit source diff')).toHaveTextContent("Text('Before')");
  await user.clear(screen.getByLabelText('Text content')); await user.type(screen.getByLabelText('Text content'), 'Welcome');
  await user.click(screen.getByRole('button', { name: 'Apply text' }));
  expect(callbacks.onApply).toHaveBeenCalledWith('text', 'Welcome');
  await user.click(screen.getByRole('button', { name: 'Undo visual edit' }));
  expect(callbacks.onHistory).toHaveBeenCalledWith('undo');
  expect(screen.getByRole('button', { name: 'Redo visual edit' })).toBeDisabled();
});
it('blocks stale or conflicting mutations and requires source reconciliation', () => {
  render(<VisualEditorInspector {...props()} conflicted error="Source changed" />);
  expect(screen.getByLabelText('Text content')).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Undo visual edit' })).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent('Reload the inspector');
  expect(screen.getByRole('button', { name: 'Reload widget inspector' })).not.toBeDisabled();
});
