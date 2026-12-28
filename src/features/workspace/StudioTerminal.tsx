import {useEffect,useRef,useState} from 'react'
import {Plus,Trash2,X,Square} from 'lucide-react'
import {pythonRequest,streamTerminal} from '@/agent/pythonEngineClient'
import {useProjectStore} from '@/stores/project.store'
import {useWorkspaceStore} from '@/stores/workspace.store'
import {usePythonEngineContext} from './PythonEngineWorkspace'
import {parseDiagnostics,type Issue} from './diagnostics'

type Session={id:string;name:string;history:string[];cwd:string;entries:{stream:string;text:string}[];status:string}
const fresh=(n:number):Session=>({id:crypto.randomUUID(),name:'Terminal '+n,history:[],entries:[],cwd:'/',status:'Idle'})
const help='Project commands: pwd, cd, ls, cat, wc, grep, rg, flutter analyze, flutter test, dart analyze, pytest, service status, stop.\nCommands use a project snapshot. Editing source resets isolated command changes. Use the editor to persist files.'
export function StudioTerminal({visible,diagnostics}:{visible:boolean;diagnostics:(list:Issue[])=>void}){
 const {currentProject,files}=useProjectStore()
 const drafts=useWorkspaceStore(s=>s.editorDrafts)
 const engine=usePythonEngineContext()
 const key='ide:terminals:'+currentProject!.id
 const [tabs,set]=useState<Session[]>(()=>{try{const stored:Session[]=JSON.parse(sessionStorage.getItem(key)||'[]');if(stored.length)return stored.map(t=>({...t,status:t.status==='Running'?'Disconnected':t.status}))}catch{/* optional */}return [fresh(1)]})
 const [id,select]=useState(tabs[0].id)
 const tab=tabs.find(t=>t.id===id)||tabs[0]
 const running=useRef(new Map<string,AbortController>())
 const scroll=useRef<HTMLDivElement>(null)
 const index=useRef(0)
 useEffect(()=>{try{sessionStorage.setItem(key,JSON.stringify(tabs))}catch{/* storage disabled */}},[tabs,key])
 useEffect(()=>{const jobs=running.current;return()=>jobs.forEach(job=>job.abort())},[])
 useEffect(()=>{if(visible&&scroll.current)scroll.current.scrollTop=scroll.current.scrollHeight},[visible,tab])
 useEffect(()=>{index.current=tab.history.length},[tab.id,tab.history])
 function change(id:string,fn:(t:Session)=>Session){set(all=>all.map(t=>t.id===id?fn(t):t))}
 function append(stream:string,text:string){change(tab.id,t=>({...t,entries:[...t.entries,{stream,text}].slice(-300)}))}
 async function close(){
 if(engine&&tab.history.length)try{await pythonRequest('terminal/'+currentProject!.id+'/'+tab.id+'/close',engine.token,{method:'POST'})}catch(e){append('stderr',String(e));return}
 const next=tabs.filter(t=>t.id!==tab.id)
 if(!next.length)next.push(fresh(1))
 set(next);select(next[0].id)
 }
 async function run(command:string){
 if(!command||running.current.has(tab.id))return
 if(command==='clear'){change(tab.id,t=>({...t,entries:[]}));return}
 append('command',tab.cwd+' ❯ '+command)
 if(command==='help'){append('stdout',help);return}
 if(!engine||!currentProject){append('stderr','Connect the Python engine to run commands.');return}
 const controller=new AbortController();running.current.set(tab.id,controller)
 change(tab.id,t=>({...t,history:[...t.history,command].slice(-50),status:'Running'}))
 const source=Object.fromEntries(files.filter(f=>!f.is_directory).map(f=>[f.path,drafts[f.path]??f.content??'']))
 let output='',done=false
 try{
 await streamTerminal(currentProject,source,command,engine.token,event=>{
 if('stream' in event){append(event.stream,event.text);output+=event.text}
 else{
 done=true
 const status=event.timedOut?'Timed out':'Exit '+event.code
 append(event.code?'stderr':'exit',status+(event.duration_ms!=null?' · '+event.duration_ms+' ms':''))
 change(tab.id,t=>({...t,cwd:event.cwd??t.cwd,status}))
 if(/^(flutter|dart|pytest|eslint|tsc)\b/.test(command))diagnostics(parseDiagnostics(output,Object.keys(source)))
 }
 },controller.signal,tab.id)
 if(!done)throw Error('The terminal stream ended without an exit code.')
 }catch(e){const status=controller.signal.aborted?'Stopped':'Failed';append('stderr',status==='Stopped'?status:String(e));change(tab.id,t=>({...t,status}))}
 finally{running.current.delete(tab.id)}
 }
 return <div className="ide-terminal" hidden={!visible}>
 <div className="ide-bar"><div className="ide-panels">{tabs.map(t=><button key={t.id} aria-pressed={t.id===tab.id} onClick={()=>select(t.id)}>{t.name}{t.status==='Running'?' •':''}</button>)}</div>
 <small>{tab.status}</small>
 <button title="New terminal" onClick={()=>{const t=fresh(Math.max(...tabs.map(x=>Number(x.name.split(' ')[1])))+1);set(prev=>[...prev,t]);select(t.id)}}><Plus/></button>
 <button title="Clear terminal" onClick={()=>change(tab.id,t=>({...t,entries:[]}))}><Trash2/></button>
 {tab.status==='Running'?<button title="Stop command" onClick={()=>running.current.get(tab.id)?.abort()}><Square/></button>:<button title="Close terminal" onClick={close}><X/></button>}
 </div>
 <div ref={scroll} className="ide-lines">{tab.entries.length?tab.entries.map((entry,i)=><span key={i} className={entry.stream}>{entry.text}</span>):<span>{engine?'Project snapshot · Type help for commands':'Python engine disconnected'}</span>}</div>
 <form key={tab.id} onSubmit={e=>{e.preventDefault();const input=e.currentTarget.elements.namedItem('command') as HTMLInputElement;void run(input.value.trim());input.value=''}}>
 <span>{tab.cwd} ❯</span><input aria-label="Terminal command" autoComplete="off" spellCheck={false} name="command" readOnly={tab.status==='Running'} placeholder={tab.status==='Running'?'Running…':'Enter command'} onKeyDown={e=>{
 if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;e.preventDefault()
 index.current=Math.min(tab.history.length,Math.max(0,index.current+(e.key==='ArrowUp'?-1:1)))
 e.currentTarget.value=tab.history[index.current]??''
 }}/></form></div>
}
