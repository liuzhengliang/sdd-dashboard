import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scenario,entry,sid,handle,makeItem,ask} from './flow-fixture.mjs'
import {sessionStates,botActivity} from '../live.mjs'
import {TEAM} from '../model.mjs'
const shape=t=>t.nodes.map(n=>TEAM[n.i+1]+n.r)
const second=['PRD1','Design1','TDD1','CR1','Design2','TDD2']
const active=({board,task,diag})=>{
  assert.equal(task.uncertain,false)
  assert.deepEqual(shape(task),second)
  assert.equal(task.at,2)
  assert.equal(task.round,2)
  assert.deepEqual(diag.steps.map(s=>s.state),['done','done','run','idle','idle','idle','idle'])
  assert.equal(diag.matches,true)
  assert.equal(board.bots.find(b=>b.name==='TDD').activity,'run')
}
test('006 + 007 + 008 · 独立事项、Run 返工、第二轮 TDD、日志和刷新恢复',async()=>{
 const f=scenario(),result=await f.read()
 active(result)
 const {board,api}=result
 assert.equal(board.tasks.filter(t=>t.number>0).length,3)
 assert.equal(board.tasks.find(t=>t.number===8).owner,'Design')
 const detail=await api['task.detail']({id:'i6'})
 assert.deepEqual(detail.nodes[4].replies,[{at:6500,text:'receipt again'}])
 assert.equal(detail.nodes[4].canOpen,false)
 assert.equal(detail.nodes[1].replies[0].text,'receipt dr')
 assert.equal(detail.nodes[0].progress.length,0)
 const logs=await api['task.logs']({id:'i6',i:1,r:2})
 assert.deepEqual(logs.entries.map(x=>x.text),['subject redo','receipt again'])
 assert(!f.calls.some(a=>a[1]==='read'&&[handle(1),handle(2)].includes(a[2])))
 assert(!f.calls.some(a=>['send','check','close','delete'].includes(a[1])))
 assert.deepEqual((await api['task.detail']({id:'i8'})).messages.map(m=>m.text),['private orca_session_id:•••'])
 assert.doesNotMatch(JSON.stringify([...f.data].filter(([k])=>k.startsWith('flow.'))),/private |subject |receipt /)
 f.mail.length=0
 active(await f.read())
 f.items[0].uid='new-item'
 assert.equal((await f.read()).task.nodes.length,0)
})
test('有独立事项时按真实派发推进，CR 退回后只完成 PRD，不提前完成 CR',async()=>{
 const f=scenario()
 f.mail.splice(-2)
 f.agents[2].state='working'
 const {task,diag}=await f.read()
 assert.equal(task.round,2)
 assert.equal(task.at,1)
 assert.deepEqual(diag.steps.map(s=>s.state),['done','run','idle','idle','idle','idle','idle'])
 assert.equal(task.nodes[3].state,'replied')
})
test('顶层 requestId 核实 Run 派发，不依赖 thread、内容、模型或当前协调者',async()=>{
 const f=scenario()
 f.run.coordinator_handle=null
 f.mail[9]={...entry('a',2,0,6200,'redo'),thread_id:null}
 for(const m of f.mail){m.body='Merge done';m.subject='CR';m.priority='high'}
 active(await f.read())
})
test('原始发件会话与运行接管 · 只采信原消息，不把历史归给新协调者',async()=>{
 const f=scenario()
 f.run.consumer_generation=2
 f.run.coordinator_handle=handle(9)
 f.mail[8].sender_pane_key='pane0'
 active(await f.read())
 f.mail[8].sender_pane_key='pane1'
 const result=await f.read()
 assert(result.task.uncertain)
 assert(result.diag.issues.some(i=>i.code==='runConflict'))
})
test('第一代无 handle · 通过事项引用、dispatch 来源及会话共同确认，单独的 Worker 不授予归属',async()=>{
 for(const valid of [true,false]){
   const f=scenario()
   f.run.coordinator_handle=null
   f.items[0].links=[{kind:'dispatch',ref:'ctx_demo'}]
   f.workers=[{dispatchId:'ctx_demo',runId:'run_1',taskId:'task_demo',workerState:'done'}]
   f.dispatch={id:'ctx_demo',run_id:'run_1',task_id:'task_demo',created_at:1500,creator_orca_session_id:sid(0),
     consumer_generation:1,origin_ref:'bot-item:'+(valid?'issue-6':'issue-9')}
   const result=await f.read()
   if(valid)active(result)
   else assert(result.diag.issues.some(x=>x.code==='runUnknown'))
 }
})
test('缺乏原始证据时不认领第二轮 Design，后续 TDD 独立展示，补齐后恢复',async()=>{
 const f=scenario(),last=f.mail.pop()
 f.run.consumer_generation=2
 const a=await f.read()
 assert(a.task.uncertain&&a.task.pendingRun)
 assert.deepEqual(shape(a.task),second.slice(0,4))
 assert.equal(a.diag.steps[0].state,'done')
 assert.equal(a.diag.steps[3].state,'replied')
 assert(a.diag.issues.some(x=>x.code==='runUnknown'))
 f.mail.push(last)
 const b=await f.read()
 assert.equal(b.task.uncertain,false)
 assert.equal(b.task.partial,true)
 assert.deepEqual(b.task.gapBots,['Design'])
 assert.equal(b.task.at,2)
 assert.equal(b.task.round,2)
 assert.equal(b.diag.matches,true)
 assert.equal(b.diag.steps[2].state,'run')
 const preview=await b.api['task.previewDelete']({id:'i6',mode:'close'})
 assert(preview.blocked.length&&!preview.token)
 f.mail[8].sender_pane_key='pane0'
 active(await f.read())
})
test('并行需求、不一致发件人和混用聊天均不得共享进度或日志',async()=>{
 const f=scenario()
 f.items.push(makeItem(9,9,0))
 f.chats.push({...f.chats[0],id:sid(9)})
 f.mail.push(entry('another',9,2,3456))
 const {board,task}=await f.read()
 assert(task.uncertain)
 assert(board.tasks.find(t=>t.number===9).uncertain)
 assert(!task.nodes.some(n=>n.i===1))
 assert(!board.tasks.find(t=>t.number===9).nodes.length)
})
test('重复且乱序的 Run 消息、旧回执不会改变返工轮次',async()=>{
 const f=scenario()
 f.mail.push({...f.mail[8]},{...f.mail[9]},entry('late',2,0,8080,'d'))
 f.mail.reverse()
 const a=await f.read()
 active(a)
 const detail=await a.api['task.detail']({id:'i6'})
 assert.deepEqual(detail.nodes[4].replies.map(r=>r.text),['receipt again'])
 assert.equal(detail.nodes[1].replies.at(-1).text,'receipt late')
})
test('申请删除只保留安全目标，独立子事项和聊天不能被主需求一并删除',async()=>{
 const f=scenario()
 const first=await f.open()['task.previewDelete']({id:'i6',mode:'close'})
 assert(first.blocked.some(t=>t.includes('独立事项')))
 assert(!first.token)
 for(const i of f.items)i.status='done'
 f.agents[3].state='done'
 const done=await f.open()['task.previewDelete']({id:'i6',mode:'close'})
 assert(done.chats.filter(c=>c.keep).length>=2)
 assert(!f.calls.some(a=>a.includes('close')||a.includes('delete')))
})
test('收件箱短暂中断保留已确认记录，重连后消除提示',async()=>{
 const f=scenario()
 active(await f.read())
 f.outage='run_1'
 const b=await f.read()
 assert.deepEqual(shape(b.task),second)
 assert(b.diag.issues.some(x=>x.code==='runGap'))
 assert.equal(b.diag.matches,true)
 f.outage=''
 const {api}=await f.read()
 f.listFailure='Design'
 await assert.rejects(api['task.previewDelete']({id:'i6',mode:'close'}),/已保留/)
 f.listFailure=''
 active(await f.read(api))
})
test('灯来自实时会话，独立于事项、Worker、旧进度和列表筛选',async()=>{
 const f=scenario()
 f.agents[3].state='done'
 f.agents[1].state='working'
 const {task,board}=await f.read()
 assert.equal(task.state,'run')
 assert.equal(board.bots[3].activity,'idle')
 assert.equal(board.bots[1].activity,'run')
 assert.equal(board.bots[0].activity,'idle')
})
test('不同会话汇总、时间新旧、同刻冲突、暂停与数据缺失',()=>{
 const bots=[{name:'Design',id:'bot'}]
 const chats=[{bot:'Design',id:'a'},{bot:'Design',id:'b'}]
 const status=(agents,errors=[])=>{
   botActivity(bots,chats,sessionStates([{agents}],chats),errors)
   return bots[0].activity
 }
 const live={id:'a',state:'working',updatedAt:7000}
 const wait={id:'b',state:'permission',updatedAt:8900}
 assert.equal(status([wait,live]),'run')
 assert.equal(status([live,{...live,state:'done',updatedAt:7500},wait]),'wait')
 assert.equal(status([live,{...live,state:'done'}]),'unknown')
 assert.equal(status([]),'unknown')
 assert.equal(status([{...live,interrupted:true}]),'interrupted')
 assert.equal(status([{...live,state:'blocked'}]),'stop')
 chats[0].lastTurn={state:'settled',at:8100,outcome:'success'}
 chats[1].closed=true
 assert.equal(status([live]),'idle')
 assert.equal(status([live],[{scope:'bot chats',bot:'Design'}]),'unknown')
 bots[0].paused=true
 assert.equal(status([live]),'cancel')
})

test('决策只发给原需求，版本变更、重复提交和未核实的最新派发均不能放行',async()=>{
 const f=ask(scenario())
 f.simulateAnswer=true
 const {api}=await f.read()
 const question=async svc=>(await svc['task.detail']({id:'i6'})).decision
 const original=await question(api)
 assert.equal(original.status,'ready')
 const payload={id:'i6',token:original.token,answers:[{selected:[0],text:''}]}
 f.items[0].version++
 await assert.rejects(api['decision.submit'](payload),/变化/)
 const b=await f.read()
 payload.token=(await question(b.api)).token
 const first=await b.api['decision.submit'](payload)
 assert.equal(first.status,'sent')
 await assert.rejects(f.open()['decision.submit'](payload),/已有提交/)
 const sends=f.calls.filter(a=>a[1]==='send')
 assert.equal(sends.length,1)
 assert.equal(sends[0][2],handle(0))
 assert.match(sends[0][3],/#6 · e408 · 第2轮 · TDD/)
 const g=ask(scenario())
 g.run.consumer_generation=3
 g.mail.pop()
 assert.equal((await question(g.open())).status,'blocked')
})
test('第二轮补完 CR、E2E、Knowledge、Merge，合并预览和结项严格分离',async()=>{
 const f=scenario()
 f.mail.push(entry('t2r',3,0,7350,'t2'))
 f.agents[3].state='done'
 for(const i of [4,5,6,7]){
   const key='second'+i
   f.mail.push(entry(key,0,i,4000+i*1000),entry(key+'r',i,0,4200+i*1000,key))
   const {diag,task}=await f.read()
   assert.equal(diag.matches,true)
   assert.equal(task.round,2)
   assert.equal(task.at,i-1)
   assert.equal(task.nodes.at(-1).state,'replied')
   assert(diag.steps.slice(0,i-1).every(s=>s.state==='done'))
 }
 f.items[0].status='done'
 const {task,diag}=await f.read()
 assert.equal(task.nodes.at(-1).state,'done')
 assert.equal(task.nodes[3].state,'replied')
 assert(diag.steps.every(s=>s.state==='done'))
 assert.equal(diag.matches,true)
})
test('独立事项的 Worker 只有准确引用派发消息时才在主需求展示',async()=>{
 for(const message of [null,'msg_other','msg_redo']){
   const f=scenario()
   f.workers=[{dispatchId:'ctx_test',runId:'run_x',taskId:'task_test',workerState:'working'}]
   f.dispatch={id:'ctx_test',run_id:'run_x',task_id:'task_test',created_at:6300,creator_orca_session_id:sid(2),
    consumer_generation:1,origin_ref:'bot-item:issue-8',for_message_id:message}
   const {task,board,diag}=await f.read()
   assert.equal(diag.matches,true)
   assert.equal(board.tasks.find(t=>t.id==='i8').nodes[0].workerCount,1)
   assert.equal(task.nodes[4].workerCount,message==='msg_redo'?1:undefined)
   assert.equal(task.nodes[1].workerCount,undefined)
 }
})
test('Run 作为目标地址时检查匹配的收件箱和原任务，不采信 Worker 状态',async()=>{
 const f=scenario()
 f.run.coordinator_handle=handle(2)
 f.items[0].links=[{kind:'dispatch',ref:'ctx_x'}]
 f.workers=[{dispatchId:'ctx_x',runId:'run_1',taskId:'task_x',workerState:'done'}]
 f.dispatch={id:'ctx_x',run_id:'run_1',task_id:'task_x',created_at:5800,creator_orca_session_id:sid(2),
    consumer_generation:1,origin_ref:'bot-item:issue-6'}
 f.mail[8]=entry('redo',0,'run:run_1',6000)
 f.mail[9]=entry('again','run:run_1',0,6500,'redo')
 const result=await f.read()
 active(result)
 const log=await result.api['task.logs']({id:'i6',i:1,r:2})
 assert.deepEqual(log.entries.map(x=>x.text),['subject redo','receipt again'])
})

test('消息仅存在于目标 Run 收件箱，也能发现，禁止读取未关联的 Run',async()=>{
 const f=scenario()
 f.run.coordinator_handle=handle(2)
 f.roster=[f.run,{...f.run,id:'run_unrelated',coordinator_handle:handle(9)}]
 f.mail[8]=entry('redo',0,'run:run_1',6000)
 f.mail.splice(9,1)
 const r=await f.read()
 active(r)
 assert(f.calls.some(a=>a[2]==='--run'&&a[3]==='run_1'))
 assert(!f.calls.some(a=>a.includes('run_unrelated')))
})
test('主收件箱离线仍保留上次确认的前置进度，并禁止提交和清理',async()=>{
 const f=ask(scenario())
 await f.read()
 f.outage=handle(0)
 const {task,api,diag}=await f.read()
 assert(task.retained&&task.uncertain)
 assert.equal(diag.matches,true)
 assert.deepEqual(diag.steps.slice(0,2).map(n=>n.state),['done','done'])
 assert.equal((await api['task.detail']({id:'i6'})).decision.status,'blocked')
 assert(!(await api['task.previewDelete']({id:'i6',mode:'close'})).token)
})
