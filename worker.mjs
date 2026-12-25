import {execFile} from 'node:child_process'
import {promises as fs,constants} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {cleanupService,removedKeys,removalKey,verifyClose} from './cleanup.mjs'
import {assemble,unlinkedTrees,TEAM,short} from './model.mjs'

// Orca writes only via the installed app's CLI. Git checks in cleanup.mjs are read-only.
const cli='/Applications/Orca.app/Contents/Resources/bin/orca'
const mapLimit=async(list,count,fn)=>{
  let next=0
  const rows=[]
  await Promise.all(Array.from({length:Math.min(count,list.length)},async()=>{
    while(next<list.length){let i=next++;rows[i]=await fn(list[i],i)}
  }))
  return rows
}
const safe = t=>short(String(t??'').replace(/(https?:\/\/)[^@\s/]+@/gi,'$1•••@').replace(/\b((?:password|token|api[_-]?key)\s*[=:]\s*)[^\s,，]+/ig,'$1•••'),12000)
const err=message=>{throw new Error(message)}
// A bot chats close response can be ok:true with exit status 1 and a reason
// per chat. It means the host answered and kept one or more chats open.
export function parseResponse(args,e,stdout,stderr=''){
  let r
  try{r=JSON.parse(stdout)}catch{try{r=JSON.parse(stderr)}catch{}}
  if(args[0]==='bot'&&args[1]==='chats'&&args[2]==='close'&&r?.ok===true)
    verifyClose(r.result,args[args.indexOf('--bot')+1]||'Orca')
  if(r?.ok===true&&!e)return r.result
  const fallback=e?.killed?'Orca 响应超时，请刷新核对。':e?.code==='ENOENT'?'找不到本机 Orca 命令。':
    ['ECONNREFUSED','runtime_unavailable'].includes(e?.code||r?.error?.code)?'暂时无法连接本机 Orca。':
    'Orca 未返回可核实的操作结果，请刷新后核对。'
  err(short(safe(r?.error?.message||fallback),240))
}
export function call(args,body) {
  const env={...process.env}
  for(const k of Object.keys(env)) if(/^ORCA_(?:TERMINAL|SESSION|CHAT|BOT|DISPATCH|RUN|ENVIRONMENT|PAIRING|ORCHESTRATION)/.test(k))delete env[k]
  return new Promise((resolve,reject)=>{
    const child=execFile(cli,[...args,'--environment','local','--json'],{
      cwd:os.homedir(),env,timeout:14500,maxBuffer:10*1024*1024,encoding:'utf8',windowsHide:true
    },(e,stdout,stderr)=>{
      try{resolve(parseResponse(args,e,stdout,stderr))}catch(reason){reject(reason)}
    })
    child.stdin.on('error',()=>{})
    child.stdin.end(body||'')
  })
}

const physical=async p=>p&&path.isAbsolute(p)&&(await fs.realpath(p).catch(()=>''))===p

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
    if(!await physical(folder)||!(await fs.lstat(folder)).isDirectory())
      err('请检查看板目录，它必须是本机普通目录。')
  }
  const file=path.join(dir,'SDD Dashboard.sddboard')
  try{await fs.writeFile(file,'{}\n',{flag:'wx',mode:0o600})}catch(e){if(e.code!=='EEXIST')throw e}
  const info=await fs.lstat(file)
  if(!info.isFile()||info.nlink!==1||!await physical(file))err('看板入口必须是本机普通文件。')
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
  const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
  try {
    const stat=await handle.stat()
    if(!stat.isFile()||stat.nlink!==1)err('不支持链接文件。')
    const buf=Buffer.alloc(Math.min(160000,stat.size))
    const {bytesRead}=await handle.read(buf,0,buf.length,0)
    return {text:buf.toString('utf8',0,bytesRead).replace(/(https?:\/\/)[^@\s/]+@/gi,'$1•••@'),truncated:stat.size>bytesRead}
  }finally{await handle.close()}
}

export function createService(orca,run=call,home=os.homedir()) {
  let state,loading,sender,dispatching=false
  const eventsCache=new Map(),recent=new Map()
  const host=(op,input={})=>orca.host.call(op,input)
  const local=w=>!w.hostId||w.hostId==='local'
  const treeList=async()=> {
    const r=await run(['worktree','ps','--limit','500'])
    const rows=r.worktrees.filter(local).filter(w=>!w.isArchived&&w.path&&w.worktreeId)
    return {truncated:r.truncated,trees:rows.map(w=>({
      worktreeId:w.worktreeId,path:w.path,repoId:w.repoId,repo:w.repo,branch:w.branch,bot:w.bot,botHome:w.botHome,
      workspaceKind:w.workspaceKind,isMainWorktree:w.isMainWorktree,displayName:w.displayName,
      linkedItems:w.linkedItems,lastActivityAt:w.lastActivityAt,createdAt:w.createdAt,
      childWorktreeIds:w.childWorktreeIds,worktreeInstanceId:w.worktreeInstanceId,
      liveTerminalCount:w.liveTerminalCount,unverifiableTerminalCount:w.unverifiableTerminalCount,
      agents:(w.agents||[]).map(a=>({id:a.orcaSessionId,state:a.state}))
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
      events.push(...reply.events.filter(e=>e.kind==='commented').map(e=>({
        id:e.id,kind:e.kind,actor:{kind:e.actor?.kind},at:e.at,data:{text:safe(e.data.text)}
      })))
      if(!reply.nextCursor||after===reply.nextCursor)break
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
    return list.chats.map(c=>({id:c.id,bot,title:safe(c.title),home:c.home,closed:c.closed,lastActivityAt:c.lastActivityAt,lastAsked:safe(c.lastAsked),lastSaid:safe(c.lastSaid)}))
  }
  async function load(){
    const warnings=[]
    const [registered,{trees,truncated},projectList,removed]=await Promise.all([
      run(['bot','list']),treeList(),host('project.list').catch(()=>null),removedKeys(orca.storage).catch(()=>{warnings.push('无法读取已移除的任务记录。');return new Set()})
    ])
    if(truncated)warnings.push('工作树列表超过 500 项，部分关联可能不完整。')
    const projects=(projectList?.projects||trees.filter(w=>w.isMainWorktree).map(w=>({id:w.repoId,path:w.path,name:w.repo,kind:'git'})))
      .filter(p=>local(p)&&p.kind==='git'&&!p.hidden&&p.path!==boardDir&&path.isAbsolute(p.path||'')).map(p=>({
        id:p.id,name:p.name,path:p.path,base:trees.find(w=>w.isMainWorktree&&(w.repoId===p.id||w.path===p.path))?.branch?.replace(/^refs\/heads\//,'')||''
      }))
    const bots=TEAM.flatMap(name=>{
      const bs=registered.bots.filter(b=>b.name===name&&!b.host)
      if(bs.length!==1){warnings.push(name+' 未找到或重名。');return []}
      return [{name,id:bs[0].id,paused:!!bs[0].paused}]
    })
    if(!bots.length)err('没有找到本机 FeatureDev 团队。请先在 Orca 中创建 Bot。')
    const [items,chats]=[[],[]]
    const jobs=bots.flatMap(({name})=>[async()=>{
      const list=await listItems(name)
      if(list.incomplete)warnings.push(name+' 的事项列表超过读取上限。')
      items.push(...list)
    },async()=>chats.push(...await getChats(name))])
    await mapLimit(jobs,4,async job=>{try{await job()}catch(e){warnings.push(short(e.message,120))}})
    const agents=new Map(trees.flatMap(t=>t.agents.map(a=>[a.id,a])))
    const events=new Map()
    items.sort((a,b)=>b.lastActivityAt-a.lastActivityAt)
    await mapLimit(items.slice(0,120),4,async item=>{
      try{events.set(item.number,await show(item))}catch(e){warnings.push('#'+item.number+' 暂时不能读取完整历史。')}
    })
    if(items.length>120)warnings.push('已读取最近 120 个事项的节点记录。')
    for(const no of eventsCache.keys())if(!events.has(no))eventsCache.delete(no)
    const board=assemble({items,chats,trees,projects,agents,events})
    const rows=new Map(),itemsByNumber=new Map(items.map(i=>[i.number,i]))
    // Keep hidden rows in the ownership index. They can still share a chat or worktree.
    const allRows=board.tasks
    const incomplete=warnings.length>0
    for(const row of allRows)if(row.t.number)row.item=itemsByNumber.get(row.t.number)
    const kept=allRows.filter(row=>!removed.has(removalKey(row)))
    const orphans=removed.size?unlinkedTrees(kept,trees):board.orphans
    for(const row of [...kept,...orphans.map(t=>({t}))]){
      const t=row.t
      if(t.treeId&&!await physical(t.path)){t.missing=true;t.treeId=''}
      rows.set(t.id,row)
    }
    const tasks=kept.map(row=>({...row.t,nodes:row.t.nodes.map(({i,r,state})=>({i,r,state}))}))
    let bytes=0,count=0
    const visible=[]
    for(const t of tasks){
      bytes+=Buffer.byteLength(JSON.stringify(t)); count+=2+t.nodes.length
      if(bytes>720000||count>7800){warnings.push('任务过多，当前只显示最近更新的部分任务。');break}
      visible.push(t)
    }
    const data={tasks:visible,orphans:orphans.slice(0,150),bots,projects,updated:Date.now(),warnings:[...new Set(warnings)].slice(0,6)}
    state={data,rows,trees,chats,agents,projects,bots,allRows,incomplete}
    return data
  }
  async function sync(force=false){
    if(loading)return loading
    if(state&&Date.now()-state.data.updated<(force?1200:18000))return state.data
    loading=load().finally(()=>{loading=null})
    return loading
  }
  async function fresh(){
    if(loading)await loading
    if(state)state.data.updated=0
    await sync(true)
    return state
  }
  const cleanup=cleanupService({storage:orca.storage,run,fresh,locked:()=>dispatching,
    invalidate:()=>{state=null}})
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
  async function openTree({id,file}){
    const row=await get(id)
    const {treeId,path:root}=row.t
    if(!treeId||!await physical(root))err('未关联工作树或目录已移除。')
    const w=(await treeList()).trees.find(w=>w.worktreeId===treeId&&w.path===root&&!w.botHome&&!w.isMainWorktree)
    if(!w)err('工作树已移动，请刷新后重试。')
    const full=file?await reportPath(row,file):null
    // Opening the workspace first can replace the visible frame before the editor is ready.
    if(full)await run(['file','open',full,'--worktree=id:'+treeId,'--focus'])
    else await host('workspace.open',{workspaceId:treeId})
    return {ok:true}
  }
  function target(row,i,r){
    if(i==null)return {id:row.t.chatId,bot:row.t.owner}
    return {id:row.t.nodes.find(n=>n.i===i&&n.r===r)?.chat,bot:TEAM[i+1]}
  }
  async function openChat({id,i,r}){
    const row=await get(id)
    const to=target(row,i,r)
    if(!to.id||!state.chats.some(c=>c.bot===to.bot&&c.id===to.id))err('未找到对应的 Bot 对话。')
    await run(['bot','chats','open',to.id,'--bot',to.bot,'--focus'])
    return {ok:true}
  }
  async function detail({id}){
    const row=await get(id)
    const {t}=row
    const files=await indexReports(row)
    const messages=[]
    let source='事项记录'
    // Several items may share Home. Never mix other items' messages into the selected one.
    if(t.chatId&&!t.shared&&!row.chat?.home) {
      try{
        const result=await run(['agent','read','orca_session_id:'+t.chatId,'--limit','80'])
        for(const entry of result.entries||[]){
          if(entry.kind!=='message'||!['user','assistant'].includes(entry.role)||!entry.text)continue
          if(/^(?:─+ From:|<system-|<orca[-_]|<environment_context|# AGENTS\.md|You are .+Orca)/i.test(entry.text.trim()))continue
          messages.push({user:entry.role==='user',text:short(safe(entry.text),2400)})
        }
        if(messages.length)source='最近对话'
      }catch{}
    }
    if(!messages.length&&!t.number&&row.chat){
      if(row.chat.lastAsked&&!row.chat.lastAsked.startsWith('─'))messages.push({user:true,text:row.chat.lastAsked})
      if(row.chat.lastSaid)messages.push({user:false,text:row.chat.lastSaid})
      source='最近消息'
    }
    const events=(row.log||[]).slice(-160).map(e=>({...e,text:short(e.text,1050)}))
    let bytes=0
    const log=events.reverse().filter(e=>(bytes+=Buffer.byteLength(e.text))<340000).reverse()
    return {id,files,source,messages:messages.slice(-36),log,nodes:t.nodes.map(({chat,...n})=>({...n,canOpen:!!chat})),
      question:row.question||'',description:row.description||'',hasMore:(row.log?.length||0)>log.length}
  }
  // A handoff to a new Bot chat requires a sender. Use only a dedicated, empty
  // terminal in the dashboard's own workspace. No command or input is sent to a shell.
  async function senderHandle(){
    const find=async()=> (await host('workspace.list')).workspaces.find(w=>local(w)&&w.path===boardDir)
    let folder=await find()
    if(!folder){await openBoard();folder=await find()}
    if(!folder)err('请从状态栏打开 SDD Dashboard 完整看板后重试。')
    const label='SDD Dashboard · 发件箱'
    const terminals=(await run(['terminal','list','--worktree=path:'+boardDir])).terminals
    if(sender&&terminals.some(t=>t.handle===sender&&(t.worktreeId===folder.id||t.worktreePath===boardDir)&&t.title===label&&!t.orphaned))return sender
    const newTerminal=await run(['terminal','create','--worktree=path:'+boardDir,'--title='+label])
    sender=newTerminal.terminal?.handle
    if(!sender)err('未能创建看板发件箱。')
    return sender
  }
  function textOf(text){
    if(typeof text!=='string'||!text.trim()||text.length>3000||text.includes('\0'))err('请填写 1 至 3000 字的消息。')
    return text.trim()
  }
  async function once(key,fn){
    const now=Date.now()
    for(const [k,time] of recent)if(now-time>15000)recent.delete(k)
    if(cleanup.busy())err('任务正在删除，请稍后重试。')
    if(dispatching||recent.has(key))err('刚处理过这条消息，请刷新核对，避免重复发送。')
    dispatching=true
    recent.set(key,now)
    try {
      const receipt=await fn()
      if(state)state.data.updated=0
      return receipt
    }finally{dispatching=false}
  }
  async function create({bot,project,base,text}){
    if(!state)await sync()
    const target=state.bots.find(b=>b.name===bot&&!b.paused)
    if(!target)err('这个 Bot 当前不可用。')
    const projectRow=state.projects.find(p=>p.id===project)
    if(project&&!projectRow)err('目标仓库已变化，请重新选择。')
    if(typeof base!=='string'||base.length>140||base&&(/[\s:~^?*\\[\x00-\x1f]/.test(base)||base.includes('..')||base.startsWith('-')))err('请检查基准分支名称。')
    const message=textOf(text)
    const body=message+(projectRow?'\n\n目标仓库：'+projectRow.name+'\n主仓路径：'+projectRow.path+'\n仓库 ID：'+projectRow.id+(base?'\n基准分支：'+base:''):'')
    const subject=Array.from(message.replace(/\s+/g,' ')).slice(0,62).join('')
    return once(['new',bot,body].join('\n'),async()=>{
      const before=new Set((await getChats(bot)).map(c=>c.id))
      const from=await senderHandle()
      const receipt=await run(['orchestration','send','--from='+from,'--to=bot:'+bot,'--chat','new','--type','handoff','--subject='+subject,'--body-file','-'],body)
      const after=await getChats(bot).catch(()=>[])
      const fresh=after.filter(c=>!before.has(c.id)&&!c.home&&!c.closed)
      const id=fresh.find(c=>JSON.stringify(receipt).includes(c.id)||c.title?.includes(subject))?.id||''
      return {accepted:true,chatId:id}
    })
  }
  async function reply({id,text}){
    const row=await get(id), t=row.t, message=textOf(text)
    if(!t.chatId||t.closed||t.orphan||t.shared||t.state==='wait'||t.state==='stop')err('请在 Orca 原对话中核对并回复。')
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
  return {
    'board.load':({force}={})=>sync(force===true),
    'board.open':openBoard,
    'task.detail':detail,
    'task.previewDelete':cleanup.preview,
    'task.locateChat':cleanup.locate,
    'task.checkHistory':cleanup.checkHistory,
    'task.delete':cleanup.remove,
    'tree.open':openTree,
    'report.read':async({id,file})=>readReport(await get(id),file),
    'chat.open':openChat,
    'chat.create':create,
    'chat.reply':reply
  }
}

export default function activate(orca){
  const api=createService(orca)
  orca.commands.register('dashboard.open',api['board.open'])
  for(const [name,handler] of Object.entries(api))orca.panels.handle(name,async(input,ctx)=>{
    if(ctx?.signal?.aborted)err('已取消。')
    return handler(input||{},ctx)
  })
}
