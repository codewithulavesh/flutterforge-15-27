import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FlutterVisualEditor } from '../../server/platform/visualEditor/service.js';
import { EngineerPreview } from '../../server/platform/engine/preview.js';
import { createSandboxRunner } from '../../server/platform/sandbox/index.js';
await fs.mkdir(path.resolve('.flutterforge/visual-acceptance'), { recursive: true });
const root = await fs.mkdtemp(path.resolve('.flutterforge/visual-acceptance/project-'));
const worker = await createSandboxRunner({workspaceRoot:root,mode:'docker',requireIsolation:true,network:'bridge',limits:{memoryMb:2048,cpuCores:2,pidsLimit:256}});
const run = async(argv:string[])=>{const r=await worker.runner.run({argv,cwd:root,timeoutMs:600000});console.log(JSON.stringify({command:argv,exit:r.exitCode,stdout:r.stdout,stderr:r.stderr}));if(r.exitCode!==0)throw Error('command failed');};
const preview = new EngineerPreview('visual-acceptance',root);
try {
await run(['flutter','create','--platforms=web','--project-name=visual_acceptance','.']);
await fs.writeFile(path.join(root,'lib/main.dart'),"import 'package:flutter/material.dart';\nvoid main() => runApp(const MaterialApp(home: Scaffold(body: Center(child: Text('Hello world', style: TextStyle(color: Color(0xFF123456)))))));\n");
const service=new FlutterVisualEditor({projectRoot:root,sandbox:worker.runner,publish:build=>preview.publish(build)});
const session=await service.start('http://localhost:5173'); console.log(JSON.stringify({stage:'session',...session}));
const edit=await service.apply({sessionId:session.sessionId,expectedRevision:session.revision,widgetId:session.widgets[0].id,property:'text',value:'Visual edit verified'});console.log(JSON.stringify({stage:'edit',...edit}));
const undo=await service.undo({sessionId:session.sessionId,expectedRevision:edit.revision});console.log(JSON.stringify({stage:'undo',...undo}));
const redo=await service.redo({sessionId:session.sessionId,expectedRevision:undo.revision});console.log(JSON.stringify({stage:'redo',...redo}));
const response=await fetch(redo.previewUrl);if(!response.ok)throw Error('preview failed');console.log('PASS real Dart parse, Flutter build, text edit, undo/redo and preview HTTP');
}finally{preview.close();await worker.runner.dispose?.();console.log(`Retained ${root}`)}
