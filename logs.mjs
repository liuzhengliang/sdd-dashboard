import {TEAM,short} from './model.mjs'
import {inboxArgs} from './evidence.mjs'
import {requestOf,runEnvelope,runArgs} from './run-mail.mjs'

// The CLI is the only source. Never read provider files, private journals,
// arguments or raw output. Treat even public messages as untrusted text.
export function safe(value,n=12000){
  const clean=String(value??'')
    .replace(/<(think|thinking|reasoning|analysis|system-reminder|system_prompt)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,'•••')
    .replace(/(https?:\/\/)[^@\s/]+@/gi,'$1•••@')
    .replace(/(\b(?:Authorization|Cookie|Set-Cookie)\s*:\s*)[^\n]+/gi,'$1•••')
    .replace(/(\b(?:bearer|basic)\s+)[a-z0-9_+./=-]{10,}/gi,'$1•••')
    .replace(/((?:\b|_)(?:password|passwd|token|secret|api[_-]?key|access[_-]?token|session[_-]?id|client[_-]?secret|private[_-]?key)["']?\s*[=:]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,，]+)/gi,'$1•••')
    .replace(/\b(?:sk-(?:proj-|ant-)?|gh[pousr]_|github_pat_)[a-z0-9_-]{16,}/ig,'•••')
  return short(clean,n)
}

export function eventData(data={}){
  const out={text:safe(data.text)}
  if(data.answers!=null)out.answers=short(data.answers,80) // event ID of the original ask
  if(data.requestId)out.requestId=short(data.requestId,90)
  if(Array.isArray(data.ask?.questions)){
    out.ask={context:safe(data.ask.context,12000),questions:data.ask.questions.slice(0,25).map(q=>{
      const recommended=Number.isInteger(q?.recommended)?q.recommended:-1
      const options=Array.isArray(q?.options)?q.options.slice(0,25).map((o,i)=>({
        label:safe(o?.label,210), detail:safe(o?.detail,500), recommended:i===recommended
      })):[]
      const multi=!!q?.multi
      return {prompt:safe(q?.prompt,730),multi,multiSelect:multi,recommended,options}
    })}
  }
  return out
}

const handle=id=>'orca_session_id:'+id
const byTime=(a,b)=>a.at-b.at
const when=v=>Number(v)>0?Number(v):typeof v==='string'?Date.parse(v)||0:0
const validChat=(chats,id,bot,allowHome=false)=>id&&chats.filter(c=>c.id===id).length===1&&chats.some(c=>c.id===id&&c.bot===bot&&(allowHome||!c.home))
// The model only creates a standalone row for a chat unclaimed by any item.
const available=(row,chats)=>!row.t.shared&&validChat(chats,row.t.chatId,row.t.owner,row.t.number===0&&row.chat?.id===row.t.chatId)&&
  (!row.t.number||row.item?.chat?.id===row.t.chatId)
const publicMessage=e=>{
  if(e?.kind!=='message'||!['user','assistant'].includes(e.role)||typeof e.text!=='string')return null
  const text=safe(e.text,5000).trim()
  if(!text||/^(?:NO_REPLY\b|─+\s*From:|<system[-_>]|<orca[-_]|<environment_context|# AGENTS\.md|You are .+Orca)/i.test(text))return null
  return {kind:e.role,at:when(e.at),title:e.role==='user'?'用户消息':'公开回复',text}
}
const toolStates=new Map([['completed','执行完成'],['failed','执行失败'],['running','执行中'],['pending','等待执行'],['cancelled','已取消'],['canceled','已取消'],['error','执行失败'],['denied','未获授权']])
function action(e){
  if(e?.kind!=='tool')return publicMessage(e)
  const state=toolStates.has(e.state)?e.state:''
  const title=typeof e.name==='string'&&/^[\p{L}\d_.:-]{1,88}$/u.test(e.name)?safe(e.name):'工具调用'
  return {kind:'tool',at:when(e.at),title,state,text:toolStates.get(state)||'调用记录'}
}

// Both reads are non-consuming. In particular, "orchestration check" would
// acknowledge mail; "inbox --terminal" only lists the specified chat's mail.
async function inbox(run,id,row){
  const edges=new Map((row.route?.mail||[]).filter(e=>e.run&&e.to===id).map(e=>[e.id,e]))
  const runs=[...new Set([...edges.values()].filter(e=>e.side==='to').map(e=>e.run))]
  const mail=[],seen=new Set()
  let truncated=runs.length>12
  for(const source of ['',...runs.slice(-12)]){
    try{
      const data=await run(source?runArgs(source):inboxArgs(id))
      if(data.truncated||data.nextCursor||data.messages.length>=120)truncated=true
      for(const m of data.messages){
        if(!m||seen.has(m.id))continue
        const edge=edges.get(m.id),via=runEnvelope(m,when(m.created_at))
        let from=m.from_handle
        if(via){
          if(!edge||via.invalid||via.side!==edge.side||via.run!==edge.run||via.type!==edge.type||
             via.at!==edge.at||via.seq!==edge.seq||via.request!==edge.request||via.thread!==edge.thread||
             via.peer!==(via.side==='to'?edge.from:edge.to)){
            if(!source&&m.type==='handoff')truncated=true
            continue
          }
          from=handle(edge.from)
        }else if(source||m.to_handle!==handle(id)||m.type!=='handoff'&&!from?.startsWith('orca_session_id:'))continue
        seen.add(m.id)
        mail.push({from,id:m.id,thread:m.thread_id,request:requestOf(m),at:when(m.created_at),type:m.type,
          subject:safe(m.subject,260),text:m.type==='handoff'?'':safe(m.body,6400).trim()})
      }
    }catch{truncated=true}
  }
  return {mail:mail.sort(byTime),truncated}
}
async function conversation(run,id){
  try{
    const d=await run(['agent','read',handle(id),'--limit','100'])
    if(d.orcaSessionId!==id||!Array.isArray(d.entries))return null
    return {entries:d.entries.slice(-100),limited:!!d.limited||d.entries.length>100}
  }catch{return null}
}

// A chat may be reused during CR rework. Only join mail by the dispatched
// message ID in this specific stage/round, never by bot name or text alone.
function threads(row,n){
  const other=new Set(row.t.nodes.filter(x=>x!==n).flatMap(x=>x.threadIds))
  return new Set((n.threadIds||[]).filter(id=>!other.has(id)))
}
const refers=(m,ids)=>ids.has(m.request||m.thread)
const publicReplies=(mail,n,ids)=>mail.filter(m=>m.from===handle(n.chat)&&refers(m,ids)&&m.text&&
    ['status','reply','question','escalation','answer'].includes(m.type))

// Details and logs must apply the same isolation checks before reading a Bot's
// public transcript. A chat reused across rounds can only supply scoped mail.
async function nodeConversation(run,row,n,ids){
  const {t}=row
  const {mail,truncated}=await inbox(run,n.chat,row)
  const incoming=mail.filter(m=>m.from===handle(t.chatId)&&
    (m.type==='handoff'?ids.has(m.id):refers(m,ids)&&['status','reply','answer','question'].includes(m.type)))
  const shared=t.nodes.some(o=>o!==n&&o.chat===n.chat)
  const crossTalk=mail.some(m=>m.type==='handoff'&&(!ids.has(m.id)||m.from!==handle(t.chatId)))
  const partial=!!n.independent||shared||crossTalk||truncated||!n.verified
  const matched=incoming.some(m=>m.type==='handoff'&&m.id===n.dispatchIds.at(-1))
  const d=partial||!matched?null:await conversation(run,n.chat)
  return {incoming,partial,d}
}

// Receipts belong to the coordinator inbox. Public chat progress is only
// presentation data and can never create a receipt or change a node state.
export async function detailContext(run,row,chats){
  const {t}=row
  const messages=[],nodes=t.nodes.map(({chat,i,r,state,startedAt,lastAt,independent})=>({i,r,state,startedAt,lastAt,canOpen:!!chat&&!independent,replies:[],progress:[]}))
  if(!available(row,chats))return {nodes,messages}
  const [d,{mail}]=await Promise.all([conversation(run,t.chatId),
    t.number&&t.owner==='FeatureDev'&&t.nodes.some(n=>n.chat)?inbox(run,t.chatId,row):{mail:[]}])
  for(const e of d?.entries||[]){
    const m=publicMessage(e)
    if(m)messages.push({user:m.kind==='user',text:short(m.text,2400),at:m.at})
  }
  let bytes=0
  const pending=[]
  for(let k=t.nodes.length-1;k>=0&&bytes<140000;k--){
    const n=t.nodes[k]
    if(!validChat(chats,n.chat,TEAM[n.i+1]))continue
    const ids=threads(row,n)
    const replies=publicReplies(mail,n,ids)
    for(const m of replies.slice(-10).reverse()){
      const text=short(m.text,3000)
      bytes+=Buffer.byteLength(text)
      if(bytes>140000)break
      nodes[k].replies.unshift({text,at:m.at})
    }
    if(n.independent||!n.verified||!ids.size||t.nodes.some(o=>o!==n&&o.chat===n.chat))continue
    pending.push({k,n,ids})
  }
  function addProgress(node,entries){
    const seen=new Set(node.replies.map(m=>m.text))
    for(let k=entries.length-1;k>=0&&node.progress.length<3;k--){
      const e=entries[k]
      if(e.kind!=='assistant'||e.source==='reply')continue
      const text=short(e.text,3000)
      if(seen.has(text))continue
      seen.add(text)
      bytes+=Buffer.byteLength(text)
      if(bytes>140000)break
      node.progress.unshift({at:e.at,text})
    }
  }
  if(t.single&&t.nodes[0]?.chat===t.chatId){
    addProgress(nodes[0],(d?.entries||[]).map(publicMessage).filter(Boolean))
  }
  // Read on detail only, two chats at a time, with newest stages first.
  const limit=Math.min(pending.length,TEAM.length-1)
  for(let k=0;k<limit&&bytes<140000;k+=2){
    const batch=pending.slice(k,Math.min(k+2,limit))
    const streams=await Promise.all(batch.map(async({k,n,ids})=>{
      const {incoming,d}=await nodeConversation(run,row,n,ids)
      return {node:nodes[k],entries:d?nodeEntries(incoming,[],d.entries,TEAM[n.i+1]):[]}
    }))
    for(const {node,entries} of streams)addProgress(node,entries)
  }
  return {messages,nodes}
}

// Relate an agent's undated actions to its public incoming messages. Never
// display an Orca envelope or a coordinator's raw prompt. Only confirmed
// handoffs and their replies provide times, not interpolated timestamps.
function nodeEntries(incoming,outgoing,transcript,bot){
  const timeline=[
    ...incoming.map(m=>({at:m.at,title:m.type==='handoff'?'FeatureDev 派发':'FeatureDev 回复',
      text:m.type==='handoff'?m.subject:m.text,kind:'status',actions:[]})),
    ...outgoing.map(m=>({at:m.at,title:bot+' 回执',text:m.text,kind:'assistant',source:'reply'}))
  ].sort(byTime)
  const groups=timeline.filter(e=>e.actions)
  const loose=[]
  let actions=loose,next=0
  for(const e of transcript||[]){
    if(e.kind==='message'&&e.role==='user'&&/^─+\s*From:/i.test(e.text)){
      const index=incoming.findIndex((m,i)=>i>=next&&e.text.toLowerCase().includes('('+m.from.toLowerCase()+')')&&
        e.text.includes('('+m.type+')')&&e.text.includes('Subject: '+m.subject))
      actions=index<0?null:groups[index].actions
      if(index>=0)next=index+1
      continue
    }
    const a=action(e)
    if(actions&&a&&a.kind!=='user')actions.push(a)
  }
  if(loose.length&&groups.length)groups[0].actions.unshift(...loose.splice(0))
  return loose.concat(timeline.flatMap(({actions=[],...entry})=>[entry,...actions]))
}
const empty=note=>({entries:[],note,hasMore:false})
export async function taskLogs(run,row,chats,i,r){
  const {t}=row
  const n=i==null?null:t.nodes.find(n=>n.i===i&&n.r===r)
  if(i!=null&&(!Number.isInteger(i)||!Number.isInteger(r)||!n))return empty('未找到这一轮的节点。')
  if(!available(row,chats))return empty('原对话不可用或由多个事项共用。')
  let d,entries,partial=false
  if(!n||t.single){
    if(n&&n.chat!==t.chatId)return empty('无法确认该节点的对话。')
    d=await conversation(run,t.chatId)
    entries=(d?.entries||[]).map(action).filter(Boolean)
  }else{
    const bot=TEAM[n.i+1]
    if(!validChat(chats,n.chat,bot))return empty('未关联到该节点的独立对话。')
    const ids=threads(row,n)
    if(!ids.size)return empty('缺少可核对的派发记录。')
    const [stream,{mail}]=await Promise.all([nodeConversation(run,row,n,ids),inbox(run,t.chatId,row)])
    const {incoming}=stream
    const outgoing=publicReplies(mail,n,ids)
    // Do not mix undated tool runs from different rounds of a reused chat.
    // If the IPC server lacks scoped mail, leave the item timeline available.
    if(!incoming.length&&!outgoing.length)return empty('未读到匹配的交接消息，请查看事项记录或原对话。')
    partial=stream.partial
    d=stream.d
    entries=nodeEntries(incoming,outgoing,d?.entries,bot)
  }
  if(!entries.length)return empty('暂时没有可展示的公开执行记录。')
  let bytes=0
  const kept=entries.reverse().filter(e=>(bytes+=Buffer.byteLength(JSON.stringify(e)))<310000).reverse()
  const hasMore=!!d?.limited||kept.length<entries.length||partial
  const note=partial?'这段聊天有其他派发，只显示本轮可核对的交接消息。':
    !d?'暂时无法读取会话，仅显示已核对的交接消息。':
    hasMore?'Orca 仅返回近期可见记录，较早内容请查看原对话。':''
  return {entries:kept,hasMore,note}
}
