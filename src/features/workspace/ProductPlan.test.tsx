import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { ProductPlan } from './ProductPlan';
const { request, session }=vi.hoisted(()=>({request:vi.fn(),session:{state:{status:'idle'},refresh:vi.fn()}}));
vi.mock('@/agent/engineClient',()=>({engineerRequest:request}));
vi.mock('./useEngineerSession',()=>({useEngineerSession:()=>session}));
afterEach(()=>{cleanup();request.mockReset();});
const spec={title:'Campus',objective:'Organize coursework',screens:['Timetable'],designSystem:{palette:'Indigo',typography:'Readable sans',spacing:'8px scale',components:'Task rows'},acceptanceChecks:['Add assignment'],milestones:[{title:'Plan',deliverable:'Assignment creation',acceptanceChecks:['Saved assignment appears']}]};
it('keeps a dirty draft paired to its original revision instead of silently overwriting newer edits',async()=>{
 let reads=0;
 request.mockImplementation(async(_id,_operation,body)=>body ? {spec:body.spec,revision:2,milestones:[]} : {spec,revision:++reads===1?1:7,milestones:[]});
 const user=userEvent.setup();const view=render(<ProductPlan projectId="p"/>);
 await user.type(await screen.findByLabelText('Product name'),' planner');
 session.state={status:'completed'};view.rerender(<ProductPlan projectId="p"/>);
 await user.click(screen.getByRole('button',{name:'Save specification'}));
 await waitFor(()=>expect(request).toHaveBeenCalledWith('p','spec',expect.objectContaining({expectedRevision:1,spec:expect.objectContaining({title:'Campus planner'})})));
});
