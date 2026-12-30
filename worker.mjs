import {fileURLToPath} from 'node:url'
import {sessionStates,botActivity} from './live.mjs'
import {createWorkerTracker,attachWorkers} from './workers.mjs'
import {readReportImage} from './report-images.mjs'
import {createDecisions} from './decisions.mjs'
import {createDiagnostics} from './diagnostics.mjs'
import {beginAttempt,failure} from './launch-trace.mjs'
import {createSender,boardPathMatches,boardPhysical} from './sender.mjs'
import {createProfiler,processStart,processEnd} from './performance.mjs'
import {evidenceStore,inboxArgs} from './evidence.mjs'
import {treeLinks as makeLinks,treeService,instance} from './tree-links.mjs'
import {execFile} from 'node:child_process'
import {createHash} from 'node:crypto'
import {promises as fs} from 'node:fs'
import {command,physical,openRegular,samePath} from './platform.mjs'
import os from 'node:os'
import path from 'node:path'
import {cleanupService,removedKeys,removalKey,verifyClose} from './cleanup.mjs'
import {safe,eventData,detailContext,taskLogs} from './logs.mjs'
import {assemble,unlinkedTrees,TEAM,short} from './model.mjs'

// Orca writes only via the installed app's CLI. Git checks in cleanup.mjs are read-only.
const mapLimit=async(list,count,fn)=>{
  let next=0
  const rows=[]
  await Promise.all(Array.from({length:Math.min(count,list.length)},async()=>{
    while(next<list.length){let i=next++;rows[i]=await fn(list[i],i)}
  }))
  return rows
}
const err=message=>{throw new Error(message)}
// A bot chats close response can be ok:true with exit status 1 and a reason
// per chat. It means the host answered and kept one or more chats open.
export function parseResponse(args,e,stdout,stderr=''){
  let r
  try{r=JSON.parse(stdout.replace(/^\uFEFF/,''))}catch{try{r=JSON.parse(stderr.replace(/^\uFEFF/,''))}catch{}}
  if(args[0]==='bot'&&args[1]==='chats'&&args[2]==='close'&&r?.ok===true)
    verifyClose(r.result,args[args.indexOf('--bot')+1]||'Orca')
  if(r?.ok===true&&!e)return r.result
  const fallback=e?.killed?'Orca 响应超时，请刷新核对。':e?.code==='ENOENT'?'找不到本机 Orca 命令。':
    ['ECONNREFUSED','runtime_unavailable'].includes(e?.code||r?.error?.code)?'暂时无法连接本机 Orca。':
    'Orca 未返回可核实的操作结果，请刷新后核对。'
  throw Object.assign(Error(short(safe(r?.error?.message||fallback),240)),{code:r?.error?.code||e?.code||'invalid_response'})
}
export async function call(args,body) {
  const cli=await command('orca')
  const env={...process.env}
  for(const k of Object.keys(env)) if(/^ORCA_(?:TERMINAL|SESSION|CHAT|BOT|DISPATCH|RUN|ENVIRONMENT|PAIRING|ORCHESTRATION)/.test(k))delete env[k]
  delete env.ORCA_CLI_COMMAND
  delete env.ORCA_CLI_HANDOFF
  return new Promise((resolve,reject)=>{
    processStart()
    const child=execFile(cli,[...args,'--environment','local','--json'],{
      cwd:os.homedir(),env,timeout:14500,maxBuffer:10*1024*1024,encoding:'utf8',windowsHide:true
    },(e,stdout,stderr)=>{
      processEnd(Buffer.byteLength(stdout||''))
      try{resolve(parseResponse(args,e,stdout,stderr))}catch(reason){reject(reason)}
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(body||'')
  })
}

// Folder installs use "local", while Git and catalog installs use the repository owner.
// Prefer this worker's own install when a developer has both versions enabled.
export async function dashboardKey(run, moduleURL=import.meta.url){
  const root=path.dirname(fileURLToPath(moduleURL))
  const installedKey=path.basename(path.dirname(root))
  const {plugins}=await run(['plugin','list'])
  const candidates=plugins.filter(p=>p.name==='SDD Dashboard'&&
    /^[a-z0-9_-]+\.sdd-dashboard$/i.test(p.pluginKey)&&['running','idle'].includes(p.status))
  if(candidates.some(p=>p.pluginKey===installedKey))return installedKey
  if(candidates.length===1)return candidates[0].pluginKey
  err(candidates.length?'检测到多个 SDD Dashboard，请只启用一个版本。':'找不到已启用的 SDD Dashboard，请检查插件设置。')
}

// A .sddboard file is just an editor launcher. Never replace an existing user file.
export async function prepareBoard(home){
  const parent=path.join(home,'.orca'), dir=path.join(parent,'sdd-dashboard')
  for(const folder of [parent,dir]){
    try{await fs.mkdir(folder,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
    if(!await boardPhysical(folder)||!(await fs.lstat(folder)).isDirectory())
      err('请检查看板目录，它必须是本机普通目录。')
  }
  const file=path.join(dir,'SDD Dashboard.sddboard')
  try{await fs.writeFile(file,'{}\n',{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
  const info=await fs.lstat(file)
  if(!info.isFile()||info.nlink!==1||!await boardPhysical(file))err('看板入口必须是本机普通文件。')
  return file
}

async function indexReports(row){
  const root=row.t.path
  if(!row.t.treeId || !await physical(root))return []
  const dir=path.join(root,'.vibe')
  if(!await physical(dir))return []
  const files=await fs.readdir(dir,{withFileTypes:true}).catch(()=>[])
  return files.filter(d=>d.isFile()&&!d.name.startsWith('.')&&/^[^\x00-\x1f/\\]+\.md$/i.test(d.name)).map(d=>d.name).sort().slice(0,70)
}
async function reportPath(row,name){
  if(typeof name!=='string'||!(await indexReports(row)).includes(name))err('产物不存在或已移动。请刷新工作树。')
  const file=path.join(row.t.path,'.vibe',name)
  if(!await physical(file))err('只支持当前任务工作树内的普通 Markdown 文件。')
  return file
}
async function readReport(row,name){
  const file=await reportPath(row,name)
  const handle=await openRegular(file)
  try {
    const stat=await handle.stat()
    if(!stat.isFile()||stat.nlink!==1)err('不支持链接文件。')
    const buf=Buffer.alloc(Math.min(160000,stat.size))
    const {bytesRead}=await handle.read(buf,0,buf.length,0)
    return {text:buf.toString('utf8',0,bytesRead).replace(/(https?:\/\/)[^@\s/]+@/gi,'$1•••@'),truncated:stat.size>bytesRead}
  }finally{await handle.close()}
}

export function createService(orca,run=call,home=os.homedir()) {
  let state,loading,clearing,dispatching=false
  const profiler=createProfiler(orca.storage,run)
  run=profiler.query
  const diagnostics=createDiagnostics({run,storage:orca.storage,home,profiler})
  const evidence=evidenceStore(orca.storage)
  const workerSnapshot=createWorkerTracker(run,mapLimit)
  const eventsCache=new Map(),recent=new Map()
  // Bridge the time from a successful handoff to the first FeatureDev item.
  // Keep only the local chat fingerprints, never the user's description.
  const submitted=new Set()
  const pendingKey=id=>'pending.v1.'+createHash('sha256').update(id).digest('hex')
  const host=(op,input={})=>orca.host.call(op,input)
  const local=w=>!w.hostId||w.hostId==='local'
  const treeList=async()=> {
    const r=await run(['worktree','ps','--limit','500'])
    const rows=r.worktrees.filter(local).filter(w=>!w.isArchived&&w.path&&w.worktreeId)
    return {truncated:r.truncated,trees:rows.map(w=>({
      worktreeId:w.worktreeId,path:w.path,repoId:w.repoId,repo:w.repo,branch:w.branch,bot:w.bot,botHome:w.botHome,
      workspaceKind:w.workspaceKind,isMainWorktree:w.isMainWorktree,displayName:w.displayName,
      botOwner:w.botOwner,linkedItems:w.linkedItems,lastActivityAt:w.lastActivityAt,createdAt:w.createdAt,
      childWorktreeIds:w.childWorktreeIds,worktreeInstanceId:instance(w),
      liveTerminalCount:w.liveTerminalCount,unverifiableTerminalCount:w.unverifiableTerminalCount,
      agents:(w.agents||[]).map(a=>({id:a.orcaSessionId,paneKey:a.paneKey,state:a.state,interrupted:a.interrupted===true,updatedAt:a.updatedAt,
        agent:a.agentType||'',model:a.model||''}))
    }))}
  }
  async function show(item){
    const version=[item.uid,item.version,item.lastEventId,item.updatedAt].join(':')
    const cached=eventsCache.get(item.number)
    if(cached?.version===version)return cached.events
    let after
    const events=[]
    for(let i=0;i<24;i++){
      const reply=await run(['bot','item','show',String(item.number),...(after?['--after',after]:[])])
      if(reply.item.uid!==item.uid)err('事项已变化，请刷新。')
      for(const e of reply.events){
        // Use the original description with its author, not the mutable list summary.
        if(e.kind!=='commented'&&!(e.kind==='made'&&typeof e.data?.description==='string'&&e.data.description.includes('::')))continue
        const actor={kind:e.actor?.kind,botId:e.actor?.botId,chatId:e.actor?.chatId}
        const data=e.kind==='made'?{description:safe(e.data.description)}:eventData(e.data)
        events.push({id:e.id,kind:e.kind,actor,at:e.at,data})
      }
      if(!reply.nextCursor)break
      if(after===reply.nextCursor)err('事项历史分页不完整，请刷新后核对。')
      after=reply.nextCursor
      if(i===23)err('该事项的记录过多，请到 Orca 查看完整历史。')
    }
    eventsCache.set(item.number,{events,version})
    return events
  }
  async function listItems(bot) {
    let cursor
    const out=[]
    for(let i=0;i<6;i++){
      const p=await run(['bot','item','list','--bot',bot,'--all','--limit','100',...(cursor?['--cursor',cursor]:[])])
      for(const item of p.items)if(item.owner?.name===bot)out.push(item)
      if(!p.nextCursor)break
      if(cursor===p.nextCursor||i===5){out.incomplete=true;break}
      cursor=p.nextCursor
    }
    return out
  }
  const getChats=async bot=>{
    const list=await run(['bot','chats','--bot',bot,'--all'])
    if(list.nextCursor||list.truncated||!Array.isArray(list.chats))err(bot+' 聊天列表不完整。')
    return list.chats.map(c=>({id:c.id,bot,kind:c.kind,people:c.people,shared:c.shared,groupId:c.groupId,title:safe(c.title),home:c.home,closed:c.closed,lastActivityAt:c.lastActivityAt,lastTurn:c.lastTurn,lastAsked:safe(c.lastAsked),lastSaid:safe(c.lastSaid)}))
  }
  async function load(full,phase){
    const warnings=[],errors=[],start=Date.now()
    const failed=(scope,bot,e)=>errors.push({scope,bot,code:e.code,message:String(e.message||e).slice(0,500)})
    if(!state&&orca.storage?.keys){
      const keys=await orca.storage.keys().catch(()=>{warnings.push('无法恢复待建事项的需求。');return []})
      for(const key of keys)if(key.startsWith('pending.v1.'))submitted.add(key)
    }
    const [registered,{trees,truncated},projectList,removed]=await phase('base',()=>Promise.all([
      run(['bot','list']),treeList(),host('project.list').catch(e=>{failed('project.list','',e);return null}),removedKeys(orca.storage).catch(()=>{warnings.push('无法读取已移除的任务记录。');return new Set()})
    ]))
    if(truncated)warnings.push('工作树列表超过 500 项，部分关联可能不完整。')
    const projects=(projectList?.projects||trees.filter(w=>w.isMainWorktree).map(w=>({id:w.repoId,path:w.path,name:w.repo,kind:'git'})))
      .filter(p=>local(p)&&p.kind==='git'&&!p.hidden&&!boardPathMatches(p.path,boardDir)&&path.isAbsolute(p.path||'')).map(p=>({
        id:p.id,name:p.name,path:p.path,base:trees.find(w=>w.isMainWorktree&&(w.repoId===p.id||samePath(w.path,p.path)))?.branch?.replace(/^refs\/heads\//,'')||''
      }))
    const bots=TEAM.flatMap(name=>{
      const bs=registered.bots.filter(b=>b.name===name&&!b.host)
      if(bs.length!==1){warnings.push(name+' 未找到或重名。');return []}
      return [{name,id:bs[0].id,paused:!!bs[0].paused,agent:bs[0].agent||'',model:bs[0].model||''}]
    })
    if(!bots.length)err('没有找到本机 FeatureDev 团队。请先在 Orca 中创建 Bot。')
    const [items,chats]=[[],[]]
    let featureDevIncomplete=true
    const jobs=bots.flatMap(({name})=>[async()=>{
      const list=await listItems(name)
      if(name==='FeatureDev')featureDevIncomplete=!!list.incomplete
      if(list.incomplete)warnings.push(name+' 的事项列表超过读取上限。')
      items.push(...list)
    },async()=>chats.push(...await getChats(name))])
    await phase('lists',()=>mapLimit(jobs,4,async(job,i)=>{try{await job()}catch(e){
      failed(i%2?'bot chats':'bot item list',bots[Math.floor(i/2)].name,e)
      warnings.push(short(e.message,120))
    }}))
    // A partial list could turn a shared chat into a seemingly exclusive
    // chat. Keep the previous frame on a transient failure; fresh() rejects.
    const missingList=errors.find(e=>e.scope==='bot chats'||e.scope==='bot item list')
    if(state&&missingList)err(missingList.bot+' 列表读取失败，请刷新。已保留上次同步的进度。')
    const pendingWorkers=chats.length?phase('workers',workerSnapshot).catch(()=>({rows:[],partial:true})):{rows:[],partial:false}
    const agents=sessionStates(trees,chats)
    botActivity(bots,chats,agents,errors,truncated)
    const events=new Map()
    items.sort((a,b)=>b.lastActivityAt-a.lastActivityAt)
    await phase('history',()=>mapLimit(items.slice(0,120),4,async item=>{
      try{events.set(item.number,await show(item))}catch(e){failed('bot item show #'+item.number,item.owner.name,e);warnings.push('#'+item.number+' 暂时不能读取完整历史。')}
    }))
    if(items.length>120)warnings.push('已读取最近 120 个事项的节点记录。')
    for(const no of eventsCache.keys())if(!events.has(no))eventsCache.delete(no)
    for(const c of chats)c.botId=bots.find(b=>b.name===c.bot)?.id
    const observed=await phase('mail',()=>evidence.collect({items,chats,agents,run,mapLimit,warnings,full,pendingWorkers}))
    const {treeLinks,board}=await phase('assemble',()=>{
      const treeLinks=makeLinks(items,trees,observed.bindings,truncated||featureDevIncomplete?undefined:events)
      return {treeLinks,board:assemble({items,chats,trees,projects,agents,events,treeLinks,...observed})}
    })
    const rows=new Map(),itemsByNumber=new Map(items.map(i=>[i.number,i]))
    // Keep hidden rows in the ownership index. They can still share a chat or worktree.
    const allRows=board.tasks
    const incomplete=warnings.length>0
    for(const row of allRows)if(row.t.number)row.item=itemsByNumber.get(row.t.number)
    const workers=await phase('wait',()=>pendingWorkers)
    const data=await phase('local',async()=>{
      attachWorkers(allRows,workers.rows,chats)
      if(workers.partial)warnings.push('部分 Worker 归属或状态无法核实，仅显示已关联的记录。')
      allRows.sort((a,b)=>b.t.updated-a.t.updated)
      for(const {t} of allRows){
        if(!submitted.size||t.owner!=='FeatureDev'||!t.chatId)continue
        const key=pendingKey(t.chatId)
        if(!submitted.has(key))continue
        if(!t.number&&!t.closed)t.pendingRequirement=true
        else{
          submitted.delete(key)
          await orca.storage?.delete(key).catch(()=>{})
        }
      }
      // A finished chat turn is not a delivered requirement. A provider
      // failure before item creation may have neither lastSaid nor a state.
      const pending=allRows.filter(({t})=>t.pendingRequirement&&!t.shared&&t.state!=='run')
      await mapLimit(pending,3,async({t})=>{
        if(t.state==='done')t.state='hold'
        const chat=await run(['agent','read','orca_session_id:'+t.chatId,'--limit','2']).catch(()=>null)
        if(chat?.orcaSessionId!==t.chatId||!Array.isArray(chat.entries))return
        if(chat.state==='working'){t.state='run';return}
        const last=chat.entries.at(-1)
        if(last?.kind!=='error')return
        t.state='stop'
        t.startError=/ECONNRESET|connection dropped|ETIMEDOUT|ENOTFOUND|connection refused/i.test(last.text||'')
          ?'模型连接中断，尚未建项。请检查网络和模型服务后重试。'
          :'FeatureDev 建项受阻，请查看下方的错误信息或详细日志。'
        t.brief=t.startError
      })
      const kept=allRows.filter(row=>!removed.has(removalKey(row)))
      const orphans=removed.size?unlinkedTrees(kept,trees):board.orphans
      for(const row of [...kept,...orphans.map(t=>({t}))]){
        const t=row.t
        if(t.treeId&&!await physical(t.path)){t.missing=true;t.treeId=''}
        rows.set(t.id,row)
      }
      await evidence.persist(kept,observed.saved,warnings)
      const tasks=kept.map(row=>({...row.t,nodes:row.t.nodes.map(({i,r,state,workerCount,workerState})=>
        ({i,r,state,...(workerCount&&{workerCount}),...(workerState&&{workerState})}))}))
      let bytes=0,count=0
      const visible=[]
      for(const t of tasks){
        bytes+=Buffer.byteLength(JSON.stringify(t)); count+=2+t.nodes.length
        if(bytes>720000||count>7800){warnings.push('任务过多，当前只显示最近更新的部分任务。');break}
        visible.push(t)
      }
      return {tasks:visible,orphans:orphans.slice(0,150),bots,projects,updated:Date.now(),warnings:[...new Set(warnings)].slice(0,6)}
    })
    state={data,rows,trees,treeLinks,chats,agents,projects,bots,allRows,incomplete,featureDevIncomplete}
    try{await phase('logs',()=>diagnostics.observe({rows,items,chats,bots,agents,observed,workers,start,full,at:data.updated,warnings,errors}))}
    catch(e){diagnostics.failed(start,e)}
    return data
  }
  async function sync(force=false){
    if(clearing)await clearing.catch(()=>{})
    if(loading)return loading
    if(state&&Date.now()-state.data.updated<(force?1200:18000))return state.data
    const start=Date.now()
    loading=profiler.measure(force,load).catch(e=>{diagnostics.failed(start,e);throw e}).finally(()=>{loading=null})
    return loading
  }
  // Do not let a sync in progress write its old history back after a clear.
  function clearDiagnostics(input){
    if(clearing)throw Error('正在清除诊断日志，请稍后再试。')
    clearing=Promise.resolve(loading).catch(()=>{}).then(()=>diagnostics.clear(input)).finally(()=>{clearing=null})
    return clearing
  }
  async function fresh(){
    if(loading)await loading
    if(state)state.data={...state.data,updated:0}
    await sync(true)
    return state
  }
  const decisions=createDecisions({storage:orca.storage,fresh,run})
  const cleanup=cleanupService({storage:orca.storage,run,fresh,locked:()=>dispatching,
    forget:row=>Promise.all([evidence.forget(row),diagnostics.forget(row)]),
    invalidate:()=>{state=null}})
  const binding=treeService({fresh,store:evidence,physical,invalidate:()=>{state=null}})
  async function get(id){
    if(cleanup.busy())err('任务正在删除，请稍后重试。')
    if(!state)await sync()
    const row=state.rows.get(id)
    if(!row)err('任务已变化，请刷新后重试。')
    return row
  }
  const boardDir=path.join(home,'.orca','sdd-dashboard')
  async function openBoard(){
    const key=await dashboardKey(run)
    const file=await prepareBoard(home)
    await run(['plugin','open',key,'--editor',file])
    return 'SDD Dashboard'
  }
  async function verifiedTree(id){
    const previous=await get(id)
    const row=(await fresh()).rows.get(id)
    if(!row?.t.treeInstance||row.item?.uid!==previous.item?.uid||row.t.treeInstance!==previous.t.treeInstance||row.t.treeId!==previous.t.treeId)
      err('未关联工作树或工作树已更换，请刷新后核对。')
    return row
  }
  async function openTree({id,file}){
    const row=await verifiedTree(id)
    const {treeId,path:root}=row.t
    if(!treeId||!await physical(root))err('未关联工作树或目录已移除。')
    const w=(await treeList()).trees.find(w=>w.worktreeId===treeId&&instance(w)===row.t.treeInstance&&samePath(w.path,root)&&!w.botHome&&!w.isMainWorktree)
    if(!w)err('工作树已移动，请刷新后重试。')
    const full=file?await reportPath(row,file):null
    // Opening the workspace first can replace the visible frame before the editor is ready.
    if(full)await run(['file','open',full,'--worktree=id:'+treeId,'--focus'])
    else await host('workspace.open',{workspaceId:treeId})
    return {ok:true}
  }
  function target(row,i,r){
    if(i==null)return {id:row.t.chatId,bot:row.t.owner}
    if(row.t.nodes.some(n=>n.i===i&&n.r===r&&n.independent))err('该聊天有独立事项，请从对应 Bot 的记录打开。')
    return {id:row.t.nodes.find(n=>n.i===i&&n.r===r)?.chat,bot:TEAM[i+1]}
  }
  async function openChat({id,i,r}){
    const row=await get(id)
    const to=target(row,i,r)
    if(!to.id||!state.chats.some(c=>c.bot===to.bot&&c.id===to.id))err('未找到对应的 Bot 对话。')
    await run(['bot','chats','open',to.id,'--bot',to.bot,'--focus'])
    return {ok:true}
  }
  function workerFields({workers,workerCount,workerState}){
    return workers?.length?{workers,workerCount,...(workerState&&{workerState})}:{}
  }
  async function detail({id}){
    const row=await get(id)
    const {t}=row
    const [files,{messages,nodes},decision,history]=await Promise.all([
      indexReports(row),detailContext(run,row,state.chats),
      decisions.describe(row,state).catch(()=>({status:'blocked',note:'暂时无法核实问题，请刷新后重试。'})),
      decisions.history(row).catch(()=>[])
    ])
    let source=messages.length?'最近对话':'事项记录'
    if(!messages.length&&!t.number&&row.chat&&!row.chat.home){
      if(row.chat.lastAsked&&!row.chat.lastAsked.startsWith('─'))messages.push({user:true,text:short(row.chat.lastAsked,2400),at:0})
      if(row.chat.lastSaid&&row.chat.lastSaid!=='NO_REPLY')messages.push({user:false,text:short(row.chat.lastSaid,2400),at:0})
      source='最近消息'
    }
    // Actor IDs are only for the worker's decision checks. Owner replies
    // have no Bot IDs and Orca rejects even nested undefined fields.
    const events=(row.log||[]).slice(-160).map(e=>({
      id:e.id??null,at:e.at??0,i:e.i,r:e.r,user:e.user,dispatch:e.dispatch,text:short(e.text,2200),
      ...(e.ask!=null&&{ask:e.ask}),...(e.answers!=null&&{answers:e.answers})
    }))
    let bytes=0
    const log=events.reverse().filter(e=>(bytes+=Buffer.byteLength(JSON.stringify(e)))<340000).reverse()
    for(const n of nodes){
      const src=t.nodes.find(x=>x.i===n.i&&x.r===n.r)
      if(src?.workerCount)Object.assign(n,workerFields(src))
    }
    return {id,files,source,messages:messages.slice(-36),decision,history,log,nodes,
      ...workerFields({...t,workers:row.workers}),
      closeNote:safe(row.item?.closeNote,4000),closedAt:Number(row.item?.closedAt)||0,
      question:safe(row.question),description:safe(row.description),hasMore:(row.log?.length||0)>log.length}
  }
  const senderHandle=createSender({host,run,dir:boardDir,prepare:()=>prepareBoard(home),open:openBoard})
  function textOf(text){
    if(typeof text!=='string'||!text.trim()||text.length>3000||text.includes('\0'))err('请填写 1 至 3000 字的消息。')
    return text.trim()
  }
  async function once(key,fn,attempt){
    const now=Date.now()
    for(const [k,time] of recent)if(now-time>15000)recent.delete(k)
    if(attempt)attempt.guard={busy:!!dispatching,duplicate:recent.has(key),cleaning:!!cleanup.busy()}
    if(cleanup.busy())err('任务正在删除，请稍后重试。')
    if(dispatching||recent.has(key)){
      if(attempt)attempt.status='blocked'
      err(dispatching&&attempt?'上一条请求正在处理，请稍后核对。':'刚处理过这条消息，请刷新核对，避免重复发送。')
    }
    dispatching=true
    recent.set(key,now)
    try {
      const receipt=await fn()
      if(state)state.data={...state.data,updated:0}
      return receipt
    }catch(error){
      // Preflight failed before any send. Decisions have their own durable guard.
      if(key.startsWith('decision|')||attempt&&!attempt.sendStartedAt)recent.delete(key)
      throw error
    }finally{
      if(attempt?.sendStartedAt)recent.set(key,Date.now())
      dispatching=false
    }
  }
  async function create(input={},ctx){
    const trace=beginAttempt(input)
    const {record:a,step}=trace
    a.bot='FeatureDev'
    const {bot:requested,project,base,text}=input||{}
    const bot=a.bot
    const save=()=>diagnostics.recordAttempt(a)
    let launch
    try{
      await step('board.sync',async s=>{
        s.cached=!!state
        if(!state)await sync()
        s.projects=state.projects.length
      })
      await step('bot.list',async s=>{
        if(requested!==undefined&&requested!==bot)err('新需求只能派发给 FeatureDev。')
        const {bots}=await run(['bot','list'])
        const targets=bots.filter(b=>b.name===bot&&!b.host)
        s.matches=targets.length
        s.paused=!!targets[0]?.paused
        if(targets.length!==1||s.paused)err('请确认本机有且只有一个 FeatureDev，且未暂停。')
        a.botId=targets[0].id
      })
      const projectRow=state.projects.find(p=>p.id===project)
      const message=await step('input.validate',()=>{
        if(project&&!projectRow)err('目标项目已变化，请重新选择。')
        if(projectRow)a.project={name:projectRow.name,path:projectRow.path,id:projectRow.id}
        if(typeof base!=='string'||base.length>140||base&&(/[\s:~^?*\[\x00-\x1f]/.test(base)||base.includes('..')||base.startsWith('-')))err('请检查基准分支名称。')
        return textOf(text)
      })
      const body=message+(projectRow?'\n\n目标仓库：'+projectRow.name+'\n主仓路径：'+projectRow.path+'\n仓库 ID：'+projectRow.id+(base?'\n基准分支：'+base:''):'')
      const instruction='本次通过 SDD Dashboard 跟进。需要我决定时，请在本聊天的同一事项上用「需要你」逐题列出问题、选项和推荐项。当前节点完成后，再单独询问是否进入下一节点。'
      const subject=a.subject
      a.body=body+'\n\n'+instruction
      launch={source:'dashboard',at:a.at,attemptId:a.attemptId,subject,body:a.body}
      return await once(['new',bot,body].join('\n'),async()=>{
        await save()
        const before=await step('chats.before',async s=>{
          const ids=new Set((await getChats(bot)).map(c=>c.id))
          s.count=ids.size
          return ids
        })
        launch.from=a.from=await senderHandle(trace)
        // No retry loop crosses this boundary, including an ambiguous timeout.
        const checkTime=()=>{
          if(ctx?.signal?.aborted||Date.now()-a.at>38000)err('发件准备超时，请重新提交。')
        }
        checkTime()
        a.status='unconfirmed'
        await save()
        const receipt=await step('orchestration.send',async s=>{
          checkTime()
          a.sendStartedAt=Date.now()
          const r=await run(['orchestration','send','--from='+a.from,'--to=bot:'+bot,'--chat','new','--type','handoff','--full','--subject='+subject,'--body-file','-'],a.body)
          if(!r||typeof r!=='object'||r.ok===false||r.accepted===false)err('没有收到有效的发送回执。')
          a.status='accepted'
          a.acceptedAt=Date.now()
          a.messageId=s.messageId=r.message?.id||r.messageId||r.id||''
          a.to=s.to=r.message?.to_handle||r.to_handle||r.to||''
          s.chatId=r.chatId||''
          return r
        },{to:'bot:FeatureDev',type:'handoff',chat:'new'})
        const target=receipt.chatId||String(a.to).match(/^orca_session_id:([\w-]+)$/)?.[1]
        let id=target&&!before.has(target)&&/^[\w-]+$/.test(target)?target:''
        const after=await step('chats.after',async s=>{
          const chats=await getChats(bot)
          s.count=chats.length
          return chats
        }).catch(()=>[])
        const fresh=after.filter(c=>!before.has(c.id)&&!c.home&&!c.closed)
        if(!id&&a.messageId){
          const matches=await mapLimit(fresh,3,async c=>step('chat.inbox',async s=>{
            const inbox=await run(inboxArgs(c.id))
            s.match=!!inbox?.messages?.some(m=>m.id===a.messageId&&m.from_handle===a.from&&m.to_handle==='orca_session_id:'+c.id&&m.type==='handoff')
            return s.match?c.id:null
          },{chatId:c.id}).catch(()=>null))
          if(matches.filter(Boolean).length===1)id=matches.find(Boolean)
        }
        a.chatId=id
        await step('chat.link',()=>{}, {candidates:fresh.length,via:id?(id===target?'receipt':'inbox'):'pending',chatId:id})
        diagnostics.sent({...launch,status:'accepted',id:a.messageId,to:a.to,chatId:id,acceptedAt:a.acceptedAt})
        if(id){
          const key=pendingKey(id)
          submitted.add(key)
          await step('pending.save',()=>orca.storage?.set(key,Date.now())).catch(()=>{})
        }
        return {accepted:true,chatId:id}
      },a)
    }catch(e){
      a.error=failure(e)
      a.failedStage=a.status==='blocked'?'duplicate':e.code==='sender_workspace_missing'?'workspace.resolve':
        a.steps.findLast(s=>s.error&&s.error.message===a.error.message)?.name||a.steps.at(-1)?.name||'input'
      if(a.status==='accepted')return {accepted:true,chatId:a.chatId||''}
      if(a.status==='blocked'){
        delete a.body
        throw e
      }
      a.status=a.sendStartedAt?'unconfirmed':'notSent'
      diagnostics.sent({...launch,source:'dashboard',attemptId:a.attemptId,at:a.at,subject:a.subject,status:a.status,error:a.error})
      const notice=a.sendStartedAt?'发送结果未核实，请先查看 FeatureDev 原聊天，避免重复发送。':'需求未发送。'
      throw Object.assign(Error(notice+a.error.message),{code:a.error.code})
    }finally{
      a.finishedAt=Date.now()
      a.ms=a.finishedAt-a.at
      await save()
    }
  }
  async function reply({id,text}){
    const row=await get(id), t=row.t, message=textOf(text)
    if(!t.chatId||t.closed||t.orphan||t.shared||['wait','stop','cancel','unknown','interrupted'].includes(t.state))err('请在 Orca 原对话中核对并回复。')
    const chats=await getChats(t.owner)
    if(!chats.some(c=>c.id===t.chatId&&!c.closed))err('对话已关闭，请先在 Orca 中打开。')
    if(t.number){
      const items=await listItems(t.owner)
      const item=items.find(i=>i.number===t.number)
      if(items.incomplete||!item||item.chat?.id!==t.chatId||item.status!==t.phase||items.some(i=>i.number!==t.number&&i.chat?.id===t.chatId))err('事项或对话归属已变化，请刷新后在原对话中处理。')
    }
    return once([t.chatId,message].join('\n'),async()=>{
      await run(['agent','send','orca_session_id:'+t.chatId,'--text='+message])
      return {accepted:true,chatId:t.chatId}
    })
  }
  return diagnostics.instrument({
    'diagnostics.inspect':async input=>{if(clearing)await clearing;return diagnostics.inspect(input)},
    'diagnostics.export':async input=>{if(clearing)await clearing;return diagnostics.save(input)},
    'diagnostics.clear':clearDiagnostics,
    'board.load':async({force}={})=>{
      const previous=state?.data,waiting=!!loading,data=await sync(force===true)
      return {...data,loadMode:waiting?'joined':data===previous?'cache':'fresh'}
    },
    'board.open':openBoard,
    'task.detail':detail,
    'decision.submit':async input=>{
      if(!input||typeof input.id!=='string'||typeof input.token!=='string')err('请刷新问题后再提交。')
      return once(['decision',input.id,input.token].join('|'),async()=>{
        try{return await decisions.submit(input)}
        finally{if(state)state.data={...state.data,updated:0}}
      })
    },
    'task.logs':async({id,i,r})=>taskLogs(run,await get(id),state.chats,i,r),
    'task.previewDelete':cleanup.preview,
    'task.locateChat':cleanup.locate,
    'task.checkHistory':cleanup.checkHistory,
    'task.delete':cleanup.remove,
    'tree.options':binding.options,
    'tree.bind':binding.bind,
    'tree.open':openTree,
    'report.read':async({id,file})=>readReport(await verifiedTree(id),file),
    'report.image':async({id,file,src})=>{
      const row=await get(id)
      if(!row.t.treeInstance||!(await treeList()).trees.some(w=>w.worktreeId===row.t.treeId&&instance(w)===row.t.treeInstance))err('工作树已变化，请刷新。')
      return readReportImage(row.t.path,await reportPath(row,file),src)
    },
    'chat.open':openChat,
    'chat.create':create,
    'chat.reply':reply
  })
}

export default function activate(orca){
  const api=createService(orca)
  orca.commands.register('dashboard.open',api['board.open'])
  for(const [name,handler] of Object.entries(api))orca.panels.handle(name,async(input,ctx)=>{
    if(ctx?.signal?.aborted)err('已取消。')
    return handler(input||{},ctx)
  })
}
