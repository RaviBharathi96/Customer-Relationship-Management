import {test} from 'node:test';
import assert from 'node:assert/strict';
import {boundedJson} from '../lib/request-security.js';
const request=(body,headers={})=>new Request('https://crm.example.test/api/desktop',{method:'POST',body,headers,duplex:'half'});
test('bounded JSON accepts valid UTF-8 input but rejects invalid JSON and encoding',async()=>{
 assert.deepEqual(await boundedJson(request('{"name":"Kinlo ✓"}')),{name:'Kinlo ✓'});
 for(const body of ['{',new Uint8Array([0xff])]) await assert.rejects(boundedJson(request(body)),e=>e.status===400);
 await assert.rejects(boundedJson(request('{}',{'content-encoding':'gzip'})),e=>e.status===415);
});
test('bounded JSON rejects oversized Content-Length and oversized chunked bodies',async()=>{
 await assert.rejects(boundedJson(request('{}',{'content-length':'999999'})),e=>e.status===413);
 let cancelled=false;
 const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(1024));},cancel(){cancelled=true;}});
 await assert.rejects(boundedJson(request(stream),2048),e=>e.status===413);
 assert.equal(cancelled,true);
 // A forged small header cannot bypass the actual-byte limit.
 await assert.rejects(boundedJson(request(' '.repeat(3000),{'content-length':'2'}),2048),e=>e.status===413);
});
