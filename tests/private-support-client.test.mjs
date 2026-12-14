import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateSupportClient,prepareSupportReport} from '../src/lib/privateSupportClient.ts';
const scope={gateway:'fixture-gateway',calendar:682n,principal:'fixture-a'};
const requestId='12345678-1234-4123-8123-123456789abc';
const report=prepareSupportReport(scope,'bug',' exact report ',requestId);
const receipt={submissionId:8n,requirementId:[900719925474099312345n],kind:{bug:null},createdAt:123n,status:[]};
const bind=(actor,identity=async()=>{})=>createPrivateSupportClient(actor,scope,identity);
test('immutable exact request, no implicit retry or fallback on unknown or explicit rejection',async()=>{
  let calls=[];
  const client=bind({submitPrivateSupport:async arg=>{calls.push(arg);if(calls.length===1)throw Error('network secret');if(calls.length===2)return {err:'private details'};return {ok:receipt};}});
  let first=await client.submit(report);
  assert.equal(first.confirmed,false);assert.equal(calls.length,1);
  let second=await client.submit(first.retry);
  assert.equal(second.confirmed,false);assert.equal(calls.length,2);
  let third=await client.submit(second.retry);
  assert.equal(third.confirmed,true);assert.equal(third.reference.requirementId,receipt.requirementId[0]);
  assert.deepEqual(calls,Array(3).fill({calendar:682n,clientRequestId:requestId,kind:{bug:null},message:' exact report '}));
  assert.equal(Object.isFrozen(first.retry),true);
});
test('account or calendar mismatch, invalid message and IDs deny before request',async()=>{
  let calls=0;const client=bind({submitPrivateSupport:async()=>{calls++;return {ok:receipt};}});
  await assert.rejects(client.submit({...report,scope:{...scope,principal:'fixture-b'}}));
  await assert.rejects(client.submit({...report,scope:{...scope,calendar:1n}}));
  for(const [kind,message,id] of [['bug',' ',requestId],['bug','x'.repeat(2001),requestId],['general','ok','not-a-uuid'],['other','ok',requestId]])assert.throws(()=>prepareSupportReport(scope,kind,message,id));
  assert.equal(calls,0);
});
test('wrong or incomplete receipt remains uncertain, no automatic retries',async()=>{
  for(const changed of [{kind:{feature:null}},{submissionId:0n},{requirementId:[]},{status:[{draft:null}]}]){
    let calls=0;const client=bind({submitPrivateSupport:async()=>{calls++;return {ok:{...receipt,...changed}};}});
    assert.equal((await client.submit(report)).confirmed,false);assert.equal(calls,1);
  }
});
test('status matches reference and preserves exact large identifiers',async()=>{
  const client=bind({submitPrivateSupport:async()=>({ok:receipt}),getMyPrivateSupportStatus:async()=>({ok:{...receipt,status:[{sourcing:null}]}})});
  const ref=(await client.submit(report)).reference;
  assert.equal((await client.status(ref)).state,'sourcing');
  await assert.rejects(client.status({...ref,submissionId:9n}));
  await assert.rejects(client.status({...ref,requirementId:12n}));
});
test('caller-only list returns minimal candidates, preserves cursor across filtered pages',async()=>{
  const row={id:8n,calendar:682n,clientRequestId:'private-support-v1:'+requestId,requirementId:[],createdAt:123n,contact:{note:'secret'}};
  const client=bind({getMyExternalSubmissions:async()=>({ok:{items:[row,{...row,id:7n,calendar:1n},{...row,id:6n,clientRequestId:'legacy'}],nextCursor:[6n]}})});
  const result=await client.list(null,3);
  assert.equal(result.items.length,1);assert.equal(result.nextCursor,6n);
  assert.equal(result.items[0].requestId,requestId);assert.equal('contact' in result.items[0],false);
  await assert.rejects(client.list(6n,3));
});
test('identity check before every read and write; changed identity after submit is uncertain',async()=>{
  let calls=0;const client=bind({submitPrivateSupport:async()=>{calls++;return {ok:receipt};}},async()=>{if(calls)throw Error('changed');});
  assert.equal((await client.submit(report)).confirmed,false);
  await assert.rejects(client.submit(report));assert.equal(calls,1);
});
