import test from 'node:test';
import assert from 'node:assert/strict';
import {createPrivateSupportClient} from '../src/lib/privateSupportClient.ts';
import {createSupportRecovery,supportSlotVersion} from '../src/lib/privateSupportRecovery.ts';

const scope={gateway:'test-gateway',calendar:682n,principal:'customer-a'};
const id='12345678-1234-4123-8123-123456789abc';
const id2='22345678-1234-4123-8123-123456789abc';
const report='private report: stack trace';
const wire={submissionId:8n,requirementId:[99n],kind:{bug:null},createdAt:123n,status:[]};
// Atomic store contract fake. Real IndexedDB browser concurrency remains a
// separate acceptance gate; this exercises the recovery state machine.
function memory(){
  const rows=new Map();
  return {rows,async read(key){return structuredClone(rows.get(key)??null)},async compareAndSet(key,expected,next){
    if(supportSlotVersion(rows.get(key)??null)!==expected)return false;
    rows.set(key,structuredClone(next));return true;
  }};
}
const bind=(actor,store,s=scope)=>createSupportRecovery(createPrivateSupportClient(actor,s,async()=>{}),store);

test('durable reservation precedes network; reload retains exact retry ID without plaintext',async()=>{
  const store=memory(),calls=[];
  const actor={async submitPrivateSupport(arg){calls.push(arg);assert.equal([...store.rows.values()][0].requestId,id);return calls.length===1?{err:'uncertain'}:{ok:wire}}};
  const a=bind(actor,store);
  await a.reserveNew(null,'bug',report,id);
  assert.equal(calls.length,0);
  assert.equal(JSON.stringify([...store.rows.values()]).includes(report),false);
  assert.equal((await a.send(id,'bug',report)).confirmed,false);
  const b=bind(actor,store);
  assert.equal((await b.read()).requestId,id);
  await assert.rejects(b.send(id,'bug',report+' '));
  await assert.rejects(b.reserveNew(null,'bug',report,id2));
  const result=await b.send(id,'bug',report);
  assert.equal(result.confirmed,true);assert.equal(result.localReceiptSaved,true);
  assert.deepEqual(calls[0],calls[1]);
  assert.equal((await b.read()).phase,'confirmed');
});
test('competing tabs cannot reserve distinct reports from the same observed version',async()=>{
  const store=memory(),actor={};
  const a=bind(actor,store),b=bind(actor,store);
  const results=await Promise.allSettled([a.reserveNew(null,'bug',report,id),b.reserveNew(null,'bug','other',id2)]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(store.rows.size,1);
  const slot=await a.read();
  await assert.rejects(b.reserveNew(supportSlotVersion(slot),'bug','other',id2));
});
test('confirmed receipt must be observed before explicit new report; stale tab denied',async()=>{
  const store=memory(),actor={async submitPrivateSupport(){return {ok:wire}}};
  const a=bind(actor,store),b=bind(actor,store);
  await a.reserveNew(null,'bug',report,id);
  await a.send(id,'bug',report);
  await assert.rejects(b.reserveNew(null,'bug','second',id2));
  const version=supportSlotVersion(await a.read());
  await a.reserveNew(version,'bug','second',id2);
  await assert.rejects(b.reserveNew(version,'bug','stale',id));
  await assert.rejects(b.send(id,'bug',report));
});
test('scope isolation for account, calendar and gateway',async()=>{
  const store=memory(),a=bind({},store);
  await a.reserveNew(null,'bug',report,id);
  for(const other of [{...scope,principal:'customer-b'},{...scope,calendar:1n},{...scope,gateway:'other'}]){
    const b=bind({},store,other);assert.equal(await b.read(),null);
    await assert.rejects(b.send(id,'bug',report));
  }
});
test('storage failure before reservation means no send; failure after remote receipt stays recoverable',async()=>{
  const store=memory();let writes=0,calls=0;
  const wrapped={read:store.read,async compareAndSet(...args){writes++;if(writes===1||writes===3)throw Error('quota');return store.compareAndSet(...args)}};
  const a=bind({async submitPrivateSupport(){calls++;return {ok:wire}}},wrapped);
  await assert.rejects(a.reserveNew(null,'bug',report,id));
  await assert.rejects(a.send(id,'bug',report));assert.equal(calls,0);
  await a.reserveNew(null,'bug',report,id);
  const result=await a.send(id,'bug',report);
  assert.equal(result.confirmed,true);assert.equal(result.localReceiptSaved,false);
  assert.equal((await a.read()).phase,'pending');
  assert.equal((await a.send(id,'bug',report)).localReceiptSaved,true);
  assert.equal(calls,2);
});
test('recover confirmed server reference without raw report, reject unrelated or unbound candidates',async()=>{
  const store=memory();
  let bound=false;
  let listed=false,statusCalls=0;
  const row={id:8n,calendar:682n,clientRequestId:'private-support-v1:'+id,requirementId:[],createdAt:123n};
  const a=bind({
    async getMyExternalSubmissions(){return {ok:{items:listed?[row]:[{...row,clientRequestId:'private-support-v1:'+id2}],nextCursor:listed?[]:[8n]}}},
    async getMyPrivateSupportStatus(){statusCalls++;return {ok:{...wire,requirementId:bound?[99n]:[],status:bound?[{draft:null}]:[]}}}
  },store);
  await a.reserveNew(null,'bug',report,id);
  await assert.rejects(a.recover(id2));
  const missing=await a.recover(id);
  assert.equal(missing.confirmed,false);assert.equal(missing.nextCursor,8n);assert.equal(statusCalls,0);
  listed=true;
  assert.equal((await a.recover(id,8n)).confirmed,false);
  bound=true;
  const result=await a.recover(id);
  assert.equal(result.confirmed,true);assert.equal(result.reference.requirementId,99n);
  assert.equal((await a.read()).phase,'confirmed');
});
test('concurrent exact sends share ID and cannot overwrite newer reservation',async()=>{
  const store=memory();let resolveSlow,calls=[];
  const a=bind({async submitPrivateSupport(arg){calls.push(arg);if(calls.length===1)return new Promise(resolve=>{resolveSlow=resolve});return {ok:wire}}},store);
  await a.reserveNew(null,'bug',report,id);
  const slow=a.send(id,'bug',report);
  while(!resolveSlow)await new Promise(resolve=>setImmediate(resolve));
  assert.equal((await a.send(id,'bug',report)).localReceiptSaved,true);
  await a.reserveNew(supportSlotVersion(await a.read()),'bug','next',id2);
  resolveSlow({ok:wire});
  assert.equal((await slow).localReceiptSaved,false);
  assert.equal((await a.read()).requestId,id2);
  assert.deepEqual(calls[0],calls[1]);
});
