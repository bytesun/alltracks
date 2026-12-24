import { useEffect, useRef, useState } from 'react';
import type { HttpAgent } from '@dfinity/agent';
import { bindPrivateSupportClient } from '../lib/privateSupportActor';
import { createSupportRecovery, supportSlotVersion, type SupportSlot } from '../lib/privateSupportRecovery';
import { createIndexedSupportSlotStore } from '../lib/privateSupportSlotStore';
import type { SupportKind, RequirementState, SupportReference } from '../lib/privateSupportClient';

type Client=Awaited<ReturnType<typeof bindPrivateSupportClient>>;
type Recovery=ReturnType<typeof createSupportRecovery>;
type Props={agent:HttpAgent;principal:string;config:{enabled:boolean;gateway:string;calendar:string};onClose:()=>void};
const kindLabels:Record<SupportKind,string>={general:'General feedback',feature:'Feature request',bug:'Bug report'};
const stateLabels:Record<RequirementState,string>={draft:'Submitted',open:'Open',sourcing:'Sourcing',quoted:'Quoted',selected:'Selected',reserved:'Reserved',fulfilled:'Fulfilled',cancelled:'Cancelled'};
type Row={reference:SupportReference;kind:SupportKind;state:RequirementState|null};
export function PrivateSupportPanel({agent,principal,config,onClose}:Props){
  const [session,setSession]=useState<{client:Client;recovery:Recovery}|null>(null);
  const [slot,setSlot]=useState<SupportSlot|null>(null);
  const [kind,setKind]=useState<SupportKind>('general');
  const [message,setMessage]=useState('');
  const [notice,setNotice]=useState('Opening support…');
  const [busy,setBusy]=useState(false);
  const [ready,setReady]=useState(false);
  const [tab,setTab]=useState<'report'|'history'>('report');
  const [rows,setRows]=useState<Row[]>([]);
  const [historyLoaded,setHistoryLoaded]=useState(false);
  const [historyCursor,setHistoryCursor]=useState<bigint|null>(null);
  const [recoveryCursor,setRecoveryCursor]=useState<bigint|null>(null);
  const locked=useRef(false);
  const alive=useRef(false);
  useEffect(()=>{
    alive.current=true;
    let active=true;
    (async()=>{
      try{
        const client=await bindPrivateSupportClient(agent,principal,config);
        const recovery=createSupportRecovery(client,createIndexedSupportSlotStore());
        const saved=await recovery.read();
        if(!active)return;
        setSession({client,recovery});setSlot(saved);setKind(saved?.kind??'general');
        setReady(true);setNotice(saved?.phase==='pending'?'An earlier request is not confirmed. Recover or re-enter the exact original report.':'');
      }catch{if(active)setNotice('Private support is unavailable. No report was sent.');}
    })();
    return ()=>{active=false;alive.current=false;};
  },[agent,principal,config.enabled,config.gateway,config.calendar]);

  async function run(work:()=>Promise<void>){
    if(!session||locked.current)return;
    locked.current=true;setBusy(true);setNotice('');
    try{await work();}
    catch{if(alive.current)setNotice('Action could not be confirmed. Refresh the saved request before retrying. No automatic fallback.');}
    finally{locked.current=false;if(alive.current)setBusy(false);}
  }
  async function refreshSlot(keepRequestId?:string){
    if(!session)return;
    const next=await session.recovery.read();
    if(!alive.current)return;
    if(supportSlotVersion(next)!==supportSlotVersion(slot)){if(next?.phase!=='pending'||next.requestId!==keepRequestId)setMessage('');setRecoveryCursor(null);}
    setSlot(next);setKind(next?.kind??'general');setReady(true);
  }
  async function submit(){
    if(!session||!ready||!message.trim()||Array.from(message).length>2000)return;
    await run(async()=>{
      const saved=slot;
      const operation=saved?.phase==='pending'
        ? {requestId:saved.requestId,kind:saved.kind,message}
        : await session.recovery.reserveNew(supportSlotVersion(saved),kind,message);
      if(!alive.current)return;
      // Show durable pending before transport; if it fails, don't allocate again.
      setSlot(await session.recovery.read());
      if(!alive.current)return;
      const result=await session.recovery.send(operation.requestId,operation.kind,operation.message);
      if(!alive.current)return;
      await refreshSlot(operation.requestId);
      if(!alive.current)return;
      if(result.confirmed){
        setMessage('');
        setNotice(result.localReceiptSaved?'Report submitted. Reference #'+result.reference.submissionId.toString(): 'Report confirmed remotely; local receipt not saved. Recover the same request before sending another.');
      }else setNotice('Submission is not confirmed. Retry the exact same report or check for its receipt.');
    });
  }
  async function recover(){
    if(!session||slot?.phase!=='pending')return;
    const id=slot.requestId;
    await run(async()=>{
      const result=await session.recovery.recover(id,recoveryCursor);
      if(!alive.current)return;
      if(result.confirmed){
        await refreshSlot();
        if(!alive.current)return;
        setMessage('');setRecoveryCursor(null);
        setNotice(result.localReceiptSaved?'Original report recovered.':'Report found remotely; local receipt not saved. Retry recovery.');
      }else{
        setRecoveryCursor(result.nextCursor);
        setNotice(result.nextCursor!==null?'Not found on this page. Check the next page.':'Not confirmed yet. A missing receipt does not prove failure. Retry the exact original report.');
      }
    });
  }
  async function history(more=false){
    if(!session)return;
    await run(async()=>{
      if(!more){setRows([]);setHistoryLoaded(false);setHistoryCursor(null);}
      const page=await session.client.list(more?historyCursor:null,10);
      // Show only canonical status results, not unverified legacy list rows.
      const verified:Row[]=[];
      let unavailable=0;
      for(const reference of page.items){
        if(!alive.current)return;
        try{verified.push(await session.client.status(reference));}
        catch{unavailable++;}
      }
      if(!alive.current)return;
      setRows(old=>more?[...old,...verified.filter(r=>!old.some(x=>x.reference.submissionId===r.reference.submissionId))]:verified);
      setHistoryCursor(page.nextCursor);setHistoryLoaded(true);
      if(unavailable)setNotice(unavailable+' request status record(s) unavailable. Refresh to try again.');
    });
  }
  return <div className="modal-overlay"><div className="modal-content private-support-modal" role="dialog" aria-modal="true" aria-labelledby="private-support-title">
    <div className="feedback-form">
      <div className="support-heading"><h2 id="private-support-title">Customer support</h2><button type="button" disabled={busy} onClick={onClose} aria-label="Close support">×</button></div>
      <p className="support-muted">Private support pilot · signed-in account only</p>
      <div className="support-tabs"><button type="button" disabled={busy} aria-pressed={tab==='report'} onClick={()=>setTab('report')}>Send feedback</button><button type="button" disabled={busy} aria-pressed={tab==='history'} onClick={()=>setTab('history')}>My support requests</button></div>
      {notice&&<p role="status" className="support-notice">{notice}</p>}
      {tab==='report'?<>
        {slot?.phase==='pending'&&<div className="support-pending"><strong>Pending request</strong><small>{slot.requestId}</small><button type="button" disabled={busy||!ready} onClick={recover}>{recoveryCursor===null?'Check for receipt':'Check next page'}</button><p>Re-enter the original report exactly if it has not been confirmed.</p></div>}
        {slot?.phase==='confirmed'&&<p className="support-muted">Last confirmed request #{slot.reference.submissionId.toString()}. You may submit a new report.</p>}
        <label>Feedback type<select className="feedback-type-select" value={slot?.phase==='pending'?slot.kind:kind} disabled={!ready||busy||slot?.phase==='pending'} onChange={e=>setKind(e.target.value as SupportKind)}>{Object.entries(kindLabels).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
        <label>Report<textarea className="feedback-message" value={message} disabled={!ready||busy} onChange={e=>setMessage(e.target.value)} placeholder={slot?.phase==='pending'?'Exact original report':'Describe the issue'}/></label>
        <small>{Array.from(message).length}/2000 characters. Do not include passwords or recovery phrases. Report text is not saved locally.</small>
        <button type="button" className="feedback-submit" disabled={!ready||busy||!message.trim()||Array.from(message).length>2000} onClick={submit}>{slot?.phase==='pending'?'Retry original report':'Submit new report'}</button>
        <button type="button" disabled={busy||!session} onClick={()=>run(()=>refreshSlot())}>Refresh saved request</button>
      </>:<>
        <button type="button" disabled={!session||busy} onClick={()=>history()}>Refresh requests</button>
        {!historyLoaded&&<p className="support-muted">Load your requests on demand.</p>}
        {historyLoaded&&rows.length===0&&<p className="support-muted">No verified requests on this page.</p>}
        {rows.map(row=><article className="support-request" key={row.reference.submissionId.toString()}>
          <strong>#{row.reference.submissionId.toString()} · {kindLabels[row.kind]}</strong>
          <span>{row.state===null?'Awaiting confirmation':stateLabels[row.state]}</span>
          {row.reference.requirementId!==null&&<small>Requirement #{row.reference.requirementId.toString()}</small>}
        </article>)}
        {historyCursor!==null&&<button type="button" disabled={busy} onClick={()=>history(true)}>Load more</button>}
        {historyLoaded&&<p className="support-muted">Status reflects the Requirement lifecycle, not an estimate of work completed.</p>}
      </>}
    </div>
  </div></div>;
}
