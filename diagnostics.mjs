// This module only observes completed snapshots. It cannot send mail, approve
// a decision or confer ownership. No reader of a report calls the Orca CLI.
import {randomUUID} from 'node:crypto'
import {launchHistory} from './launch-trace.mjs'
import {promises as fs,readFileSync} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {physical} from './platform.mjs'
import {hash,time} from './evidence.mjs'
import {assemble,TEAM} from './model.mjs'
import {attachWorkers} from './workers.mjs'

const version=JSON.parse(readFileSync(new URL('./orca-plugin.json',import.meta.url),'utf8')).version
const stages=TEAM.slice(1)
const codes={
  rootMissing:'找不到事项的 FeatureDev 聊天，或该聊天已删除',
  multipleItems:'多个事项引用了同一条 FeatureDev 聊天',
  duplicateChat:'同一聊天 ID 在聊天列表中出现多次',
  homeChat:'使用了 Bot 主聊天，无法限定到这一条需求',
  sharedChat:'事项或聊天由多人共用',
  wrongOwner:'事项归属和当前 FeatureDev 的身份不一致',
  mailConflict:'消息 ID 或时间无效，或同一 ID 对应不同记录',
  childItem:'子聊天的事项归属冲突或不唯一',
  participation:'子 Bot 有独立事项，仅关联本次派发及回执',
  runResolved:'已通过原消息、会话或编排记录核实派发来源',
  runUnknown:'编排地址缺少可核实的原始会话，未推断派发',
  runConflict:'同一编排消息的来源冲突，未推断派发',
  runGap:'编排收件箱查询失败或记录不完整',
  otherSender:'子聊天的派发来源不唯一或不匹配',
  oldChat:'子聊天最后活动时间早于事项创建时间',
  ambiguousOrder:'两个不同节点派发时间与序号相同，先后顺序不明',
  threadConflict:'回执中的原消息和线程指向不同派发',
  inboxGap:'收件箱记录不完整',
  chatMissing:'不在当前 Bot 聊天列表中',notChild:'没有指向子 Bot',unknownBot:'没有对应的流程节点',
  beforeItem:'消息早于事项创建时间',parentMissing:'未找到对应的原消息',noParent:'没有关联原消息',
  wrongThreadChat:'回执和派发不属于同一个聊天',reverseHandoff:'子节点反向派发',
  olderThread:'旧派发的迟到回执，仅保留历史',duplicate:'同一条记录已处理',
  invalidMessage:'无效的消息 ID 或时间',messageConflict:'同一 ID 的记录不同',
  dispatch:'已计入派发',followup:'已计入后续消息',receipt:'已计入回执',
  advanced:'同轮已派发后续节点',delivered:'Merge 所属事项已结束',
  inferenceBlocked:'归属或记录待核实，暂停推断完成',priorRound:'本轮在这里结束，后续已返工',
  received:'已收到回执，尚未派发下一节点或结项',itemQuestion:'事项正在等用户决定',
  agentWait:'Bot 正在等输入或授权',working:'Bot 正在执行',interrupted:'Bot 已中断',
  blocked:'事项或 Bot 已阻塞',canceled:'事项已取消',noSignal:'未收到可关联的回执或运行信号',
  staleAgent:'Bot 状态早于本次派发',worker:'状态由关联 Worker 提供',
  inherited:'本轮已到后续节点，沿用前置进度',idle:'本轮尚未派发',unverified:'本轮记录待核实',
  start:'尚未收到 FeatureDev 的事项',independent:'独立聊天，沿用事项或 Bot 状态'
}
function issueDetails(row,observed){
  return (row.route?.issues||[]).map(issue=>{
    const {chat,code}=issue,box=observed.inboxes.get(chat)
    let why=codes[code]||code
    if(code==='inboxGap'){
      const reasons=[]
      if(observed.storageErrors.has(chat))reasons.push('读取历史缓存失败')
      if(box?.error)reasons.push('收件箱读取失败 · '+box.error.slice(0,180))
      if(box?.reportedTruncated||box?.hasNext)reasons.push('Orca 表示收件箱还有未返回的消息')
      else if(box?.limitReached)reasons.push('收件箱达到 120 条读取上限，无法确认是否完整')
      if(reasons.length)why=reasons.join('，')
    }
    return {...issue,why}
  })
}
const pick=(o,keys)=>Object.fromEntries(keys.split(' ').filter(k=>o?.[k]!==undefined).map(k=>[k,o[k]]))
function summary(row){
  const {t}=row
  return {phase:t.phase,state:t.state,round:t.round,uncertain:t.uncertain,shared:t.shared,
    issues:row.route?.issues||[],nodes:t.nodes.map(n=>pick(n,'i r chat state reason verified independent startedAt lastSent replyAt dispatchIds threadIds workerState workerCount'))}
}

// Limit the replay to this item's endpoints. Keep competing references and
// conflicting IDs, since removing them would make the failure disappear.
function capture(row,source){
  const {observed,items,chats,agents,workers}=source
  const root=row.t.chatId,ids=new Set(root?[root]:[])
  const linked=m=>root&&(m.from===root||m.to===root)
  for(const m of observed.mail)if(linked(m)){ids.add(m.from);ids.add(m.to)}
  const touches=m=>ids.has(m.from)||ids.has(m.to)
  const relatedIds=new Set(observed.mail.filter(touches).map(m=>m.id))
  const mail=observed.mail.filter(m=>linked(m)||(m.type==='handoff'&&ids.has(m.to))||
    (relatedIds.has(m.id)&&source.conflicts.has(m.id))||(touches(m)&&!m.at))
  const chatInfo=chats.filter(c=>ids.has(c.id)).map(c=>({
    ...pick(c,'id bot botId kind home shared groupId closed lastActivityAt'),people:c.people?.length?[true]:[]
  }))
  const references=items.filter(x=>x!==row.item&&ids.has(x.chat?.id)).map(x=>({
    ...pick(x,'number uid createdAt closedAt status shared groupId'),people:x.people?.length?[true]:[],
    chat:{...pick(x.chat,'id gone shared groupId'),people:x.chat.people?.length?[true]:[]},
    owner:pick(x.owner,'name botId')}))
  const item={...pick(row.item,'uid number status version lastEventId createdAt updatedAt closedAt shared groupId'),
    owner:pick(row.item?.owner,'botId name'),chat:pick(row.item?.chat,'id gone kind'),people:row.item?.people?.length?[true]:[]}
  const group=new Set(workers.rows.filter(w=>ids.has(w.creator)).map(w=>w.dispatchId))
  for(let changed=true;changed;){
    changed=false
    for(const w of workers.rows)if(w.parent&&group.has(w.parent)&&!group.has(w.dispatchId)){group.add(w.dispatchId);changed=true}
  }
  const input={items:[item,...references],chats:chatInfo,
    confirmed:[...(observed.confirmed||[])].filter(id=>relatedIds.has(id)),
    unresolved:(observed.unresolved||[]).filter(u=>u.root===root),agents:[...agents].filter(([id])=>ids.has(id)),
    mail,gaps:[...observed.gaps].filter(id=>ids.has(id)),workers:workers.rows.filter(w=>group.has(w.dispatchId))}
  const inboxes=[...ids].map(id=>{
    const b=observed.inboxes.get(id)
    return {chat:id,bot:chatInfo.find(c=>c.id===id)?.bot||'',checked:!!b,
      ...pick(b,'ts ms cached count truncated limitReached reportedTruncated hasNext error code ignored'),
      relays:(b?.runRows||[]).map(m=>pick(m,'id run side at seq thread request')),
      accepted:b?.rows?.length||0,storageError:observed.storageErrors.get(id)||''}
  })
  return {input,inboxes,cachedIds:(observed.saved.get(row.t.number)?.mail||[]).map(m=>m.id),
    expected:summary(row),issues:issueDetails(row,observed)}
}

export function replay(snapshot){
  const {input,expected}=snapshot,trace=[]
  const rows=assemble({...input,confirmed:new Set(input.confirmed||[]),gaps:new Set(input.gaps),agents:new Map(input.agents),trees:[],
    events:new Map(),bindings:new Map(),treeLinks:{forItem:()=>({})},
    trace:(code,m,round)=>trace.push({code,why:codes[code]||code,...pick(m,'id type from to at seq thread request run side proof'),round})
  }).tasks
  const row=rows.find(x=>x.t.number===input.items[0].number)
  for(const entry of rows)entry.item=input.items.find(x=>x.number===entry.t.number)
  attachWorkers(rows,input.workers,input.chats)
  const actual=summary(row)
  return {matches:hash(actual)===hash(expected),actual,trace}
}

// The visible strip may inherit previous nodes after a CR return. Keep the
// UI's observed states and the service's result separately to detect drift.
function explain(row,round,screen){
  const {t}=row,records=t.nodes.filter(n=>n.r===round)
  return stages.map((bot,i)=>{
    const n=records.find(n=>n.i===i)
    const ahead=(!t.uncertain||t.pendingRun||t.retained)&&records.some(n=>n.i>i)
    const state=ahead?'done':n?.state||(t.uncertain&&round===t.round?'unknown':'idle')
    const reason=ahead?(n?'advanced':'inherited'):n?.reason||(t.pendingRequirement?'start':state==='unknown'?'unverified':'idle')
    const visible=screen[i]||''
    return {bot,state,visible,mismatch:!!visible&&visible!==state,reason,why:codes[reason]||reason,
      sent:n?.dispatchIds.length||0,lastSent:n?.lastSent||0,repliedAt:n?.replyAt||0,chat:n?.chat||''}
  })
}

function initial(row,source,sent){
  if(!row)return sent||null
  if(row.t.shared)return {source:'unavailable',reason:'主聊天或共用聊天无法唯一确定首条消息'}
  const originals=source.observed.inboxes.get(row.t.chatId)?.launches||[]
  if(sent){
    const match=originals.find(m=>m.id===sent.id)
    return {...sent,matchedInbox:match?match.body===sent.body:null,...(match&&match.body!==sent.body&&{inboxBody:match.body})}
  }
  if(originals.length===1&&!source.observed.inboxes.get(row.t.chatId)?.truncated){
    const m=originals[0]
    return {...m,source:'inbox',status:'recorded',dashboardMarker:m.body.includes('本次通过 SDD Dashboard 跟进。')}
  }
  return {source:'unavailable',reason:originals.length?'终端派发不唯一或收件箱不完整，无法确认首条消息':'未找到本次发送记录或原始终端派发'}
}

async function writeReport(home,report){
  const downloads=path.join(home,'Downloads')
  const label=report.scope==='board'?'board':Number.isSafeInteger(report.task?.number)&&report.task.number>0?
    'task-'+String(report.task.number).padStart(3,'0'):'pending'
  const name='SDD-diagnostics-'+label+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.json'
  for(const folder of [downloads,home]){
    if(!await physical(folder))continue
    const file=path.join(folder,name)
    try{
      await fs.writeFile(file,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600})
      return {file}
    }catch(e){if(folder===home||e.code==='EEXIST')throw e}
  }
  throw Error('无法写入下载目录或用户主目录。')
}

const key=row=>'diagnostic.v1.'+hash([row.item?.uid,row.t.chatId,row.item?.owner?.botId])
const resetKey='diagnosis.cleared.v1'
const isRequirement=({t})=>t.owner==='FeatureDev'&&(t.number||t.pendingRequirement)
const ref=row=>row.item?.uid||'chat:'+row.t.chatId
const identity=row=>({requirementId:ref(row),...pick(row.t,'id number title chatId repo branch state round pendingRequirement'),
  node:stages[row.t.at]||'FeatureDev'})
const targeted=new Set(['bot item show','orchestration inbox','agent read'])
function associateQueries(src,profiler){
  const items=new Map(),chats=new Map()
  function add(map,k,id){
    if(k)map.set(k,map.has(k)&&map.get(k)!==id?null:id)
  }
  for(const row of src.rows.values()){
    const {t}=row
    if(t.orphan)continue
    const id=isRequirement(row)?ref(row):null
    if(t.number)add(items,String(t.number),id)
    add(chats,t.chatId,t.shared?null:id)
    for(const node of t.nodes)add(chats,node.chat,t.shared?null:id)
  }
  profiler.associate((command,target)=>command==='bot item show'?items.get(target):
    targeted.has(command)?chats.get(target.replace(/^orca_session_id:/,'')):null)
}
const tagQuery=q=>({...q,scope:q.requirementId?'task':targeted.has(q.command)?'unresolved':'board'})
const jsonCopy=x=>JSON.parse(JSON.stringify(x))
const failure=e=>({code:e?.code||'',message:String(e?.message||e).slice(0,1200)})
const trim=(map,n)=>{while(map.size>n)map.delete(map.keys().next().value)}
function headline(row,issues,steps,check){
  if(check&&!check.matches)return '离线重算结果与同步记录不同，请保留报告。'
  if(steps.some(s=>s.mismatch))return '页面与后台的节点状态不同，已保留两份结果。'
  if(row?.t.retained)return '收件箱读取不完整，已保留上次核实的进度。'
  if(row?.t.pendingRun)return '发现新的派发，暂时无法确认所属会话。'
  if(row?.t.partial&&!row.t.uncertain)return '部分历史交接待核实，当前节点按最新有效派发展示。'
  if(issues.length)return '派发记录待核实，已暂停自动标记前置节点完成。'
  if(row?.t.pendingRequirement)return '已发给 FeatureDev，尚未关联事项。'
  if(row&&!row.t.nodes.length)return '未匹配到子 Bot 派发，请检查收件箱和消息记录。'
  return row?'未发现阻止推断完成的记录冲突。':'看板同步、需求状态和查询耗时'
}
export function createDiagnostics({run,storage,home,profiler}){
  const attempts=launchHistory(storage)
  const launches=new Map(),logs=new Map(),pins=new Map(),targets=new Map(),syncs=[],actions=[]
  let lastAttempt=null,source,epoch=0,reset={at:0,tasks:{}}
  const ready=(async()=>{
    if(!storage?.get)return
    try{
      const saved=await storage.get(resetKey)
      if(saved?.tasks&&Number.isFinite(saved.at))reset=saved
    }catch(e){return failure(e)}
  })()
  const cutoff=chat=>Math.max(reset.at,chat&&reset.tasks[hash(chat)]||0)
  // A legacy handoff may still be in Orca's inbox. Clearing diagnostics
  // must not delete Orca messages or restore old prompt copies on refresh.
  function dropOldPrompts(src){
    for(const [chat,box] of src?.observed.inboxes||[]){
      const until=cutoff(chat)
      if(!until||!box.launches?.length)continue
      for(let i=box.launches.length-1;i>=0;i--)if(time(box.launches[i].at)<=until)box.launches.splice(i,1)
    }
  }
  async function recordAttempt(data){
    await ready
    if(data.at>cutoff(data.chatId))await attempts.save(data)
  }
  function sent(data){
    if(data.at<=cutoff(data.chatId))return
    lastAttempt=data
    if(data.chatId){
      launches.set(data.chatId,data)
      trim(launches,64)
    }
  }
  // Keep bounded transitions, not one copy of the same graph every 30s.
  // The latest uncertain frame survives a later successful refresh.
  async function record(row,src){
    const k=key(row),{t}=row
    let log=logs.get(k)
    if(!log){
      log={events:[]}
      if(storage?.get)try{
        const saved=await storage.get(k)
        if(Array.isArray(saved?.events))log=saved
      }catch(e){log.readError=failure(e)}
      logs.set(k,log)
    }
    const issues=issueDetails(row,src.observed)
    const event={phase:t.phase,state:t.state,round:t.round,issues,
      nodes:t.nodes.map(n=>[stages[n.i],n.r,n.state,n.reason,n.dispatchIds.at(-1),n.replyAt]),
      itemVersion:row.item.version,treeProof:t.treeProof||'',treeId:t.treeId||''}
    const signature=hash(event)
    const launch=launches.get(t.chatId)
    // A refresh of the same state just after a clear is not a transition.
    const until=cutoff(t.chatId)
    if(until&&!log.events.length&&!launch&&t.updated<=until){
      log.baseline??=signature
      if(log.baseline===signature)return
    }
    delete log.baseline
    if(log.events.at(-1)?.signature===signature&&(!launch||log.launch?.id===launch.id))return
    if(launch&&!t.shared)log.launch=launch
    log.events.push({...event,signature,at:src.at})
    if(t.uncertain||t.partial)log.problem={at:src.at,...capture(row,src)}
    log.events=log.events.slice(-32)
    // Keep private storage bounded even when the host returns a large inbox.
    if(log.problem&&Buffer.byteLength(JSON.stringify(log.problem))>48000){
      log.problem={at:log.problem.at,omitted:'历史快照超过 48 KB，请查看当前快照和变更记录'}
    }
    while(log.events.length>1&&Buffer.byteLength(JSON.stringify(log.events))>32000)log.events.shift()
    if(storage?.get&&storage?.set&&!log.readError){
      try{delete log.writeError;await storage.set(k,jsonCopy(log))}
      catch(e){log.writeError=failure(e)}
    }
  }
  function remember(event){
    syncs.push(event)
    if(syncs.length>30)syncs.shift()
  }
  function instrument(handlers){
    for(const [name,handle] of Object.entries(handlers)){
      if(name.startsWith('diagnostics.')||name==='board.load')continue
      handlers[name]=async(input,ctx)=>{
        const subject=source?.rows.get(input?.id)
        const at=Date.now(),entry={name,at,key:subject?.t.chatId||''}
        if(subject&&isRequirement(subject))entry.requirementId=ref(subject)
        try{
          const result=await handle(input,ctx)
          entry.status=result?.status||result?.decision?.status||'ok'
          entry.key=entry.key||result?.chatId||''
          if(result?.decision?.note)entry.note=result.decision.note
          if(name==='task.detail')entry.files=result.files
          return result
        }catch(e){entry.error=failure(e);throw e}
        finally{
          entry.ms=Date.now()-at
          if(at>cutoff(entry.key))actions.push(entry)
          if(actions.length>80)actions.shift()
        }
      }
    }
    return handlers
  }
  async function observe(src){
    const resetError=await ready
    if(resetError)src.recordError=resetError
    dropOldPrompts(src)
    associateQueries(src,profiler)
    source=src
    const seen=new Set()
    src.conflicts=new Set()
    for(const m of src.observed.mail){
      if(seen.has(m.id))src.conflicts.add(m.id)
      seen.add(m.id)
    }
    for(const row of src.rows.values()){
      if(!row.item?.uid||row.t.owner!=='FeatureDev')continue
      try{await record(row,src)}catch(e){src.recordError=failure(e)}
    }
    trim(logs,120)
    remember({at:src.at,ms:src.at-src.start,force:src.full,items:src.items.length,chats:src.chats.length,
      cached:[...src.observed.inboxes.values()].filter(b=>b.cached).length,
      warnings:src.warnings.slice(0,15),errors:src.errors.slice(0,30)})
  }
  async function forget(row){
    logs.delete(key(row));launches.delete(row.t.chatId)
    if(lastAttempt?.chatId===row.t.chatId)lastAttempt=null
    for(let i=actions.length-1;i>=0;i--)if(actions[i].key===row.t.chatId)actions.splice(i,1)
    epoch++;pins.clear();targets.clear();source=null
    if(row.t.chatId)await attempts.clear(row.t.chatId)
    if(row.item?.uid)await storage?.delete?.(key(row))
  }
  async function clear({token,scope}={}){
    await ready
    const target=targets.get(token)
    if(!target||target.scope!==scope)throw Error('诊断范围已变化，请重新打开诊断日志。')
    const all=scope==='board',row=all?null:source?.rows.get(target.id)
    if(!all&&(!row||key(row)!==target.key))throw Error('需求已变化，请重新打开诊断日志。')
    const chat=row?.t.chatId,at=Date.now()
    const next=all?{at,tasks:{}}:{at:reset.at,tasks:{...reset.tasks,...(chat&&{[hash(chat)]:at})}}
    if(storage?.get){
      if(!storage.delete||!storage.set||all&&!storage.keys)throw Error('无法清除插件存储中的日志，请重新打开看板。')
      // Never use storage.clear(). The same plugin also owns workflow and decision evidence.
      const keys=all?(await storage.keys()).filter(k=>/^diagnostic\.v1\.[a-f0-9]{64}$/.test(k)):[target.key]
      for(const k of keys)await storage.delete(k)
    }
    if(all||chat&&!row.t.shared)await attempts.clear(all?undefined:chat)
    if(all)await profiler.clear()
    if(storage?.get)await storage.set(resetKey,next)
    reset=next
    if(all){
      logs.clear();launches.clear();actions.length=0;syncs.length=0
      lastAttempt=null
      if(source)delete source.recordError
    }else{
      logs.delete(target.key)
      if(chat&&!row.t.shared){
        launches.delete(chat)
        if(lastAttempt?.chatId===chat)lastAttempt=null
      }
      for(let i=actions.length-1;i>=0;i--)if(belongs(actions[i],row))actions.splice(i,1)
    }
    dropOldPrompts(source)
    epoch++;pins.clear();targets.clear()
    return {scope,cleared:true}
  }
  function belongs(action,row){
    if(action.requirementId&&action.requirementId===ref(row))return true
    return !!action.key&&!row.t.shared&&action.key===row.t.chatId&&
      (!action.requirementId||action.requirementId==='chat:'+row.t.chatId)
  }
  function firstMessage(row,src,log){
    const {t}=row,sentCopy=launches.get(t.chatId)||log?.launch
    if(cutoff(t.chatId)&&!sentCopy&&!src.observed.inboxes.get(t.chatId)?.launches?.length)return null
    return initial(row,src,sentCopy)
  }
  async function inspect({id,chatId,round,screen=[],screenAt,uiError,views}={}){
    const revision=epoch
    await ready
    const src=source,row=id?src?.rows.get(id):null
    if(id&&(!row||row.t.owner!=='FeatureDev'||row.t.chatId!==chatId))
      throw Error('需求或对话已变化，请刷新看板再查看诊断。')
    const log=row&&logs.get(key(row)),t=row?.t
    const selected=t&&Number.isInteger(round)&&round>0&&round<=t.round?round:t?.round||1
    const scope=row?'task':'board'
    const subjects=row?[row]:[...(src?.rows.values()||[])].filter(isRequirement)
    const launch=row?firstMessage(row,src,log):lastAttempt
    const snapshot=row?.item?capture(row,src):null
    const steps=row?explain(row,selected,Array.isArray(screen)?screen.slice(0,7):[]):[]
    const issues=snapshot?.issues||[]
    const check=snapshot?replay(snapshot):null
    const history=log?.events||[]
    const latest=syncs.at(-1)
    const performance=await profiler.read()
    performance.scope='board'
    performance.records=performance.records.map(r=>({...r,queries:(r.queries||[]).map(tagQuery),slowest:(r.slowest||[]).map(tagQuery)}))
    performance.views=Array.isArray(views)?views.filter(v=>!reset.at||v.at>reset.at).slice(-15):[]
    const current=performance.records.at(-1)
    const slowest=performance.records.reduce((p,r)=>!p||r.total>p.total?r:p,null)
    const brief=r=>r&&({...pick(r,'at total calls updated cliBusyMs phases error omitted'),slowest:r.slowest?.slice(0,3)})
    const operations=actions.filter(a=>row?belongs(a,row):!a.requirementId&&(!a.key||a.name==='chat.create'))
    const requirements=subjects.map(r=>{
      const info=identity(r)
      if(row)return info
      const h=logs.get(key(r))
      return {...info,launch:firstMessage(r,src,h),steps:explain(r,r.t.round,[]),issues:issueDetails(r,src.observed),
        history:h?.events||[],operations:actions.filter(a=>belongs(a,r))}
    })
    const journal=await attempts.read(row?(t.shared?'':t.chatId):undefined)
    const prior=journal.launchAttempts.find(a=>a.status!=='blocked')
    for(const a of journal.launchAttempts){
      const linked=a.chatId&&subjects.find(r=>r.t.chatId===a.chatId&&!r.t.shared)
      if(linked)a.requirement=identity(linked)
    }
    const report={...journal,format:'sdd-diagnostics/1',createdAt:new Date().toISOString(),scope,requirements,
      environment:{dashboard:version,platform:process.platform,os:os.release(),arch:process.arch,node:process.version},
      syncs:[...syncs],operations,performance,latestSync:src?.at||0,ui:{selected,screenAt,steps,uiError:String(uiError||'').slice(0,500)},
      agents:src?.bots||[],workerListPartial:src?.workers.partial,launch,
      history,storageError:log?.readError||log?.writeError||src?.recordError,
      task:t?{...identity(row),...pick(t,'owner path treeId treeInstance treeProof missing phase shared uncertain partial gapBots')}:null,
      snapshot,check,previousProblem:log?.problem?.at!==src?.at?log?.problem:undefined}
    if(row){
      report.events=row.log.map(e=>({...pick(e,'id at i r actor actorChatId actorBotId requestId answers'),asked:!!e.ask}))
      report.workerRecords=[...(row.workers||[]),...t.nodes.flatMap(n=>n.workers||[])]
      report.questionEvent=row.item?.question?.eventId
    }
    if(src){
      report.inboxStats=src.bots.map(b=>{
        const boxes=src.chats.filter(c=>c.bot===b.name).map(c=>src.observed.inboxes.get(c.id)).filter(Boolean)
        return {bot:b.name,checked:boxes.length,failed:boxes.filter(v=>v.error).length,
          truncated:boxes.filter(v=>v.truncated).length,ignored:boxes.reduce((n,v)=>n+(v.ignored?.length||0),0)}
      })
    }
    try{report.environment.orca=(await run(['status']))?.runtime?.appVersion||'未知'}
    catch(e){report.environment.orca='未知';report.environment.statusError=failure(e)}
    if(revision!==epoch)throw Error('日志已变化，请重新打开诊断日志。')
    const token=randomUUID()
    report.conclusion=headline(row,issues,steps,check)
    const preview={token,scope,version,orca:report.environment.orca,number:t?.number,round:selected,
      count:subjects.length,requirements:requirements.slice(0,100).map(r=>({...pick(r,'title number state pendingRequirement'),
        first:(row?launch:r.launch)?.source||''})),
      performance:{current:brief(current),slowest:slowest!==current?brief(slowest):null,
        count:performance.records.length,view:performance.views.at(-1)},
      at:src?.at||latest?.at,headline:report.conclusion,issues:issues.slice(0,10),steps,
      launchAttempts:journal.launchAttempts.map(a=>({
        ...pick(a,'at ms status subject failedStage error chatId compact'),
        steps:a.steps.map(s=>pick(s,'name ms ok error matches delay count'))
      })),
      matches:check?.matches,launch:launch?pick(launch,'source status id at body reason matchedInbox dashboardMarker'):
        prior?.body?{source:'dashboard',...pick(prior,'status at body')}:null,
      history:history.slice(-10).reverse().map(h=>({at:h.at,phase:h.phase,round:h.round,
        last:h.nodes.at(-1)?.slice(0,3),issue:h.issues[0]?.why})),
      errors:[latest?.error?.message,report.storageError?.message,journal.launchStorageError?.message,performance.saveError,report.ui.uiError,launch?.error?.message,
        ...(latest?.errors||[]).slice(0,5).map(x=>[x.bot,x.scope,x.message].filter(Boolean).join(' · '))].filter(Boolean),
      warnings:(latest?.warnings||[]).slice(0,5),priorProblem:report.previousProblem?.at}
    pins.set(token,jsonCopy(report))
    trim(pins,4)
    targets.set(token,{scope,id,key:row?key(row):null})
    trim(targets,8)
    return jsonCopy(preview)
  }
  async function save({token}){
    const report=pins.get(token)
    if(!report)throw Error('诊断快照已过期，请重新打开诊断日志。')
    const out=await writeReport(home,report)
    pins.delete(token)
    return out
  }
  return {sent,recordAttempt,observe,inspect,save,clear,forget,instrument,failed:(start,e)=>remember({at:Date.now(),ms:Date.now()-start,error:failure(e)})}
}
