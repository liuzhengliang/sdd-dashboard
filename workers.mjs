// Local Orca dispatch metadata only. A chat title, workflow text, worktree,
// terminal state or worker name cannot establish ownership or success.
const id=(s,prefix)=>typeof s==='string'&&s.startsWith(prefix)&&/^[\w-]{1,160}$/.test(s)&&s.length>prefix.length
const session=s=>id(s,'')?s:''
const stamp=v=>{
  // dispatch-show returns UTC SQLite timestamps, inbox uses ISO 8601.
  if(typeof v==='number')return Number.isFinite(v)&&v>0?v:0
  if(typeof v!=='string')return 0
  return Date.parse(/^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(v)?v.replace(' ','T')+'Z':v)||0
}

const failed=['failed','failure','error','timed_out','timeout','abandoned','lost']
const cancelled=['cancelled','canceled','stopped','revoked']
const succeeded=['succeeded','success','completed','done']
const running=['starting','started','running','active','working','in_progress','dispatched','launching','setting_up']
const waiting=['waiting','waiting_for_input','waiting_for_approval','permission','needs_you','blocked']
export function workerStatus(w){
  const p=w.projection||{},values=[p.outcome,w.dispatchStatus,w.workerState,p.stage?.worker,p.stage?.dispatch]
  const has=list=>values.some(v=>list.includes(v))
  if(has(failed))return 'stop'
  if(has(cancelled))return 'cancel'
  if(has(succeeded))return 'done'
  if(has(waiting)||w.observation?.agentWait||p.attention?.categories?.some?.(k=>waiting.includes(k))||
     waiting.includes(p.stage?.activity))return 'wait'
  if(['dead','exited','lost'].includes(p.liveness?.verdict))return 'unknown'
  const queued=['queued','pending','scheduled','created']
  if(queued.includes(w.workerState))return 'queued'
  if(has(running)||p.stage?.activity==='working')return 'run'
  if(has(queued))return 'queued'
  return 'unknown'
}

// worker-list is authoritative on every refresh. dispatch-show is indexed by
// task, so a later retry may already own that task. Never transfer its identity.
function identity(w,d){
  if(d?.id!==w.dispatchId||d.task_id!==w.taskId||d.run_id!==w.runId)return
  const creator=session(d.creator_orca_session_id)
  const parent=d.creator_dispatch_id||''
  if(parent&&!id(parent,'ctx_')||!creator&&!parent)return
  const at=stamp(d.dispatched_at||d.created_at)
  if(!at)return
  return {creator,parent,at,generation:d.consumer_generation||0,
    originUid:typeof d.origin_ref==='string'?d.origin_ref.match(/^bot-item:([\w-]{1,160})$/)?.[1]||'':'',
    workerChat:session(d.assignee_orca_session_id),
    message:d.for_message_id||'',retry:d.retry_of_dispatch_id||'',endedAt:stamp(d.completed_at)}
}

export function createWorkerTracker(run,mapLimit){
  const cache=new Map()
  return async function read(){
    const list=new Map(),invalid=new Set(),seen=new Set(),start=Date.now()
    let cursor='',partial=false
    for(let page=0;page<6;page++){
      let response
      try{
        response=await run(['orchestration','worker-list','--full','--limit','100',...(cursor?['--cursor',cursor]:[])])
        if(!Array.isArray(response?.workers))throw Error()
      }catch{partial=true;break}
      for(const w of response.workers){
        if(w?.projection?.role==='unsupervised'||w?.workerState==='unsupervised')continue
        if(!id(w?.dispatchId,'ctx_')||!id(w.taskId,'task_')||!id(w.runId,'run_')){partial=true;continue}
        const key=w.dispatchId,prev=list.get(key)
        if(prev&&(prev.taskId!==w.taskId||prev.runId!==w.runId)||
           ['dispatchId','taskId','runId'].some(k=>w.projection?.[k]!=null&&w.projection[k]!==w[k])){
          invalid.add(key);partial=true;continue
        }
        list.set(key,w)
      }
      cursor=response.page?.nextCursor||response.nextCursor
      if(!cursor){if(response.page?.hasMore||response.truncated)partial=true;break}
      if(typeof cursor!=='string'||seen.has(cursor)||page===5||Date.now()-start>5000){partial=true;break}
      seen.add(cursor)
    }
    if(!partial)for(const key of cache.keys())if(!list.has(key))cache.delete(key)
    const lookup=new Map()
    const rows=await mapLimit([...list.values()],4,async w=>{
      const {dispatchId,taskId,runId}=w
      if(invalid.has(dispatchId))return
      const state=workerStatus(w)
      const old=cache.get(dispatchId)
      if(old&&(old.taskId!==taskId||old.runId!==runId)){partial=true;return}
      let meta=old
      const settled=['done','stop','cancel'].includes(state)
      if(!meta||settled&&!meta.settled){
        if(Date.now()-start>6500){partial=true;if(!meta)return}
        else try{
          if(!lookup.has(taskId))lookup.set(taskId,run(['orchestration','dispatch-show','--task',taskId]))
          const data=await lookup.get(taskId),found=identity(w,data?.dispatch)
          if(found){
            if(old&&(old.creator!==found.creator||old.parent!==found.parent||old.at!==found.at)){partial=true;return}
            meta={...found,taskId,runId,settled}
            cache.set(dispatchId,meta)
          }else if(!old){partial=true;return}
        }catch{partial=true;if(!old)return}
      }
      return {...meta,dispatchId,state}
    })
    return {rows:rows.filter(Boolean),partial}
  }
}

const stateOrder=['wait','run','queued','stop','cancel','unknown','done']
function attach(holder,group,standalone){
  if(!group.length)return
  group.sort((a,b)=>a.at-b.at||a.dispatchId.localeCompare(b.dispatchId))
  const replaced=new Set(group.filter(w=>w.retry).map(w=>w.retry))
  // Keep history visible. A previous answer or attempt cannot resolve a new dispatch.
  const current=group.filter(w=>!replaced.has(w.dispatchId)&&
    (!holder.lastSent||w.rootAt+999>=holder.lastSent))
  const workerState=stateOrder.find(s=>current.some(w=>w.state===s))
  const workerCount=group.length
  holder.workerCount=workerCount
  if(workerState)holder.workerState=workerState
  holder.workers=group.slice(-80).map(w=>({
    dispatchId:w.dispatchId,taskId:w.taskId,state:w.state,startedAt:w.at,endedAt:w.endedAt,
    depth:w.depth,...(w.parent&&{parentId:w.parent}),...(replaced.has(w.dispatchId)&&{replaced:true})
  }))
  if(!workerState||workerState==='unknown'&&holder.state==='run'||holder.replyAt||(!standalone&&['wait','interrupted','stop','cancel','replied','done'].includes(holder.state)))return
  if(standalone&&['wait','stop','cancel','interrupted'].includes(holder.state))return
  holder.state=workerState==='done'?'review':workerState==='queued'?'run':workerState
  holder.reason='worker'
}

// A nested worker inherits its root dispatch's round even if it starts later.
// Resolve only unambiguous, private Bot sessions. Neither timestamps nor a
// worktree alone can connect a Worker to a Bot or a requirement.
export function attachWorkers(rows,workers,chats){
  const byChat=new Map(),byId=new Map(workers.map(w=>[w.dispatchId,w])),groups=new Map()
  const privateChats=new Map()
  for(const c of chats)privateChats.set(c.id,privateChats.has(c.id)||c.shared||c.groupId||c.people?.length?null:c)
  function add(chat,row,node,start,end){
    if(!chat||!privateChats.get(chat))return
    if(!byChat.has(chat))byChat.set(chat,[])
    byChat.get(chat).push({row,node,start,end})
  }
  for(const row of rows){
    const {t,item}=row
    const chat=privateChats.get(t.chatId)
    if(!chat||chat.bot!==t.owner||t.shared||item?.shared||item?.groupId||item?.people?.length||item?.chat?.gone||
      (item?.chat?.id&&item.chat.id!==t.chatId)||(item?.owner?.botId&&chat.botId&&chat.botId!==item.owner.botId))continue
    const end=stamp(item?.closedAt)||Infinity
    if(!t.single)add(t.chatId,row,null,stamp(item?.createdAt),end)
    if(t.uncertain)continue
    for(const [index,n] of t.nodes.entries()){
      if(!t.single&&!n.verified)continue
      add(n.chat,row,n,t.single?stamp(item?.createdAt):n.startedAt,Math.min(end,t.nodes[index+1]?.startedAt||Infinity))
    }
  }
  for(const w of workers){
    let root=w,valid=true,depth=1
    const seen=new Set([w.dispatchId])
    while(root.parent){
      const p=byId.get(root.parent)
      if(!p||seen.has(p.dispatchId)||root.runId!==p.runId||root.at+999<p.at||
        (root.creator&&p.workerChat&&root.creator!==p.workerChat)){valid=false;break}
      seen.add(p.dispatchId);depth++;root=p
    }
    if(!valid)continue
    const options=byChat.get(root.creator)||[]
    if(!options.length)continue
    // An independently tracked sub-item keeps its Workers. A parent can
    // also show one only if Orca names the exact handoff in this round.
    const own=options.filter(x=>x.row.t.single)
    const parent=options.filter(x=>x.node?.independent)
    const split=own.length===1&&parent.length+1===options.length&&parent.length&&
      parent.every(x=>x.row===parent[0].row)
    if(!split&&options.some(x=>x.row!==options[0].row))continue
    const matches=options.filter(({node,start,end})=>root.at+999>=start&&root.at<end&&
      (!node?.independent||root.message)&&
      (!root.message||!node||!node.verified||node.threadIds.includes(root.message)))
    if(!split&&matches.length!==1)continue
    for(const {node,row} of matches){
      if(node?.independent&&matches.filter(x=>x.node?.independent).length!==1)continue
      const holder=node||row
      if(!groups.has(holder))groups.set(holder,[])
      groups.get(holder).push({...w,depth,rootAt:root.at})
    }
  }
  for(const row of rows){
    const {t}=row
    if(groups.has(row)){
      const root={}
      attach(root,groups.get(row),true)
      row.workers=root.workers
      t.workerCount=root.workerCount
      if(root.workerState)t.workerState=root.workerState
    }
    for(const n of t.nodes)if(groups.has(n))attach(n,groups.get(n),!!t.single)
    const all=[...(groups.get(row)||[]),...t.nodes.flatMap(n=>groups.get(n)||[])]
    if(!all.length)continue
    row.busyWorkers=all.some(w=>['run','queued','wait','unknown'].includes(w.state))
    // Preserve native item status, including approvals. An idle standalone
    // Bot without an item can still have an active Worker.
    const standalone=t.single?t.nodes[0]:t
    if(!row.item&&!t.closed&&standalone?.workerState&&!['wait','interrupted','stop'].includes(t.state)){
      t.state=({done:'hold',queued:'run',wait:'hold'})[standalone.workerState]||standalone.workerState
    }
    t.updated=Math.max(t.updated||0,...all.map(w=>w.endedAt||w.at))
  }
}
