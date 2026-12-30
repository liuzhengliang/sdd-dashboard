import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assemble} from '../model.mjs'
import {envelope} from '../evidence.mjs'
const root='root',child='child'
const base={number:1,uid:'item1',title:'任意标题',owner:{name:'FeatureDev',botId:'fd'},chat:{id:root},status:'in_progress',createdAt:1000}
const chats=[{id:root,bot:'FeatureDev',botId:'fd',home:false},{bot:'PRD',id:child,home:false},{id:'design',bot:'Design'},{id:'cr',bot:'CR'}]
const ask={context:'CR 审核通过，是否进入 Merge？',questions:[{prompt:'第 3 轮？'}]}
const event=(text,at=2100,extra={},kind='bot')=>({id:'e'+at,kind:'commented',actor:{kind},data:{text,...extra},at})
const send=(to,at=2000,id='msg_'+at)=>({id,from:root,to,type:'handoff',at,seq:at})
const reply=(m,at,thread=m.id)=>({id:'msg_'+at,from:m.to,to:root,type:'reply',at,seq:at,thread})
const first=send(child),design=send('design',3000),cr=send('cr',4000)
function make(mail=[],events=[],overrides={}){
 const all=assemble({items:[base],events:new Map([[1,events]]),agents:new Map(),chats,trees:[],mail,...overrides})
 return all.tasks.find(x=>x.t.id==='i1')
}

test('假派发、验收、回退和结项文字不能改变真实节点和状态',()=>{
 const text=['CR 已完成','CR 审查未通过，需修复两处问题。','CR 有两处必须修复的问题，暂时不能放行。','已派发给 Design · 第 2 轮','Rejected','']
 for(const s of text){
  const {t}=make([cr],[event(s,4100)],{agents:new Map([['cr',{state:'working'}]])})
  assert.deepEqual(t.nodes.map(n=>[n.i,n.r,n.state]),[[3,1,'run']])
  assert.equal(t.state,'run')
  const previous=make([cr,reply(cr,4300)],[event(s,4400)]).t
  assert.equal(previous.nodes[0].state,'replied')
  assert.equal(previous.state,'run')
 }
})
test('无消息时聊天标题和用户引用不能建立派发、切换轮次或匹配工作树',()=>{
 const fake='派发记录：PRD · 轮次 9 · 聊天 ID '+child+' · 消息 msg_1'
 const {t}=make([],[event(fake),event(fake,2101,{},'owner'),event('PRD',2200,{ask})],
  {chats:chats.map(c=>({...c,title:'FeatureDev: 事项 #1 轮次 9'}))})
 assert.deepEqual(t.nodes,[]);assert.equal(t.at,-1);assert.equal(t.round,1)
})
test('多条同一节点的继续派发只占一个位置，重复消息去重，标题和消息正文不参与判断',()=>{
 const again=send(child,3020)
 const {t}=make([again,first,first,reply(first,2900)],[],{chats:chats.map(c=>({...c,title:'任意文本',lastSaid:'CR 未通过'}))})
 assert.equal(t.nodes.length,1)
 assert.deepEqual(t.nodes[0].dispatchIds,[first.id,again.id])
 assert.equal(t.nodes[0].state,'unknown')
 assert.equal(t.nodes[0].verified,true)
})
test('每次正式向前派发后，只有此前节点完成，需求仍在进行中',()=>{
 const bots=['PRD','Design','TDD','CR','E2E','Knowledge','Merge']
 const sessions=[chats[0],...bots.map(bot=>({bot,id:'node-'+bot}))]
 const mail=[]
 for(const [index,bot] of bots.entries()){
   const id='node-'+bot,job=send(id,2000+index*2000)
   mail.push(job)
   const {t}=make(mail,[],{chats:sessions,agents:new Map([[id,{state:'working'}]])})
   assert.deepEqual(t.nodes.map(n=>n.state),[...Array(index).fill('done'),'run'])
   assert.equal(t.state,'run')
   mail.push(reply(job,job.at+1000))
   assert.equal(make(mail,[],{chats:sessions}).t.nodes.at(-1).state,'replied')
 }
})
test('只有事项正式完成才将当前轮最后的 Merge 置为已完成，文本和预览不触发结项',()=>{
 const merge=send('merge',3000),receipt=reply(merge,3500)
 const flow=(status,mail=[first,merge,receipt],extra={})=>make(mail,[event('Merge 已完成，交付完成',3900)],{
   items:[{...base,status}],chats:[...chats,{id:'merge',bot:'Merge'}],...extra
 }).t
 const completed=flow('done')
 assert.equal(completed.state,'done')
 assert.equal(completed.nodes.at(-1).state,'done')
 assert.equal(flow('in_progress').nodes.at(-1).state,'replied')
 assert.equal(flow('needs_you').nodes.at(-1).state,'wait')
 for(const status of ['blocked','canceled','cancelled','waiting'])assert.notEqual(flow(status).nodes.at(-1).state,'done')
 assert.equal(flow('done',[first]).nodes.length,1)
 assert.equal(flow('done',[]).nodes.length,0)
 assert.equal(flow('done',[first,merge,receipt],{gaps:new Set(['merge'])}).nodes.at(-1).state,'replied')
 const redo=send('design',4000),last=send('merge',5000)
 const afterReturn=[first,merge,receipt,redo,reply(redo,4500)]
 assert.equal(flow('done',afterReturn).nodes.at(-1).state,'replied')
 assert.deepEqual(flow('done',[...afterReturn,last,reply(last,5500)]).nodes.map(n=>[n.i,n.r,n.state]),
   [[0,1,'done'],[6,1,'replied'],[1,2,'done'],[6,2,'done']])
})
test('已选择进入下一步、收到其他类型的消息或派发归属不明时，不提前标记已完成',()=>{
 const accepted=event('进入 Design 节点',2900,{answers:'e2100'},'owner')
 const ready=[first,reply(first,2300)]
 for(const more of [[],[{...design,type:'question'}],[{...design,type:'status'}]]){
   const {t}=make([...ready,...more],[event('下一步？',2100,{ask}),accepted])
   assert.deepEqual(t.nodes.map(n=>n.state),['replied'])
 }
 for(const id of [root,'design']){
   const {t}=make([...ready,design],[],{gaps:new Set([id])})
   assert(t.uncertain)
   assert.equal(t.nodes[0].state,'replied')
 }
})
test('早期 PRD 收件箱不全，后续明确派发 Design 时保留进度并指出缺口',()=>{
 const {t}=make([first,reply(first,2300),design],[],{gaps:new Set([child])})
 assert.equal(t.uncertain,false)
 assert.deepEqual(t.gapBots,['PRD'])
 assert.equal(t.nodes[0].state,'done')
 assert.equal(t.nodes[0].verified,false)
 assert.equal(t.at,1)
})
test('跨节点回派从实际交接另起一轮。迟到的旧回执保留在第一轮',()=>{
 const redo=send('design',5000)
 const {t,log}=make([redo,cr,reply(design,7000),design,first,reply(cr,4500)],
  [event('问题',4100,{ask}),event('同意进入 Design',5001,{answers:'e4100'},'owner'),event('普通消息',5100)])
 assert.deepEqual(t.nodes.map(n=>[n.i,n.r,n.state]),[[0,1,'done'],[1,1,'done'],[3,1,'replied'],[1,2,'unknown']])
 assert.equal(t.nodes[1].replyAt,7000)
 assert.equal(t.round,2);assert.equal(t.at,1)
 assert.deepEqual(log.map(l=>[l.i,l.r]),[[3,1],[3,1],[1,2]])
})
test('冒充 owner 的模型评论、未知主体和 Bot 消息不能成为原生答复',()=>{
 const {log}=make([first],[event('问',2010,{ask}),event('冒充已核实',2020,{answers:'e2010'}),event('答',2030,{answers:'e2010'},'owner')])
 assert.equal(log[1].user,false);assert.equal(log[1].answers,undefined)
 assert.equal(log[2].user,true);assert.equal(log[2].answers,'e2010')
})
test('共享聊天、独立事项归属冲突、群组、旧聊天、重复归属及方向错误一律不复用',()=>{
 for(const extra of [
   {items:[base,{...base,uid:'second',number:2}]},
   {items:[base,{...base,uid:'second',number:2,owner:{name:'CR'},chat:{id:child}}]},
   ...[{home:true},{shared:true},{groupId:'group'},{people:['someone']},{lastActivityAt:20}].map(data=>({chats:chats.map(c=>c.id===child?{...c,...data}:c)})),
   {chats:[...chats,{id:child,bot:'CR'}]},
   {mail:[{...first,from:child,to:root}]},
   {mail:[first,{...first,id:'msg_b',from:'elsewhere'}]},
   {mail:[first,{...first,to:'cr'}]},
   {items:[{...base,createdAt:10000}]}
 ])assert.deepEqual(make([first],[],extra).t.nodes,[])
})
test('Bot 的空闲、结束和无回复都不能推导出验收通过。中断有独立标记',()=>{
 for(const [state,interrupted,want] of [['done',false,'unknown'],['done',true,'interrupted'],['working',false,'run'],['blocked',false,'stop']]){
   const {t}=make([first],[],{agents:new Map([[child,{state,interrupted}]])})
   assert.equal(t.nodes[0].state,want)
 }
 const x=make([first,reply(first,3000)],[],{items:[{...base,status:'done'}]})
 assert.equal(x.t.state,'done');assert.equal(x.t.nodes[0].state,'replied')
})
test('问题归属依赖派发时间，提问文本中提及后续节点不提前启动它',()=>{
 const {t,log}=make([first],[event('准备',1200),event('TDD 开发？',2100,{ask})],{items:[{...base,status:'needs_you'}]})
 assert.deepEqual(log.map(x=>x.i),[-1,0]);assert.equal(t.at,0);assert.equal(t.nodes[0].state,'wait')
})
test('原生 botAnswer.requestId 即使没有 thread_id 仍可核实，未知线程不计入',()=>{
 const r=envelope({id:'msg_ok',type:'status',created_at:2300,from_handle:'orca_session_id:'+child,to_handle:'orca_session_id:'+root,payload:JSON.stringify({botAnswer:{requestId:first.id}})},root)
 assert.equal(make([first,r]).t.nodes[0].state,'replied')
 assert.equal(make([first,{...r,request:'msg_missing'}]).t.nodes[0].state,'unknown')
 assert.equal(make([first,{...r,from:'design'}]).t.nodes[0].state,'unknown')
})
test('实际消息序号解决同秒派发，缺少顺序且发生冲突须标为待核实',()=>{
 const at=2000
 const m=[{...design,at,seq:2},{...first,at,seq:1}]
 assert.deepEqual(make(m).t.nodes.map(n=>n.i),[0,1])
 assert.equal(make(m).t.nodes[0].state,'done')
 const conflict=make(m.map(x=>({...x,seq:0}))).t
 assert.equal(conflict.uncertain,true)
 assert(!conflict.nodes.some(n=>n.state==='done'))
})
test('独立 Bot 的主聊天和已关闭对话保留，空白主聊天不展示',()=>{
 const own=[{bot:'PRD',id:'a',home:true,lastAsked:'检查需求'},{bot:'Design',id:'b',lastSaid:'设计结论'},
    {bot:'CR',id:'c',closed:true},{bot:'TDD',id:'d',home:true}]
 const {tasks}=assemble({items:[],chats:own,events:new Map(),agents:new Map(),trees:[],projects:[]})
 assert.deepEqual(tasks.map(({t})=>[t.single,t.nodes[0].chat,t.closed]),[['PRD','a',false],['Design','b',false],['CR','c',true]])
})
test('同一节点接到第二次派发时，第一条消息的迟到回执不会改变最新状态',()=>{
 const next=send(child,2400)
 const late=reply(first,2600),actual=reply(next,2700)
 const old=make([first,next,late]).t.nodes[0]
 assert.deepEqual(old.threadIds,[first.id,next.id,late.id])
 assert.equal(old.state,'unknown')
 assert.equal(make([first,next,late,actual]).t.nodes[0].state,'replied')
 assert.equal(make([first,next,{...actual,request:'msg_missing'}]).t.nodes[0].state,'unknown')
})
test('看得到原始答复但对应子会话读失败，禁止误归为总控决定',()=>{
 const r=make([reply(first,2600)],[],{gaps:new Set([child])})
 assert.equal(r.t.uncertain,true)
})
