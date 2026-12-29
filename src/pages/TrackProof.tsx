import { useEffect, useRef, useState } from 'react';
import { Actor } from '@dfinity/agent';
import { useGlobalContext } from '../components/Store';

const issuer = import.meta.env.VITE_TRACKS_AUTH_ORIGIN;
const verifier = import.meta.env.VITE_TRACKS_VERIFIER_ID;

export default function TrackProof() {
  const {state} = useGlobalContext();
  const current = useRef(state);
  current.current = state;
  const [message, setMessage] = useState('');
  const busy = useRef(false);
  const parent = window.opener;
  const nonce = location.hash.slice(1);
  const enabled = issuer && verifier && /^https:\/\/[a-z0-9.-]+$/.test(issuer)
    && parent && window.self === window.top && /^[A-Za-z0-9_-]{43}$/.test(nonce);
  const send = (kind:string, fields:Record<string,string>={}) =>
    parent.postMessage({kind,nonce,...fields},issuer);
  useEffect(()=>{
    if(!enabled) return;
    let active=true;
    async function receive(event: MessageEvent) {
      if(event.origin!==issuer || event.source!==parent || event.data?.nonce!==nonce ||
         event.data.kind!=='tracks.challenge' || !busy.current || !active)return;
      const id=event.data.transactionId;
      if(typeof id!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(id))return;
      window.removeEventListener('message',receive);
      try {
        const actor=Actor.createActor<{proveIdentity:(bytes:Uint8Array)=>Promise<{ok:null}|{err:string}>}>(
          ({IDL})=>IDL.Service({proveIdentity:IDL.Func([IDL.Vec(IDL.Nat8)],[IDL.Variant({ok:IDL.Null,err:IDL.Text})],[])}),
          {agent:state.agent,canisterId:verifier});
        if(!state.isAuthed || current.current.authRevision!==state.authRevision ||
           (await state.agent.getPrincipal()).toText()!==state.principal?.toText() || !active)throw Error();
        const result=await actor.proveIdentity(Uint8Array.from(atob(id.replace(/-/g,'+').replace(/_/g,'/')+'='),c=>c.charCodeAt(0)));
        if(!active||!busy.current)return;
        if(!('ok' in result)||current.current.authRevision!==state.authRevision)throw Error();
        busy.current=false;send('tracks.proved',{transactionId:id});
        setMessage('Account verified. Return to ICEAuth.');
      }catch{if(active){send('tracks.cancel');setMessage('Verification failed. Restart from ICEAuth.');}}
    }
    window.addEventListener('message',receive);
    return ()=>{active=false;window.removeEventListener('message',receive);
      if(busy.current){busy.current=false;send('tracks.cancel');}};
  },[state.authRevision,state.agent,state.isAuthed,enabled]);
  if(!enabled)return <p>Start this request from ICEAuth.</p>;
  const owner=state.principal?.toText();
  return <main style={{maxWidth:520,margin:'3rem auto',padding:24,overflowWrap:'anywhere'}}>
    <h1>Verify your AllTracks account</h1>
    <p>{state.isAuthed ? owner : 'Sign in to AllTracks to continue.'}</p>
    <p>Confirm this account with {issuer}. You will review track access separately.</p>
    <button disabled={!state.isAuthed||!owner||!!message} onClick={()=>{
      if(!owner||busy.current)return;
      busy.current=true;setMessage('Verifying…');send('tracks.owner',{owner});
    }}>Verify account</button>
    <button onClick={()=>{busy.current=false;send('tracks.cancel');window.close();}}>Cancel</button>
    <p role="status">{message}</p>
  </main>;
}
