import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AgentCapabilities } from './AgentCapabilities';
const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('@/agent/engineClient', () => ({ engineerRequest: request }));
afterEach(() => {cleanup();request.mockReset();});
describe('project capabilities', () => {
 it('imports and persists an enabled custom skill', async () => {
  request.mockResolvedValueOnce({revision:0,skills:[],servers:[]}).mockImplementation(async (_id,_op,body)=>({...body,revision:1}));
  const user=userEvent.setup(); render(<AgentCapabilities projectId="p" section="skills" />);
  await user.type(await screen.findByLabelText('Name'), 'Flutter standards');
  await user.type(screen.getByLabelText('Instructions'), 'Use accessible controls.');
  await user.click(screen.getByRole('button',{name:'Save skill'}));
  await waitFor(()=>expect(request).toHaveBeenLastCalledWith('p','capabilities',expect.objectContaining({skills:[expect.objectContaining({name:'Flutter standards',enabled:true,instructions:'Use accessible controls.'})]}),expect.any(AbortSignal)));
  expect(await screen.findByText('Flutter standards')).toBeTruthy();
 });
 it('shows saved servers as unverified until a real discovery result arrives', async () => {
  request.mockResolvedValueOnce({revision:1,skills:[],servers:[{id:'s',name:'Design',url:'https://tools.example/mcp',enabled:true,tokenEnv:''}]}).mockResolvedValueOnce({name:'Design',checkedAt:new Date().toISOString(),tools:[{name:'read_design',description:'Read a design',inputSchema:{type:'object'}}]});
  render(<AgentCapabilities projectId="p" section="mcp" />);
  expect(await screen.findByText(/connection not verified/)).toBeTruthy();
  await userEvent.click(screen.getByRole('button',{name:'Test connection'}));
  expect(await screen.findByText('read_design')).toBeTruthy();
  expect(request).toHaveBeenLastCalledWith('p','mcp-test',{serverId:'s'},expect.any(AbortSignal));
 });
 it('retains a failed save draft and displays the error', async () => {
  request.mockResolvedValueOnce({revision:0,skills:[],servers:[]}).mockRejectedValueOnce(new Error('Connection unavailable'));
  const user=userEvent.setup(); render(<AgentCapabilities projectId="p" section="skills" />);
  await user.type(await screen.findByLabelText('Name'),'My skill');await user.type(screen.getByLabelText('Instructions'),'Keep this draft');
  await user.click(screen.getByRole('button',{name:'Save skill'}));
  expect((await screen.findByRole('alert')).textContent).toContain('Connection unavailable');
  expect((screen.getByLabelText('Instructions') as HTMLTextAreaElement).value).toBe('Keep this draft');
 });
});
