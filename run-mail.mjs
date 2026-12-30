// Resolve mailbox addresses per message. A Run can change coordinators.
// Do not bind an entire Run to the first chat that happened to use a worker.
export const sessionId=s=>typeof s==='string'&&s.match(/^orca_session_id:([\w-]{1,160})$/)?.[1]
const runId=s=>typeof s==='string'&&s.match(/^run:(run_[\w-]{1,152})$/)?.[1]
const validRun=id=>id&&id!=='run_unbound'&&id!=='run_legacy_local'&&runId('run:'+id)===id
export const runArgs=id=>['orchestration','inbox','--run',id,'--full','--limit','120']
export const validId=id=>typeof id==='string'&&/^msg_[\w-]{1,160}$/.test(id)
const kinds=['handoff','status','reply','question','answer','escalation']
export function requestOf(m){
  try{
    const p=typeof m.payload==='string'?JSON.parse(m.payload):m.payload
    const a=p?.botAnswer?.requestId,b=p?.requestId
    if(validId(a)&&validId(b)&&a!==b)return 'conflict'
    return validId(a)?a:validId(b)?b:''
  }catch{return ''}
}
// Keep only the address and ordering evidence; never cache subjects or bodies.
export function runEnvelope(m,at){
  const sender=runId(m?.from_handle),run=sender||runId(m?.to_handle)
  const peer=sessionId(sender?m.to_handle:m?.from_handle)
  if(!validRun(run)||!peer||!validId(m.id)||!kinds.includes(m.type)||!at)return null
  return {id:m.id,run,side:sender?'from':'to',peer,type:m.type,at,seq:Number(m.sequence)||0,
    thread:validId(m.thread_id)?m.thread_id:'',request:requestOf(m),
    pane:sender&&typeof m.sender_pane_key==='string'?m.sender_pane_key:'',
    invalid:!!(m.run_id&&m.run_id!==run&&m.run_id!=='run_unbound')}
}
const before=(a,b)=>a.at<b.at||a.at===b.at&&(!a.seq||!b.seq||a.seq<=b.seq)
const other=(e,id)=>e.from===id?e.to:e.to===id?e.from:''
function direct(e,id,side){
  const {type,at,seq,thread,request}=e
  return {id:e.id,from:side==='from'?id:e.peer,to:side==='from'?e.peer:id,type,at,seq,thread,request}
}
export function resolveRuns({mail,raw,chats,roots,agents,meta,workers,errors}){
  const ids=new Set(chats.map(c=>c.id)),rootIds=new Set(roots.map(x=>x.chat.id))
  const panes=new Map()
  for(const [id,a] of agents)if(a.paneKey)panes.set(a.paneKey,panes.has(a.paneKey)?null:id)
  const index=new Map(),answers=new Map(),unresolved=[]
  function remember(e){
    const prior=index.get(e.id)
    if(prior===null||prior&&(prior.from!==e.from||prior.to!==e.to||prior.type!==e.type||prior.at!==e.at))index.set(e.id,null)
    else index.set(e.id,e)
    const parent=e.request||e.thread
    if(parent&&e.type!=='handoff'){
      if(!answers.has(parent))answers.set(parent,[])
      answers.get(parent).push(e)
    }
  }
  for(const e of mail)remember(e)
  const unique=new Map(),conflicts=new Set()
  for(const m of raw){
    if(!ids.has(m.peer))continue
    if(unique.has(m.id)&&JSON.stringify(unique.get(m.id))!==JSON.stringify(m))conflicts.add(m.id)
    unique.set(m.id,m)
  }
  // Use the current coordinator only when generation 1 covers the message
  // from creation. After takeover, historical messages require their own proof.
  for(const m of [...unique.values()].sort((a,b)=>a.at-b.at||a.seq-b.seq)){
    const proof=new Map()
    const add=(id,kind)=>{if(id&&!proof.has(id))proof.set(id,kind)}
    const prior=index.get(m.id)
    const same=prior&&prior.run===m.run&&prior.side===m.side&&prior.type===m.type&&
      prior.at===m.at&&prior.seq===m.seq&&prior.thread===m.thread&&prior.request===m.request&&
      prior[m.side==='from'?'to':'from']===m.peer
    let bad=m.invalid||conflicts.has(m.id)||m.request==='conflict'||index.has(m.id)&&!same
    if(same)add(prior[m.side],prior.proof)
    if(m.pane)add(panes.get(m.pane),'senderPane')
    const ref=m.request||m.thread,parent=index.get(ref)
    if(parent&&before(parent,m)){
      const peer=other(parent,m.peer)
      // A new handoff can continue an existing thread only in the same direction.
      if(peer&&(m.type!=='handoff'||parent.type==='handoff'&&parent[m.side]===peer))add(peer,'thread')
    }
    if(m.type==='handoff'){
      for(const answer of answers.get(m.id)||[]){
        if(!index.get(answer.id)||!before(m,answer)||answer[m.side]!==m.peer)continue
        if(answer.thread&&answer.request&&answer.thread!==answer.request)continue
        add(other(answer,m.peer),'receipt')
      }
    }
    const r=meta.get(m.run)
    if(r&&r.id===m.run&&!r.legacy&&r.consumer_generation===1&&r.start&&r.start<=m.at+999){
      const owner=sessionId(r.coordinator_handle)
      if(owner)add(owner,'coordinator')
      // Structured chat Runs can expose a null handle. Require the matching
      // item link AND immutable dispatch origin AND the original generation.
      if(!r.coordinator_handle)for(const w of workers){
        if(w.runId!==m.run||w.parent||w.generation!==1||!w.originUid)continue
        const item=roots.find(t=>t.uid===w.originUid&&t.links?.some(l=>l.kind==='dispatch'&&l.ref===w.dispatchId))
        if(item&&(item.chat.id===w.creator||item.chat.id===m.peer))add(w.creator,'linkedDispatch')
      }
    }
    const [endpoint]=proof.keys()
    if(!bad&&proof.size===1&&ids.has(endpoint)&&endpoint!==m.peer&&rootIds.has(endpoint)!==rootIds.has(m.peer)){
      const edge={...direct(m,endpoint,m.side),run:m.run,side:m.side,proof:proof.get(endpoint)}
      if(!same){mail.push(edge);remember(edge)}
      continue
    }
    // Unresolved records can restrict a route, never create one. In
    // particular a Worker status must not become a workflow transition.
    if(m.type!=='handoff'&&!same)continue
    const candidates=new Set([...proof.keys()].filter(id=>rootIds.has(id)))
    if(rootIds.has(m.peer))candidates.add(m.peer)
    for(const e of mail)if(e.type==='handoff'&&e.to===m.peer&&rootIds.has(e.from))candidates.add(e.from)
    for(const root of candidates)unresolved.push({root,child:m.peer===root?'':m.peer,id:m.id,run:m.run,at:m.at,seq:m.seq,
      code:bad||proof.size>1?'runConflict':'runUnknown'})
    if(!candidates.size)errors.add(m.run)
  }
  return unresolved
}

// Scans are scoped to observed Bot mailboxes and their known dispatches.
// Do not use orchestration check (it would consume pending messages).
export function runReader(){
  const cache=new Map()
  let roster
  return async function collect({mail,inboxes,run,mapLimit,full,workers=[],roots,chats,agents,warnings}){
    const raw=[...inboxes.values()].flatMap(e=>e.runRows||[])
    const active=new Set(raw.map(m=>m.run))
    const rootIds=new Set(roots.map(t=>t.chat.id))
    // A handoff addressed TO a coordinator may be absent from every chat
    // inbox. Discover only Runs explicitly coordinated by a known Bot chat.
    // Do not read unrelated mailboxes or keep Run objectives.
    const managed=new Set(chats.filter(c=>!c.home&&!c.shared&&!c.groupId&&!c.people?.length).map(c=>c.id))
    const stamp=JSON.stringify([...inboxes].map(([id,e])=>[id,e.stamp]).sort())
    if(!roster||full||roster.stamp!==stamp||Date.now()-roster.at>90000){
      try{
        const result=await run(['orchestration','run-list','--limit','100','--full'])
        if(Array.isArray(result?.runs))roster={stamp,at:Date.now(),runs:result.runs
          .filter(r=>validRun(r?.id)&&managed.has(sessionId(r.coordinator_handle)))
          .map(r=>({id:r.id,chat:sessionId(r.coordinator_handle)}))}
      }catch{} // Message-based discovery also works on older hosts.
    }
    for(const m of mail)if(validRun(m.run))active.add(m.run)
    for(const w of workers)if(validRun(w.runId)&&!w.parent&&(rootIds.has(w.creator)||
      w.originUid&&roots.some(t=>t.uid===w.originUid&&t.links?.some(l=>l.kind==='dispatch'&&l.ref===w.dispatchId))))
      active.add(w.runId)
    for(const r of roster?.runs||[])if(managed.has(r.chat))active.add(r.id)
    for(const id of cache.keys())if(!active.has(id))cache.delete(id)
    const meta=new Map(),errors=new Set()
    const targets=[...active].sort((a,b)=>(cache.get(a)?.at||0)-(cache.get(b)?.at||0)).slice(0,16)
    if(active.size>targets.length)warnings.push('关联的编排运行超过本轮查询上限，请在诊断中核对。')
    await mapLimit(targets,3,async id=>{
      let box=cache.get(id)
      const latest=raw.filter(m=>m.run===id).map(m=>m.id).sort().join(',')
      const recent=workers.some(w=>w.runId===id&&!['done','stop','cancel'].includes(w.state))
      const ttl=recent||latest?18000:90000
      try{
        if(!box||full||box.latest!==latest||box.stamp!==stamp||Date.now()-box.at>ttl){
          const data=await run(runArgs(id))
          if(!Array.isArray(data?.messages))throw Error('missing messages')
          const rows=data.messages.map(m=>runEnvelope(m,Number(m?.created_at)||Date.parse(m?.created_at)))
            .filter(m=>m&&m.run===id)
          box={at:Date.now(),latest,stamp,rows,partial:!!(data.truncated||data.nextCursor||data.messages.length>=120)}
          cache.set(id,box)
        }
        raw.push(...box.rows)
        if(box.partial)errors.add(id)
      }catch{errors.add(id)}
      // A pinned ID/address is immutable. Recheck Run ownership for new
      // handoffs, not every 30 seconds for settled mail.
      if(!raw.some(m=>m.run===id&&m.type==='handoff'&&!mail.some(e=>e.id===m.id&&e.run===id)))return
      try{
        const data=await run(['orchestration','run-show','--id',id,'--full'])
        const r=data?.run
        if(r?.id===id)meta.set(id,{...r,start:Number(r.created_at)||Date.parse(r.created_at)})
      }catch{} // Existing message and thread proofs remain independently valid.
    })
    const unresolved=resolveRuns({mail,raw,chats,roots,agents,meta,workers,errors})
    for(const e of mail)if(e.run&&errors.has(e.run)){
      const root=rootIds.has(e.from)?e.from:e.to
      unresolved.push({root,child:other(e,root),id:e.id,run:e.run,at:e.at,seq:e.seq,code:'runGap'})
    }
    if(errors.size)warnings.push('部分编排运行的消息无法完整核对，已保留可确认的派发记录。')
    return unresolved
  }
}
