import {WorkingFiles} from './WorkingFiles'
import {lazy,Suspense,useEffect,useMemo,useState} from 'react'
import {PanelLeft,PanelBottom,Activity,Map as MapIcon,FolderOpen,FilePlus2,Sparkles,ChevronUp,ChevronDown,X,CircleAlert,TriangleAlert,Terminal,Info,SquareCode} from 'lucide-react'
import {useProjectStore} from '@/stores/project.store'
import {useWorkspaceStore} from '@/stores/workspace.store'
import {pythonRequest} from '@/agent/pythonEngineClient'
import {usePythonEngineContext} from './PythonEngineWorkspace'
import {Explorer,FileIcon,language,type ExplorerAction} from './ideFiles'
import {ResizeHandle} from './ResizeHandle'
import {parseDiagnostics,type Issue} from './diagnostics'
import {StudioTerminal} from './StudioTerminal'
import './codeStudio.css'
const Editor=lazy(()=>import('./CodeEditor').then(m=>({default:m.CodeEditor})))
const panels=['Terminal','Problems','Output','Debug Console','Activity'] as const
type Panel=typeof panels[number]
function usePreference<T,>(key:string,initial:T){
 const [value,set]=useState<T>(()=>{try{return JSON.parse(localStorage.getItem('ide:'+key)??'null')??initial}catch{return initial}})
 useEffect(()=>{try{localStorage.setItem('ide:'+key,JSON.stringify(value))}catch{/* optional */}},[key,value])
 return [value,set] as const
}
export default function CodeStudio({light}:{light:boolean}){
 const projectId=useProjectStore(state=>state.currentProject?.id)
 return projectId ? <ProjectEditor key={projectId} projectId={projectId} light={light}/> : null
}
function ProjectEditor({projectId,light}:{projectId:string;light:boolean}){
 const {files,currentProject:project}=useProjectStore()
 const {activeFile,openFile,setActiveView,editorDrafts,layoutMode}=useWorkspaceStore()
 const engine=usePythonEngineContext()
 const compact=()=>matchMedia('(max-width: 760px)').matches||layoutMode==='split'
 const [small,size]=useState(compact)
 const [tree,show]=useState(!small&&layoutMode!=='focus')
 const [activity,side]=useState(false)
 const [action,setAction]=useState<ExplorerAction>()
 const [panel,choose]=useState<Panel>('Terminal')
 const [visible,toggle]=useState(!small&&layoutMode!=='focus')
 const [full,expand]=useState(false)
 const [width,resize]=usePreference('width',252)
 const [height,raise]=usePreference('height',212)
 const [map,minimap]=usePreference('map',false)
 const [recent,remember]=usePreference<string[]>('recent:'+projectId,[])
 const [position,cursor]=useState('Ln 1, Col 1')
 const [jump,go]=useState<Issue>()
 const [markers,report]=useState<Record<string,Issue[]>>({})
 const [analysis,update]=useState<Issue[]|null>(null)
 const [baseline]=useState(()=>new Map(files.map(f=>[f.path,f.content])))
 const paths=useMemo(()=>files.filter(f=>!f.is_directory).map(f=>f.path),[files])
 const modified=new Set(files.filter(f=>baseline.get(f.path)!==f.content||engine?.job?.result?.changes.some(c=>c.path===f.path)).map(f=>f.path))
 const logs=engine?.job?.result?.validation?.logs||''
 const issues=useMemo(()=> (analysis??parseDiagnostics(logs,paths)).filter(i=>paths.includes(i.path)),[logs,paths,analysis])
 const problems=[...issues,...Object.values(markers).flat().filter(i=>paths.includes(i.path))]
 const active=activeFile&&paths.includes(activeFile)?activeFile:null
 const dirty=files.filter(f=>editorDrafts[f.path]!==undefined&&editorDrafts[f.path]!==f.content).length
 useEffect(()=>{update(null)},[logs,files])
 useEffect(()=>{
 const change=()=>{size(compact());if(compact())show(false)}
 change();window.addEventListener('resize',change);return()=>window.removeEventListener('resize',change)
 },[layoutMode])
 useEffect(()=>{if(active)remember(prev=>[active,...prev.filter(p=>p!==active)].slice(0,6))},[active,remember])
 function explore(kind:ExplorerAction['kind']){show(true);setAction({kind})}
 function select(path:string){openFile(path);go(undefined);expand(false);if(small){show(false);toggle(false)}}
 function open(panel:Panel){choose(panel);toggle(true)}
 useEffect(()=>{
 function keys(e:KeyboardEvent){
 if(!e.ctrlKey&&!e.metaKey)return
 const k=e.key.toLowerCase()
 if(k==='p'&&!e.shiftKey)explore('search')
 else if(k==='b')show(t=>!t)
 else if(k==='\u0060'){choose('Terminal');toggle(v=>!v)}
 else if(k==='n'&&e.altKey)explore('file')
 else return
 e.preventDefault();e.stopPropagation()
 }
 window.addEventListener('keydown',keys,true);return()=>window.removeEventListener('keydown',keys,true)
 },[])
 const events=engine?.events||[]
 const workingPaths=engine?.workingPaths??[]
 const feed=<div className="ide-feed">{!events.length&&<p>Agent actions will appear here when a run starts.</p>}{events.slice().reverse().map(e=><div key={e.seq}><small>{e.at?new Date(e.at*1000).toLocaleTimeString():e.seq} · {e.agent||e.task||'Engine'}</small><div>{e.message||e.operation||e.tool||e.type.replaceAll('_',' ')}</div>{e.path&&(paths.includes(e.path)?<button onClick={()=>select(e.path!)}><FileIcon path={e.path}/>{e.path}</button>:<code>{e.path}</code>)}</div>)}</div>
 const sidebar=activity&&!small
 return <div className="ide-root">
 <div className="ide-work">
 {tree&&<>{small&&<button className="ide-shade" aria-label="Dismiss explorer" onClick={()=>show(false)}/>}<div className="ide-left" style={{width}}><Explorer action={action} hide={()=>show(false)} select={select} modified={modified}/></div>
 {!small&&<ResizeHandle label="Resize file explorer" min={210} max={400} value={width} onChange={resize}/>}</>}
 <div className="ide-center">
 <div className="ide-tools"><button title="Toggle file explorer" aria-pressed={tree} onClick={()=>show(!tree)}><PanelLeft/></button>
 {engine?.job&&workingPaths.length>0&&!engine.draftPaths?.length&&<WorkingFiles key={engine.job.id} jobId={engine.job.id} token={engine.token} paths={workingPaths}/>}
 <button className="ide-finder" onClick={()=>explore('search')}><FolderOpen/>Open file<kbd>⌘ / Ctrl P</kbd></button>
 <button title="Toggle minimap" aria-pressed={map} onClick={()=>minimap(!map)}><MapIcon/></button>
 <button title="Toggle terminal panel" aria-pressed={visible} onClick={()=>toggle(!visible)}><PanelBottom/></button>
 <button title="Agent activity" aria-pressed={sidebar} onClick={()=>small?open('Activity'):side(!activity)}><Activity/><span>Activity</span></button></div>
 <div className="ide-edit" hidden={visible&&(small||full)}>
 {active?<Suspense fallback={<p>Loading editor…</p>}><Editor light={light} minimap={map} issues={issues} jump={jump} cursor={cursor} report={(p,list)=>report(old=>({...old,[p]:list}))}/></Suspense>:
 <div className="ide-welcome"><section><SquareCode size={29}/><h2>{project?.name}</h2>
 <p>{paths.length?'Open a file to start editing.':'Create your first file or describe your app in Chat to generate it.'}</p>
 <button onClick={()=>explore('search')}><FolderOpen/>Open File<kbd>⌘ / Ctrl P</kbd></button><button onClick={()=>explore('file')}><FilePlus2/>Create File<kbd>⌥ Ctrl N</kbd></button>
 <button onClick={()=>setActiveView('ai-builder')}><Sparkles/>Generate with AI</button>
 {recent.some(p=>paths.includes(p))&&<strong>Recent files</strong>}
 {recent.filter(p=>paths.includes(p)).slice(0,4).map(p=><button key={p} onClick={()=>select(p)}><FileIcon path={p}/>{p}</button>)}
 </section></div>}
 </div>
 {visible&&!small&&!full&&<ResizeHandle label="Resize terminal" horizontal min={145} max={500} value={height} onChange={raise}/>}
 <section className="ide-dock" hidden={!visible} data-full={small||full} style={{height}}>
 <div className="ide-bar"><div className="ide-panels">{panels.map(p=><button key={p} aria-pressed={panel===p} onClick={()=>choose(p)}>{p==='Terminal'&&<Terminal/>}{p}{p==='Problems'&&<small>{problems.length}</small>}</button>)}</div>
 {!small&&<button title="Maximize or restore panel" onClick={()=>expand(!full)}>{full?<ChevronDown/>:<ChevronUp/>}</button>}<button title="Close panel" onClick={()=>toggle(false)}><X/></button></div>
 <StudioTerminal visible={visible&&panel==='Terminal'} diagnostics={update}/>
 {panel==='Problems'&&<div className="ide-problems">{!problems.length&&<p>No diagnostics reported. Run flutter analyze in Terminal to check Dart files.</p>}{problems.map((i,n)=>{const Icon=i.severity==='error'?CircleAlert:i.severity==='warning'?TriangleAlert:Info;return <button key={n} onClick={()=>{select(i.path);go({...i})}}><Icon className={i.severity} aria-label={i.severity}/>{i.message}<small>{i.path}:{i.line}:{i.column}</small></button>})}</div>}
 {panel==='Output'&&<pre>{logs||engine?.job?.error||events.map(e=>e.message||e.type).join('\n')||'No build output yet.'}</pre>}
 {panel==='Debug Console'&&visible&&<DebugConsole/>}
 {panel==='Activity'&&feed}
 </section>
 </div>
 {sidebar&&<aside className="ide-right"><div className="ide-bar"><strong>Agent activity</strong><button title="Close activity" onClick={()=>side(false)}><X/></button></div>{feed}</aside>}
 </div>
 <footer><button onClick={()=>open('Problems')}><CircleAlert/>{problems.filter(p=>p.severity==='error').length}<TriangleAlert/>{problems.filter(p=>p.severity==='warning').length}</button>
 <span>{dirty?dirty+' unsaved':paths.length+' files'}</span><span style={{marginLeft:'auto'}}>{active?position:'Explorer'}</span>{active&&<><span>UTF-8</span><span>{language(active)}</span></>}</footer></div>
}
function DebugConsole(){
 const engine=usePythonEngineContext()
 const key=engine?.preview?.url?.match(/\/preview\/([a-f0-9]{32})/)?.[1]
 const [text,set]=useState('')
 useEffect(()=>{
 if(!engine||!key)return
 const controller=new AbortController()
 async function read(){
 try{const logs=await pythonRequest<{message:string;level:string}[]>(engine!.projectPath+'/preview/'+key+'/logs',engine!.token,{signal:controller.signal});set(logs.map(l=>'['+l.level+'] '+l.message).join('\n'))}catch(e){if(!controller.signal.aborted)set(String(e))}
 }
 void read();const timer=setInterval(read,3000);return()=>{clearInterval(timer);controller.abort()}
 },[key,engine?.token,engine?.projectPath])
 return <pre>{key?text||'No runtime messages yet.':'Run a preview to collect runtime messages.'}</pre>
}
