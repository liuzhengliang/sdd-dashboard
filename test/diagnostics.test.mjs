import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,realpath,mkdtemp,readFile,readdir,stat,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import path from 'node:path'
import {TEAM} from '../model.mjs'
import {createService} from '../worker.mjs'
import {replay} from '../diagnostics.mjs'

async function fixture(t){
 const home=await realpath(await mkdtemp(path.join(tmpdir(),'sdd-diagnosis-')))
 t.after(()=>rm(home,{recursive:true,force:true}))
 await mkdir(path.join(home,'Downloads'))
 const state={new:false,commands:[],store:new Map(),talks:[],mail:[],items:[]}
 const item={number:1,uid:'feature-1',version:4,owner:{name:'FeatureDev',botId:'b0'},chat:{id:'root'},
   status:'needs_you',title:'测试需求',createdAt:1000}
 state.items.push(item)
 const peer=id=>'orca_session_id:'+id
 function edge(id,from,to,type,at,parent){
  return {id:'msg_'+id,from_handle:peer(from),to_handle:peer(to),type,created_at:at,thread_id:parent?'msg_'+parent:''}
 }
 state.talks.push({id:'root',bot:'FeatureDev'})
 state.mail.push({...edge('open','orig','root','handoff',900),from_handle:'term_abc',body:'原文\n本次通过 SDD Dashboard 跟进。'})
 for(const [i,bot] of TEAM.slice(1,5).entries()){
  state.talks.push({id:bot,bot})
  state.mail.push(edge(bot,'root',bot,'handoff',2000+i*2000))
  state.mail.push(edge(bot+'r',bot,'root','reply',3000+i*2000,bot))
 }
 const store=state.store
 const storage={get:async k=>structuredClone(store.get(k)),set:async(k,v)=>{if(state.writeError)throw Error('storage full');store.set(k,structuredClone(v))},
   keys:async()=>[...store.keys()],delete:async k=>{if(state.deleteError)throw Error('delete failed');return store.delete(k)}}
 const host={call:async op=>{
   if(op==='workspace.list')return {workspaces:[{id:'board',path:path.join(home,'.orca','sdd-dashboard')}]}
   if(op==='project.list')return {projects:[{id:'p',name:'笔记',path:home,kind:'git'}]}
   throw Error('unexpected '+op)
 }}
 const run=async(a,body)=>{
  state.commands.push(a)
  switch(a.slice(0,2).join(' ')){
    case 'bot list':if(state.down)throw Error('本机 Orca 离线');return {bots:TEAM.map((name,i)=>({id:'b'+i,name,agent:i%2?'codex':'claude'}))}
    case 'worktree ps':return {worktrees:[]}
    case 'orchestration run-list':return {runs:[]}
    case 'orchestration worker-list':return {workers:[]}
    case 'bot item':return a[2]==='list'?{items:structuredClone(state.items.filter(i=>i.owner.name===a[4]))}:
     {item:state.items.find(i=>i.number===+a[3]),events:[]}
    case 'bot chats':return {chats:state.talks.filter(c=>c.bot===a[3])}
    case 'orchestration inbox':
     if(state.fail===a[3])throw Object.assign(Error('read timed out'),{code:'TIMEOUT'})
     return {messages:state.mail.filter(m=>m.to_handle===a[3]),truncated:state.truncated===a[3]}
    case 'status':return {runtime:{appVersion:'1.4.326'}}
    case 'terminal list':return {terminals:[]}
    case 'terminal create':return {terminal:{handle:'term_test'}}
    case 'orchestration send':
     state.body=body
     if(state.sendError)throw Error('network timeout')
     state.talks.push({id:'new',bot:'FeatureDev'})
     return {message:{id:'msg_new',to_handle:peer('new')}}
    default:throw Error('禁止操作 '+a[0])
  }
 }
 state.service=()=>createService({storage,host},run,home)
 state.open=async()=>{
   const api=state.service()
   const board=await api['board.load']({})
   const inspect=(args={})=>api['diagnostics.inspect']({id:'i1',chatId:'root',...args})
   const save=async token=>{
    const {file}=await api['diagnostics.export']({token,file:'../../bad'})
    assert.equal(path.dirname(file),path.join(home,'Downloads'))
    if(process.platform!=='win32')assert.equal((await stat(file)).mode&0o777,0o600)
    return {file,data:JSON.parse(await readFile(file,'utf8'))}
   }
   return {api,board,inspect,save}
 }
 state.home=home
 return state
}

test('单个历史收件箱不完整仍可确认前置进度，保留明确的节点提示，支持刷新后及离线复算',async t=>{
 const s=await fixture(t)
 s.truncated='orca_session_id:PRD'
 const {inspect,save,board,api}=await s.open()
 assert.deepEqual(board.tasks[0].nodes.map(n=>n.state),['done','done','done','wait'])
 assert.deepEqual(board.tasks[0].gapBots,['PRD'])
 assert.equal(board.tasks[0].uncertain,false)
 const d=await inspect({screen:['done','done','done','wait','idle','idle','idle']})
 assert.equal(d.matches,true)
 assert.equal(d.issues[0].bot,'PRD')
 assert.equal(d.issues[0].code,'inboxGap')
 assert.equal(d.steps[2].reason,'advanced')
 assert(d.steps.every(n=>!n.mismatch))
 assert.equal(d.launch.body,s.mail[0].body)
 assert.equal(d.launch.source,'inbox')
 assert.equal((await readdir(path.join(s.home,'Downloads'))).length,0)
 await assert.rejects(()=>inspect({chatId:'a-different-chat'}))
 await assert.rejects(()=>save('other-token'))
 const {data,file}=await save(d.token)
 await assert.rejects(()=>save(d.token))
 assert.equal(data.snapshot.input.mail.length,8)
 assert(data.snapshot.inboxes.find(x=>x.bot==='PRD').reportedTruncated)
 assert.equal(data.check.trace.filter(x=>x.code==='receipt').length,4)
 assert(replay(data.snapshot).matches)
 assert.match(execFileSync(process.execPath,[fileURLToPath(new URL('../replay.mjs',import.meta.url)),file],{encoding:'utf8'}),/复算一致/)
 assert.equal(s.commands.filter(a=>a[1]==='send'||a[1]==='check').length,0)
 s.truncated=''
 const fresh=await s.open()
 const healthy=await fresh.inspect({screen:['replied']})
 assert.equal(healthy.steps[0].state,'done')
 assert.equal(healthy.steps[0].mismatch,true)
 const next=(await fresh.save(healthy.token)).data
 assert(replay(next.previousProblem).matches)
 assert.equal(next.history.length,2)
 assert(next.previousProblem.issues[0].bot==='PRD')
 assert.equal((await api['diagnostics.inspect']({})).steps.length,0)
})

test('多事项、主聊天、顺序冲突、线程冲突都有独立原因，诊断不改变状态',async t=>{
 const s=await fixture(t)
 const check=async code=>{
   const {inspect,save}=await s.open()
   const d=await inspect()
   assert(d.issues.some(x=>x.code===code),JSON.stringify(d.issues))
   assert.equal(d.matches,true)
   const {data}=await save(d.token)
   assert(replay(data.snapshot).matches)
 }
 s.talks[0].home=true
 await check('homeChat')
 delete s.talks[0].home
 s.items.push({...s.items[0],number:2,uid:'feature-two'})
 await check('multipleItems')
 s.items.pop()
 s.mail[3].created_at=s.mail[1].created_at
 await check('ambiguousOrder')
 s.mail[3].created_at=4000
 s.mail[4].payload=JSON.stringify({botAnswer:{requestId:'msg_Design'}})
 s.mail[4].thread_id='msg_PRD'
 await check('threadConflict')
})
test('CLI 读取失败、达到上限、无有效回执分别报告，状态变化不会改写已打开的预览',async t=>{
 const s=await fixture(t)
 await s.open()
 s.fail='orca_session_id:PRD'
 const {inspect,save}=await s.open()
 const d=await inspect()
 assert.match(d.issues[0].why,/timed out/)
 s.fail=''
 const {data}=await save(d.token)
 assert.equal(data.snapshot.inboxes.find(b=>b.bot==='PRD').code,'TIMEOUT')
 assert(data.snapshot.cachedIds.includes('msg_PRD'))
 s.mail[2].thread_id='msg_unknown'
 const f=await s.open()
 const check=(await f.save((await f.inspect()).token)).data
 assert(check.check.trace.some(x=>x.code==='parentMissing'||x.code==='messageConflict'))
 const x=await fixture(t)
 for(let i=0;i<119;i++)x.mail.push({...x.mail[1],id:'msg_x'+i,type:'status'})
 const y=await x.open()
 assert.match((await y.inspect()).issues[0].why,/120/)
})

test('首条消息逐字相等，保留收据和多行特殊字符，重启恢复，失败不会自动重发',async t=>{
 const s=await fixture(t)
 const {api}=await s.open()
 const req={text:'标题 <img>\n第二行 & $xyz',project:'p',base:'feature/1.2'}
 assert.equal((await api['chat.create'](req)).chatId,'new')
 const sent=(await api['diagnostics.inspect']({})).launch
 assert.equal(sent.body,s.body)
 assert(sent.body.includes(req.text)&&sent.body.includes(req.base))
 assert.equal(sent.id,'msg_new')
 s.items.push({...s.items[0],number:8,uid:'feature-eight',chat:{id:'new'}})
 await api['board.load']({force:true})
 const after=await s.open()
 const d=await after.inspect({id:'i8',chatId:'new'})
 assert.equal(d.launch.body,s.body)
 assert.equal(d.launch.source,'dashboard')
 assert.equal((await after.inspect()).launch.body,s.mail[0].body)
 const boardView=await after.api['diagnostics.inspect']({})
 const grouped=(await after.save(boardView.token)).data
 const original=grouped.requirements.find(r=>r.number===8).launch
 assert.equal(original.source,'dashboard')
 assert.equal(original.id,'msg_new')
 assert.equal(original.body,s.body)
 assert.equal(grouped.requirements.find(r=>r.number===1).launch.body,s.mail[0].body)
 assert.equal(grouped.launch,null)
 s.sendError=true
 await assert.rejects(()=>api['chat.create']({...req,text:'新的需求'}))
 const failure=await api['diagnostics.inspect']({})
 assert.equal(failure.launch.status,'unconfirmed')
 assert.match(failure.errors[0],/network/)
 assert.equal(s.commands.filter(a=>a[1]==='send').length,2)
})
test('数据读取失败和插件存储失败时仍能给出可导出的日志',async t=>{
 const s=await fixture(t)
 s.writeError=true
 const {api,inspect}=await s.open()
 assert.match((await inspect()).errors.join(' '),/storage full/)
 const offline=s.service()
 s.down=true
 await assert.rejects(()=>offline['board.load']({}))
 const global=await offline['diagnostics.inspect']({})
 assert(global.errors.some(x=>x.includes('离线')))
 assert((await offline['diagnostics.export']({token:global.token})).file.endsWith('.json'))
 assert(api)
})

test('慢查询逐段记录，重叠时间去重，缓存命中不会冒充一次全新查询，重启保留计时',async t=>{
 const s=await fixture(t)
 const {api,inspect,save}=await s.open()
 const hit=await api['board.load']({})
 assert.equal(hit.loadMode,'cache')
 const d=await inspect({views:[{mode:'cache',requestMs:2,domMs:4,totalMs:6}]})
 const {data}=await save(d.token)
 const perf=data.performance.records.at(-1)
 assert.equal(d.performance.view.requestMs,2)
 assert.equal(perf.phases.find(p=>p.id==='lists').calls,16)
 assert.equal(perf.phases.find(p=>p.id==='history').calls,1)
 assert.equal(perf.phases.find(p=>p.id==='mail').calls,6)
 assert.equal(perf.queries.filter(p=>p.command==='orchestration inbox').length,5)
 assert.equal(perf.queries.filter(p=>p.command==='orchestration run-list').length,1)
 assert.equal(perf.phases.find(p=>p.id==='base').calls,2)
 assert.equal(perf.queries.filter(q=>q.command==='bot chats').length,8)
 assert(perf.queries.some(q=>q.command==='bot item list'&&q.target==='PRD'&&q.count===0))
 assert(perf.queries.every(q=>Number.isFinite(q.ms)&&Number.isFinite(q.offsetMs)))
 assert(perf.cliBusyMs<=perf.total+0.5)
 assert(!JSON.stringify(perf).includes('本次通过'))
 const restarted=await s.open()
 assert.equal((await restarted.inspect()).performance.count,2)
})

test('失败的查询也记录作用域和时间，跨请求并发不串进同步日志',async t=>{
 const s=await fixture(t)
 s.fail='orca_session_id:PRD'
 const api=s.service()
 const [first,second]=await Promise.all([api['board.load']({}),api['board.load']({})])
 assert.equal(first.loadMode,'fresh')
 assert.equal(second.loadMode,'joined')
 const {token}=await api['diagnostics.inspect']({})
 const {file}=await api['diagnostics.export']({token})
 const p=JSON.parse(await readFile(file,'utf8')).performance.records[0]
 assert.equal(p.phases.find(q=>q.id==='mail').failed,1)
 assert(p.queries.find(q=>q.target===s.fail).error.code==='TIMEOUT')
 assert(!p.queries.some(x=>x.command==='status'))
})

function addSecond(s){
 s.items.push({...s.items[0],number:2,uid:'feature-2',chat:{id:'root2'}})
 s.talks.push({id:'root2',bot:'FeatureDev'},{id:'other',bot:'PRD'})
 s.mail.push({...s.mail[0],to_handle:'orca_session_id:root2',id:'msg_two',body:'第二条的原文'})
}
test('旧事项、两个同名需求和独立聊天按身份分组，耗时只在同步当时归属',async t=>{
 const s=await fixture(t)
 addSecond(s)
 s.store.set('diagnosis.performance.v1',[{at:10,total:3,phases:[],slowest:[],queries:[{command:'bot item show',target:'1'}]}])
 const {api,save,inspect}=await s.open()
 await api['task.detail']({id:'i1'})
 const view=await api['diagnostics.inspect']({})
 assert.equal(view.count,2)
 assert.equal(view.scope,'board')
 const {file,data}=await save(view.token)
 assert.match(path.basename(file),/^SDD-diagnostics-board-/)
 assert.equal(data.requirements.length,2)
 const [a,b]=data.requirements.sort((a,b)=>a.number-b.number)
 assert.equal(a.title,s.items[0].title)
 assert.equal(b.title,a.title)
 assert.equal(a.launch.body,s.mail[0].body)
 assert.equal(a.launch.source,'inbox')
 assert.equal(b.launch.body,'第二条的原文')
 assert.notEqual(a.requirementId,b.requirementId)
 assert.equal(a.node,'CR')
 assert.equal(a.steps[0].state,'done')
 assert.equal(a.operations[0].name,'task.detail')
 assert.equal(b.operations.length,0)
 assert.equal(data.performance.records[0].queries[0].scope,'unresolved')
 const queries=data.performance.records.at(-1).queries
 assert.equal(queries.find(q=>q.target==='orca_session_id:PRD').requirementId,a.requirementId)
 assert.equal(queries.find(q=>q.target==='2').requirementId,b.requirementId)
 assert.equal(queries.find(q=>q.target==='orca_session_id:root2').requirementId,b.requirementId)
 assert.equal(queries.find(q=>q.command==='bot list').scope,'board')
 const single=await save((await inspect()).token)
 assert.match(path.basename(single.file),/^SDD-diagnostics-task-001-/)
 assert.equal(single.data.scope,'task')
 assert.equal(single.data.requirements.length,1)
 assert.equal(single.data.task.title,a.title)
 assert.equal(single.data.task.requirementId,a.requirementId)
 assert.equal(single.data.operations.length,1)
})
test('清除单条仅影响选中需求，已导出文件、其他需求及计时均保留，不能跨范围清除',async t=>{
 const s=await fixture(t)
 addSecond(s)
 const {api,inspect,save}=await s.open()
 const old=await api['diagnostics.inspect']({})
 const {token,scope}=await inspect()
 const {file}=await save(token)
 const before=await readFile(file,'utf8')
 await assert.rejects(()=>api['diagnostics.clear']({token,scope:'board'}),/范围/)
 assert.equal((await inspect()).history.length,1)
 assert.equal((await api['diagnostics.clear']({token,scope})).cleared,true)
 await assert.rejects(()=>save(old.token),/过期/)
 await assert.rejects(()=>api['diagnostics.clear']({token,scope}),/范围/)
 assert.equal((await inspect()).history.length,0)
 assert.equal((await inspect()).launch,null)
 assert.equal((await inspect()).performance.count,1)
 const next=await s.open()
 assert.equal((await next.inspect()).launch,null)
 assert.equal((await next.inspect()).history.length,0)
 const second=await next.inspect({id:'i2',chatId:'root2'})
 assert.equal(second.history.length,1)
 assert.equal(second.launch.body,'第二条的原文')
 const report=(await next.save((await next.api['diagnostics.inspect']({})).token)).data
 assert.equal(report.requirements.find(r=>r.number===1).launch,null)
 assert.equal(report.requirements.find(r=>r.number===2).launch.body,'第二条的原文')
 assert.equal(await readFile(file,'utf8'),before)
})
test('全部清除包括孤立日志及进行中的计时，不触碰其他存储，重启只记录新的变化',async t=>{
 const s=await fixture(t)
 const other=['flow.v1.other','pending.v1.other','decision.v1.choice','removed.v1.demo','diagnostic.v1.other']
 const orphan='diagnostic.v1.'+'e'.repeat(64)
 const {api,inspect,board,save}=await s.open()
 for(const k of [...other,orphan])s.store.set(k,123)
 const view=await api['diagnostics.inspect']({})
 s.deleteError=true
 await assert.rejects(()=>api['diagnostics.clear'](view),/delete failed/)
 s.deleteError=false
 await api['diagnostics.clear'](view)
 assert.deepEqual((await api['board.load']({})).tasks,board.tasks)
 assert(!s.store.has(orphan))
 assert(!s.store.has('diagnosis.performance.v1'))
 assert(![...s.store.keys()].some(k=>/^diagnostic\.v1\.[0-9a-f]{64}$/.test(k)))
 for(const k of other)assert.equal(s.store.get(k),123)
 const fresh=await inspect({views:[{at:51,requestMs:234}]})
 assert.equal(fresh.performance.count,0)
 assert(!fresh.performance.view)
 const {data}=await save(fresh.token)
 assert.deepEqual(data.syncs,[])
 assert.equal(data.task.title,s.items[0].title)
 assert.equal(data.launch,null)
 assert.equal(data.history.length,0)
 assert.equal(data.snapshot.expected.nodes.length,4)
 const next=await s.open()
 const d=await next.inspect()
 assert.equal(d.performance.count,1)
 assert.equal(d.launch,null)
 assert.equal(d.history.length,0)
 s.items[0].updatedAt=Date.now()+1000
 s.items[0].version++
 const later=await s.open()
 assert.equal((await later.inspect()).history.length,1)
 assert(!s.commands.some(a=>a[1]==='send'||a.includes('delete')))
})
test('清除时等待本轮同步和异步存储完成，后续新需求仍会记录',async t=>{
 const s=await fixture(t)
 const api=s.service()
 const view=await api['diagnostics.inspect']({})
 const pending=api['board.load']({})
 await api['diagnostics.clear'](view)
 await pending
 const empty=await api['diagnostics.inspect']({})
 assert.equal(empty.performance.count,0)
 assert(!s.store.has('diagnosis.performance.v1'))
 assert(![...s.store.keys()].some(k=>k.startsWith('diagnostic.v1.')))
 await new Promise(resolve=>setTimeout(resolve,5))
 await api['chat.create']({text:'清除后的需求',project:'p',base:'test'})
 assert.equal((await api['diagnostics.inspect']({})).launch.body,s.body)
 s.items.push({...s.items[0],number:9,uid:'ninth',title:'清除后的需求',chat:{id:'new'}})
 await api['board.load']({force:true})
 const after=await s.open()
 const current=await after.inspect({id:'i9',chatId:'new'})
 assert.equal(current.launch.body,s.body)
 assert.equal(current.requirements[0].title,'清除后的需求')
 assert.equal((await after.inspect()).launch,null)
})
