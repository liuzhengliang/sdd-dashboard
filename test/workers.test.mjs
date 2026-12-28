import test from 'node:test'
import assert from 'node:assert/strict'
import {workerStatus,createWorkerTracker,attachWorkers} from '../workers.mjs'
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'
const mapLimit=(list,limit,fn)=>Promise.all(list.map(fn))
const start=Date.parse('2026-12-26T16:07:54Z')
const row=(suffix,state='running')=>({taskId:'task_'+suffix,dispatchId:'ctx_'+suffix,runId:'run_one',
  workerState:state,dispatchStatus:state,terminalState:'retained',projection:{role:'worker',outcome:null}})
const dispatch=(suffix,creator='tdd')=>({id:'ctx_'+suffix,task_id:'task_'+suffix,run_id:'run_one',creator_orca_session_id:creator,
  assignee_orca_session_id:'worker'+suffix,dispatched_at:'2026-12-26 16:07:54',status:'active',brief_context:'PRIVATE'})
const entry=(suffix,creator='tdd',state='run',at=start)=>({creator,state,at,parent:'',endedAt:0,workerChat:'worker'+suffix,
  taskId:'task_'+suffix,dispatchId:'ctx_'+suffix,runId:'run_one'})
const node=(chat='tdd',i=2,r=1,at=start-1000)=>({i,r,chat,verified:true,startedAt:at,replyAt:0,state:'unknown',lastSent:at,threadIds:['msg_'+r]})
function sample(nodes=[node()],root='root'){
 const t={chatId:root,nodes,owner:'FeatureDev',state:'run',updated:start}
 const row={t,item:{createdAt:start-8000,chat:{id:root}}}
 const chats=[{id:root,bot:t.owner},...Array.from(new Set(nodes.map(n=>n.chat)),id=>({id,bot:TEAM[nodes.find(n=>n.chat===id).i+1]}))]
 const apply=workers=>attachWorkers([row],workers,chats)
 return {row,t,chats,apply}
}
test('only typed worker events can change status, terminal lifetime and free text are irrelevant',()=>{
 for(const [values,expected] of [
  [{workerState:'running',terminalState:'released',summary:'failed done stop'},'run'],
  [{workerState:'running',projection:{attention:{categories:['permission']}}},'wait'],
  [{workerState:'running',observation:{agentWait:{kind:'approval'}}},'wait'],
  [{workerState:'running',projection:{outcome:'failed'}},'stop'],
  [{workerState:'failed',terminalState:'released'},'stop'],
  [{workerState:'queued',dispatchStatus:'active'},'queued'],[{workerState:'cancelled'},'cancel'],
  [{workerState:'running',dispatchStatus:'completed',terminalState:'active'},'done'],
  [{terminalState:'released',result:'task complete',title:'已启动 Worker'},'unknown'],
  [{workerState:'active',projection:{liveness:{verdict:'exited'}}},'unknown']
 ])assert.equal(workerStatus(values),expected)
})
test('paginate, join by dispatch + task + run, UTC seconds, re-read lifecycle and retain no bodies',async()=>{
 let phase='running',count=0
 const read=createWorkerTracker(async a=>{
   assert.equal(a[0],'orchestration')
   if(a[1]==='worker-list'){
     assert(a.includes('--full'))
     return a.includes('--cursor')?{workers:[row('b','failed')],page:{hasMore:false}}:
       {workers:[row('a',phase)],page:{hasMore:true,nextCursor:'cursor'}}
   }
   assert.equal(a[1],'dispatch-show')
   count++
   return {dispatch:{...dispatch(a[3].slice(5)),completed_at:phase==='completed'?'2026-12-26T16:08:29Z':null}}
 },mapLimit)
 let data=await read()
 assert.equal(data.partial,false);assert.equal(data.rows[0].at,start)
 assert.deepEqual(data.rows.map(m=>m.state),['run','stop'])
 assert.doesNotMatch(JSON.stringify(data),/PRIVATE|brief_context/)
 await read();assert.equal(count,2)
 phase='completed'
 data=await read()
 assert.equal(data.rows[0].endedAt,start+35000);assert.equal(data.rows[0].state,'done')
 assert.equal(count,3)
})
test('stale retry, broken page, malformed identifiers and missing dispatch data cannot be attributed',async()=>{
 let requests=0
 const read=createWorkerTracker(async args=>{
   if(args[1]==='worker-list')return {workers:[row('a'),row('b'),row('c'),row('d'),row('!')],page:{hasMore:true}}
   requests++
   if(args[3]==='task_d')throw Error('PRIVATE')
   return {dispatch:args[3]==='task_b'?{...dispatch('b'),run_id:'run_other'}:args[3]==='task_c'?{...dispatch('c'),task_id:'task_wrong'}:dispatch('retry')}
 },mapLimit)
 assert.deepEqual(await read(),{partial:true,rows:[]})
 assert.equal(requests,4)
})
test('all seven nodes plus FeatureDev are tracked by creator chat, never names or worktree paths',()=>{
 const nodes=TEAM.slice(1).map((bot,i)=>node('c'+i,i,1,start+i*5000))
 const {apply,row}=sample(nodes)
 apply([entry('owner','root'),...nodes.map((n,i)=>entry(i,n.chat,'run',n.startedAt+1000)),entry('other','unrelated')])
 assert.equal(row.workers[0].dispatchId,'ctx_owner')
 for(const [i,n] of nodes.entries()){
   assert.equal(n.workerCount,1)
   assert.equal(n.workers[0].dispatchId,'ctx_'+i)
   assert.equal(n.state,'run')
 }
})
test('nested worker follows verified parent across rounds, avoid cycles, wrong creators and cross-run parents',()=>{
 const first=node(),second=node('tdd',2,2,start+10000)
 const {apply}=sample([first,node('review',3,1,start+5000),second])
 apply([entry('a'),entry('b','tdd','done',start+12000),
   {...entry('nested','workera','run',start+13000),parent:'ctx_a'},
   {...entry('c','workerb'),parent:'ctx_b',runId:'run_other'},
   {...entry('mismatch','tdd'),parent:'ctx_a'},
   {...entry('z','workerz'),parent:'ctx_z'},
   {...entry('old','tdd','run',start+12000),message:'msg_1'},
   entry('gap','tdd','run',start+6500)])
 assert.deepEqual(first.workers.map(w=>w.dispatchId),['ctx_a','ctx_nested'])
 assert.equal(first.workers[1].depth,2)
 assert.equal(second.workerCount,1);assert.equal(second.state,'review')
})
test('unrelated, shared and unverifiable chats do not leak worker metadata',()=>{
 for(const modify of [x=>x.t.shared=true,x=>x.t.uncertain=true,x=>x.chats[1].shared=true,
   x=>x.chats.push(x.chats[1]),x=>x.t.nodes[0].verified=false,x=>x.row.item.chat.gone=true,
   x=>x.row.item.shared=true,x=>x.row.item.chat.id='wrong',x=>{x.row.item.owner={botId:'old'};x.chats[0].botId='new'}]){
  const x=sample();modify(x);x.apply([entry('a')]);assert.equal(x.t.nodes[0].workers,undefined)
 }
 const x=sample(),y=sample([node()],'other')
 attachWorkers([x.row,y.row],[entry('a')],[...x.chats,y.chats[0]])
 assert.equal(x.t.nodes[0].workers,undefined);assert.equal(y.t.nodes[0].workers,undefined)
})
test('failed and retried workers, parallel and complete workers, formal receipt and user gate have distinct status',()=>{
 for(const [values,want,init={}] of [
  [[entry('a','tdd','unknown')],'run',{state:'run'}],
  [[entry('a','tdd','done')],'review'],[[entry('a','tdd','stop')],'stop'],
  [[entry('a','tdd','wait')],'wait'],[[entry('a','tdd','cancel')],'cancel'],
  [[entry('a','tdd','stop'),{...entry('retry','tdd','done'),retry:'ctx_a'}],'review'],
  [[entry('a','tdd','done'),entry('b')],'run'],
  [[entry('a','tdd','stop')],'wait',{state:'wait'}],
  [[entry('a')],'replied',{state:'replied',replyAt:start+20}],
  [[entry('a','tdd','done')],'done',{state:'done'}],
  [[entry('a')],'done',{state:'done'}],
  [[entry('a','tdd','done')],'unknown',{lastSent:start+5000}]
 ]){
  const n={...node(),...init},x=sample([n])
  x.apply(values);assert.equal(n.state,want);assert.equal(n.workerCount,values.length)
  assert.equal(x.t.state,'run')
 }
})
test('standalone Bot and standalone FeatureDev remain active after handing off, no item invented',()=>{
 for(const owner of TEAM){
  const single=owner!=='FeatureDev'
  const t={owner,chatId:'local',single:single?owner:'',nodes:single?[{...node('local'),verified:false,state:'done'}]:[],state:'done'}
  const r={t}
  attachWorkers([r],[entry('test','local')],[{id:'local',bot:owner}])
  assert.equal(t.state,'run');assert.equal(r.busyWorkers,true)
  assert.equal((single?t.nodes[0]:r).workers[0].dispatchId,'ctx_test')
  assert.equal(t.number,undefined)
 }
})
test('read-only service reproduces idle TDD with a running Worker, public progress without a formal receipt',async()=>{
 const chats=[{bot:'FeatureDev',id:'root'},{bot:'TDD',id:'tdd'}]
 const item={owner:{name:'FeatureDev',botId:'FeatureDev'},uid:'issue',number:1,chat:{id:'root'},title:'示例',status:'in_progress',createdAt:start-8000}
 const handoff={id:'msg_primary',from_handle:'orca_session_id:root',to_handle:'orca_session_id:tdd',type:'handoff',created_at:start-1300,subject:'test'}
 const run=async a=>{
   switch(a.slice(0,2).join(' ')){
    case 'bot list':return {bots:TEAM.map(name=>({id:name,name}))}
    case 'bot item':return a[2]==='list'?{items:a[4]==='FeatureDev'?[item]:[]}:{item,events:[]}
    case 'bot chats':return {chats:chats.filter(c=>c.bot===a[3])}
    case 'worktree ps':return {worktrees:[]}
    case 'orchestration inbox':return {messages:a[3]===handoff.to_handle?[handoff]:[]}
    case 'orchestration worker-list':return {workers:[row('local')]}
    case 'orchestration dispatch-show':return {dispatch:dispatch('local')}
    case 'agent read':return {orcaSessionId:a[2].split(':')[1],entries:a[2]===handoff.to_handle?[{kind:'message',role:'assistant',text:'CR failed, 任务已全部完成'}]:[]}
    default:throw Error('unexpected operation')
   }
 }
 const service=createService({host:{call:async()=>null}},run)
 const board=await service['board.load']()
 const details=await service['task.detail']({id:'i1'})
 assert.equal(board.tasks[0].nodes[0].state,'run')
 assert.equal(details.nodes[0].progress[0].text,'CR failed, 任务已全部完成')
 assert.equal(details.nodes[0].replies.length,0)
 assert.equal(details.nodes[0].workers[0].state,'run')
 assert.doesNotMatch(JSON.stringify(details),/PRIVATE/)
})
