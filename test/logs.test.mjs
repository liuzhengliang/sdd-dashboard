import test from 'node:test'
import assert from 'node:assert/strict'
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'
import {safe} from '../logs.mjs'

const root='11111111-1111-1111-1111-111111111111'
const child='22222222-2222-2222-2222-222222222222'
const other='33333333-3333-3333-3333-333333333333'
const handle=id=>'orca_session_id:'+id
const handoff=(id,r=1)=>({id,type:'handoff',subject:'PRD 轮次 '+r,body:'DROP_RAW_PROMPT',from_handle:handle(root),to_handle:handle(child),created_at:100*r})
let receiptNum=0
const receipt=(thread,body,at=120)=>({id:'msg_r'+(++receiptNum),thread_id:thread,type:'status',body,created_at:at,from_handle:handle(child),to_handle:handle(root)})
const comment=(text,data={},kind='bot')=>({kind:'commented',actor:{kind},data:{...data,text}})
const dispatch=(msg,round=1)=>comment('派发记录：PRD · 轮次 '+round+' · 序号 1 · 聊天 chat:'+child+' · 消息 '+msg)
const incoming=[handoff('msg_a'),{...handoff('msg_b'),thread_id:'msg_a',type:'status',subject:'Re: PRD 轮次 1',body:'按已确认项定稿。',created_at:130}]
const envelope=m=>({kind:'message',role:'user',text:'──── From: BOT ('+m.from_handle+') ('+m.type+') ────\nSubject: '+m.subject+'\n'+m.body})
const actions=[
  envelope(incoming[0]),{kind:'tool',name:'Read',state:'completed',input:'DROP_ARGS',output:'DROP_OUTPUT'},
  {kind:'message',role:'assistant',text:'NO_REPLY'},
  envelope(incoming[1]),{kind:'tool',name:'Bash',state:'failed',args:'DROP_ARGS'},
  {kind:'reasoning',text:'DROP_PRIVATE'},
  {kind:'message',role:'assistant',text:'完成。token=DROP_TOKEN'}
]
const outgoing=[receipt('msg_a','需确认选择。'),receipt('msg_a','定稿。',140),
  receipt('msg_unrelated','DROP_THREAD'),{...receipt('msg_a','DROP_SOURCE'),from_handle:handle(other)},
  {...receipt('msg_a','DROP_RECIPIENT'),to_handle:handle(other)}]
const ask={context:'是否开始',questions:[{prompt:'选一项',recommended:0,options:[{label:'A',detail:'简单'}, {label:'B'}]}]}
const later='44444444-4444-4444-4444-444444444444'
function setup({mid=false,events=[dispatch('msg_a'),comment('是否开始',{ask}),comment('A',{answers:'e2'},'owner')],shared=false,home=false,standalone=false,replyMail=outgoing,childMail=incoming,unavailable=false,responseId,wrongBot=false,transcript=actions,lastActivityAt,childBot='PRD'}={}){
 const chats=[{bot:'FeatureDev',id:root,home,title:'测试',lastAsked:standalone?'开始':''},{bot:wrongBot?'Design':childBot,id:child,lastActivityAt,lastSaid:'DROP_UNSCOPED',title:'FeatureDev: 需求 · PRD 轮次 1'}]
 if(mid)chats.push({bot:'CR',id:later,home:false})
 const items=standalone?[]:[{owner:{name:'FeatureDev'},number:1,uid:'req1',title:'测试',chat:{id:root},status:'done',closeNote:'已交付',closedAt:200}]
 if(shared)items.push({...items[0],uid:'req2',number:2})
 const calls=[]
 const run=async args=>{
   calls.push(args)
   switch(args.slice(0,2).join(' ')){
     case 'bot list':return {bots:TEAM.map(name=>({name,id:name}))}
     case 'orchestration run-list':return {runs:[]}
     case 'orchestration worker-list':return {workers:[]}
     case 'worktree ps':return {worktrees:[]}
     case 'bot chats':return {chats:chats.filter(c=>c.bot===args[3])}
     case 'bot item':return args[2]==='list'?{items:items.filter(i=>i.owner.name===args[4])}:
       {item:items.find(i=>i.number===+args[3]),events:events.map((e,i)=>({...e,id:'e'+(i+1),at:i+100}))}
     case 'agent read':{
       const isRoot=args[2]===handle(root)
       if(unavailable)throw Error('DROP_PRIVATE')
       return {orcaSessionId:responseId||(isRoot?root:child),entries:isRoot?
         [envelope(incoming[0]),{kind:'message',role:'user',text:'开始',at:10},{kind:'message',role:'assistant',text:'已确认'}]:transcript}
     }
     case 'orchestration inbox':
       if(unavailable)throw Error('DROP_PRIVATE')
       if(args[3]===handle(later))return {messages:[{...handoff('msg_m'),to_handle:handle(later),created_at:170}]}
       return {messages:(args[3]===handle(root)?replyMail:childMail).slice().reverse()}
     default:throw Error('Unexpected action')
   }
 }
 const service=createService({host:{call:async()=>null}},run)
 return {service,calls,detail:()=>service['task.detail']({id:'i1'}),logs:(params={})=>service['task.logs']({id:'i1',i:0,r:1,...params})}
}

test('按需加载，详情只读一次主收件箱并按线程归入各节点。保留题目、回复事件、时间和结项信息',async()=>{
 const {service,calls,detail}=setup()
 await service['board.load']()
 assert.equal(calls.filter(a=>a[0]==='orchestration'&&a[1]==='run-list').length,1)
 const read=()=>calls.filter(a=>a[0]==='orchestration'&&!['worker-list','run-list'].includes(a[1])||a[0]==='agent')
 assert.deepEqual(read().map(x=>x[3]).sort(),[handle(root),handle(child)].sort())
 assert(read().every(x=>x[1]==='inbox'))
 calls.length=0
 const d=await detail()
 assert.deepEqual(read().sort(),[root,child].flatMap(id=>[['agent','read',handle(id),'--limit','100'],['orchestration','inbox','--terminal',handle(id),'--full','--limit','120']]).sort())
 assert.deepEqual(d.nodes[0].progress,[{at:0,text:'完成。token=•••'}])
 assert.deepEqual(d.nodes[0].replies,[{at:120,text:'需确认选择。'},{at:140,text:'定稿。'}])
 assert.equal(d.log[1].ask.questions[0].options[0].recommended,true)
 assert.equal(d.log[2].answers,'e2')
 assert.equal(d.closeNote,'已交付');assert.equal(d.closedAt,200)
 assert.deepEqual(d.messages.map(m=>[m.user,m.at]),[[true,10],[false,0]])
 assert.doesNotMatch(JSON.stringify(d),/DROP_/)
})
test('按已验证的会话读取公开动作及交接。无工具输入、工具输出、控制消息、私有字段或跨任务消息',async()=>{
 const {logs,calls}=setup()
 const d=await logs({chat:other,chatId:other})
 assert.deepEqual(d.entries.map(x=>[x.title,x.at]),[['FeatureDev 派发',100],['Read',0],['PRD 回执',120],['FeatureDev 回复',130],['Bash',0],['公开回复',0],['PRD 回执',140]])
 assert.equal(d.entries[4].state,'failed')
 assert.doesNotMatch(JSON.stringify(d),/DROP_|NO_REPLY/)
 assert(!calls.some(a=>a.includes(handle(other))||a.includes('check')||a.includes('send')))
 const rootHistory=await logs({i:null})
 assert.deepEqual(rootHistory.entries.map(e=>e.kind),['user','assistant'])
})
test('拒绝不存在的节点、错误的 Bot、无效轮次、共享或主聊天。未核实前不读取这些会话',async()=>{
 for(const options of [{wrongBot:true},{shared:true},{home:true},{childMail:[],events:[comment('开始'),comment(dispatch('msg_a').data.text,{},'owner')]}]){
   const {logs,calls}=setup(options)
   for(const q of [{i:2},{r:2},{i:-1},{i:'0'},{}])assert.deepEqual((await logs(q)).entries,[])
   assert(!calls.some(c=>c[0]==='agent'))
 }
})
test('返工复用聊天只显示本轮派发及回执，省略无法按轮次拆分的工具记录',async()=>{
 const {logs,calls,detail}=setup({mid:true,lastActivityAt:250,events:[dispatch('msg_a'),dispatch('msg_z',2)],childMail:[...incoming,handoff('msg_z',2)],replyMail:[...outgoing,receipt('msg_z','第二轮完成',240)]})
 const d=await detail()
 assert.deepEqual(d.nodes.map(n=>n.replies.length),[2,0,1])
 assert.ok(d.nodes.every(n=>!n.progress.length))
 const second=await logs({r:2})
 assert.deepEqual(second.entries.map(e=>e.text),['PRD 轮次 2','第二轮完成'])
 assert.match(second.note,/本轮/)
 assert(!calls.some(a=>a[0]==='agent'&&a.includes(handle(child))))
})

test('每个流程节点的公开进度与日志同源，不能把自然语言当作正式回执或状态',async()=>{
 for(const childBot of TEAM.slice(1)){
   const msg={kind:'message',role:'assistant',text:'done / worker started / failed：只作展示。token=DROP_TOKEN',at:139}
   const transcript=[...actions.slice(0,-1),{kind:'message',role:'user',text:'DROP_USER'},msg]
   const {calls,detail,logs,service}=setup({childBot,transcript,events:[],replyMail:[]})
   const board=await service['board.load']()
   assert.equal(calls.some(c=>c[0]==='agent'),false)
   const d=await detail(),n=d.nodes[0]
   assert.equal(n.i,TEAM.indexOf(childBot)-1)
   assert.equal(n.state,board.tasks[0].nodes[0].state)
   assert.deepEqual(n.replies,[])
   assert.deepEqual(n.progress,[{at:139,text:'done / worker started / failed：只作展示。token=•••'}])
   assert.equal(calls.filter(c=>c[0]==='agent'&&c[2]===handle(child)).length,1)
   const history=await logs({i:n.i})
   assert.deepEqual(n.progress,history.entries.filter(e=>e.kind==='assistant').map(({at,text})=>({at,text})))
   assert.doesNotMatch(JSON.stringify(d),/DROP_|NO_REPLY/)
   assert.deepEqual(structuredClone(d),JSON.parse(JSON.stringify(d)))
 }
})

test('已回执的节点仍可显示独立的公开进度。去重且限制条数和大小',async()=>{
 const entry=text=>({kind:'message',role:'assistant',text})
 const transcript=[envelope(incoming[0]),...['旧消息','阶段二','阶段三','重复'.repeat(4000),'阶段三','定稿。'].map(entry)]
 const {detail}=setup({lastActivityAt:145,transcript})
 const d=await detail(),n=d.nodes[0]
 assert.equal(n.replies.at(-1).text,'定稿。')
 assert.deepEqual(n.progress.map(e=>e.text),['阶段二','重复'.repeat(1500)+'…','阶段三'])
 assert.ok(n.progress.every(e=>e.at===0))
 assert.doesNotMatch(JSON.stringify(d),/DROP_/)
})

test('有上一条回执，但后续已派发且未收到新回执时仍读取最新公开进度',async()=>{
 const {detail}=setup({replyMail:outgoing.slice(0,1)})
 const n=(await detail()).nodes[0]
 assert.deepEqual(n.replies,[{at:120,text:'需确认选择。'}])
 assert.deepEqual(n.progress,[{at:0,text:'完成。token=•••'}])
})

test('聊天身份不匹配或新增其他派发时，详情和日志均禁止混入公开进度',async()=>{
 const stale=[...incoming]
 const {service,calls,detail,logs}=setup({childMail:stale,replyMail:[]})
 await service['board.load']()
 stale.push({...handoff('msg_other',2),from_handle:handle(other)})
 assert.deepEqual((await detail()).nodes[0].progress,[])
 assert.ok((await logs()).entries.every(e=>e.kind==='status'))
 assert.ok(!calls.some(c=>c[0]==='agent'&&c[2]===handle(child)))
 const mismatch=await setup({responseId:other,replyMail:[]}).detail()
 assert.deepEqual(mismatch.nodes[0].progress,[])
})

test('独立 Bot 复用已读取的公开聊天，仅把助手消息列为进度',async()=>{
 const {service,calls}=setup({standalone:true})
 const d=await service['task.detail']({id:'c'+child})
 assert.deepEqual(d.nodes[0].progress,[{at:0,text:'完成。token=•••'}])
 assert.equal(calls.filter(c=>c[0]==='agent').length,1)
})
test('CLI 不可用或返回错误会话时，事项记录可用，不展示错误会话内容',async()=>{
 const {logs,detail}=setup({unavailable:true})
 const result=await logs()
 assert.equal(result.entries.length,0);assert.ok(result.note)
 assert.equal((await detail()).log.length,3)
 const mismatch=await setup({responseId:other}).logs()
 assert.ok(mismatch.entries.every(e=>e.kind!=='tool'))
})
test('日志基础脱敏覆盖常见凭证和链接',()=>{
 assert.doesNotMatch(safe('https://user:DROP@my.app?token=DROP\nAuthorization: Bearer DROP\n{"API_KEY":"DROP"}\npassword=DROP\nCookie: sid=DROP\n<think>DROP</think>'),/DROP/)
})
test('未绑定事项的独立 Bot 主对话可读取自身可见消息',async()=>{
 const {service,calls}=setup({standalone:true,home:true})
 const id='c'+root
 assert.deepEqual((await service['task.detail']({id})).messages.map(m=>m.text),['开始','已确认'])
 assert.deepEqual((await service['task.logs']({id,i:null})).entries.map(m=>m.text),['开始','已确认'])
 assert(!calls.some(c=>c[0]==='orchestration'&&c[1]!=='worker-list'))
})
test('只有主收件箱中的回执时不读取子会话',async()=>{
 const {logs,calls}=setup({childMail:[]})
 const d=await logs()
 assert.deepEqual(d.entries,[])
 assert(!calls.some(c=>c[0]==='agent'))
 assert.ok(d.note)
})
test('原生消息 ID 冲突时不能用事项正文覆盖冲突',async()=>{
 for(const events of [[dispatch('msg_a'),dispatch('msg_a',2)],[dispatch('msg_a 和 msg_unknown')]]){
   const {logs,detail}=setup({events,childMail:[...incoming,handoff('msg_a',2)]})
   assert.ok((await detail()).nodes.every(n=>!n.replies.length))
   for(const r of [1,2])assert.deepEqual((await logs({r})).entries,[])
 }
})

test('Orca 面板可直接接收带用户决定的事项，身份字段只在插件内部核对',async()=>{
 const bot={kind:'bot',botId:'bot-feature-dev',chatId:root}
 const {service,detail,logs}=setup({events:[
  {...dispatch('msg_a'),actor:bot},
  {...comment('是否开始',{ask}),actor:bot},
  comment('A',{answers:'e2'},'owner'),
  {...comment('旧记录'),actor:null}
 ]})
 const board=await service['board.load']()
 const result=await detail()
 // The host checks structured-cloned values, including undefined properties.
 // Stringifying first would silently hide the bug.
 for(const response of [board,result,await logs(),await logs({i:null})]){
   assert.deepStrictEqual(structuredClone(response),JSON.parse(JSON.stringify(response)))
 }
 assert.ok(result.log.every(e=>!('actorChatId' in e||'actorBotId' in e||'actor' in e)))
 assert.equal(result.log[1].ask.questions[0].prompt,'选一项')
 assert.equal(result.log[2].answers,'e2')
 assert.equal(result.log[2].user,true)
 assert.equal(result.log[2].text,'A')
})

test('派发记录允许聊天编号前只有空格，独立聊天归回原事项并能读本轮日志',async()=>{
 for(const label of ['聊天 '+child,'聊天 ID：`'+child+'`','chatId = '+child,'聊天 chat:'+child]){
   const events=[comment('派发记录：PRD · 轮次 1 · 序号 1 · '+label+' · 消息 msg_a · 状态 已派发待回复')]
   const {service,logs}=setup({events})
   const board=await service['board.load']()
   assert.deepEqual(board.tasks.map(t=>t.id),['i1'],label)
   assert.ok((await logs()).entries.length>0,label)
 }
})
test('普通讨论、引用和其他节点的聊天编号不能关联日志',async()=>{
 for(const text of ['讨论 PRD 聊天 '+child,'派发记录：PRD · 消息 msg_a\n引用聊天 '+child,'派发记录：Design · 聊天 '+child+' · 消息 msg_a']){
   const {service}=setup({events:[comment(text)],childMail:[]})
   assert.equal((await service['board.load']()).tasks.length,2)
 }
})
