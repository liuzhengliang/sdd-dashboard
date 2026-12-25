import {test} from 'node:test'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import {TEAM} from '../model.mjs'
import {createService,parseResponse} from '../worker.mjs'

// Every Orca command is simulated. Only the disposable Git repository below is real.
async function fixture(t,{gitTree=false,home=false,shared=false,open=false,chatOnly=false}={}){
  const state={calls:[],writes:[],hidden:new Map(),items:[],chats:[],trees:[],events:[],refuseChat:false,refuseItem:false}
  const storage={keys:async()=>[...state.hidden.keys()],set:async(k,v)=>state.hidden.set(k,v)}
  const host={call:async()=>({projects:[]})}
  const root={bot:'FeatureDev',id:randomUUID(),home:home||shared,title:'单独任务',closed:false,lastActivityAt:1}
  const child={bot:'Design',id:randomUUID(),home:false,title:'FeatureDev: 事项1 · Design · 轮次1',closed:false,lastActivityAt:2}
  const item={uid:randomUUID(),number:1,title:'清理测试',chat:{id:root.id},owner:{name:root.bot},version:2,description:'',status:open?'needs_you':'done'}
  state.chats.push(root)
  if(!chatOnly){
    state.chats.push(child)
    state.items.push(item)
    state.events.push({kind:'commented',actor:{kind:'bot'},data:{text:'派发记录：Design · 轮次1 · chat:'+child.id}})
    if(shared)state.items.push({...item,number:2,uid:randomUUID()})
  }
  if(gitTree){
    const dir=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'sdd-delete-test-')))
    t.after(()=>fs.rm(dir,{recursive:true,force:true}))
    const main=path.join(dir,'repo'),tree=path.join(dir,'worktree')
    const env={...process.env,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
    for(const k of ['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_OBJECT_DIRECTORY'])delete env[k]
    state.git=(...args)=>execFileSync('/usr/bin/git',['-c','user.name=SDD Test','-c','user.email=test@example.invalid','-c','core.hooksPath=/dev/null',...args],{env,cwd:dir,encoding:'utf8',stdio:'pipe'})
    state.git('init','-b','main',main)
    await fs.writeFile(path.join(main,'.gitignore'),'.vibe/\n')
    await fs.writeFile(path.join(main,'tracked'),'before')
    state.git('-C',main,'add','.gitignore','tracked')
    state.git('-C',main,'commit','-m','fixture')
    state.git('-C',main,'worktree','add','-b','task/local',tree)
    const repoId=randomUUID(),w={worktreeId:repoId+'::'+tree,workspaceKind:'git',isMainWorktree:false,bot:'FeatureDev',path:tree,
      worktreeInstanceId:randomUUID(),repoId,branch:'refs/heads/task/local',agents:[],liveTerminalCount:0,unverifiableTerminalCount:0}
    state.trees.push(w,{...w,path:main,worktreeId:repoId+'::'+main,branch:'refs/heads/main',isMainWorktree:true,bot:null})
    item.description='工作树 ID：'+w.worktreeId
    Object.assign(state,{dir,tree,main,w})
  }
  async function run(args){
    state.calls.push(args)
    const verb=args.slice(0,2).join(' ')
    if(verb==='bot list')return {bots:TEAM.map((name,i)=>({name,id:'bot'+i}))}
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
  return Object.assign(state,{api,id,item,child,root,start,preview,remove})
}

test('共用主聊天不关闭，保留另一事项，重新加载后删除结果仍生效',async t=>{
  const f=await fixture(t,{shared:true})
  const p=await f.preview()
  assert.equal(p.chats.filter(c=>c.keep).length,1)
  assert.equal(f.writes.length,0)
  await f.remove(p)
  assert.equal(f.root.closed,false)
  assert.equal(f.child.closed,true)
  assert.equal(f.hidden.size,1)
  assert.deepEqual((await f.start()['board.load']()).tasks.map(t=>t.number),[2])
  await assert.rejects(f.remove(p),/过期/)
  f.item.status='in_progress'
  assert.equal((await f.start()['board.load']()).tasks.length,2)
})
test('单独会话关闭后不再展示，重新打开仍可使用',async t=>{
  const f=await fixture(t,{chatOnly:true})
  await f.remove(await f.preview())
  assert.equal(f.root.closed,true)
  assert.equal((await f.start()['board.load']()).tasks.length,0)
  f.root.closed=false
  assert.equal((await f.start()['board.load']()).tasks.length,1)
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
test('预览后变更文件、替换工作树实例、正在运行的终端均阻止误删',async t=>{
  const f=await fixture(t,{gitTree:true})
  const before=await f.preview()
  f.w.worktreeInstanceId=randomUUID()
  await assert.rejects(f.remove(before),/变化/)
  const clean=await f.preview()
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
test('共享、只匹配路径、跨 Bot 和主仓工作树始终保留',async t=>{
  const f=await fixture(t,{gitTree:true})
  f.items.push({...f.item,uid:randomUUID(),number:2})
  const shared=await f.preview()
  assert.match(shared.tree.keep,/其他任务/)
  f.items.pop()
  f.item.description='工作树路径：'+f.tree
  assert.match((await f.preview()).tree.keep,/关联/)
  f.item.description='工作树 ID：'+f.w.worktreeId
  f.w.bot='Design'
  assert.match((await f.preview()).tree.keep,/独占/)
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
test('无法证实归属的工作树和聊天保留，独立目录仍能在工作树页找到',async t=>{
  const f=await fixture(t,{gitTree:true})
  f.events.length=0
  f.item.description='工作树路径：'+f.tree
  const p=await f.preview()
  assert(p.tree.keep)
  assert(p.chats.some(c=>c.bot==='Design'&&c.keep))
  await f.remove(p)
  const board=await f.start()['board.load']()
  assert.equal(f.child.closed,false)
  assert.equal(board.tasks.length,0)
  assert.equal(board.orphans[0].path,f.tree)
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
test('已关闭聊天仍需核对，主聊天无定位权限，跨面板和伪造参数不可用',async t=>{
  const f=await fixture(t,{shared:true})
  f.child.closed=true
  const h=history(f),p=await h.preview()
  assert(p.chats.find(c=>c.bot==='Design').closed)
  assert.equal(p.chats.find(c=>c.bot==='Design').keep,'')
  await assert.rejects(h.locate(p,f.root),/清单/)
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
  f.chats.splice(f.chats.indexOf(f.child),1)
  assert.deepEqual(await h.check(p,f.child),{present:false,taskPresent:true})
  const next=await f.api['task.previewDelete']({id:f.id,previousReview:p.review})
  assert(next.review&&!next.token)
  assert.equal(next.verified,1)
  await assert.rejects(h.locate(p,f.root),/清单/)
  f.chats.length=0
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
