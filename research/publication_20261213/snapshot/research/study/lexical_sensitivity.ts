import {compileSpec} from '../../server/platform/generation/spec/compiler.js';
import {emitProject} from '../../server/platform/generation/emit/index.js';
import {readFileSync} from 'node:fs';
const tasks=JSON.parse(readFileSync('research/bench/tasks.json','utf8')).tasks;
for(const t of tasks) for(const arm of ['full','name']) {
 const prompt=arm==='full'?t.prompt:'Build a Flutter application called '+t.appName+'.';
 const packageName=t.appName.replace(/[^A-Za-z0-9]+/g,'_').toLowerCase()+'_bench';
 const files=emitProject(compileSpec({prompt,appName:t.appName,packageName}));
 const code=files.filter(x=>x.path.startsWith('lib/')&&x.path.endsWith('.dart')).map(x=>x.content).join('\n');
 // Literal app-name/package removal only: not a Dart lexer or semantic metric.
 const stripped=code.split(t.appName).join('').split(packageName).join('').toLowerCase();
 const terms=t.visibleTerms.map((s:string)=>s.toLowerCase());
 console.log(JSON.stringify({id:t.id,family:t.family,tier:t.tier,arm,raw:terms.every((s:string)=>code.toLowerCase().includes(s)),without_app_identity:terms.every((s:string)=>stripped.includes(s)),removed_terms:terms.filter((s:string)=>code.toLowerCase().includes(s)&&!stripped.includes(s))}));
}
