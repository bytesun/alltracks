// Prepared client contract only. No production caller or legacy fallback.
export type SupportKind = 'general' | 'feature' | 'bug';
export type RequirementState = 'draft' | 'open' | 'sourcing' | 'quoted' | 'selected' | 'reserved' | 'fulfilled' | 'cancelled';
type Variant<T extends string> = { [K in T]: Record<K, null> }[T];
type Opt<T> = [] | [T];
type Result<T> = { ok: T } | { err: string };
export type SupportScope = Readonly<{ gateway: string; calendar: bigint; principal: string }>;
export type SupportReference = Readonly<{ scope: SupportScope; requestId: string; submissionId: bigint; requirementId: bigint | null; createdAt: bigint }>;
export type PreparedSupport = Readonly<{ scope: SupportScope; requestId: string; kind: SupportKind; message: string }>;
type WireStatus = { submissionId: bigint; requirementId: Opt<bigint>; kind: Variant<SupportKind>; createdAt: bigint; status: Opt<Variant<RequirementState>> };
type WireRow = { id: bigint; calendar: bigint; clientRequestId: string; requirementId: Opt<bigint>; createdAt: bigint };
export interface PrivateSupportActor {
  submitPrivateSupport(input: { calendar: bigint; clientRequestId: string; kind: Variant<SupportKind>; message: string }): Promise<Result<WireStatus>>;
  getMyPrivateSupportStatus(id: bigint): Promise<Result<WireStatus>>;
  getMyExternalSubmissions(page: { cursor: Opt<bigint>; limit: bigint }): Promise<Result<{items: WireRow[]; nextCursor: Opt<bigint>}>>;
}
const kinds = ['general','feature','bug'] as const;
const states = ['draft','open','sourcing','quoted','selected','reserved','fulfilled','cancelled'] as const;
const prefix = 'private-support-v1:';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
function positive(value: unknown): bigint {
  if (typeof value !== 'bigint' || value <= 0n) throw new Error('Invalid support identifier');
  return value;
}
function option<T>(value: Opt<T>): T | null {
  if (!Array.isArray(value) || value.length > 1) throw new Error('Invalid support response');
  return value.length ? value[0] : null;
}
function variant<T extends string>(value: unknown, allowed: readonly T[]): T {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid support response');
  const keys=Object.keys(value);
  if (keys.length!==1 || !allowed.includes(keys[0] as T) || (value as Record<string,unknown>)[keys[0]]!==null) throw new Error('Invalid support response');
  return keys[0] as T;
}
function freezeScope(scope: SupportScope): SupportScope {
  if (!scope.gateway || !scope.principal || scope.principal==='2vxsx-fae' || scope.gateway==='2vxsx-fae' || scope.gateway==='aaaaa-aa') throw new Error('Authenticated support scope required');
  positive(scope.calendar);
  if (scope.calendar > 18446744073709551615n) throw new Error('Invalid support calendar');
  return Object.freeze({...scope});
}
function sameScope(a: SupportScope,b: SupportScope): boolean {
  return a.gateway===b.gateway && a.calendar===b.calendar && a.principal===b.principal;
}
function validateRequestId(id:string) {
  if (typeof id!=='string' || !uuid.test(id)) throw new Error('Invalid support request ID');
}
function validateMessage(kind:SupportKind,message:string) {
  if (!kinds.includes(kind) || typeof message!=='string' || !message.trim() || Array.from(message).length>2000) throw new Error('Enter a support report of 1–2000 characters');
}
/** No message is trimmed, transformed or persisted. Caller must preserve the same
 * immutable operation across uncertain results, including the same request ID.
 * On reload a requester can recover its ID from the paginated reference list.
 */
export function prepareSupportReport(scope:SupportScope,kind:SupportKind,message:string,requestId:string): PreparedSupport {
  validateRequestId(requestId);validateMessage(kind,message);
  return Object.freeze({scope:freezeScope(scope),requestId,kind,message});
}
function requireOk<T>(result:Result<T>):T {
  if (!result || !('ok' in result)) throw new Error('Support service did not confirm the operation');
  return result.ok;
}
function reference(scope:SupportScope,requestId:string,row:WireStatus):SupportReference {
  const id=positive(row.submissionId),rid=option(row.requirementId);
  if (typeof row.createdAt!=='bigint') throw new Error('Invalid support response');
  return Object.freeze({scope,requestId,submissionId:id,requirementId:rid===null?null:positive(rid),createdAt:row.createdAt});
}
export function createPrivateSupportClient(actor:PrivateSupportActor,scope:SupportScope,assertIdentity:()=>Promise<void>) {
  const bound=freezeScope(scope);
  function checkScope(other:SupportScope) {if (!sameScope(bound,other)) throw new Error('Support request belongs to another account or configuration');}
  return {
    scope:bound,
    async submit(prepared:PreparedSupport):Promise<{confirmed:true;reference:SupportReference}|{confirmed:false;retry:PreparedSupport}> {
      checkScope(prepared.scope);
      const operation=prepareSupportReport(bound,prepared.kind,prepared.message,prepared.requestId);
      await assertIdentity();
      try {
        const result=requireOk(await actor.submitPrivateSupport({calendar:bound.calendar,clientRequestId:operation.requestId,kind:{[operation.kind]:null} as Variant<SupportKind>,message:operation.message}));
        await assertIdentity();
        if (variant(result.kind,kinds)!==operation.kind || option(result.status)!==null) throw new Error('Support receipt mismatch');
        const ref=reference(bound,operation.requestId,result);
        if (ref.requirementId===null) throw new Error('Support receipt not bound');
        return {confirmed:true,reference:ref};
      } catch {
        // Even explicit backend errors may follow a durable reservation.
        // Never allocate a new ID, fallback to legacy Todo or retry automatically.
        return {confirmed:false,retry:operation};
      }
    },
    async status(ref:SupportReference):Promise<{reference:SupportReference;kind:SupportKind;state:RequirementState|null}> {
      checkScope(ref.scope);validateRequestId(ref.requestId);positive(ref.submissionId);
      await assertIdentity();
      const result=requireOk(await actor.getMyPrivateSupportStatus(ref.submissionId));
      await assertIdentity();
      const next=reference(bound,ref.requestId,result);
      if(next.submissionId!==ref.submissionId || next.createdAt!==ref.createdAt || (ref.requirementId!==null&&next.requirementId!==ref.requirementId)) throw new Error('Support status mismatch');
      const state=option(result.status);
      return {reference:next,kind:variant(result.kind,kinds),state:state===null?null:variant(state,states)};
    },
    async list(cursor:bigint|null=null,limit=20):Promise<{items:SupportReference[];nextCursor:bigint|null}> {
      if(!Number.isInteger(limit)||limit<1||limit>100) throw new Error('Invalid page limit');
      if(cursor!==null) positive(cursor);
      await assertIdentity();
      const page=requireOk(await actor.getMyExternalSubmissions({cursor:cursor===null?[]:[cursor],limit:BigInt(limit)}));
      await assertIdentity();
      if(!Array.isArray(page.items)||page.items.length>limit) throw new Error('Invalid support page');
      const items:SupportReference[]=[];
      for(const row of page.items) {
        if(row.calendar!==bound.calendar||typeof row.clientRequestId!=='string'||!row.clientRequestId.startsWith(prefix)) continue;
        const requestId=row.clientRequestId.slice(prefix.length);
        if(!uuid.test(requestId))continue;
        // This is a candidate only. Gateway status performs canonical support
        // validation. Do not infer status or access from the legacy prefix.
        items.push(reference(bound,requestId,{submissionId:row.id,requirementId:row.requirementId,createdAt:row.createdAt,kind:{general:null},status:[]}));
      }
      const nextCursor=option(page.nextCursor);
      if(nextCursor!==null && (positive(nextCursor)<=0n || (cursor!==null&&nextCursor>=cursor))) throw new Error('Invalid support cursor');
      return {items,nextCursor};
    }
  };
}
