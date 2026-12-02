import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createFlutterForgeMcpServer } from '../mcp.js';

test('MCP bridge discovers tools and forwards authorized requests to the fixed project', async () => {
 const requests: Array<{url: string; init?: RequestInit}> = [];
 const server = createFlutterForgeMcpServer({ baseUrl: 'http://127.0.0.1:8787', projectId: 'project one', token: 'test-token', request: async (url, init) => {
  requests.push({url: String(url), init}); return new Response(JSON.stringify({ status: 'idle' }), {status: 200});
 } });
 const client = new Client({name: 'test', version:'1'});
 const [a,b] = InMemoryTransport.createLinkedPair();
 try {
  await server.connect(a); await client.connect(b);
  const {tools} = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['flutterforge_capabilities','flutterforge_plan','flutterforge_status']);
  const result = await client.callTool({name:'flutterforge_status', arguments:{}});
  assert.equal(result.isError, false);
  assert.match(requests[0].url, /project%20one\/state$/);
  assert.equal((requests[0].init?.headers as Record<string,string>).Authorization, 'Bearer test-token');
  await client.callTool({name:'flutterforge_plan', arguments:{prompt:'Build a timetable'}});
  assert.equal(requests[1].init?.method, 'POST');
  assert.match(String(requests[1].init?.body), /timetable/);
 } finally { await client.close(); await server.close(); }
});
test('build tool is opt-in and HTTP failures remain tool errors', async () => {
 const server = createFlutterForgeMcpServer({baseUrl:'http://localhost:8787', projectId:'one', token:'token', allowBuild:true, request:async () => new Response(JSON.stringify({error:'Unauthorized'}), {status:401})});
 const client = new Client({name:'test',version:'1'}); const [a,b]=InMemoryTransport.createLinkedPair();
 try {
  await server.connect(a); await client.connect(b);
  assert.ok((await client.listTools()).tools.some(tool=>tool.name==='flutterforge_build'));
  assert.equal((await client.callTool({name:'flutterforge_build', arguments:{prompt:'Build'}})).isError,true);
 } finally {await client.close();await server.close();}
});
