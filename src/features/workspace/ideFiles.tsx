import {useState,useEffect,useRef,useMemo} from 'react'
import {FilePlus2,FolderPlus,Folder,FolderOpen,ChevronRight,ChevronDown,ChevronsDownUp,Search,MoreHorizontal,FileText,Braces,FileCode2,Settings2,X} from 'lucide-react'
import {useProjectStore} from '@/stores/project.store'
import {useWorkspaceStore} from '@/stores/workspace.store'
import {buildFileTree} from '@/utils/fileTree'
import type {TreeNode} from '@/types'

const languages:Record<string,string>={dart:'dart',js:'javascript',jsx:'javascript',mjs:'javascript',ts:'typescript',tsx:'typescript',py:'python',md:'markdown',yaml:'yaml',yml:'yaml',json:'json',css:'css',html:'html',sql:'sql',sh:'shell',xml:'xml',kt:'kotlin',swift:'swift',java:'java'}
export function language(path:string){return languages[path.split('.').pop()!.toLowerCase()] || 'plaintext'}
export function FileIcon({path}:{path:string}){
 const lang=language(path)
 const Icon=lang==='json'?Braces:lang==='yaml'?Settings2:['plaintext','markdown'].includes(lang)?FileText:FileCode2
 return <Icon className={'ide-icon '+lang} size={15} aria-hidden/>
}
export type ExplorerAction={kind:'search'|'file'|'folder'}
export function Explorer({action,select,modified,hide}:{action?:ExplorerAction;select:(path:string)=>void;modified:Set<string>;hide:()=>void}){
 const {currentProject,files,createFile,renameFile,deleteFile}=useProjectStore()
 const {editorDrafts,activeFile}=useWorkspaceStore()
 const tree=useMemo(()=>buildFileTree(files),[files])
 const [closed,collapse]=useState(new Set<string>())
 const [query,search]=useState('')
 const [menu,show]=useState<{node:TreeNode;x:number;y:number}>()
 const [form,edit]=useState<{kind:'file'|'folder'|'rename'|'delete';path:string;from?:string}>()
 const [error,fail]=useState('')
 const [busy,wait]=useState(false)
 const input=useRef<HTMLInputElement>(null)
 function start(kind:NonNullable<typeof form>['kind'],path=''){
 show(undefined);search('');fail('');edit({kind,path,from:kind==='rename'||kind==='delete'?path:undefined})
 }
 useEffect(()=>{if(action?.kind==='search'){edit(undefined);input.current?.focus()}else if(action)start(action.kind)},[action])
 useEffect(()=>{if(!activeFile)return
 collapse(before=>new Set([...before].filter(p=>!activeFile.startsWith(p+'/'))))
 },[activeFile])
 useEffect(()=>{if(menu){const close=()=>show(undefined);window.addEventListener('click',close);return()=>window.removeEventListener('click',close)}},[menu])
 async function submit(){
 if(!form||busy||!currentProject)return
 const {kind,from}=form
 const path=form.path.trim().replaceAll('\\','/')
 if(!path||path.split('/').some(x=>!x||x==='.'||x==='..'||x==='__proto__'||x==='constructor'))return fail('Use a relative project path.')
 if(kind!=='delete'&&(files.some(f=>f.path===path||f.path.startsWith(path+'/')||(!f.is_directory&&path.startsWith(f.path+'/')))||from&&path.startsWith(from+'/')))return fail('Choose an unused path outside the original folder.')
 wait(true)
 try{
 const id=currentProject.id
 const affected=files.filter(f=>f.path===from||f.path.startsWith(from+'/'))
 if(from){
 for(const file of affected){
 const old=file.path
 if(kind==='delete'){
 if(!await deleteFile(id,old))throw Error('Delete failed for '+old)
 const ws=useWorkspaceStore.getState()
 ws.closeTab(old)
 const drafts={...ws.editorDrafts};delete drafts[old];ws.setEditorDrafts(drafts)
 }else{
 const target=path+old.slice(from.length)
 await renameFile(id,old,target)
 useWorkspaceStore.getState().renameOpenFile(old,target)
 }
 }
 }else if(!await createFile(id,path,'',kind==='folder'))throw Error(useProjectStore.getState().error||'Creation failed')
 edit(undefined);collapse(new Set())
 if(kind==='file')select(path)
 }catch(e){fail(e instanceof Error?e.message:'Change failed')}finally{wait(false)}
 }
 const dirs=new Set(files.flatMap(f=>f.path.split('/').map((_,i,a)=>a.slice(0,i+1).join('/'))))
 function row(n:TreeNode,depth=0):React.ReactNode{
 const folder=n.type==='directory',open=!closed.has(n.path)
 const Arrow=open?ChevronDown:ChevronRight,Dir=open?FolderOpen:Folder
 function context(e:React.MouseEvent){e.preventDefault();e.stopPropagation();show({node:n,x:Math.min(e.clientX,innerWidth-186),y:Math.max(0,Math.min(e.clientY,innerHeight-192))})}
 return <div key={n.path}><div className="ide-row" data-current={activeFile===n.path} onContextMenu={context}>
 <button title={n.path} aria-expanded={folder?open:undefined} style={{paddingLeft:10+depth*14+(folder?0:18)}} onClick={()=>{if(!folder)return select(n.path);const next=new Set(closed);if(open)next.add(n.path);else next.delete(n.path);collapse(next)}}>
 {folder?<><Arrow size={12}/><Dir size={15}/></>:<FileIcon path={n.path}/>}<span>{query?n.path:n.name}</span>
 {!folder&&editorDrafts[n.path]!==undefined&&editorDrafts[n.path]!==n.file?.content?<b title="Unsaved changes">●</b>:modified.has(n.path)&&<b title="Changed">M</b>}
 </button><button aria-label={'Actions for '+n.name} onClick={context}><MoreHorizontal size={15}/></button></div>
 {folder&&open&&n.children?.map(child=>row(child,depth+1))}</div>
 }
 const matches=files.filter(f=>!f.is_directory&&f.path.toLowerCase().includes(query.toLowerCase()))
 return <aside className="ide-tree" aria-label="File explorer" onKeyDown={e=>{if(e.key==='Escape'){show(undefined);edit(undefined);search('')}}}>
 <div className="ide-bar"><strong>Explorer</strong><button title="New file" onClick={()=>start('file')}><FilePlus2/></button><button title="New folder" onClick={()=>start('folder')}><FolderPlus/></button><button title="Collapse all folders" onClick={()=>collapse(dirs)}><ChevronsDownUp/></button><button title="Hide explorer" onClick={hide}><X/></button></div>
 <label className="ide-search"><Search size={14}/><input ref={input} aria-label="Search files" placeholder="Search files" value={query} onChange={e=>search(e.target.value)}/>{query&&<button title="Clear search" onClick={()=>search('')}><X/></button>}</label>
 {form&&<form onSubmit={e=>{e.preventDefault();void submit()}}>
 {form.kind==='delete'?<p>Delete {form.path} and all its contents, including unsaved edits?</p>:<label>{form.kind==='rename'?'Rename to':'New '+form.kind+' path'}<input autoFocus required disabled={busy} value={form.path} onChange={e=>edit({...form,path:e.target.value})}/></label>}
 {error&&<p role="alert">{error}</p>}
 <button disabled={busy}>{form.kind==='delete'?'Delete':form.kind==='rename'?'Rename':'Create'}</button><button type="button" disabled={busy} onClick={()=>edit(undefined)}>Cancel</button></form>}
 <div className="ide-list">{query?matches.length?matches.map(f=>row({type:'file',name:f.path,path:f.path,file:f})):<p>No matching files</p>:files.length?tree.children?.map(n=>row(n)):<p>No files yet</p>}</div>
 {menu&&<div className="ide-menu" role="menu" style={{left:menu.x,top:menu.y}}>
 {menu.node.type==='directory'?<><button onClick={()=>start('file',menu.node.path+'/')}>New file</button><button onClick={()=>start('folder',menu.node.path+'/')}>New folder</button></>:<button onClick={()=>select(menu.node.path)}>Open file</button>}
 <button onClick={()=>start('rename',menu.node.path)}>Rename</button><button onClick={()=>start('delete',menu.node.path)}>Delete…</button></div>}
 </aside>
}
