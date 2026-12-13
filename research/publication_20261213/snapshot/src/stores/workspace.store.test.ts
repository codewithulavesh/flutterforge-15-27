import { beforeEach, describe, expect, it } from 'vitest';
import { useWorkspaceStore } from './workspace.store';

describe('workspace layout navigation', () => {
  beforeEach(() => useWorkspaceStore.getState().resetWorkspace());
  it('routes build and code layouts while focus retains the current view', () => {
    useWorkspaceStore.getState().setLayoutMode('build');
    expect(useWorkspaceStore.getState().activeView).toBe('preview');
    useWorkspaceStore.getState().setLayoutMode('split');
    expect(useWorkspaceStore.getState().activeView).toBe('code');
    useWorkspaceStore.getState().setLayoutMode('focus');
    expect(useWorkspaceStore.getState().activeView).toBe('code');
  });
  it('keeps open tabs when changing layout and clears them on project switch', () => {
    useWorkspaceStore.getState().openFile('lib/main.dart');
    useWorkspaceStore.getState().setEditorDrafts({ 'lib/main.dart': 'unsaved edit' });
    useWorkspaceStore.getState().setLayoutMode('build');
    expect(useWorkspaceStore.getState().editorDrafts['lib/main.dart']).toBe('unsaved edit');
    expect(useWorkspaceStore.getState().openTabs).toEqual(['lib/main.dart']);
    useWorkspaceStore.getState().resetWorkspace();
    expect(useWorkspaceStore.getState().openTabs).toEqual([]);
    expect(useWorkspaceStore.getState().editorDrafts).toEqual({});
  });
  it('moves open tabs and unsaved drafts when a file is renamed', () => {
    useWorkspaceStore.getState().openFile('lib/old.dart');
    useWorkspaceStore.getState().setEditorDrafts({ 'lib/old.dart': 'unsaved' });
    useWorkspaceStore.getState().renameOpenFile('lib/old.dart', 'lib/new.dart');
    expect(useWorkspaceStore.getState().activeFile).toBe('lib/new.dart');
    expect(useWorkspaceStore.getState().openTabs).toEqual(['lib/new.dart']);
    expect(useWorkspaceStore.getState().editorDrafts).toEqual({ 'lib/new.dart': 'unsaved' });
  });

});
