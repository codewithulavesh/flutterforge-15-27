/** Fail closed: adding a tool never grants Chat access automatically. No shell/browser/Git commands. */
export type ExecutionMode = 'chat' | 'plan' | 'build';
const readTools = new Set(['project_overview', 'list_files', 'read_file', 'search_files', 'search_documentation', 'memory_recall', 'read_product_spec', 'trajectory_history']);
export function toolAllowed(mode: ExecutionMode, name: string): boolean {
  return mode === 'build' || (mode === 'chat' && readTools.has(name));
}
