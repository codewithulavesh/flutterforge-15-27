import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { withMcp } from '../platform/connectors/mcpClient.js';

test('external MCP initializes, discovers tools, and invokes a tool over HTTP', async () => {
 const server = new McpServer({name:'test-tools',version:'1'});
 server.registerTool('echo', {inputSchema:{message:z.string()}}, async ({message}) => ({content:[{type:'text',text:message}]}));
 const transport = new StreamableHTTPServerTransport({sessionIdGenerator:()=>randomUUID(),enableJsonResponse:true});
 await server.connect(transport);
 const http = createServer((req,res) => {void transport.handleRequest(req,res).catch(()=>{res.statusCode=500;res.end();});});
 await new Promise<void>(resolve=>http.listen(0,'127.0.0.1',resolve));
 const address=http.address(); assert.ok(address && typeof address==='object');
 const origin=`http://127.0.0.1:${address.port}`;
 const previous=process.env.FLUTTERFORGE_MCP_ALLOWED_ORIGINS;process.env.FLUTTERFORGE_MCP_ALLOWED_ORIGINS=origin;
 try {
  await withMcp({id:randomUUID(),name:'Test',url:origin+'/mcp',tokenEnv:'',enabled:true},async(client,signal)=>{
   assert.equal(client.getServerVersion()?.name,'test-tools');
   assert.equal((await client.listTools({}, {signal})).tools[0].name,'echo');
   const result=await client.callTool({name:'echo',arguments:{message:'hello FlutterForge'}},undefined,{signal});
   assert.deepEqual(result.content,[{type:'text',text:'hello FlutterForge'}]);
  });
 } finally {
  if(previous===undefined)delete process.env.FLUTTERFORGE_MCP_ALLOWED_ORIGINS;else process.env.FLUTTERFORGE_MCP_ALLOWED_ORIGINS=previous;
  await server.close();http.closeAllConnections();await new Promise<void>(resolve=>http.close(()=>resolve()));
 }
});
