import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {promises as fs} from 'node:fs'
import path from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {TEAM} from './model.mjs'

const exec=promisify(execFile)
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const closed=s=>['done','canceled','cancelled'].includes(s)
const fail=message=>{throw new Error(message)}
const exists=async p=>fs.lstat(p).catch(e=>{if(e.code!=='ENOENT')throw e;return null})
const refusalTexts=[
  [/no such chat/i,'未找到这条聊天，请刷新看板。'],
  [/home chat/i,'主聊天不能关闭。'],
  [/group chat/i,'群聊不能单独关闭。'],
  [/teammate/i,'这条聊天属于其他成员，或仍有成员在查看。'],
  [/chat you are asking from/i,'当前聊天正在被使用，请先切到其他聊天。'],
  [/someone is looking/i,'有人正在查看这条聊天，请先切到其他聊天。'],
  [/running workers|unread mail|unanswered request/i,'仍有运行中的 Worker、未读消息或待答请求。'],
  [/open items/i,'有关联事项还未结束，请先完成或取消。'],
  [/automation/i,'有自动化任务在使用这条聊天。'],
  [/another app/i,'这条聊天关联了外部应用。'],
  [/is a worker/i,'这条聊天属于 Worker。'],
  [/working|waits for an answer|message waiting/i,'聊天可能还在运行、等待答复或有待处理消息。'],
  [/changed while/i,'聊天状态已改变，请重新检查。']
]
export function verifyClose(receipt,bot){
  const failures=receipt?.chats?.filter(c=>c.status==='refused')||[]
  if(failures.length){
    const reasons=[...new Set(failures.map(c=>refusalTexts.find(([re])=>re.test(c.reason))?.[1]||
      (typeof c.reason==='string'&&c.reason.slice(0,140))||'Orca 没有说明原因。'))]
    fail(bot+' 有 '+failures.length+' 条聊天未能关闭。'+reasons.join(' '))
  }
}

const checkSignal=ctx=>{if(ctx?.signal?.aborted)fail('操作已中断，请刷新核对结果。')}

// No titles, paths or messages are stored. Reopening an item or a closed chat brings it back.
export function removalKey(row){
  const {t,item,chat}=row
  const key=item?['item',item.uid,closed(item.status)]:['chat',t.owner,t.chatId,chat?.closed?'closed':chat?.lastActivityAt]
  return 'removed.v1.'+hash(key)
}
export async function removedKeys(storage){
  return new Set(storage?(await storage.keys()).filter(k=>k.startsWith('removed.v1.')):[])
}

async function git(root,...args){
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!k.startsWith('GIT_')))
  env.GIT_TERMINAL_PROMPT='0'
  env.GIT_NO_LAZY_FETCH='1'
  const {stdout}=await exec('/usr/bin/git',['--no-optional-locks','-c','core.fsmonitor=false','-C',root,...args],
    {env,timeout:12000,maxBuffer:12*1024*1024,encoding:'utf8'})
  return stdout
}
const metadata=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs]
async function inspectGit(w,main){
  const root=w.path
  if(!path.isAbsolute(root)||root!==await fs.realpath(root)||main.path!==await fs.realpath(main.path)||
     !(await fs.lstat(path.join(root,'.git'))).isFile())fail('无法核实工作树的真实目录。')
  const [list,ref,raw]=await Promise.all([
    git(main.path,'worktree','list','--porcelain','-z'),
    git(root,'symbolic-ref','HEAD'),
    git(root,'status','--porcelain=v1','-z','--untracked-files=all','--ignored=matching','--ignore-submodules=none')
  ])
  const entries=list.split('\0\0').map(x=>x.split('\0'))
  const record=entries.find(x=>x[0]==='worktree '+root)
  if(entries[0]?.[0]!=='worktree '+main.path||record===entries[0]||!record?.includes('branch '+w.branch)||
     !w.branch.startsWith('refs/heads/')||ref.trim()!==w.branch||record.some(x=>/^(locked|prunable)\b/.test(x))||
     entries.some(x=>x[0].startsWith('worktree '+root+'/')))fail('工作树已锁定、嵌套或与 Git 记录不一致。')
  const files=[],stats=[],lines=raw.split('\0')
  for(let i=0;i<lines.length&&lines[i];i++){
    const status=lines[i].slice(0,2),name=lines[i].slice(3)
    if(!name||path.isAbsolute(name)||name.split('/').includes('..')||name.includes('\ufffd'))fail('文件名无法安全核对。')
    if(/[RC]/.test(status))i++
    if(files.length>=3000)fail('改动过多，请先在工作树中整理文件。')
    files.push({status,name})
    const stat=await exists(path.join(root,name))
    stats.push(stat?metadata(stat):null)
  }
  const reports=[],vibe=path.join(root,'.vibe')
  if((await exists(vibe))?.isDirectory()){
    const docs=(await fs.readdir(vibe,{withFileTypes:true})).filter(d=>d.isFile()&&/\.md$/i.test(d.name)).map(d=>d.name).sort()
    for(const name of docs){
      reports.push(name)
      stats.push(metadata(await fs.lstat(path.join(vibe,name))))
    }
  }
  const dirty=files.filter(f=>f.status!=='!!').length
  if(dirty){
    // A forced removal must never touch submodules or nested repositories.
    const modes=await git(root,'ls-files','--format=%(objectmode)')
    if(/^160000$/m.test(modes)||files.some(f=>f.status==='??'&&f.name.endsWith('/')))fail('检测到子模块或嵌套仓库，请在 Orca 中手动核对。')
  }
  const dir=await fs.stat(root)
  return {dirty,ignored:files.length-dirty,files:files.slice(0,100),reports:reports.length,
    fingerprint:hash([w.worktreeInstanceId,w.createdAt,dir.dev,dir.ino,record,raw,stats,reports])}
}

const linked=(item,w)=>item?.links?.some(l=>[l.ref,l.worktreeId,l.id,l.path].some(v=>v===w.worktreeId||v===w.path))
const mentions=(row,w)=>[row.item?.description,...(row.log||[]).filter(e=>!e.user).map(e=>e.text)]
  .some(text=>text?.split(/[\s，。；;）】"'\x60<>|]+/).some(part=>part===w.worktreeId||part.endsWith('：'+w.worktreeId)||part.endsWith(':'+w.worktreeId)||part.endsWith('='+w.worktreeId)))
const itemNum=l=>l.number??l.itemNumber
async function treePlan(row,state,blocked){
  const {t,item}=row
  if(!t.treeId){
    if(t.path&&await exists(t.path))blocked.push('原目录仍在，但无法核实 Orca 工作树，请先在 Orca 核对。')
    return {keep:t.path?'原工作树已不在本机列表，不处理目录。':'未关联工作树。'}
  }
  const matches=state.trees.filter(w=>w.worktreeId===t.treeId||w.path===t.path)
  const w=matches[0],main=state.trees.find(x=>x.isMainWorktree&&x.repoId===w?.repoId)
  const keep=reason=>({keep:reason,path:t.path,branch:t.branch})
  if(matches.length!==1||!main||!item||w.isMainWorktree!==false||w.botHome||w.workspaceKind!=='git'||
     w.bot!==t.owner||!w.repoId||w.worktreeId!==w.repoId+'::'+t.path||w.path!==t.path||
     w.branch===main.branch||!w.worktreeInstanceId)return keep('无法核实任务独占的工作树，保留目录和分支。')
  const links=w.linkedItems||[]
  if(!linked(item,w)&&!links.some(l=>itemNum(l)===t.number)&&!mentions(row,w))
    return keep('缺少事项与工作树的明确关联，保留目录和分支。')
  if(links.some(l=>itemNum(l)!==t.number)||state.allRows.some(r=>r!==row&&
    (r.t.treeId===w.worktreeId||r.t.path===w.path||linked(r.item,w)||mentions(r,w))))
    return keep('其他任务也引用了这棵工作树，保留目录和分支。')
  if(w.childWorktreeIds?.length||state.trees.some(x=>x.path.startsWith(w.path+'/')))blocked.push('工作树包含其他工作区，请先在 Orca 中核对。')
  if(w.agents.length||w.unverifiableTerminalCount)blocked.push('工作树仍有 Agent 或无法确认状态的终端，请先在 Orca 中关闭。')
  let gitInfo
  try{gitInfo=await inspectGit(w,main)}catch(e){
    blocked.push(e.code?'无法读取 Git 状态，请先检查工作树和分支。':e.message)
    return keep('本次不会移除目录。')
  }
  const terminals=w.liveTerminalCount
  if(gitInfo.dirty&&(terminals!==0||w.unverifiableTerminalCount!==0))
    blocked.push('这棵工作树有未提交的改动。请先关闭树内终端，再点「重新检查」。')
  return {id:w.worktreeId,path:w.path,branch:t.branch,terminals,...gitInfo}
}

function chatPlan(row,state,blocked,mode){
  const {t}=row
  const byId=new Map(state.chats.map(c=>[c.id,c]))
  const ids=new Set([t.chatId,...t.nodes.map(n=>n.chat)].filter(Boolean))
  const childNo=c=>Number(c.title?.match(/^FeatureDev\s*[:：]\s*(?:事项\s*#?|#)\s*(\d+)\b/i)?.[1]||0)
  if(t.owner==='FeatureDev'&&t.number)for(const c of state.chats)if(c.bot!=='FeatureDev'&&childNo(c)===t.number)ids.add(c.id)
  const chats=[]
  const recorded=(r,id)=>r.log?.some(e=>!e.user&&e.text.includes(id))
  for(const id of [...ids].sort()){
    const c=byId.get(id)
    if(!c){
      if(!t.number||id!==t.chatId)blocked.push('未找到原对话，请刷新核对。')
      continue
    }
    const root=id===t.chatId,shared=state.allRows.some(r=>r!==row&&(r.t.chatId===id||r.t.nodes.some(n=>n.chat===id)||recorded(r,id)))
    let keep=''
    if(c.home)keep=shared?'共用主聊天':'主聊天'
    else if(shared)keep='其他任务也在使用'
    else if(c.closed&&mode==='close')keep='已关闭'
    else if(!TEAM.includes(c.bot)||!uuid.test(id)||c.home!==false||typeof c.closed!=='boolean'||
      (root?c.bot!==t.owner:!t.number||t.owner!=='FeatureDev'||childNo(c)!==t.number||!recorded(row,id)))keep='无法核实归属'
    else if(['working','permission','waiting','blocked'].includes(state.agents.get(id)?.state))
      blocked.push(c.bot+' 仍在运行或等待回答，请先在原对话中处理。')
    chats.push({id,bot:c.bot,keep,closed:c.closed,at:c.lastActivityAt,title:c.title})
  }
  return chats
}

async function plan(state,id,mode){
  const row=state.rows.get(id)
  if(!row||row.t.orphan)fail('任务已变化，请刷新后重试。')
  const {t,item}=row,blocked=[]
  if(state.incomplete)blocked.push('本机事项、对话或工作树记录不完整，请刷新后再试。')
  if(t.number&&(!item?.uid||!Number.isSafeInteger(item.version)||(item.chat?.id||'')!==t.chatId))
    blocked.push('无法核实事项版本或归属。')
  const cancel=!!item&&!closed(item.status)
  if(cancel&&!['planned','waiting','needs_you','in_progress'].includes(item.status))blocked.push('请先在 Orca 确认事项状态。')
  const chats=chatPlan(row,state,blocked,mode)
  const historyBlocked=blocked.length>0
  const tree=await treePlan(row,state,blocked)
  const challenge=tree.dirty||tree.ignored?'删除 #'+String(t.number).padStart(3,'0'):''
  const signature=hash([mode,id,t.title,t.owner,t.updated,t.phase,item?.uid,item?.version,item?.lastEventId,state.bots.map(b=>b.id),chats,tree,blocked,t.chatId])
  const {id:treeId,fingerprint,...summary}=tree
  const view={id,mode,title:t.title,number:t.number,tree:summary,cancel,blocked,historyBlocked,challenge,
    chats:chats.map(({bot,keep,title,closed},slot)=>({bot,keep,closed,slot,title:title?.slice(0,120)||''}))}
  return {row,chats,tree,signature,view}
}

export function cleanupService({storage,run,fresh,locked,invalidate}){
  const pending=new Map()
  let busy=false
  const key=ctx=>ctx?.panel?.id||'local'
  // Native deletion belongs to the owner in Orca. A ticket allows only locating a
  // listed chat and reading its presence. It cannot delete, close, or switch targets.
  function selected(input,ctx){
    const t=pending.get(key(ctx))
    if(!t||t.mode!=='permanent'||!input.review||input.review!==t.review||t.id!==input.id||
       t.watchUntil<Date.now()||!Number.isSafeInteger(input.slot)||!t.targets[input.slot])
      fail('聊天清单已变化，请重新检查。')
    return {ticket:t,target:t.targets[input.slot]}
  }
  function sameBot(bots,target){
    const found=bots.filter(b=>b.name===target.bot&&!b.host)
    if(found.length!==1||!target.botId||found[0].id!==target.botId)fail('Bot 已变化，请重新检查。')
  }
  async function locate(input,ctx){
    if(busy||locked())fail('正在处理其他操作。')
    const {ticket,target}=selected(input,ctx)
    const state=await fresh()
    sameBot(state.bots,target)
    const row=state.rows.get(ticket.id)
    if(state.incomplete||!row||row.item?.uid!==ticket.uid)fail('任务或聊天归属有变，请重新检查。')
    const blocked=[]
    const now=chatPlan(row,state,blocked,'permanent').find(c=>c.id===target.id)
    if(!now||now.keep||now.bot!==target.bot||now.title!==target.title||now.closed!==target.closed||blocked.length)
      fail('这条聊天已变化或不可操作，请重新检查。')
    checkSignal(ctx)
    selected(input,ctx)
    if(busy||locked())fail('正在处理其他操作。')
    await run(['bot','chats','open',target.id,'--bot',target.bot,'--focus'])
    if(target.closed)target.closed=false
    return {opened:true}
  }
  async function checkHistory(input,ctx){
    const {ticket,target}=selected(input,ctx)
    const all=await run(['bot','chats','--bot',target.bot,'--all'])
    if(!Array.isArray(all.chats)||all.nextCursor||all.truncated)fail('聊天列表不完整，暂时无法核实。')
    const found=all.chats.find(c=>c.id===target.id)
    if(found){target.closed=found.closed===true;return {present:true,closed:target.closed}}
    // Check the full owner roster, including closed/archived conversations, before
    // treating a missing chat as removed. Never infer removal from a failed read.
    const state=await fresh()
    checkSignal(ctx)
    selected(input,ctx)
    sameBot(state.bots,target)
    if(state.incomplete||state.chats.some(c=>c.id===target.id))fail('聊天列表发生变化，请重新检查。')
    const row=state.rows.get(ticket.id)
    return {present:false,taskPresent:!!row&&row.item?.uid===ticket.uid}
  }
  async function preview({id,mode='permanent',previousReview},ctx){
    if(!['permanent','close'].includes(mode))fail('请选择聊天处理方式。')
    if(!storage)fail('无法读取看板私有存储。')
    if(busy||locked())fail('正在处理其他操作，请稍后再试。')
    for(const [k,v] of pending)if(v.watchUntil<Date.now())pending.delete(k)
    const state=await fresh()
    const {row,view,signature,chats}=await plan(state,id,mode)
    checkSignal(ctx)
    const targets=chats.map(c=>c.keep?null:{...c,botId:state.bots.find(b=>b.name===c.bot)?.id})
    const waiting=mode==='permanent'&&targets.some(Boolean)
    const token=view.blocked.length||waiting?'':randomUUID()
    const review=waiting&&!view.historyBlocked?randomUUID():''
    if(busy||locked())fail('正在处理其他操作，请稍后再试。')
    const prior=pending.get(key(ctx))
    const continuing=previousReview&&previousReview===prior?.review&&id===prior.id&&
      prior.uid===row.item?.uid&&mode==='permanent'&&!state.incomplete
    const observed=new Map(continuing?prior.observed:[])
    for(const c of targets)if(c)observed.set(c.id,{bot:c.bot,botId:c.botId})
    let verified=0
    for(const [chatId,entry] of observed){
      sameBot(state.bots,entry)
      if(!state.chats.some(c=>c.id===chatId))verified++
    }
    pending.set(key(ctx),{token,signature,id,mode,targets,review,observed,uid:row.item?.uid,
      until:Date.now()+120000,watchUntil:Date.now()+20*60000})
    return {...view,token,review,verified}
  }
  async function remove({id,token,branch=false,confirmation=''},ctx){
    const ticket=pending.get(key(ctx))
    if(busy||locked())fail('正在处理其他操作，请稍后核对。')
    if(!token||token!==ticket?.token||ticket.id!==id||ticket.until<Date.now())fail('预览已过期，请重新检查。')
    pending.delete(key(ctx))
    busy=true
    const mode=ticket.mode
    const steps=[]
    // Worktree removal runs last, after item and chat status have been checked.
    try{
      const p=await plan(await fresh(),id,mode),{tree,view,row}=p
      if(p.signature!==ticket.signature||view.blocked.length||ticket.until<Date.now())fail('任务、会话或文件已有变化，请重新检查。')
      if(confirmation!==view.challenge||typeof branch!=='boolean'||branch&&!tree.id)fail('请核对删除范围和确认文字。')
      if(mode==='permanent'&&p.chats.some(c=>!c.keep))fail('仍有聊天待你在 Orca 中删除。')
      const {t,item}=row
      checkSignal(ctx)
      if(view.cancel){
        try{
          await run(['bot','item','set',String(t.number),'--expected-version',String(item.version),'--status','canceled','--reason','用户在 SDD Dashboard 确认删除任务'])
          const result=await run(['bot','item','show',String(t.number)])
          if(result.item.uid!==item.uid||!['canceled','cancelled'].includes(result.item.status))fail('未确认事项已取消。')
        }catch(e){fail('请先在 Orca 原对话取消或结束事项，再重试。'+e.message)}
        steps.push('已取消事项')
      }
      const close=p.chats.filter(c=>!c.keep)
      if(view.cancel){
        const after=await plan(await fresh(),id,mode)
        if(after.view.blocked.length||after.view.cancel||after.row.item?.uid!==item.uid||hash(after.tree)!==hash(tree)||
           hash(after.chats.map(c=>[c.id,c.keep]))!==hash(p.chats.map(c=>[c.id,c.keep])))
          fail('取消事项后关联内容有变，请重新检查。')
      }
      for(const bot of [...new Set(close.map(c=>c.bot))]){
        checkSignal(ctx)
        const ids=close.filter(c=>c.bot===bot).map(c=>c.id)
        verifyClose(await run(['bot','chats','close',...ids,'--bot',bot]),bot)
        const list=await run(['bot','chats','--bot',bot,'--all'])
        if(!ids.every(id=>list.chats?.some(c=>c.id===id&&c.closed===true)))
          fail(bot+' 有对话未能关闭。请离开该对话，检查运行状态和未读消息后重试。')
        steps.push('已关闭 '+bot+' 对话')
      }
      // Recheck the exact instance and Git state after closing chats. The UI never supplies a path.
      const latest=await plan(await fresh(),id,mode)
      if(latest.view.blocked.length||latest.view.cancel||latest.row.item?.uid!==item?.uid||
         hash(latest.tree)!==hash(tree)||latest.chats.some(c=>!c.keep||close.some(a=>a.id===c.id)&&c.keep!=='已关闭')||
         hash(latest.chats.map(c=>c.id))!==hash(p.chats.map(c=>c.id)))fail('任务或工作树状态有变，请重新检查。')
      checkSignal(ctx)
      if(tree.id){
        const args=['worktree','rm','--worktree','id:'+tree.id]
        if(branch)args.push('--delete-branch')
        if(tree.dirty&&view.challenge&&confirmation===view.challenge)args.push('--force')
        const receipt=await run(args)
        if(receipt?.removing||await exists(tree.path))fail('工作树尚未确认移除，请在 Orca 核对。')
        const list=await run(['worktree','ps','--limit','500'])
        if(list.truncated||list.worktrees.some(w=>w.worktreeId===tree.id||w.path===tree.path))fail('工作树仍在列表中，请刷新后核对。')
        steps.push('已移除工作树')
        steps.push(receipt?.branchDeleted===true?'已删除本地分支':receipt?.branchDeleted===false?
          (branch?'Orca 已保留本地分支，未确认可安全删除':'已保留本地分支'):'分支状态未确认，请在 Git 核对')
      }
      const marker=removalKey(latest.row)
      await storage.set(marker,Date.now())
      if(!(await removedKeys(storage)).has(marker))fail('无法保存看板移除记录。')
      return {id,steps,closed:close.length}
    }catch(e){
      fail((steps.length?steps.join('，')+'。':'')+'任务仍保留在看板中。'+e.message)
    }finally{
      invalidate()
      busy=false
    }
  }
  return {preview,locate,checkHistory,remove,busy:()=>busy}
}
