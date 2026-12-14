import { Actor, type HttpAgent } from '@dfinity/agent';
import { IDL } from '@dfinity/candid';
import { Principal } from '@dfinity/principal';
import { createPrivateSupportClient, type PrivateSupportActor } from './privateSupportClient.ts';

/** Exact narrow interface pinned to ICEvent/icevent_service#412.
 * The existing caller-scoped list is deliberately decoded as a Candid record
 * projection: no message, contact, requester, attributes or private notes.
 */
export const privateSupportIdl: IDL.InterfaceFactory = ({IDL}) => {
  const Kind=IDL.Variant({general:IDL.Null,feature:IDL.Null,bug:IDL.Null});
  const State=IDL.Variant({draft:IDL.Null,open:IDL.Null,sourcing:IDL.Null,quoted:IDL.Null,selected:IDL.Null,reserved:IDL.Null,fulfilled:IDL.Null,cancelled:IDL.Null});
  const Status=IDL.Record({submissionId:IDL.Nat,requirementId:IDL.Opt(IDL.Nat),kind:Kind,createdAt:IDL.Int,status:IDL.Opt(State)});
  const Input=IDL.Record({calendar:IDL.Nat,clientRequestId:IDL.Text,kind:Kind,message:IDL.Text});
  const Page=IDL.Record({cursor:IDL.Opt(IDL.Nat),limit:IDL.Nat});
  const Reference=IDL.Record({id:IDL.Nat,calendar:IDL.Nat,clientRequestId:IDL.Text,requirementId:IDL.Opt(IDL.Nat),createdAt:IDL.Int});
  const List=IDL.Record({items:IDL.Vec(Reference),nextCursor:IDL.Opt(IDL.Nat)});
  return IDL.Service({
    submitPrivateSupport:IDL.Func([Input],[IDL.Variant({ok:Status,err:IDL.Text})],[]),
    getMyPrivateSupportStatus:IDL.Func([IDL.Nat],[IDL.Variant({ok:Status,err:IDL.Text})],[]),
    getMyExternalSubmissions:IDL.Func([Page],[IDL.Variant({ok:List,err:IDL.Text})],['query'])
  });
};
/** No default Gateway, calendar, anonymous actor, or default host.
 * This SDK is not wired into FeedbackModal until backend E2E is verified.
 */
export async function bindPrivateSupportClient(agent:HttpAgent,expectedPrincipal:string,config:{enabled:boolean;gateway:string;calendar:string}) {
  if(config.enabled!==true) throw new Error('Private support pilot disabled');
  const gateway=Principal.fromText(config.gateway);
  const subject=Principal.fromText(expectedPrincipal);
  if(gateway.isAnonymous()||gateway.toText()==='aaaaa-aa'||subject.isAnonymous()||gateway.toText()!==config.gateway||subject.toText()!==expectedPrincipal) throw new Error('Invalid support identity or target');
  if(!/^[1-9][0-9]{0,19}$/.test(config.calendar)||BigInt(config.calendar)>18446744073709551615n) throw new Error('Invalid support calendar');
  const assertIdentity=async()=>{if((await agent.getPrincipal()).toText()!==subject.toText())throw new Error('Support account changed');};
  await assertIdentity();
  const actor=Actor.createActor<PrivateSupportActor>(privateSupportIdl,{agent,canisterId:gateway});
  return createPrivateSupportClient(actor,{gateway:gateway.toText(),calendar:BigInt(config.calendar),principal:subject.toText()},assertIdentity);
}
