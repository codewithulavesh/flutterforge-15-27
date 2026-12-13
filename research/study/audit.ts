import {compileSpec} from '../../server/platform/generation/spec/compiler.js';
import {emitAndCheck} from '../../server/platform/generation/emit/index.js';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const tasks=JSON.parse(readFileSync('research/bench/tasks.json','utf8')).tasks;
for(const t of tasks) for(const arm of ['full','name']){
 const prompt=arm==='full'?t.prompt:'Build a Flutter application called '+t.appName+'.';
 const packageName=t.appName.replace(/[^A-Za-z0-9]+/g,'_').toLowerCase()+'_bench';
 const s=compileSpec({prompt,appName:t.appName,packageName});
 const {files,problems}=emitAndCheck(s);
 const lib=files.filter(x=>x.path.startsWith('lib/')&&x.path.endsWith('.dart')).sort((a,b)=>a.path.localeCompare(b.path));
 const digest=createHash('sha256').update(JSON.stringify(lib.map(x=>[x.path,x.content]))).digest('hex');
 const code=lib.map(x=>x.content).join('\n').toLowerCase();
 const absent=t.visibleTerms.filter((term:string)=>!code.includes(term.toLowerCase()));
 console.log(JSON.stringify({id:t.id,arm,digest,domain:s.app.domain,entities:s.entities.map(e=>e.name),problems,terms:t.visibleTerms,absent}));
}
