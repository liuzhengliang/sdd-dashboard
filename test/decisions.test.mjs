import test from 'node:test'
import assert from 'node:assert/strict'
import {createDecisions} from '../decisions.mjs'
import {eventData} from '../logs.mjs'
import {assemble,TEAM} from '../model.mjs'

const main='11111111-1111-1111-1111-111111111111'
const child='22222222-2222-2222-2222-222222222222'
const other='33333333-3333-3333-3333-333333333333'
const botId='featureBot'
const actor={kind:'bot',botId,chatId:main}
const event=(id,data)=>({id,actor:{...actor},kind:'commented',data,at:1000+Number(id.slice(1))})
const answer=(selected=[1],text='')=>({selected,text})
const normal=[answer(),answer([0,1],'只查本项目')]
const askQuestions=()=>[
  {prompt:'搜索方式？',recommended:0,options:[{label:'精确匹配',detail:'默认值'},{label:'模糊匹配'}]},
  {prompt:'包含哪些字段？',options:[{label:'姓名'},{label:'工号'}],multi:true}
]
function fixture({questions=askQuestions(),stage='PRD',home=false,send}={}){
  const owner={botId,name:TEAM[0]}
  const context=stage+' 方案确认'
  const ask={context,questions}
  const events=[
    event('e407',{text:'派发记录：'+stage+' · 轮次 1 · 序号 1 · 聊天 chat:'+child+' · 消息 msg_a'}),
    event('e408',{ask,text:context}),
    {id:'e409',kind:'status',actor,data:{to:'needs_you'},at:1409}
  ]
  const item={number:1,uid:'unique-item-1',version:13,lastEventId:'e409',owner,
    assignee:{...owner,kind:'bot'},title:'需求 1',chat:{id:main,kind:home?'home':'chat'},status:'needs_you',
    question:{eventId:'e408',text:context,decisions:questions.map(q=>({
      question:q.prompt,replies:q.options.map((o,i)=>({...o,recommended:q.recommended===i})),...(q.multi?{multi:true}:{})
    }))}}
  const chats=[{id:main,bot:owner.name,home,closed:false},{id:child,bot:stage,home:false,closed:false}]
  const logs=new Map([[1,events.map(e=>({...e,data:eventData(e.data)}))]])
  const {tasks}=assemble({items:[item],chats,trees:[],projects:[],agents:new Map(),events:logs,mail:[{id:'msg_a',from:main,to:child,type:'handoff',at:1407,seq:1}]})
  const row=tasks[0]
  row.item=item
  const state={allRows:tasks,chats,bots:[{name:owner.name,id:botId}],rows:new Map([['i1',row]]),featureDevIncomplete:false,incomplete:true}
  const data=new Map(),calls=[]
  const storage={get:async key=>data.get(key)??null,set:async(k,v)=>data.set(k,v),delete:async k=>data.delete(k)}
  const show=structuredClone({item:{...item,waitingAsk:'e408'},events})
  const run=async args=>{
    calls.push(args)
    if(args[0]==='bot'&&args[1]==='item'&&args[2]==='show')return show
    assert.deepEqual(args.slice(0,3),['agent','send','orca_session_id:'+main])
    assert.equal(data.size,1,'必须先保存防重复发送标记')
    if(send)return send(args)
    return {status:'accepted',receipt:{orcaSessionId:main,requestId:'req1',delivery:'admitted_queued'}}
  }
  let refreshes=0
  const open=()=>createDecisions({storage,fresh:async()=>{refreshes++;return state},run})
  const api=open()
  const describe=()=>api.describe(row,state)
  const payload=async()=>({id:row.t.id,token:(await describe()).token,answers:structuredClone(normal),confirmSensitive:false})
  const sent=()=>calls.filter(args=>args[0]==='agent')
  const message=()=>sent()[0][3].slice('--text='.length)
  return {row,item,state,api,show,calls,storage,data,open,describe,payload,sent,message,refreshes:()=>refreshes}
}

test('用户多选和补充说明只发给事项原 FeatureDev 聊天；选择只来自已核对的题目',async()=>{
  const f=fixture()
  const d=await f.describe()
  assert.equal(d.status,'ready',d.note)
  assert.ok(d.token)
  assert.equal(f.calls.length,0)
  assert.equal(f.data.size,0)
  const result=await f.api.submit({...await f.payload(),chatId:other,bot:'CR',text:'不应发送'})
  assert.equal(result.status,'sent')
  assert.equal(f.refreshes(),1)
  assert.deepEqual(f.calls[0],['bot','item','show','1','--after','e407'])
  assert.equal(f.sent().length,1)
  assert.equal(f.message().split('\n\n')[0],'【Dashboard 决策 #1 · e408 · 第1轮 · PRD】\n1. 搜索方式？ → 模糊匹配\n2. 包含哪些字段？ → 姓名、工号（补充：只查本项目）')
  assert.match(f.message(),/版本 13/)
  assert.doesNotMatch(f.message(),/不应发送/)
  assert.doesNotMatch(JSON.stringify([...f.data]),/本项目|匹配|姓名|unique-item|featureBot/)
  const [{e408:stored}]=Object.values([...f.data.values()][0])
  assert.equal(stored.requestId,'req1')
  assert.equal(stored.version,13)
  assert.deepEqual(stored.choices,[{selected:[1],extra:false},{selected:[0,1],extra:true}])
  assert.doesNotMatch(JSON.stringify(await f.open().history(f.row)),/req1|本项目/)
  assert.deepEqual((await f.open().history(f.row))[0].pairs,[
    ['搜索方式？','模糊匹配'],['包含哪些字段？','姓名、工号、另有补充，见原对话']])
  assert.equal((await f.open().describe(f.row,f.state)).status,'sent')
})

test('主聊天缺少独立的派发路径，不可投递看板决定',async()=>{
  const f=fixture({home:true})
  assert.equal((await f.describe()).status,'blocked')
  await assert.rejects(f.api.submit(await f.payload()))
  assert.equal(f.sent().length,0)
})

test('独立对话和手动答案可用，外部警告不影响这条事项',async()=>{
  const f=fixture()
  const p=await f.payload()
  p.answers[0]=answer([],'支持中文姓名')
  p.confirmSensitive=true
  await f.api.submit(p)
  assert.match(f.message(),/1\. 搜索方式？ → 支持中文姓名/)
})
test('拒绝共享、关闭、暂停、跨任务、错误身份、陈旧和已答问题',async()=>{
  for(const mutate of [
    f=>f.state.bots.push(f.state.bots[0]),
    f=>f.state.bots[0].paused=true,
    f=>f.state.bots[0].id='other',
    f=>f.state.chats.push({...f.state.chats[0],bot:'TDD'}),
    f=>f.state.chats[0].closed=true,
    f=>f.state.chats[0].groupId='group',
    f=>f.state.allRows.push({...f.row,t:{...f.row.t,id:'i2'}}),
    f=>f.state.featureDevIncomplete=true,
    f=>f.row.t.shared=true,
    f=>f.row.t.uncertain=true,
    f=>f.row.t.nodes[0].chat=other,
    f=>f.row.t.round=2,
    f=>f.row.t.at=1,
    f=>f.item.owner.name='CR',
    f=>f.item.status='working',
    f=>f.item.people=[{}],
    f=>f.item.uid='another-uid',
    f=>f.item.chat.id=other,
    f=>f.item.chat.kind='thread',
    f=>f.item.chat.gone=true,
    f=>f.item.version++,
    f=>f.item.question.eventId='e499',
    f=>f.item.question.partiallyAnswered=true,
    f=>f.row.log[1].actorChatId=child,
    f=>f.row.log[1].actorBotId='other',
    f=>f.row.log[1].ask.questions[1].options[0].label='篡改',
    f=>f.row.log.push({...f.row.log[1],id:'e410'}),
    f=>f.row.log.push({user:true,id:'e410',answers:'e408',text:'已处理'})
  ]){
    const f=fixture(),p=await f.payload()
    mutate(f)
    await assert.rejects(f.api.submit(p),String(mutate))
    assert.equal(f.sent().length,0)
  }
})
test('列表检查通过后再次读取真实事项，拒绝二次变化、归属冲突、已回答或未加载完全的提问',async()=>{
  for(const mutate of [
    s=>s.item.version++,s=>s.item.status='working',s=>s.item.chat.id=other,
    s=>s.item.owner.botId='other',s=>s.item.waitingAsk='e377',s=>s.item.uid='changed',
    s=>s.item.question.eventId='e499',s=>s.events[1].actor.chatId=other,
    s=>s.events[1].data.ask.questions[0].options[1].label='被替换',
    s=>s.events.push(event('e410',{answers:'e408',text:'已答'})),
    s=>s.nextCursor='e409',s=>s.events=[]
  ]){
    const f=fixture(),p=await f.payload()
    mutate(f.show)
    await assert.rejects(f.api.submit(p),/变化/)
    assert.equal(f.calls.length,1)
    assert.equal(f.data.size,0)
  }
})
test('不接受伪造的选项、超长、空答、换行、敏感凭据等',async()=>{
  const f=fixture(),p=await f.payload()
  for(const a of [answer([0,1]),answer([0,0]),answer([2]),answer(['0']),answer([-1]),answer([]),
    answer([0],'x'.repeat(501)),answer([0],'第一行\n第二行'),answer([0],'password=privateValue'),null]){
    await assert.rejects(f.api.submit({...p,answers:[a,normal[1]],confirmSensitive:true}))
  }
  await assert.rejects(f.api.submit({...p,answers:[]}))
  assert.equal(f.calls.length,0)
})
test('Merge 决定仍需单独确认，推送相关选项支持在面板内作答',async()=>{
  const questions=askQuestions()
  questions[0].prompt='是否在本地提交并合并到目标分支？'
  const f=fixture({questions,stage:'Merge'})
  const p=await f.payload()
  assert.equal((await f.describe()).sensitive,true)
  await assert.rejects(f.api.submit(p),/单独确认/)
  await assert.rejects(f.api.submit({...p,confirmSensitive:'true'}),/单独确认/)
  assert.equal((await f.api.submit({...p,confirmSensitive:true})).status,'sent')
  const risky=askQuestions()
  risky[0].prompt='需要 git push 到远程仓库吗？'
  const g=fixture({questions:risky})
  assert.equal((await g.describe()).status,'ready')
  assert.equal(g.sent().length,0)
  assert.equal((await g.api.submit({...await g.payload(),confirmSensitive:true})).status,'sent')
  assert.equal(g.sent().length,1)
})

test('自填回答可提及权限、登录与清空筛选，提交仍核对原事项且不会重复发送',async()=>{
  const f=fixture()
  const text='当前登录用户可清空和重置；沿用现有数据权限'
  const p={...await f.payload(),answers:[answer([],text),answer([0])],confirmSensitive:true}
  assert.equal((await f.api.submit(p)).status,'sent')
  assert(f.message().includes(text))
  await assert.rejects(f.api.submit(p),/已有提交记录/)
  assert.equal(f.sent().length,1)
})

test('纯文本问题只接受当前问句的自填答复',async()=>{
  const f=fixture()
  const text='请说明要检索的字段？'
  delete f.row.log[1].ask
  f.row.log[1].text=text
  f.item.question={eventId:'e408',text}
  f.show.item.question={...f.item.question}
  f.show.events[1].data={text}
  delete f.show.item.waitingAsk
  assert.equal((await f.describe()).status,'ready')
  const p={...await f.payload(),answers:[answer([],'作者姓名')],confirmSensitive:true}
  await assert.rejects(f.api.submit({...p,answers:[answer([0])]}))
  assert.equal((await f.api.submit(p)).status,'sent')
  assert.match(f.message(),/1\. 请说明要检索的字段？ → 作者姓名/)
})
test('重复点击、刷新、无关版本变化和插件重启都不会对同一问题再次投递',async()=>{
  const f=fixture()
  const p=await f.payload()
  const [a,b]=await Promise.allSettled([f.api.submit(p),f.api.submit(p)])
  assert.equal(a.value.status,'sent')
  assert.equal(b.status,'rejected')
  const reopened=f.open()
  await assert.rejects(reopened.submit(p),/已有提交记录/)
  f.item.version++
  assert.equal((await reopened.describe(f.row,f.state)).status,'sent')
  await assert.rejects(reopened.submit(p))
  assert.equal(f.sent().length,1)
})
test('响应丢失、不匹配、返回未知值时保留待核对标志，绝不盲重发',async()=>{
  for(const send of [
    ()=>{throw Error('网络超时，可能已发送')},
    ()=>({status:'accepted',receipt:{orcaSessionId:other,requestId:'wrong',delivery:'admitted_queued'}}),
    ()=>({status:'accepted'}),
    ()=>null
  ]){
    const f=fixture({send}),p=await f.payload()
    const receipt=await f.api.submit(p)
    assert.equal(receipt.status,'uncertain')
    assert.match(receipt.note,/避免重复/)
    assert.equal((await f.open().describe(f.row,f.state)).status,'uncertain')
    await assert.rejects(f.open().submit(p))
    assert.equal(f.sent().length,1)
  }
})
test('不能先写入防重记录就不发；最终落盘失败仍有原占位，不重复投递',async()=>{
  const f=fixture(),p=await f.payload()
  f.storage.set=async()=>{throw Error('写入失败')}
  await assert.rejects(f.api.submit(p),/防重复/)
  assert.equal(f.sent().length,0)
  const g=fixture(),q=await g.payload()
  const set=g.storage.set
  g.storage.set=async(k,v)=>{if(JSON.stringify(v).includes('"sent"'))throw Error('磁盘满');await set(k,v)}
  assert.equal((await g.api.submit(q)).status,'sent')
  assert.equal((await g.open().describe(g.row,g.state)).status,'uncertain')
  await assert.rejects(g.open().submit(q))
  assert.equal(g.sent().length,1)
})
test('改变 Bot 的回执措辞或收到逐字复述都不影响本地投递状态',async()=>{
  const f=fixture()
  await f.api.submit(await f.payload())
  const [text]=f.message().split('\n\n')
  const reply={...f.row.log[1],ask:undefined,id:'e410',text,at:1700}
  f.row.log.push({...reply,actorChatId:child,id:'e411'},{...reply,text:text+'！',id:'e412'})
  assert.equal((await f.describe()).status,'sent')
  const initial=await f.api.history(f.row)
  f.row.log.push(reply)
  assert.deepEqual(await f.open().history(f.row),initial)
  assert.equal((await f.describe()).status,'sent')
  f.item.version++
  assert.match((await f.describe()).note,/版本已更新/)
  assert.equal((await f.open().history(f.row))[0].progress,'updated')
  f.item.status='working'
  f.item.question=null
  const history=await f.open().history(f.row)
  assert.equal(history[0].progress,'closed')
  assert.equal(history[0].status,'sent')
  f.row.log.push({actor:'owner',user:true,answers:'e408',id:'e414',text:'选择另一项'})
  assert.equal((await f.open().history(f.row))[0].progress,'answered')
})

test('旧版凭据保留防重能力，不从 Bot 消息还原选项',async()=>{
  const f=fixture(),p=await f.payload()
  await f.api.submit(p)
  Object.values([...f.data.values()][0])[0].e408={status:'sent',digest:'old',at:123}
  const old=f.open()
  const [h]=await old.history(f.row)
  assert.equal(h.status,'sent')
  assert.deepEqual(h.pairs,[])
  await assert.rejects(old.submit(p),/已有提交记录/)
  assert.equal(f.sent().length,1)
})
test('只要旧问题被真正替换，新问题就有新提交资格',async()=>{
  const f=fixture()
  await f.api.submit(await f.payload())
  f.item.version++
  f.item.lastEventId='e420'
  f.item.question.eventId='e419'
  f.row.log.push({...f.row.log[1],id:'e419'})
  assert.equal((await f.open().describe(f.row,f.state)).status,'ready')
})

test('同一事项只用一个存储分区，最多保留最近 64 个问题摘要，淘汰的旧题仍不能重发',async()=>{
  const f=fixture()
  function switchQuestion(n){
    const id='e'+n
    f.item.version++
    f.item.lastEventId='e'+(n+1)
    f.item.question.eventId=id
    f.row.log[1].id=id
    f.show.item=structuredClone({...f.item,waitingAsk:id})
    f.show.events[1].id=id
    f.show.events[2].id=f.item.lastEventId
  }
  for(let n=408;n<=540;n+=2){
    switchQuestion(n)
    await f.api.submit(await f.payload())
  }
  assert.equal(f.data.size,1)
  const [shard]=f.data.values()
  assert.equal(Object.keys(Object.values(shard)[0]).length,64)
  switchQuestion(408)
  assert.equal((await f.open().describe(f.row,f.state)).status,'blocked')
})
test('明确拒绝且确认没有发出时释放占位，不影响再次核对并提交',async()=>{
  let first=true
  const f=fixture({send:()=>{
    if(first){first=false;throw Error('Orca rejected this message. Nothing was sent.')}
    return {status:'accepted',receipt:{orcaSessionId:main,requestId:'req2',delivery:'admitted_submitted'}}
  }})
  await assert.rejects(f.api.submit(await f.payload()),/拒绝/)
  assert.equal((await f.describe()).status,'ready')
  assert.equal((await f.api.submit(await f.payload())).status,'sent')
})

test('工作树自动关联后只复用同一问题的草稿，旧提交凭据和草稿标识不能用来提交',async()=>{
  const f=fixture()
  const initial=await f.describe(),before=await f.payload()
  Object.assign(f.row.t,{treeId:'example::/task',branch:'task/test',treeInstance:'one',treePending:false,treeProof:'comment'})
  const after=await f.describe(),linked=await f.payload()
  assert.ok(after.draftKey)
  assert.equal(initial.draftKey,after.draftKey)
  assert.notEqual(initial.token,after.token)
  await assert.rejects(f.api.submit(before),/已变化/)
  await assert.rejects(f.api.submit({...linked,token:after.draftKey}),/已变化/)
  f.row.t.treeInstance='two'
  await assert.rejects(f.api.submit(linked),/已变化/)
  f.item.version++
  assert.notEqual((await f.describe()).draftKey,after.draftKey)
  assert.equal(f.sent().length,0)
})
