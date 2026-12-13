import {it,expect,vi} from 'vitest';
import {buildProjectZip} from '../../src/utils/exportProject';
import JSZip from 'jszip';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
vi.mock('../../src/services/supabase',()=>({supabase:null,isSupabaseConfigured:false}));
it('round trips retained text',async()=>{
 const rows=[];
 for(const id of ['B001','I001','A001','agent']){
 const root=id==='agent'?'research/agent_runs/smoke_b001/sources/B001':'research/study/samples/'+id;
 const files=readdirSync(root,{recursive:true,withFileTypes:true}).filter(f=>f.isFile()).map(f=>({path:f.parentPath.slice(root.length+1)+(f.parentPath===root?'':'/')+f.name,content:readFileSync(f.parentPath+'/'+f.name,'utf8'),is_directory:false}));
 const p={id,name:id,platform:'web'} as any;
 for(let i=0;i<6;i++){
 const start=performance.now(); const z=await buildProjectZip(p,files as any);const ms=performance.now()-start;
 const zip=await JSZip.loadAsync(z.blob,{checkCRC32:true});
 for(const f of files)expect(await zip.file(f.path)?.async('string')).toBe(f.content);
 rows.push({id,i,ms,bytes:z.bytes,input:files.length,output:z.fileCount});
 }
 }
 writeFileSync('research/study/export.json',JSON.stringify(rows,null,2));
},60000)
