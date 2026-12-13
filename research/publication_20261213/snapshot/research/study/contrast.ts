import {compileSpec} from '../../server/platform/generation/spec/compiler.js';
import {emitProject} from '../../server/platform/generation/emit/index.js';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
const tasks=JSON.parse(readFileSync('research/bench/tasks.json','utf8')).tasks;
const hash=(a:unknown)=>createHash('sha256').update(JSON.stringify(a)).digest('hex');
for(let rep=1;rep<=5;rep++) for(const [i,t] of tasks.entries()){
 for(const arm of (i+rep)%2?['full','name']:['name','full']){
 const prompt=arm==='full'?t.prompt:'Build a Flutter application called '+t.appName+'.';
 const packageName=t.appName.replace(/[^A-Za-z0-9]+/g,'_').toLowerCase()+'_bench';
 try{
 const start=performance.now();
 const s=compileSpec({prompt,appName:t.appName,packageName});
 const f=emitProject(s);
 const ms=performance.now()-start;
 const lib=f.filter(x=>x.path.startsWith('lib/')&&x.path.endsWith('.dart')).sort((a,b)=>a.path.localeCompare(b.path));
 const code=lib.map(x=>[x.path,x.content]);
 const norm=code.map(pair=>pair.map(str=>str.replaceAll(t.appName,'APP').replaceAll(packageName,'PACKAGE')));
 if(rep===1&&arm==='full'&&['B001','I001','A001'].includes(t.id)){
 for(const x of f){const p='research/study/samples/'+t.id+'/'+x.path;mkdirSync(p.slice(0,p.lastIndexOf('/')),{recursive:true});writeFileSync(p,x.content)}
 }
 console.log(JSON.stringify({id:t.id,tier:t.tier,family:t.family,rep,arm,prompt,ms,domain:s.domain,files:lib.length,lines:code.reduce((v,p)=>v+p[1].split('\n').length,0),digest:hash(code),normalized:hash(norm),paths:hash(lib.map(x=>x.path))}));
 }catch(e){console.log(JSON.stringify({id:t.id,rep,arm,error:String(e)}))}
 }
}
