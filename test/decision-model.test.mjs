import test from 'node:test'
import assert from 'node:assert/strict'
import {currentAsk,answerBlock,decisionHistory,decisionScope,sensitiveDecision} from '../decision-model.mjs'
import {eventData} from '../logs.mjs'

const actor={actor:'bot',actorChatId:'root',actorBotId:'fd',user:false}
const question=(prompt,options=[])=>({prompt,options:options.map(label=>({label}))})
function fixture(i=0,questions=[question('选哪一项？',['苹果','梨'])],context='请确认。'){
  const ask=questions?{context,questions}:undefined
  const log=[{...actor,id:'e408',i,r:1,at:100,...eventData({text:'请确认范围？',ask})}]
  return {
    t:{at:i,number:1,round:1,chatId:'root'},
    item:{status:'needs_you',number:1,uid:'case-1',version:5,owner:{name:'FeatureDev',botId:'fd'},chat:{id:'root'},
      lastEventId:'e409',question:{eventId:'e408',text:log[0].text}},
    log
  }
}
const echo=(row,text)=>({...actor,i:row.t.at,r:1,id:'e410',at:120,text})


test('按问题事件 ID 读取当次问答，多题、多选和从 0 开始的推荐项均保留',()=>{
  const one={...question('第一个问题？',['A','B']),recommended:0}
  one.options[0].detail='优先考虑'
  const two={...question('哪些文档？',['甲','乙']),multi:true}
  const row=fixture(0,[one,two])
  row.log.unshift({...row.log[0],id:'e400'})
  row.log.push({...echo(row,'其他评论'),id:'e411'})
  const a=currentAsk(row)
  assert.equal(a.eventId,'e408')
  assert.equal(a.context,'请确认。')
  assert.deepEqual(a.questions[0].options[0],{label:'A',detail:'优先考虑',recommended:true})
  assert.equal(a.questions[1].recommended,-1)
  assert.equal(a.questions[1].multi,true)
  assert.equal(answerBlock(1,a,['A','甲、乙']),'【Dashboard 决策 #1 · e408 · 第1轮 · PRD】\n1. 第一个问题？ → A\n2. 哪些文档？ → 甲、乙')
  assert.throws(()=>answerBlock(1,a,['A']),/逐题/)
  assert.throws(()=>answerBlock(1,a,['A',' ']),/逐题/)
})

test('纯文本问题作为一题，缺少事件 ID 时即使文字相同也不能代替原始问题',()=>{
  const row=fixture(-1,null)
  assert.deepEqual(currentAsk(row).questions,[{prompt:'请确认范围？',options:[],recommended:-1,multi:false}])
  delete row.item.question.eventId
  assert.equal(currentAsk(row),null)
  row.log.push({...row.log[0],id:'e409'})
  assert.equal(currentAsk(row),null)
  row.item.question.eventId='e999'
  assert.equal(currentAsk(row),null)
})

test('问题失效、部分已答、身份不明或记录不完整时不沿用旧问题',()=>{
  for(const change of [
    row=>row.item.status='working',
    row=>row.item.question.partiallyAnswered=true,
    row=>row.item.waitingAsk='e333',
    row=>row.item.question.eventId='e400',
    row=>row.item.question.eventId='bad',
    row=>row.log.push({...row.log[0],id:'e411'}),
    row=>row.log.push({...row.log[0]}),
    row=>row.log.push({id:'e410',user:true,answers:'e408'}),
    row=>row.log[0].actor='guest',
    row=>row.log[0].actorChatId='other',
    row=>row.log[0].actorBotId='other',
    row=>row.log[0].ask.questions=[],
    row=>row.log[0].ask.questions[0].options[0].label='梨',
    row=>row.t.shared=true,
    row=>row.t.round=2,
    row=>row.t.at=1
  ]){
    const row=fixture()
    change(row)
    assert.equal(currentAsk(row),null,String(change))
  }
})

test('普通表单可提交，Knowledge 和 Merge 阶段始终先核对，预览措辞不能免除核对',()=>{
  const normal=question('采用哪种查询方式？',['模糊查询','精确查找'])
  normal.options[0].detail='去首尾空白，空值不过滤，可清空'
  const preview=question('是否进入 Merge（合并）节点？',['进入 Merge（建议）','先不进入'])
  preview.options[0].detail='先生成合并预览，提交合并前另行确认'
  const analysis=question('是否进入 Knowledge（知识回写）节点？',['进入 Knowledge'])
  analysis.options[0].detail='先分析预览应更新的知识文档，改文档前另行确认'
  for(const row of [
    fixture(0,[normal],'数据权限过滤不变，可清空、上限 64 字符'),
    fixture(4,[normal],'清空/重置、64 字符上限拦截')
  ]){
    const d=currentAsk(row)
    assert.equal(d.blockedReason,undefined)
    assert.equal(d.sensitive,false)
  }
  for(const row of [
    fixture(5,[preview],'知识库已回写，不提交、不合并、不推送，无需新权限'),
    fixture(5,[analysis]),fixture(6,[normal]),fixture(1,null),
    fixture(5,[question('批准哪些知识库条目？',['文档甲','文档乙'])]),
    fixture(5,[question('是否进入 Merge（合并）节点？',['进入 Merge 并提交本地改动'])]),
    fixture(6,[question('请选择交付方式？',['本地提交并合并','保留未提交改动'])],'未提交、未合并、未推送')
  ]){
    const d=currentAsk(row)
    assert.equal(d.blockedReason,undefined)
    assert(d.sensitive)
  }
  assert(sensitiveDecision('提交到本地并合入主仓'))
  assert.equal(sensitiveDecision('不提交、不合并，不推送'),false)
})

test('PRD 的重置筛选和数据权限说明不阻止进入 Design 的确认',()=>{
  const prompt='是否进入下一节点 Design？'
  const q={...question(prompt,['进入 Design 节点','先修改 PRD']),recommended:0}
  q.options[0].detail='基于已确认的 PRD 设计技术方案，只维护 .vibe/SOLUTION.md'
  for(const sep of ['；',';','。','，',' ']){
    const d=currentAsk(fixture(0,[q],'与其他筛选为且关系、可清空和重置'+sep+'沿用现有数据权限'))
    assert.equal(d.blockedReason,undefined)
    assert.equal(d.sensitive,false)
    assert.equal(d.questions[0].prompt,prompt)
    assert.equal(d.questions[0].recommended,0)
    assert.deepEqual(d.questions[0].options.map(o=>o.label),['进入 Design 节点','先修改 PRD'])
  }
})

test('背景、提问、选项和说明中的词语均不强制切换到原对话',()=>{
  for(const text of ['请登录后继续','API key','•••','绕过审批','申请系统权限','git push','永久删除','删除任务工作树','清空数据库','git reset --hard','rm -rf','drop table x','部署到生产']){
    const q=question(text+'？',['取消',text])
    q.options[0].detail=text
    const d=currentAsk(fixture(6,[q],text))
    assert.equal(d.blockedReason,undefined,text)
    assert.equal(d.sensitive,true)
  }
})

test('需要查看原图的问题仍提示到原界面核对',()=>{
  const row=fixture()
  row.item.question.images=[{id:'screenshot'}]
  assert.match(currentAsk(row).blockedReason,/图片/)
})

test('只有本机收件凭据能证明看板发送，聊天原文和 Bot 复述都不能证明授权或落实',()=>{
  const row=fixture(1)
  const ask=currentAsk(row)
  const text=answerBlock(1,ask,['苹果'])
  const record={at:110,version:5,status:'sent',requestId:'one',
    scope:JSON.stringify(decisionScope(row.item,ask)),choices:[{selected:[0],extra:false}]}
  const history=()=>decisionHistory(row,{e408:record},JSON.stringify)
  row.log.push(echo(row,text),{...echo(row,'You said in chat: '+text),id:'e411'})
  assert.deepEqual(decisionHistory(row,{},JSON.stringify),[])
  assert.deepEqual(decisionHistory(row,[{user:true,text}],JSON.stringify),[])
  assert.deepEqual(history(),[{i:1,r:1,eventId:'e408',at:110,pairs:[['选哪一项？','苹果']],
    selected:[[0]],status:'sent',progress:'same'}])
  row.item.version++
  assert.equal(history()[0].progress,'updated')
  row.item.question.eventId='e451'
  assert.equal(history()[0].progress,'replaced')
  row.item.question=null
  row.item.status='done'
  assert.equal(history()[0].progress,'closed')
  assert.equal(history()[0].status,'sent')
})

test('只有后续同一原问题的原生 owner 答复才能标注另有答复，不冒认本地选项获准',()=>{
  const row=fixture(1)
  const ask=currentAsk(row)
  const records={e408:{at:110,version:5,status:'uncertain',scope:JSON.stringify(decisionScope(row.item,ask)),
    choices:[{selected:[1],extra:true}]}}
  const history=()=>decisionHistory(row,records,JSON.stringify)[0]
  const owner={id:'e412',actor:'owner',user:true,answers:'e408',text:'苹果'}
  row.log.push(owner)
  row.item.question.partiallyAnswered=true
  assert.notEqual(history().progress,'answered')
  row.item.question=null
  row.item.status='working'
  for(const changes of [{actor:'bot'},{actor:'user'},{answers:'e401'},{id:'e404'},{dispatch:true},{actor:'guest'}]){
    row.log[1]={...owner,...changes}
    assert.notEqual(history().progress,'answered')
  }
  row.log[1]=owner
  assert.equal(history().progress,'answered')
  assert.equal(history().status,'uncertain')
  assert.deepEqual(history().pairs,[['选哪一项？','梨、另有补充，见原对话']])
})

test('历史按事项、节点、轮次和原始选项顺序校验，损坏的索引不显示',()=>{
  for(const change of [
    row=>row.item.uid='different',row=>row.t.uncertain=true,row=>row.t.shared=true,
    row=>row.log.push({...row.log[0]}),row=>row.log[0].r=2,row=>row.log[0].i=2,
    row=>row.log[0].ask.questions[0].options.reverse(),
    (row,r)=>r.choices[0].selected=[1,0],(row,r)=>r.choices[0].selected=[3],
    (row,r)=>r.choices[0].selected=[-1],(row,r)=>r.choices[0].selected=['0']
  ]){
    const row=fixture()
    const record={at:110,status:'sent',version:5,scope:JSON.stringify(decisionScope(row.item,currentAsk(row))),
      choices:[{selected:[0],extra:false}]}
    change(row,record)
    assert.deepEqual(decisionHistory(row,{e408:record},JSON.stringify),[],String(change))
  }
})

test('数据库域名、登录人、重置筛选不影响普通业务题目',()=>{
  const q=question('哪些角色可见并使用该筛选项？',['所有可见角色','仅我创建的'])
  q.options[1].detail='只搜索当前登录人创建的笔记'
  for(const context of ['SIT MySQL（rm-internal42.mysql.example.com:3306）连接超时','重置筛选；数据范围不变']){
    const d=currentAsk(fixture(2,[q],context))
    assert.equal(d.blockedReason,undefined)
    assert.equal(d.sensitive,false)
  }
})
