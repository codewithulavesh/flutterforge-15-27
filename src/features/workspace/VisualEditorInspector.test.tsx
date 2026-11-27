import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

it('previews text and alpha-preserving color together; Escape discards both without saving', async () => {
  const user = userEvent.setup();
  const onDraft = vi.fn();
  const callbacks = props();
  const widget = { ...session.widgets[0], properties: [...session.widgets[0].properties, { name: 'color', kind: 'color', value: '#80010203' } as const] };
  render(<VisualEditorInspector {...callbacks} selected={widget} onDraft={onDraft} />);
  await user.clear(screen.getByLabelText('Text content'));
  expect(onDraft).toHaveBeenLastCalledWith({ text: '' });
  fireEvent.change(screen.getByLabelText('Pick text color'), { target: { value: '#abcdef' } });
  expect(screen.getByLabelText('Text color')).toHaveValue('#80ABCDEF');
  expect(onDraft).toHaveBeenLastCalledWith({ text: '', color: '#80ABCDEF' });
  await user.click(screen.getByLabelText('Text content'));
  await user.keyboard('{Escape}');
  expect(onDraft).toHaveBeenLastCalledWith({});
  expect(screen.getByLabelText('Text content')).toHaveValue('Hello');
  expect(screen.queryByText('Unsaved draft')).toBeNull();
  expect(callbacks.onApply).not.toHaveBeenCalled();
});

it('keeps an incomplete color out of the preview and source', () => {
  const onDraft = vi.fn(); const callbacks = props();
  const widget = { ...session.widgets[0], properties: [{ name: 'color', kind: 'color', value: '#FF010203' } as const] };
  render(<VisualEditorInspector {...callbacks} selected={widget} onDraft={onDraft} />);
  fireEvent.change(screen.getByLabelText('Text color'), { target: { value: '#1' } });
  expect(onDraft).toHaveBeenLastCalledWith({});
  expect(screen.getByLabelText('Text color')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: 'Apply color' })).toBeDisabled();
  expect(callbacks.onApply).not.toHaveBeenCalled();
});

it('clears preview overrides on conflict and resets the fields when another widget is selected', () => {
  const onDraft = vi.fn(); const callbacks = props();
  const { rerender } = render(<VisualEditorInspector {...callbacks} onDraft={onDraft} />);
  fireEvent.change(screen.getByLabelText('Text content'), { target: { value: 'Draft title' } });
  rerender(<VisualEditorInspector {...callbacks} onDraft={onDraft} conflicted />);
  expect(onDraft).toHaveBeenLastCalledWith({});
  expect(screen.getByLabelText('Text content')).toHaveValue('Draft title');
  rerender(<VisualEditorInspector {...callbacks} selected={{ ...session.widgets[0], id: 'other' }} onDraft={onDraft} />);
  expect(screen.getByLabelText('Text content')).toHaveValue('Hello');
  expect(onDraft).toHaveBeenLastCalledWith({});
});
