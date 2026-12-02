import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { reviewProduct } from '../../platform/engine/productReview.js';
import { sourceRevision } from '../../platform/engine/sourceRevision.js';
import type { EngineerVerification } from '../../platform/engine/types.js';
import { productSpecSchema } from '../../platform/engine/productSpec.js';

test('product review reports no-op controls without claiming behavior or visual verification', async () => {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ff-product-review-'));
 try {
  await fs.mkdir(path.join(root,'lib'));await fs.mkdir(path.join(root,'test'));
  await fs.writeFile(path.join(root,'lib/main.dart'),'Widget build() => ElevatedButton(onPressed: () {}, child: Text("Save"));');
  await fs.writeFile(path.join(root,'test/app_test.dart'),'// test presence is not behavioral proof');
  const report=await reviewProduct(root);
  assert.equal(report.compilation,'not_verified');
  assert.equal(report.blockers.length,1);
  assert.match(report.blockers[0].message,/empty implementation/);
  assert.deepEqual(report.testFiles,['test/app_test.dart']);
  assert.equal(report.behavior,'requires_review');assert.equal(report.visual,'requires_review');
  assert.ok(report.nextActions.some(action=>action.includes('primary journey')));
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('command evidence is only attributed to its exact source revision', async () => {
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'ff-review-revision-'));
 try {
  await fs.mkdir(path.join(root,'lib'));await fs.writeFile(path.join(root,'lib/main.dart'),'void main() {}');
  const verification={passed:true,sourceRevision:await sourceRevision(root)} as EngineerVerification;
  assert.equal((await reviewProduct(root,verification)).compilation,'passed');
  await fs.writeFile(path.join(root,'lib/main.dart'),'void main() { print("changed"); }');
  assert.equal((await reviewProduct(root,verification)).compilation,'not_verified');
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('design briefs remain backward compatible and enforce concrete bounded fields', () => {
 const spec={title:'Campus',objective:'Organize coursework',screens:['Timetable'],designSystem:{palette:'Indigo',typography:'Readable sans',spacing:'8px scale',components:'Task rows'},acceptanceChecks:['Add an assignment'],milestones:[{title:'Plan',deliverable:'Assignment creation',acceptanceChecks:['Saved assignment appears']}]};
 assert.equal(productSpecSchema.safeParse(spec).success,true);
 const designBrief={audience:'University students',primaryJourney:['Open timetable → add assignment → see deadline'],visualDirection:'Calm editorial layout with a compact weekly grid',contentStrategy:'Clearly marked example coursework',responsiveBehavior:'Desktop week grid; phone day list',accessibility:'Keyboard-operable forms with visible focus',states:['No assignments: explain how to add one'],assumptions:['Local-only storage'],nonGoals:['University single sign-on']};
 assert.deepEqual(productSpecSchema.parse({...spec,designBrief}).designBrief,designBrief);
 assert.equal(productSpecSchema.safeParse({...spec,designBrief:{...designBrief,audience:''}}).success,false);
});


test('design tools persist a revisioned contract and isolate project context', async () => {
 const { Database } = await import('../../platform/storage/database.js');
 const { PLATFORM_MIGRATIONS } = await import('../../platform/storage/schema.js');
 const { specTables } = await import('../../platform/engine/productSpec.js');
 const { productTools } = await import('../../platform/engine/tools/product.js');
 const db=await Database.open({file:':memory:'});
 try {
  await db.migrate(PLATFORM_MIGRATIONS);db.exec(specTables);
  const tools=productTools(db);const context={threadId:'project-a'} as any;
  const spec={title:'Campus',objective:'Plan coursework',screens:['Weekly timetable'],designSystem:{palette:'Indigo',typography:'Readable sans',spacing:'8px scale',components:'Task rows'},acceptanceChecks:['Add assignment'],milestones:[{title:'Timetable',deliverable:'Assignment creation',acceptanceChecks:['Saved assignment appears']}]};
  const saved=await tools.find(tool=>tool.name==='save_product_spec')!.invoke({expectedRevision:0,spec},context);
  assert.equal(JSON.parse(saved.content).revision,1);
  const read=tools.find(tool=>tool.name==='read_product_spec')!;
  assert.equal(JSON.parse((await read.invoke({},context)).content).spec.title,'Campus');
  assert.equal(JSON.parse((await read.invoke({},{threadId:'project-b'} as any)).content).spec,null);
  await assert.rejects(tools.find(tool=>tool.name==='save_product_spec')!.invoke({expectedRevision:0,spec},context),/changed/);
 }finally{await db.close();}
});
