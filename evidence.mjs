// Routing evidence only. Bodies, subjects, chat titles and model output never
// enter this index. Poll scoped mailboxes, never consume or acknowledge mail.
import {createHash} from 'node:crypto'
export const hash=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex')
export const time=v=>Number(v)>0?Number(v):typeof v==='string'?Date.parse(v)||0:0
const chatId=s=>typeof s==='string'&&s.match(/^orca_session_id:([\w-]+)$/)?.[1]
const validId=id=>typeof id==='string'&&/^msg_[\w-]{1,160}$/.test(id)
const kinds=['handoff','status','reply','question','answer','escalation']
const clean=m=>({id:m.id,from:m.from,to:m.to,type:m.type,at:m.at,seq:m.seq||0,thread:m.thread||'',request:m.request||''})
export function envelope(m,recipient){
  const from=chatId(m?.from_handle),to=chatId(m?.to_handle)
  if(!from||!to||!validId(m.id)||to!==recipient||!kinds.includes(m.type))return null
  let request
  try{request=(typeof m.payload==='string'?JSON.parse(m.payload):m.payload)?.botAnswer?.requestId}catch{}
  return clean({from,to,id:m.id,type:m.type,at:time(m.created_at),seq:Number(m.sequence)||0,
    thread:validId(m.thread_id)?m.thread_id:'',request:validId(request)?request:''})
}
export const inboxArgs=id=>['orchestration','inbox','--terminal','orca_session_id:'+id,'--full','--limit','120']
// Dashboard -> FeatureDev originates at a terminal. It must never be
// considered a Bot -> Bot edge or change the inferred stage.
function mailbox(data,c){
  const rows=[],ignored=[],launches=[]
  for(const m of data.messages){
    const edge=envelope(m,c.id)
    if(edge){rows.push(edge);continue}
    if(!m){ignored.push({reason:'empty'});continue}
    const {id,type,from_handle:from,to_handle:to,created_at:at,thread_id:thread}=m
    const initial=c.bot==='FeatureDev'&&type==='handoff'&&/^term[_:]/.test(from)&&
      chatId(to)===c.id&&validId(id)&&typeof m.body==='string'
    if(initial)launches.push({id,from,to,at,subject:m.subject,body:m.body})
    const reason=initial?'terminalHandoff':!chatId(from)?'notSession':chatId(to)!==c.id?'wrongRecipient':
      !validId(id)?'invalidId':'unsupportedType'
    ignored.push({id,type,from,to,at,thread,reason})
  }
  return {rows,ignored,launches,ts:Date.now(),count:data.messages.length,
    truncated:!!(data.truncated||data.nextCursor||data.messages.length>=120),
    limitReached:data.messages.length>=120,hasNext:!!data.nextCursor,reportedTruncated:!!data.truncated}
}
const byTime=(a,b)=>a.at-b.at||a.seq-b.seq
const exclusive=c=>c&&!c.shared&&!c.groupId&&!c.people?.length&&!c.home
const edgeKey=m=>JSON.stringify(clean(m))

// Preserve conflicts rather than picking the last record. Thread ids identify
// a conversation, a botAnswer.requestId identifies the actual answered mail.
export function routeMail({items,chats,mail=[],gaps=new Set(),agents=new Map(),trace}){
  const byChat=new Map(),dupes=new Set(),owners=new Map(),senders=new Map()
  for(const c of chats){
    if(byChat.has(c.id))dupes.add(c.id)
    byChat.set(c.id,c)
  }
  for(const item of items){
    const id=item.chat?.id
    if(id)owners.set(id,(owners.get(id)||0)+1)
  }
  const unique=new Map(),conflicts=new Set()
  for(const m of mail){
    if(!m?.from||!m.to||!kinds.includes(m.type))continue
    if(m.type==='handoff'){
      if(!senders.has(m.to))senders.set(m.to,new Set())
      senders.get(m.to).add(m.from)
    }
    if(!validId(m.id)||!m.at||unique.has(m.id)&&edgeKey(unique.get(m.id))!==edgeKey(m)){
      for(const x of [m,unique.get(m.id)])if(x){conflicts.add(x.from);conflicts.add(x.to)}
      trace?.(!validId(m.id)||!m.at?'invalidMessage':'messageConflict',m)
    }else{
      if(unique.has(m.id))trace?.('duplicate',m)
      unique.set(m.id,m)
    }
  }
  const ordered=[...unique.values()].sort(byTime)
  const routes=new Map(),claimed=new Set()
  for(const item of items){
    if(item.owner?.name!=='FeatureDev')continue
    const root=item.chat?.id,c=byChat.get(root)
    // Record the actual guard that fired. A missing inbox and a reused chat
    // both disable inference, but call for very different investigations.
    const route={shared:false,uncertain:false,nodes:[],events:[],mail:[],issues:[]}
    const seenIssues=new Set()
    function flag(code,chat=root,m){
      route.uncertain=true
      const key=JSON.stringify([code,chat])
      if(seenIssues.has(key))return
      seenIssues.add(key)
      route.issues.push({code,chat:chat||'',bot:byChat.get(chat)?.bot||'',message:m?.id||''})
    }
    if(!root||!c||item.chat?.gone)flag('rootMissing')
    if(root&&owners.get(root)!==1)flag('multipleItems')
    if(dupes.has(root))flag('duplicateChat')
    if(c?.home)flag('homeChat')
    if((c&&!exclusive(c)&&!c.home)||item.shared||item.groupId||item.people?.length)flag('sharedChat')
    if(c&&(c.bot!=='FeatureDev'||(c.botId&&item.owner.botId&&c.botId!==item.owner.botId)))flag('wrongOwner')
    route.shared=route.uncertain
    if(gaps.has(root))flag('inboxGap')
    if(conflicts.has(root))flag('mailConflict')
    routes.set(item.number,route)
    if(route.shared)continue
    let current,round=1
    const ids=new Map(),dispatch=new Map()
    for(const m of ordered){
      if(m.from!==root&&m.to!==root)continue
      const outward=m.from===root,child=outward?m.to:m.from,sub=byChat.get(child)
      if(!sub||sub.bot==='FeatureDev'){trace?.(!sub?'chatMissing':'notChild',m);continue}
      if(time(item.createdAt)>m.at+999){trace?.('beforeItem',m);continue} // Orca serializes mail to seconds.
      const i=stages.indexOf(sub.bot)
      if(i<0){trace?.('unknownBot',m);continue}
      const blocked=!exclusive(sub)?(sub.home?'homeChat':'sharedChat'):
        owners.has(child)?'childItem':dupes.has(child)?'duplicateChat':conflicts.has(child)?'mailConflict':
        senders.get(child)?.size!==1||!senders.get(child)?.has(root)?'otherSender':
        time(sub.lastActivityAt)>0&&time(sub.lastActivityAt)<time(item.createdAt)?'oldChat':''
      if(outward&&m.type==='handoff'){
        if(blocked){flag(blocked,child,m);trace?.(blocked,m);continue}
        if(current&&current.startedAt===m.at&&current.seq===(m.seq||0)&&current.i!==i)flag('ambiguousOrder',child,m)
        if(!current||current.i!==i||current.chat!==child){
          if(current&&i<=current.i)round++
          current={i,r:round,chat:child,startedAt:m.at,lastAt:m.at,seq:m.seq||0,summary:'',failed:false,
            verified:!gaps.has(child)&&!gaps.has(root),dispatchIds:[],threadIds:[],replyAt:0,lastSent:0}
          route.nodes.push(current)
        }
        if(gaps.has(child))flag('inboxGap',child,m)
        claimed.add(child)
        current.dispatchIds.push(m.id)
        ids.set(m.id,current)
        dispatch.set(m.id,m.id)
        route.events.push({at:m.at,i,r:round,id:m.id})
      }else{
        // A specific answer wins over its enclosing conversation. Never
        // attribute an unknown answer to a convenient older thread.
        const parent=m.request||m.thread,n=ids.get(parent)
        if(!n||n.chat!==child||blocked||m.type==='handoff'){
          if(!outward&&parent&&gaps.has(child))flag('inboxGap',child,m)
          trace?.(!n?(parent?'parentMissing':'noParent'):n.chat!==child?'wrongThreadChat':blocked||'reverseHandoff',m)
          continue
        }
        if(m.thread&&ids.has(m.thread)&&dispatch.get(m.thread)!==dispatch.get(parent)){
          flag('threadConflict',child,m);trace?.('threadConflict',m);continue
        }
        ids.set(m.id,n)
        dispatch.set(m.id,dispatch.get(parent))
      }
      const n=ids.get(m.id)
      n.threadIds.push(m.id)
      // A late receipt on an earlier request stays in history but cannot
      // unblock a newer handoff to the same Bot, even in the same round.
      if(dispatch.get(m.id)===n.dispatchIds.at(-1)){
        n.lastAt=m.at
        if(outward){n.lastSent=m.at;n.replyAt=0}
        else n.replyAt=m.at
        trace?.(outward?(m.type==='handoff'?'dispatch':'followup'):'receipt',m,n.r)
      }else trace?.('olderThread',m,n.r)
      route.mail.push(clean(m))
    }
    for(const [index,n] of route.nodes.entries()){
      // The last stage has no next handoff. Only a completed item closes
      // the current Merge, never an earlier round or a preview on its own.
      const advanced=route.nodes[index+1]?.r===n.r
      const delivered=n===current&&n.i===stages.length-1&&item.status==='done'
      if(!route.uncertain&&(advanced||delivered)){
        n.state='done'
        n.reason=advanced?'advanced':'delivered'
        continue
      }
      const a=agents.get(n.chat)
      const live=n===current&&(!a?.updatedAt||time(a.updatedAt)+999>=n.lastSent)
      const active=live&&['in_progress','working','waiting','planned'].includes(item.status)
      const set=(state,reason)=>{n.state=state;n.reason=reason}
      if(live&&a?.interrupted&&!n.replyAt)set('interrupted','interrupted')
      else if(live&&item.status==='needs_you')set('wait','itemQuestion')
      else if(active&&a?.state==='working')set('run','working')
      else if(live&&(item.status==='blocked'||active&&a?.state==='blocked'))set('stop','blocked')
      else if(n.replyAt)set('replied',advanced||delivered?'inferenceBlocked':n!==current?'priorRound':'received')
      else if(live&&item.status==='canceled')set('cancel','canceled')
      else set('unknown',advanced||delivered?'inferenceBlocked':n===current&&!live?'staleAgent':'noSignal')
      if(n===current&&!n.replyAt&&active&&!a?.interrupted&&['permission','waiting'].includes(a?.state))set('wait','agentWait')
    }
  }
  return {routes,claimed,owners,dupes,byChat}
}
const stages=['PRD','Design','TDD','CR','E2E','Knowledge','Merge']

// One private namespace per immutable item + root chat. Never reuse a
// number across recreated items. Only metadata of verified edges is cached.
export function evidenceStore(storage){
  const key=item=>'flow.v1.'+hash([item.uid,item.chat.id,item.owner.botId||''])
  const local=new Map()
  const canSave=storage?.get&&storage?.set
  async function read(item){
    const k=key(item)
    return canSave?await storage.get(k)||{}:local.get(k)||{}
  }
  async function write(item,obj){
    const k=key(item)
    if(canSave)await storage.set(k,obj)
    else local.set(k,obj)
  }
  async function forget(row){
    if(!row.item?.uid||!row.item.chat?.id)return
    local.delete(key(row.item))
    await storage?.delete?.(key(row.item))
  }
  const memo=new Map()
  async function collect({chats,items,agents,run,mapLimit,warnings,full}){
    const roots=items.filter(t=>t.owner?.name==='FeatureDev'&&t.chat?.id&&t.uid)
    const mail=[],saved=new Map(),gaps=new Set(),bindings=new Map(),inboxes=new Map(),storageErrors=new Map()
    const result={mail,gaps,bindings,saved,inboxes,storageErrors}
    if(!roots.length)return result
    await mapLimit(roots,4,async item=>{
      try{
        const data=await read(item)
        saved.set(item.number,data)
        if(data.tree)bindings.set(item.number,data.tree)
        if(Array.isArray(data.mail))for(const m of data.mail){
          if(m&&[m.from,m.to].includes(item.chat.id)&&validId(m.id)&&Number.isFinite(m.at)&&m.at>0)mail.push(clean(m))
        }
      }catch(e){storageErrors.set(item.chat.id,e.message);gaps.add(item.chat.id);warnings.push('无法恢复本地关联，请刷新后核实。')}
    })
    const rootIds=new Set(roots.map(x=>x.chat.id))
    // A full mailbox must be examined in both directions. Limit concurrency;
    // re-use unchanged closed chats between non-mutating board refreshes.
    const targets=chats.filter(c=>exclusive(c)&&(c.bot!=='FeatureDev'||rootIds.has(c.id)))
    const targetIds=new Set(targets.map(c=>c.id))
    for(const id of memo.keys())if(!targetIds.has(id))memo.delete(id)
    await mapLimit(targets,4,async c=>{
      const start=Date.now()
      try{
        const stamp=JSON.stringify([c.lastActivityAt,c.closed,agents.get(c.id)?.updatedAt])
        let entry=memo.get(c.id)
        let cached=true
        if(full||!entry||entry.stamp!==stamp||Date.now()-entry.ts>(c.closed?300000:agents.get(c.id)?.state==='working'?12000:90000)){
          const data=await run(inboxArgs(c.id))
          if(!Array.isArray(data?.messages))throw Error('Orca 收件箱未返回 messages 数组')
          entry={stamp,...mailbox(data,c)}
          cached=false
          memo.set(c.id,entry)
        }
        inboxes.set(c.id,{...entry,cached,ms:Date.now()-start})
        if(entry.truncated)gaps.add(c.id)
        mail.push(...entry.rows)
      }catch(e){inboxes.set(c.id,{error:String(e.message||e),code:e.code,ms:Date.now()-start});gaps.add(c.id)}
    })
    if(gaps.size)warnings.push('部分编排记录不可用或不完整，仅显示可核对的交接。')
    return result
  }
  async function persist(rows,saved,warnings){
    for(const row of rows){
      const {item,t,route}=row
      if(!item?.uid||!item.chat?.id||!route||route.shared||route.uncertain||!saved.has(item.number))continue
      const before=saved.get(item.number),after={...before}
      if(route.mail.length)after.mail=route.mail.slice(-400)
      if(t.treeId&&t.treeProof&&t.treeInstance)after.tree={id:t.treeId,instance:t.treeInstance,proof:t.treeProof}
      if(JSON.stringify(before)!==JSON.stringify(after)){
        try{await write(item,after)}catch{warnings.push('本地关联保存失败，下次刷新将重新核对。')}
      }
    }
  }
  return {read,write,forget,collect,persist,canSave:!!canSave}
}
