import { prepareSupportReport, type SupportScope, type SupportKind, type SupportReference, type createPrivateSupportClient } from './privateSupportClient.ts';

type Client = ReturnType<typeof createPrivateSupportClient>;
type Pending = Readonly<{phase:'pending';requestId:string;kind:SupportKind;fingerprint:string;reservedAt:number}>;
type Confirmed = Readonly<{phase:'confirmed';requestId:string;kind:SupportKind;reference:SupportReference;reservedAt:number}>;
export type SupportSlot = Pending | Confirmed;

// Implementations MUST compare and replace in one durable transaction.
// Never use localStorage read-modify-write or an in-memory fallback.
export interface SupportSlotStore {
  read(key:string):Promise<SupportSlot|null>;
  compareAndSet(key:string,expected:string|null,next:SupportSlot):Promise<boolean>;
}

const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const kinds=['general','feature','bug'];
const keyOf=(scope:SupportScope)=>JSON.stringify([scope.gateway,scope.calendar.toString(),scope.principal]);
export const supportSlotVersion=(slot:SupportSlot|null)=>slot===null?null:slot.phase+':'+slot.requestId;
function sameScope(a:SupportScope,b:SupportScope){return keyOf(a)===keyOf(b);}
function validRef(ref:SupportReference,scope:SupportScope,id:string){
  return !!ref&&sameScope(ref.scope,scope)&&ref.requestId===id&&typeof ref.submissionId==='bigint'&&ref.submissionId>0n&&typeof ref.requirementId==='bigint'&&ref.requirementId>0n&&typeof ref.createdAt==='bigint';
}
function validateSlot(slot:SupportSlot|null,scope:SupportScope):SupportSlot|null {
  if(slot===null)return null;
  if(!slot||!idPattern.test(slot.requestId)||!kinds.includes(slot.kind)||!Number.isSafeInteger(slot.reservedAt)||slot.reservedAt<0)throw new Error('Invalid saved support reference');
  if(slot.phase==='pending'&&/^[a-f0-9]{64}$/.test(slot.fingerprint))return Object.freeze({phase:'pending',requestId:slot.requestId,kind:slot.kind,fingerprint:slot.fingerprint,reservedAt:slot.reservedAt});
  if(slot.phase==='confirmed'&&validRef(slot.reference,scope,slot.requestId))return Object.freeze({phase:'confirmed',requestId:slot.requestId,kind:slot.kind,reference:Object.freeze({...slot.reference,scope:Object.freeze({...scope})}),reservedAt:slot.reservedAt});
  throw new Error('Invalid saved support reference');
}
async function fingerprint(requestId:string,kind:SupportKind,message:string){
  // UUID-salted digest detects changed text after reload, not encryption.
  // Low-entropy messages can still be guessed by someone with device access.
  const bytes=new TextEncoder().encode(JSON.stringify([requestId,kind,message]));
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
}
export function createSupportRecovery(client:Client,store:SupportSlotStore) {
  const scope=client.scope,key=keyOf(scope);
  const read=async()=>validateSlot(await store.read(key),scope);
  async function confirm(pending:Pending,reference:SupportReference) {
    if(!validRef(reference,scope,pending.requestId))throw new Error('Support receipt mismatch');
    const next:Confirmed={phase:'confirmed',requestId:pending.requestId,kind:pending.kind,reservedAt:pending.reservedAt,reference};
    try{
      if(await store.compareAndSet(key,supportSlotVersion(pending),next))return true;
      const current=await read();
      // Another tab may have committed the same receipt. Never overwrite a
      // newer report or silently clear an unresolved operation.
      return current?.phase==='confirmed'&&current.requestId===pending.requestId&&current.reference.submissionId===reference.submissionId&&current.reference.requirementId===reference.requirementId&&current.reference.createdAt===reference.createdAt;
    }catch{return false;}
  }
  return {
    read,
    /** Explicit NEW report only; use the version observed before the user
     * confirms a new report. Concurrent tabs cannot allocate two live IDs.
     * Pending slots cannot be replaced or abandoned by this API.
     */
    async reserveNew(expected:string|null,kind:SupportKind,message:string,requestId=crypto.randomUUID()){
      const before=await read();
      if(supportSlotVersion(before)!==expected||before?.phase==='pending')throw new Error('Existing support request needs recovery first');
      if(before?.requestId===requestId)throw new Error('New report requires a new request ID');
      const operation=prepareSupportReport(scope,kind,message,requestId);
      const pending:Pending={phase:'pending',requestId,kind,fingerprint:await fingerprint(requestId,kind,message),reservedAt:Date.now()};
      if(!await store.compareAndSet(key,expected,pending))throw new Error('Support request changed in another tab');
      return operation; // No network call until durable reservation commits.
    },
    /** Re-enter the exact report after reload. No raw message is persisted. */
    async send(requestId:string,kind:SupportKind,message:string){
      const pending=await read();
      if(pending?.phase!=='pending'||pending.requestId!==requestId)throw new Error('No matching pending support request');
      const operation=prepareSupportReport(scope,kind,message,requestId);
      if(pending.kind!==kind||pending.fingerprint!==await fingerprint(requestId,kind,message))throw new Error('Re-enter the original report exactly');
      const result=await client.submit(operation);
      if(result.confirmed===false)return {confirmed:false as const,requestId};
      return {confirmed:true as const,reference:result.reference,localReceiptSaved:await confirm(pending,result.reference)};
    },
    /** A caller-scoped server list candidate may recover a bound receipt
     * without re-entering the report. A missing row is never proof of failure.
     */
    async recover(requestId:string,cursor:bigint|null=null){
      const pending=await read();
      if(pending?.phase!=='pending'||requestId!==pending.requestId)throw new Error('No matching pending support request');
      // The status API does not echo clientRequestId. Never trust a reference
      // supplied by a UI or local storage as proof of the request-ID binding.
      const page=await client.list(cursor,100);
      const matches=page.items.filter(row=>row.requestId===requestId);
      if(matches.length>1)throw new Error('Ambiguous support request reference');
      const candidate=matches[0];
      if(!candidate)return {confirmed:false as const,requestId,nextCursor:page.nextCursor};
      const actual=await client.status(candidate);
      if(actual.kind!==pending.kind)throw new Error('Support receipt mismatch');
      if(actual.reference.requirementId===null||actual.state===null)return {confirmed:false as const,requestId,nextCursor:null};
      return {confirmed:true as const,reference:actual.reference,localReceiptSaved:await confirm(pending,actual.reference)};
    }
  };
}
