import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EngineerPreviewPanel } from './EngineerPreviewPanel';

const { request, refresh, loadFiles, workspace } = vi.hoisted(() => ({ request: vi.fn(), refresh: vi.fn(), loadFiles: vi.fn(), workspace: { setActiveView: vi.fn(), editorDrafts: {} as Record<string, string> } }));
vi.mock('@/agent/engineClient', () => ({ engineerRequest: request }));
vi.mock('./useEngineerSession', () => ({ useEngineerSession: () => ({
  state: { status: 'completed', preview: { status: 'running', url: 'http://localhost:6000/app/v1/' } },
  events: [], refresh,
}) }));
vi.mock('@/stores/workspace.store', () => ({ useWorkspaceStore: () => workspace }));
vi.mock('@/stores/project.store', () => ({ useProjectStore: () => ({
  currentProject: { id: 'p', name: 'Demo' }, files: [{ path: 'lib/main.dart' }, { path: 'pubspec.yaml' }], loadFiles,
}) }));
beforeEach(() => { workspace.editorDrafts = {}; request.mockReset(); refresh.mockReset(); loadFiles.mockReset(); });
afterEach(cleanup);

it('changes device, orientation and zoom without reloading, then compiles the current source', async () => {
  render(<EngineerPreviewPanel />);
  const user = userEvent.setup();
  const frame = screen.getByTitle('Running Flutter application');
  expect(screen.getByText('1 Dart file')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'mobile preview' }));
  await user.click(screen.getByRole('button', { name: 'Rotate device' }));
  expect(frame.parentElement?.className).toContain('studio-landscape');
  await user.click(screen.getByRole('button', { name: 'Zoom in' }));
  expect(frame.style.transform).toBe('scale(1.1)');
  await user.click(screen.getByRole('button', { name: 'Reset zoom' }));
  expect(frame.style.transform).toBe('scale(1)');
  await user.click(screen.getByRole('button', { name: 'Compile' }));
  expect(request).toHaveBeenCalledWith('p', 'build', {});
  expect(refresh).toHaveBeenCalled();
  expect(screen.getByTitle('Running Flutter application')).toBe(frame);
  await user.click(screen.getByRole('button', { name: 'Refresh preview' }));
  expect(screen.getByTitle('Running Flutter application')).not.toBe(frame);
});

it('selects a widget from its instrumented frame, applies a guarded edit and refreshes project files', async () => {
  const session = { sessionId: 's', revision: 'r1', previewUrl: 'http://localhost:6000/visual/r1/', canUndo: false, canRedo: false,
    widgets: [{ id: 'w', path: 'lib/main.dart', line: 12, widget: 'Text', properties: [{ name: 'text', kind: 'text', value: 'Hello' }] }] };
  request.mockImplementation((_id, operation) => Promise.resolve(operation === 'visual-editor/session' ? session : {
    ...session, revision: 'r2', previewUrl: 'http://localhost:6000/visual/r2/', canUndo: true,
    widgets: [{ ...session.widgets[0], properties: [{ name: 'text', kind: 'text', value: 'Updated' }] }],
    change: { path: 'lib/main.dart', before: "Text('Hello')", after: "Text('Updated')" },
  }));
  render(<EngineerPreviewPanel />); const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Edit widgets' }));
  await screen.findByText('Select text in the preview');
  const frame = screen.getByTitle('Running Flutter application') as HTMLIFrameElement;
  expect(frame.src).toBe(session.previewUrl);
  const post = vi.spyOn(frame.contentWindow!, 'postMessage');
  act(() => { window.dispatchEvent(new MessageEvent('message', { origin: 'http://localhost:6000', source: frame.contentWindow,
    data: JSON.stringify({ type: 'flutterforge:widget-selected', sessionId: 's', revision: 'r1', widgetId: 'w' }) })); });
  await user.clear(screen.getByLabelText('Text content')); await user.type(screen.getByLabelText('Text content'), 'Updated');
  expect(post).toHaveBeenLastCalledWith(JSON.stringify({ type: 'flutterforge:visual-draft', sessionId: 's', revision: 'r1', widgetId: 'w', text: 'Updated' }), 'http://localhost:6000');
  expect(request).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole('button', { name: 'Apply text' }));
  await waitFor(() => expect(loadFiles).toHaveBeenCalledWith('p'));
  expect(request).toHaveBeenCalledWith('p', 'visual-editor/apply', { sessionId: 's', expectedRevision: 'r1', widgetId: 'w', property: 'text', value: 'Updated' }, expect.any(AbortSignal));
  expect((screen.getByTitle('Running Flutter application') as HTMLIFrameElement).src).toBe('http://localhost:6000/visual/r2/');
  expect(screen.getByLabelText('Visual edit source diff')).toHaveTextContent("Text('Updated')");
});

it('keeps the running preview available and disables compilation while source changes are unsaved', async () => {
  workspace.editorDrafts = { 'lib/main.dart': 'void main() {}' };
  render(<EngineerPreviewPanel />);
  expect(screen.getByTitle('Running Flutter application')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Compile' })).toBeDisabled();
  expect(request).not.toHaveBeenCalled();
});
