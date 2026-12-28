import {useCallback,useEffect,useRef,useState} from 'react'
import Editor,{loader,type OnMount} from '@monaco-editor/react'
import * as monaco from 'monaco-editor/editor/editor.api'
import editorWorker from './editor.worker.ts?worker'
import tsWorker from './ts.worker.ts?worker'
import jsonWorker from './json.worker.ts?worker'
import 'monaco-editor/language/typescript/monaco.contribution.js'
import 'monaco-editor/language/json/monaco.contribution.js'
import {Save,X,Search,ChevronRight} from 'lucide-react'
import {useProjectStore} from '@/stores/project.store'
import {useWorkspaceStore} from '@/stores/workspace.store'
import {toast} from '@/components/ui/toast-events'
import {language,FileIcon} from './ideFiles'
import type {Issue} from './diagnostics'
import 'monaco-editor/languages/definitions/dart/register.js';
import 'monaco-editor/languages/definitions/typescript/register.js';
import 'monaco-editor/languages/definitions/javascript/register.js';
import 'monaco-editor/languages/definitions/python/register.js';
import 'monaco-editor/languages/definitions/markdown/register.js';
import 'monaco-editor/languages/definitions/yaml/register.js';
import 'monaco-editor/languages/definitions/css/register.js';
import 'monaco-editor/languages/definitions/html/register.js';
import 'monaco-editor/languages/definitions/sql/register.js';
import 'monaco-editor/languages/definitions/shell/register.js';
import 'monaco-editor/languages/definitions/xml/register.js';
import 'monaco-editor/languages/definitions/kotlin/register.js';
import 'monaco-editor/languages/definitions/swift/register.js';
import 'monaco-editor/languages/definitions/java/register.js';
import 'monaco-editor/editor/contrib/bracketMatching/browser/bracketMatching.js';
import 'monaco-editor/editor/contrib/comment/browser/comment.js';
import 'monaco-editor/editor/contrib/folding/browser/folding.js';
import 'monaco-editor/editor/contrib/gotoError/browser/gotoError.js';
import 'monaco-editor/editor/contrib/hover/browser/hoverContribution.js';
import 'monaco-editor/editor/contrib/indentation/browser/indentation.js';
import 'monaco-editor/editor/contrib/multicursor/browser/multicursor.js';
import 'monaco-editor/editor/contrib/snippet/browser/snippetController2.js';
import 'monaco-editor/editor/contrib/tokenization/browser/tokenization.js';
import 'monaco-editor/editor/contrib/wordOperations/browser/wordOperations.js';
import 'monaco-editor/editor/browser/coreCommands.js';
import 'monaco-editor/editor/contrib/find/browser/findController.js';
import 'monaco-editor/editor/contrib/gotoError/browser/markerSelectionStatus.js';
import 'monaco-editor/editor/contrib/suggest/browser/suggestController.js';

self.MonacoEnvironment={getWorker:(_,label)=>label==='typescript'||label==='javascript'?new tsWorker():label==='json'?new jsonWorker():new editorWorker()}
loader.config({monaco})
    monaco.editor.defineTheme('flutterforge-dark', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'keyword', foreground: 'dba4ff' },
        { token: 'type.identifier', foreground: '4ec9b0' },
        { token: 'string', foreground: 'efb790' },
        { token: 'number', foreground: 'b5cea8' },
        { token: 'comment', foreground: '92a58d' },
        { token: 'annotation', foreground: '9cdcfe' },
        { token: 'operators', foreground: 'd4d4d4' },
      ],
      colors: {
        'editor.background': '#15171b',
        'editor.foreground': '#d4d4d4',
        'editorLineNumber.foreground': '#8a95a3',
        'editorLineNumber.activeForeground': '#a1a1aa',
        'editor.selectionBackground': '#264f7840',
        'editor.lineHighlightBackground': '#ffffff08',
        'editorCursor.foreground': '#bbebaa',
        'editorIndentGuide.background': '#27272a',
      },
    });



export function CodeEditor({light,minimap,issues,jump,report,cursor}:{light:boolean;minimap:boolean;issues:Issue[];jump?:Issue;report:(path:string,items:Issue[])=>void;cursor:(text:string)=>void}){
  const { files, currentProject, saveFile } = useProjectStore();
  const { openTabs, activeFile, closeTab, openFile } = useWorkspaceStore();
  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const currentFile = files.find((f) => f.path === activeFile);
  const drafts = useWorkspaceStore(state => state.editorDrafts);
  const setDrafts = useWorkspaceStore(state => state.setEditorDrafts);
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;
  const activeContent = activeFile ? drafts[activeFile] ?? currentFile?.content ?? '' : '';
  const updateDraft = useCallback((path: string, content: string) => {
    const nextDrafts = { ...draftsRef.current, [path]: content };
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
  }, [setDrafts]);

  const clearDraft = useCallback((path: string, savedContent: string) => {
    if (draftsRef.current[path] !== savedContent) return;
    const nextDrafts = { ...draftsRef.current };
    delete nextDrafts[path];
    draftsRef.current = nextDrafts;
    setDrafts(nextDrafts);
  }, [setDrafts]);

  const handleSave = useCallback(async () => {
    if (!currentProject || !activeFile || !editorRef.current) return;
    const content = draftsRef.current[activeFile] ?? editorRef.current.getValue();
    if (content === currentFile?.content) {
      clearDraft(activeFile, content);
      return;
    }
    try {
      if (!await saveFile(currentProject.id, activeFile, content)) {
        toast('error', 'Could not save the file. Your draft is still open.');
        return;
      }
      clearDraft(activeFile, content);
      toast('success', 'File saved');
      void useProjectStore.getState().autoCheckpoint(currentProject.id, `Edit: ${activeFile}`, 'Manual editor save');
    } catch {
      toast('error', 'Could not save the file. Your draft is still open.');
    }
  }, [currentProject, activeFile, currentFile?.content, saveFile, clearDraft]);

  useEffect(() => {
    const onSave = () => { void handleSave(); };
    window.addEventListener('ff:save-file', onSave);
    return () => window.removeEventListener('ff:save-file', onSave);
  }, [handleSave]);

  const isDirty = (path: string) => {
    const file = files.find((item) => item.path === path);
    return Boolean(file && drafts[path] !== undefined && drafts[path] !== file.content);
  };

  const handleCloseTab = (path: string) => {
    if (isDirty(path) && !window.confirm(`Discard unsaved changes to ${path}?`)) return;
    closeTab(path);
    const draft = draftsRef.current[path];
    if (draft !== undefined) clearDraft(path, draft);
  };

const [instance,mount]=useState<monaco.editor.IStandaloneCodeEditor>()
const modelPath='file:///'+currentProject?.id+'/'+activeFile
useEffect(()=>{
 const model=instance?.getModel()
 if(!model||!activeFile)return
 monaco.editor.setModelMarkers(model,'studio',issues.filter(i=>i.path===activeFile).map(i=>({
 message:i.message,startLineNumber:i.line,startColumn:i.column,endLineNumber:i.line,endColumn:i.column+1,
 severity:i.severity==='error'?monaco.MarkerSeverity.Error:i.severity==='warning'?monaco.MarkerSeverity.Warning:monaco.MarkerSeverity.Info
 })))
},[issues,activeFile,instance])
useEffect(()=>{
 if(instance&&jump&&jump.path===activeFile){
 const pos={lineNumber:jump.line,column:jump.column}
 instance.setPosition(pos);instance.revealPositionInCenter(pos);instance.focus()
 }
},[jump,instance,activeFile])
useEffect(()=>{
 return ()=>{for(const model of monaco.editor.getModels())if(model.uri.path.startsWith('/'+currentProject?.id+'/'))model.dispose()}
},[currentProject?.id])
if(!activeFile||!currentFile)return null
return <>
<div className="ide-tabs" role="tablist" aria-label="Open files">{openTabs.map(path=><div key={path} data-active={activeFile===path} ref={node=>{if(node&&path===activeFile&&node.scrollIntoView)node.scrollIntoView({block:'nearest',inline:'nearest'})}}>
<button role="tab" aria-selected={activeFile===path} title={path} onClick={()=>openFile(path)}><FileIcon path={path}/>{path.split('/').pop()}{isDirty(path)&&<b title="Unsaved changes">●</b>}</button>
<button aria-label={'Close '+path} onClick={()=>{handleCloseTab(path);if(path!==activeFile&&!isDirty(path))monaco.editor.getModel(monaco.Uri.parse('file:///'+currentProject?.id+'/'+path))?.dispose()}}><X/></button></div>)}</div>
<div className="ide-crumb"><div>{activeFile.split('/').map((s,i)=><span key={i}><ChevronRight size={13}/>{s}</span>)}</div>
<button title="Find and replace" onClick={()=>instance?.getAction('editor.action.startFindReplaceAction')?.run()}><Search/></button>
<button title="Save file (Ctrl/⌘ S)" disabled={!isDirty(activeFile)} onClick={handleSave}><Save/>Save</button></div>
<div className="ide-buffer"><Editor path={modelPath} language={language(activeFile)} value={activeContent}
 theme={light?'vs':'flutterforge-dark'} loading="Loading editor…"
 onMount={editor=>{editorRef.current=editor;mount(editor);editor.onDidChangeCursorPosition(({position:p})=>cursor('Ln '+p.lineNumber+', Col '+p.column));editor.addCommand(monaco.KeyMod.CtrlCmd|monaco.KeyCode.KeyS,()=>window.dispatchEvent(new Event('ff:save-file')))}}
 onChange={value=>updateDraft(activeFile,value??'')}
 onValidate={markers=>report(activeFile,markers.filter(m=>m.owner!=='studio'&&m.severity>=monaco.MarkerSeverity.Info).map(m=>({path:activeFile,message:m.message,line:m.startLineNumber,column:m.startColumn,severity:m.severity===8?'error':m.severity===4?'warning':'info'})))}
 options={{automaticLayout:true,lineNumbersMinChars:3,folding:true,autoIndent:'full',matchBrackets:'always',fontSize:13.5,lineHeight:22,fontFamily:'Menlo, Monaco, monospace',minimap:{enabled:minimap},padding:{top:12},scrollBeyondLastLine:false,tabSize:2,wordWrap:'on',smoothScrolling:true,bracketPairColorization:{enabled:true}}}/></div>
</>
}
