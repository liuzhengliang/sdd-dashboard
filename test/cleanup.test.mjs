import {test} from 'node:test'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import {command} from '../platform.mjs'
import {TEAM} from '../model.mjs'
import {createService,parseResponse} from '../worker.mjs'
import {cleanupService} from '../cleanup.mjs'

// Every Orca command is simulated. Only the disposable Git repository below is real.
async function fixture(t,{gitTree=false,home=false,shared=false,open=false,chatOnly=false,persistent=false}={}){
  const state={calls:[],writes:[],hidden:new Map(),items:[],chats:[],trees:[],events:[],mail:[],refuseChat:false,refuseItem:false}
  const storage={keys:async()=>[...state.hidden.keys()],set:async(k,v)=>state.hidden.set(k,v)}
  if(persistent)Object.assign(storage,{get:async k=>state.hidden.get(k),delete:async k=>state.hidden.delete(k)})
  const host={call:async()=>({projects:[]})}
  const root={bot:'FeatureDev',id:randomUUID(),home:home||shared,title:'单独任务',closed:false,lastActivityAt:1}
  const child={bot:'Design',id:randomUUID(),home:false,title:'任意标题',closed:false,lastActivityAt:2}
  const item={uid:randomUUID(),number:1,title:'清理测试',chat:{id:root.id,kind:root.home?'home':'chat'},owner:{name:root.bot,botId:'bot0'},version:2,description:'',status:open?'needs_you':'done'}
  state.chats.push(root)
  if(!chatOnly){
    state.chats.push(child)
    state.items.push(item)
    state.mail.push({id:'msg_a',from_handle:'orca_session_id:'+root.id,to_handle:'orca_session_id:'+child.id,type:'handoff',created_at:1407,sequence:1})
    if(shared)state.items.push({...item,number:2,uid:randomUUID()})
  }
  if(gitTree){
    const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'sdd-delete-test-')))
    t.after(()=>fs.rm(dir,{recursive:true,force:true}))
    const main=path.join(dir,'repo'),tree=path.join(dir,'worktree')
    const git=await command('git')
    const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:path.join(dir,'no-global-config'),GIT_ALLOW_PROTOCOL:''}
    for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY'])delete env[k]
    state.git=(...args)=>execFileSync(git,['-c','user.name=SDD Test','-c','user.email=test@example.invalid','-c','core.hooksPath='+path.join(dir,'no-hooks'),...args],{env,cwd:dir,encoding:'utf8',stdio:'pipe'})
    state.git('init','-b','main',main)
    await fs.writeFile(path.join(main,'.gitignore'),'.vibe/\n')
    await fs.writeFile(path.join(main,'tracked'),'before')
    state.git('-C',main,'add','.gitignore','tracked')
    state.git('-C',main,'commit','-m','fixture')
    state.git('-C',main,'worktree','add','-b','task/local',tree)
    const repoId=randomUUID(),w={worktreeId:repoId+'::'+tree,workspaceKind:'git',isMainWorktree:false,bot:'FeatureDev',path:tree,
      worktreeInstanceId:randomUUID(),repoId,branch:'refs/heads/task/local',agents:[],liveTerminalCount:0,unverifiableTerminalCount:0}
    state.trees.push(w,{...w,path:main,worktreeId:repoId+'::'+main,branch:'refs/heads/main',isMainWorktree:true,bot:null})
    item.links=[{worktreeId:w.worktreeId}]
    Object.assign(state,{dir,tree,main,w})
  }
  async function run(args){
    state.calls.push(args)
    const verb=args.slice(0,2).join(' ')
    if(verb==='bot list')return {bots:TEAM.map((name,i)=>({name,id:'bot'+i}))}
    if(verb==='orchestration run-list'){assert.deepEqual(args.slice(2),['--limit','100','--full']);return {runs:[]}}
    if(verb==='orchestration worker-list')return {workers:state.workers||[]}
    if(verb==='orchestration dispatch-show')return {dispatch:state.dispatch}
    if(verb==='orchestration inbox')return {messages:state.mail.filter(m=>m.to_handle===args[3])}
    if(verb==='worktree ps')return {worktrees:state.trees}
    if(verb==='bot item'&&args[2]==='list')return {items:structuredClone(state.items.filter(i=>i.owner.name===args[4]))}
    if(verb==='bot item'&&args[2]==='show')return {item:structuredClone(state.items.find(i=>String(i.number)===args[3])),events:args[3]==='1'?state.events:[]}
    if(verb==='bot chats'&&args[2]==='--bot')return {truncated:state.truncated===true,chats:structuredClone(state.chats.filter(c=>c.bot===args[3]))}
    state.writes.push(args)
    if(verb==='bot item'&&args[2]==='set'){
      assert.equal(args[5],String(item.version))
      assert.equal(args[7],'canceled')
      if(state.refuseItem)throw Error('需要原对话')
      item.status='canceled';item.version++
      return {}
    }
    if(verb==='bot chats'&&args[2]==='open'){
      const c=state.chats.find(c=>c.id===args[3]&&c.bot===args[5])
      assert(c&&!c.home&&args[6]==='--focus')
      c.closed=false
      return {chatId:c.id}
    }
    if(verb==='bot chats'&&args[2]==='close'){
      const bot=args.at(-1)
      for(const id of args.slice(3,-2)){
        const c=state.chats.find(c=>c.bot===bot&&c.id===id)
        assert(c&&!c.home&&!c.closed)
        if(!state.refuseChat)c.closed=true
      }
      return {}
    }
    if(verb==='worktree rm'){
      assert(gitTree&&state.tree===path.join(state.dir,'worktree')&&state.main===path.join(state.dir,'repo'))
      assert.deepEqual(args.slice(2,4),['--worktree','id:'+state.w.worktreeId])
      if(state.refuseTree)throw Error('工作树被占用')
      state.git('-C',state.main,'worktree','remove',...(args.includes('--force')?['--force']:[]),state.tree)
      state.trees.shift()
      if(args.includes('--delete-branch'))state.git('-C',state.main,'branch','-d','task/local')
      return {branchDeleted:args.includes('--delete-branch')}
    }
    assert.fail('Unexpected operation '+args.join(' '))
  }
  const start=()=>createService({host,storage},run)
  const api=start(),id=chatOnly?'c'+root.id:'i1'
  const preview=ctx=>api['task.previewDelete']({id,mode:'close'},ctx)
  const remove=(p,args={},ctx)=>api['task.delete']({id,token:p.token,...args},ctx)
  return Object.assign(state,{api,id,item,child,root,start,preview,remove,run,storage})
}

test('共用主聊天和支线均保留，不给出会话或目录删除票据',async t=>{
  const f=await fixture(t,{shared:true})
  const p=await f.preview()
  assert(p.blocked.length&&!p.token&&p.chats.every(c=>c.keep))
  await assert.rejects(f.remove(p),/过期/)
  assert.equal(f.writes.length,0)
  assert.equal(f.hidden.size,0)
  assert.equal(f.root.closed,false)
  assert.equal(f.child.closed,false)
})
test('主聊天不作为任务独占记录，不提供永久删除定位',async t=>{
  const f=await fixture(t,{home:true})
  const h=history(f),p=await h.preview()
  assert(p.chats.every(c=>c.keep))
  assert(!p.review&&!p.token)
  await assert.rejects(h.locate(p,f.root),/清单/)
  assert.deepEqual(f.writes,[])
})
test('已核实的独立聊天可关闭，重新加载后移除结果仍生效',async t=>{
  const f=await fixture(t)
  const p=await f.preview()
  assert.equal(p.chats.filter(c=>!c.keep).length,2)
  await f.remove(p)
  assert.equal(f.root.closed,true)
  assert.equal(f.child.closed,true)
  assert.equal(f.hidden.size,1)
  assert.deepEqual((await f.start()['board.load']()).tasks.map(t=>t.number),[])
  await assert.rejects(f.remove(p),/过期/)
  f.item.status='in_progress'
  assert.equal((await f.start()['board.load']()).tasks.length,1)
})
test('单独会话关闭后不再展示，重新打开仍可使用',async t=>{
  const f=await fixture(t,{chatOnly:true})
  await f.remove(await f.preview())
  assert.equal(f.root.closed,true)
  assert.equal((await f.start()['board.load']()).tasks.length,0)
  f.root.closed=false
  assert.equal((await f.start()['board.load']()).tasks.length,1)
})

// Exercise the cleanup boundary independently of the indexer's own filters.
// Even a stale or contradictory row must not authorize an unrelated deletion.
async function isolated(t,gitTree=false){
  const f=await fixture(t,{gitTree})
  const node={i:1,r:1,verified:true,chat:f.child.id,dispatchIds:['msg_a']}
  const task={id:f.id,number:1,owner:f.root.bot,chatId:f.root.id,nodes:[node],phase:'done',
    treeId:f.w?.worktreeId,path:f.tree,treeProof:gitTree?'linked':'',treeInstance:f.w?.worktreeInstanceId,branch:'task/local'}
  const row={item:f.item,chat:f.root,t:task}
  const state={bots:(await f.run(['bot','list'])).bots,allRows:[row],rows:new Map([[f.id,row]]),
    chats:f.chats,trees:f.trees,agents:new Map()}
  const forgotten=[]
  const api=cleanupService({storage:f.storage,run:f.run,fresh:async()=>state,locked:()=>false,
    invalidate:()=>{},forget:r=>forgotten.push(r.item.uid)})
  const preview=()=>api.preview({id:f.id,mode:'close'})
  const remove=p=>api.remove({id:f.id,token:p.token})
  return {...f,node,task,row,state,api,forgotten,preview,remove}
}

test('未核实、消息编号缺失、跨 Bot 或多个事项占用的支线只能保留',async t=>{
  for(const change of [
    f=>f.node.verified=false, f=>f.node.dispatchIds=[], f=>f.node.dispatchIds=['wrong'],
    f=>f.node.i=2, f=>f.node.r=0, f=>f.child.shared=true,
    f=>f.task.nodes.push({...f.node,r:2}),
    f=>f.state.allRows.push({t:{chatId:f.child.id,nodes:[]}}),
    f=>f.state.allRows.push({t:{chatId:randomUUID(),nodes:[{...f.node,chat:randomUUID()}]}})
  ]){
    const f=await isolated(t)
    change(f)
    const p=await f.preview()
    assert(p.chats.find(c=>c.bot==='Design')?.keep)
    assert.equal(f.writes.length,0)
  }
})

test('同一会话多轮采用不同派发 ID 只关闭一次，成功后清掉对应事项关联',async t=>{
  const f=await isolated(t)
  f.task.nodes.push({...f.node,r:2,dispatchIds:['msg_b']})
  const first=await f.preview()
  f.node.dispatchIds=['msg_new']
  await assert.rejects(f.remove(first),/变化/)
  assert.deepEqual(f.forgotten,[])
  await f.remove(await f.preview())
  assert.equal(f.writes.flat().filter(id=>id===f.child.id).length,1)
  assert.deepEqual(f.forgotten,[f.item.uid])
})

test('主聊天缺失、重复、非独占、归属不符或信息不全均不发票据',async t=>{
  for(const change of [
    f=>f.state.chats.shift(), f=>f.state.chats.push({...f.root}), f=>f.root.groupId='group',
    f=>f.item.owner.botId='other', f=>f.item.chat.id=randomUUID(), f=>f.item.number=2,
    f=>f.state.incomplete=true, f=>f.task.uncertain=true, f=>f.task.shared=true,
    f=>f.state.allRows.push({t:{chatId:f.root.id,nodes:[]}})
  ]){
    const f=await isolated(t)
    change(f)
    const p=await f.preview()
    assert(p.blocked.length&&!p.token)
    assert(!(await f.api.preview({id:f.id})).review)
    assert.equal(f.writes.length,0)
  }
})

test('树实例与关联证据都要吻合，原生创建关系或人工确认均不能覆盖归属冲突',async t=>{
  const f=await isolated(t,true)
  f.item.links=[]
  f.item.description='工作树 ID：'+f.w.worktreeId
  assert((await f.preview()).tree.keep)
  f.task.treeProof='comment'
  f.w.botOwner={botId:f.item.owner.botId,how:'created'}
  assert.match((await f.preview()).tree.keep,/核对关联/)
  f.task.treeProof='linked'
  f.w.botOwner={botId:f.item.owner.botId,originChatSessionId:f.root.id,how:'created'}
  assert.equal((await f.preview()).tree.path,f.tree)
  assert(!(await f.preview()).tree.keep)
  f.w.botOwner.how='unverified'
  assert((await f.preview()).tree.keep)
  delete f.w.botOwner
  f.task.treeProof='confirmed'
  const ok=await f.preview()
  assert(!ok.tree.keep&&ok.token)
  f.w.botOwner={botId:f.item.owner.botId,originChatSessionId:randomUUID(),how:'created'}
  assert((await f.preview()).tree.keep)
  delete f.w.botOwner
  f.task.treeInstance=randomUUID()
  assert((await f.preview()).tree.keep)
  f.task.treeInstance=f.w.worktreeInstanceId
  f.task.treeProof=''
  assert((await f.preview()).tree.keep)
  assert.deepEqual(f.writes,[])
})

test('原生移除只接受当前面板核实过的消失记录，不接受工作树被替换',async t=>{
  const f=await isolated(t,true)
  const p=await f.api.preview({id:f.id})
  const root=p.chats.find(c=>c.bot===f.root.bot)
  f.state.chats.shift()
  const check={id:f.id,review:p.review,slot:root.slot}
  assert.deepEqual(await f.api.checkHistory(check),{present:false,taskPresent:true})
  const next={id:f.id,previousReview:p.review}
  const other=await f.api.preview(next,{panel:{id:'other'}})
  assert(other.blocked.length&&!other.token&&!other.review)
  f.w.worktreeInstanceId=randomUUID()
  f.task.treeInstance=f.w.worktreeInstanceId
  const changed=await f.api.preview(next)
  assert(changed.blocked.length&&!changed.token&&!changed.review)
  assert.equal(f.writes.length,0)
})
test('预览限定面板、版本和时效，取消或重复使用令牌不会操作任务',async t=>{
  const f=await fixture(t)
  const a={panel:{id:'a'}},b={panel:{id:'b'}}
  const p=await f.preview(a)
  await assert.rejects(f.remove(p,{},b),/过期/)
  f.item.version++
  await assert.rejects(f.remove(p,{},a),/变化/)
  await assert.rejects(f.remove(p,{},a),/过期/)
  const next=await f.preview()
  await assert.rejects(f.remove(next,{branch:true}),/范围/)
  const abort=new AbortController()
  const last=await f.preview()
  abort.abort()
  await assert.rejects(f.remove(last,{},{signal:abort.signal}),/中断/)
  assert.deepEqual(f.writes,[])
})
test('取消事项需检查版本，拒绝后不关闭会话，不删除工作树',async t=>{
  const f=await fixture(t,{open:true})
  f.refuseItem=true
  const p=await f.preview()
  assert.equal(p.cancel,true)
  await assert.rejects(f.remove(p),/原对话/)
  assert.equal(f.writes.length,1)
  assert.equal(f.hidden.size,0)
  f.refuseItem=false
  await f.remove(await f.preview())
  assert.equal(f.item.status,'canceled')
  assert.equal(f.writes.flat().includes('--force'),false)
})
test('真实临时 Git 工作树删除，默认保留本地分支和主仓，重复点击不重删',async t=>{
  const f=await fixture(t,{gitTree:true})
  const p=await f.preview()
  assert.equal(p.tree.path,f.tree)
  assert.equal(p.challenge,'')
  assert.equal(f.writes.length,0)
  const [one,two]=await Promise.allSettled([f.remove(p,{path:f.main,treeId:'fake'}),f.remove(p)])
  assert.equal(one.status,'fulfilled',String(one.reason))
  assert.equal(two.status,'rejected')
  await assert.rejects(fs.stat(f.tree),{code:'ENOENT'})
  assert.equal(await fs.readFile(path.join(f.main,'tracked'),'utf8'),'before')
  assert.match(f.git('-C',f.main,'branch','--list'),/task\/local/)
  assert.equal(f.writes.filter(a=>a[0]==='worktree').length,1)
  assert.equal(f.writes.flat().includes('--force'),false)
  assert.equal((await f.start()['board.load']()).tasks.length,0)
})
test('按原生工作树创建方校验归属，拒绝同名不同 Bot 或不同发起聊天',async t=>{
  const f=await fixture(t,{gitTree:true})
  f.item.links=[]
  f.w.botOwner={botId:f.item.owner.botId,originChatSessionId:f.root.id,how:'created'}
  const p=await f.preview()
  assert(!p.tree.keep&&p.token)
  f.w.botOwner.botId='anotherBot'
  await assert.rejects(f.remove(p),/变化/)
  assert((await f.preview()).tree.keep)
  f.w.botOwner.botId=f.item.owner.botId
  f.w.botOwner.originChatSessionId=randomUUID()
  assert((await f.preview()).tree.keep)
  assert.deepEqual(f.writes,[])
})
test('看板手工核对的工作树可用于清理，完成后清除本地关联',async t=>{
  const f=await fixture(t,{gitTree:true,persistent:true})
  f.item.links=[]
  const {id}=f
  assert((await f.preview()).tree.keep)
  const {trees,token}=await f.api['tree.options']({id})
  assert.equal(trees.length,1)
  await f.api['tree.bind']({id,token,treeId:trees[0].id,instance:trees[0].instance})
  const p=await f.preview()
  assert(!p.tree.keep&&p.token)
  assert([...f.hidden.keys()].some(k=>k.startsWith('flow.v1.')))
  await f.remove(p)
  assert.equal(f.writes.filter(a=>a[0]==='worktree').length,1)
  assert(![...f.hidden.keys()].some(k=>k.startsWith('flow.v1.')))
})
test('预览后变更文件、替换工作树实例、正在运行的终端均阻止误删',async t=>{
  const f=await fixture(t,{gitTree:true})
  const before=await f.preview(),original=f.w.worktreeInstanceId
  f.w.worktreeInstanceId=randomUUID()
  await assert.rejects(f.remove(before),/变化/)
  assert((await f.preview()).tree.keep)
  f.w.worktreeInstanceId=original
  const clean=await f.preview()
  assert(!clean.tree.keep)
  await fs.writeFile(path.join(f.tree,'tracked'),'new')
  await assert.rejects(f.remove(clean),/变化/)
  f.w.liveTerminalCount=1
  const p=await f.preview()
  assert(p.blocked.some(s=>s.includes('终端'))&&!p.token)
  await assert.rejects(f.remove(p,{confirmation:p.challenge}))
  f.w.liveTerminalCount=0
  const dirty=await f.preview()
  await fs.writeFile(path.join(f.tree,'tracked'),'changed again')
  await assert.rejects(f.remove(dirty,{confirmation:dirty.challenge}),/变化/)
  assert.deepEqual(f.writes,[])
})
test('未提交、未跟踪和忽略的文档需单独确认，明确勾选才申请删除已合并分支',async t=>{
  const f=await fixture(t,{gitTree:true})
  await fs.mkdir(path.join(f.tree,'.vibe'))
  await fs.writeFile(path.join(f.tree,'.vibe','demo.md'),'test')
  const docs=await f.preview()
  assert.equal(docs.tree.reports,1)
  assert.equal(docs.tree.ignored,1)
  await assert.rejects(f.remove(docs),/确认文字/)
  await fs.writeFile(path.join(f.tree,'tracked'),'modified')
  await fs.writeFile(path.join(f.tree,'new'),'not tracked')
  const p=await f.preview()
  assert.equal(p.tree.dirty,2)
  assert.equal(p.challenge,'删除 #001')
  await assert.rejects(f.remove(p,{confirmation:'删除 #002'}),/确认文字/)
  assert.deepEqual(f.writes,[])
  const p2=await f.preview()
  await f.remove(p2,{confirmation:p2.challenge,branch:true})
  assert.deepEqual(f.writes.at(-1).slice(-2),['--delete-branch','--force'])
  await assert.rejects(fs.stat(f.tree),{code:'ENOENT'})
  assert.doesNotMatch(f.git('-C',f.main,'branch','--list'),/task\/local/)
})
test('共享、仅文字提到完整 ID、跨 Bot 和主仓工作树始终保留',async t=>{
  const f=await fixture(t,{gitTree:true})
  f.items.push({...f.item,uid:randomUUID(),number:2,chat:{id:randomUUID()}})
  const shared=await f.preview()
  assert(shared.tree.keep)
  f.items.pop()
  f.item.links=[]
  f.item.description='工作树 ID：'+f.w.worktreeId
  assert((await f.preview()).tree.keep)
  f.item.links=[{worktreeId:f.w.worktreeId}]
  f.w.bot='Design'
  assert((await f.preview()).tree.keep)
  f.w.isMainWorktree=true
  assert((await f.preview()).tree.keep)
  assert.deepEqual(f.writes,[])
})
test('Orca 拒绝关闭对话或移除时不隐藏任务，重试只操作剩余内容',async t=>{
  const f=await fixture(t,{gitTree:true})
  f.refuseChat=true
  await assert.rejects(f.remove(await f.preview()),/对话未能关闭/)
  assert.equal(f.hidden.size,0)
  assert(!f.writes.some(a=>a[0]==='worktree'))
  f.refuseChat=false;f.refuseTree=true
  await assert.rejects(f.remove(await f.preview()),/工作树被占用/)
  assert.equal(f.hidden.size,0)
  await fs.stat(f.tree)
  const count=f.writes.length
  f.refuseTree=false
  await f.remove(await f.preview())
  assert.equal(f.writes.length,count+1)
  assert.equal(f.hidden.size,1)
})
test('标题、正文和仿造派发记录不能授权清理聊天及工作树',async t=>{
  const f=await fixture(t,{gitTree:true})
  f.mail.length=0
  f.child.title='FeatureDev: 事项1 · Design · 轮次1'
  f.item.links=[]
  f.item.description='工作树 ID：'+f.w.worktreeId
  f.events.push({kind:'commented',actor:{kind:'bot'},data:{text:'派发记录：Design · 轮次1 · chat:'+f.child.id+' · 消息 msg_a'}})
  const p=await f.preview()
  assert(p.tree.keep)
  assert(!p.chats.some(c=>c.bot==='Design'&&!c.keep))
  if(p.token)await f.remove(p)
  else await assert.rejects(f.remove(p))
  assert.equal(f.child.closed,false)
  assert.equal(f.writes.some(a=>a[0]==='worktree'),false)
  await fs.stat(f.tree)
})

function history(f){
  const preview=()=>f.api['task.previewDelete']({id:f.id})
  const target=(p,recipient)=>({id:f.id,review:p.review,slot:p.chats.find(c=>c.bot===recipient.bot).slot})
  const locate=(p,c)=>f.api['task.locateChat'](target(p,c))
  const check=(p,c)=>f.api['task.checkHistory'](target(p,c))
  return {preview,target,locate,check}
}
test('默认永久删除只允许定位本人聊天。关闭、读取失败、历史消失三种结果明确区分',async t=>{
  const f=await fixture(t,{chatOnly:true})
  const h=history(f)
  const p=await h.preview()
  assert.equal(p.mode,'permanent')
  assert(p.review&&!p.token)
  await assert.rejects(f.remove(p),/过期/)
  assert.deepEqual(f.writes,[])
  await h.locate(p,f.root)
  assert.deepEqual(f.writes,[['bot','chats','open',f.root.id,'--bot','FeatureDev','--focus']])
  f.root.closed=true
  assert.deepEqual(await h.check(p,f.root),{present:true,closed:true})
  f.truncated=true
  await assert.rejects(h.check(p,f.root),/不完整/)
  f.truncated=false
  f.chats.length=0
  assert.deepEqual(await h.check(p,f.root),{present:false,taskPresent:false})
  assert.equal((await f.start()['board.load']()).tasks.length,0)
  assert.equal(f.hidden.size,0)
  assert.equal(f.writes.length,1)
})
test('已关闭聊天仍需核对，跨面板和伪造参数不可用',async t=>{
  const f=await fixture(t)
  f.child.closed=true
  const h=history(f),p=await h.preview()
  assert(p.chats.find(c=>c.bot==='Design').closed)
  assert.equal(p.chats.find(c=>c.bot==='Design').keep,'')
  await assert.rejects(f.api['task.locateChat']({...h.target(p,f.child),slot:1000}),/清单/)
  await assert.rejects(f.api['task.locateChat'](h.target(p,f.child),{panel:{id:'other'}}),/清单/)
  f.items.push({...f.item,number:4,uid:randomUUID(),chat:{id:f.child.id}})
  await assert.rejects(h.locate(p,f.child),/变化/)
  assert.deepEqual(f.writes,[])
})
test('多节点在原生界面删除后，必须重新核对工作树并再次确认。不得静默调用关闭',async t=>{
  const f=await fixture(t,{gitTree:true})
  const h=history(f),p=await h.preview()
  assert.equal(p.chats.filter(c=>!c.keep).length,2)
  await assert.rejects(h.locate(p,f.root),/先处理子/)
  f.chats.splice(f.chats.indexOf(f.child),1)
  assert.deepEqual(await h.check(p,f.child),{present:false,taskPresent:true})
  const next=await f.api['task.previewDelete']({id:f.id,previousReview:p.review})
  assert(next.review&&!next.token)
  assert.equal(next.verified,1)
  await assert.rejects(h.locate(p,f.root),/清单/)
  f.chats.length=0
  f.item.chat.gone=true
  assert.deepEqual(await h.check(next,f.root),{present:false,taskPresent:true})
  assert.deepEqual(f.writes,[])
  await fs.stat(f.tree)
  const ready=await f.api['task.previewDelete']({id:f.id,previousReview:next.review})
  assert(ready.token&&!ready.review)
  assert.equal(ready.verified,2)
  assert.equal(ready.chats.length,0)
  assert.deepEqual(f.writes,[])
  await f.remove(ready)
  assert.deepEqual(f.writes,[['worktree','rm','--worktree','id:'+f.w.worktreeId]])
  await assert.rejects(fs.stat(f.tree),{code:'ENOENT'})
  assert.equal((await f.start()['board.load']()).tasks.length,0)
})
test('关闭拒绝的真实 CLI 回执不会被误判为连接失败',()=>{
  const args=['bot','chats','close','fake-chat','--bot','E2E']
  const r=JSON.stringify({ok:true,result:{chats:[{status:'refused',reason:'Someone is looking at it.'}]}})
  assert.throws(()=>parseResponse(args,{code:1},r),/E2E.*有人正在查看/)
  assert.throws(()=>parseResponse(args,{code:1},'',r),/E2E.*有人正在查看/)
  assert.throws(()=>parseResponse(args,{code:1},'bad response'),/未返回可核实/)
  assert.throws(()=>parseResponse(args,{code:'ECONNREFUSED'},''),/无法连接/)
  assert.deepEqual(parseResponse(args,null,JSON.stringify({ok:true,result:{chats:[{status:'closed'}]}})),{chats:[{status:'closed'}]})
})

test('子 Bot 已空闲但仍有 Worker 运行时，保护原聊天和工作树，结束后解除保护',async t=>{
  const f=await fixture(t)
  f.workers=[{dispatchId:'ctx_a',taskId:'task_a',runId:'run_a',workerState:'running'}]
  f.dispatch={id:'ctx_a',task_id:'task_a',run_id:'run_a',creator_orca_session_id:f.child.id,dispatched_at:3000}
  const p=await f.preview()
  assert(p.blocked.some(line=>line.includes('Worker')))
  assert(!p.token)
  assert.deepEqual(f.writes,[])
  f.workers[0].workerState='failed'
  const updated=await f.preview()
  assert(updated.token)
  assert.deepEqual(f.writes,[])
})
