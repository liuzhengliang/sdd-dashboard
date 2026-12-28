import {test} from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

const script=['decision','activity'].map(name=>readFileSync(new URL('../'+name+'.js',import.meta.url),'utf8')).join('\n')
function make(sensitive=false){
 const t={state:'wait',id:'i7',number:7,round:2,chatId:'chat',title:'示例'}
 const d={status:'ready',eventId:'e9',i:0,r:2,token:'x',sensitive,context:'<b>示例</b>',questions:[
  {prompt:'搜索页面？',recommended:0,options:[{label:'本页',detail:'<img>'},{label:'全部'}]},
  {prompt:'筛选条件？',recommended:1,options:[{label:'名称'},{label:'编号'}],multi:true}
 ]}
 const sent=[],v={seq:1,canChat:()=>false,
   stages:['PRD'],esc:s=>String(s??'').replaceAll('<','&lt;').replaceAll('>','&gt;'),I:()=>'',cmd:()=>'',num:()=>7,
   mh:()=>'',overlay:(type,body)=>{v.modal=type;v.review=body},dismiss:()=>{v.modal=null},
   drawer:{id:t.id,round:t.round,tab:'feed'},byId:()=>t,details:{id:t.id,decision:d,history:[]},
   $:()=>({setAttribute(){}}),$$:()=>[],toast(){},drawDrawer(){},clearTimeout(){},
   invoke:async(op,input)=>{sent.push([op,input]);return {status:'sent'}},
 }
 vm.runInNewContext(script,v)
 v.syncChoices=()=>{}
 v.watchDecision=()=>{}
 return {v,t,d,sent}
}
test('按问题保留手选和草稿，推荐项不覆盖、不自动提交，换版后重填',()=>{
 const {v,d,sent}=make()
 const a=v.formDraft(d)
 a[0].selected=[1]
 v.applySuggestions()
 assert.deepEqual(Array.from(a,x=>x.selected[0]),[1,1])
 a[1].text='补充'
 assert.equal(v.formDraft({...d})[1].text,'补充')
 assert.equal(v.formDraft({...d,token:'y'})[1].text,'')
 assert.equal(sent.length,0)
})
test('题目、选项及回答转义，历史轮次不可发，重要操作没有一键推荐',async()=>{
 const {v,t,d,sent}=make(true)
 v.formDraft(d)[0].text='<script>'
 const html=v.decisionPanel(t,d)
 assert.doesNotMatch(html,/<img>|<script>|<b>示例/)
 assert.match(html,/type="checkbox"/)
 assert.match(html,/type="radio"/)
 assert.doesNotMatch(v.decisionFooter(t,d),/pickRecommended/)
 v.drawer.round=1
 assert.equal(v.liveDecision(),null)
 assert.match(v.activityFooter(t),/回到待确认问题/)
 assert.equal(sent.length,0)
})
test('自填和敏感题目先核对，改动答案后旧确认失效，双击只提交一次',async()=>{
 for(const sensitive of [false,true]){
   const {v,d,sent}=make(sensitive)
   const a=v.formDraft(d)
   a[0].selected=[0]
   a[1].text=sensitive?'':'项目名称'
   a[1].selected=[0,1]
   await v.submitAnswers()
   assert.equal(v.modal,'decision')
   assert.equal(sent.length,0)
   a[0].selected=[1]
   await v.submitAnswers(true)
   assert.equal(sent.length,0)
   await v.submitAnswers()
   await Promise.all([v.submitAnswers(true),v.submitAnswers(true)])
   assert.equal(sent.length,1)
   assert.equal(sent[0][0],'decision.submit')
   assert.equal(sent[0][1].confirmSensitive,true)
   assert.equal(v.details.decision.status,'sent')
   assert.doesNotMatch(v.decisionPanel({},v.details.decision),/已确认的决定/)
 }
})
test('仅原问题在对应轮次成功送达后移除底部表单，其他回执不影响待答问题',()=>{
 const {v,t,d}=make()
 const sent={eventId:'e9',i:0,r:2,status:'sent',pairs:[['搜索页面？','本页']]}
 v.details.history=[sent]
 assert.match(v.questionBlock(t,[]),/id="decisionForm"/)
 d.status='sent'
 assert.equal(v.questionBlock(t,[]),'')
 assert.match(v.historyPanels(0,2),/id="currentReceipt"/)
 for(const changes of [{eventId:'e1'},{r:1},{i:1},{status:'uncertain'}]){
   v.details.history=[{...sent,...changes}]
   assert.match(v.questionBlock(t,[]),/id="answer"/)
   assert.doesNotMatch(v.historyPanels(0,2),/id="currentReceipt"/)
 }
})
test('投递不明时保留核实提示，不提前创建已发送记录',async()=>{
 const {v,t,d}=make()
 v.applySuggestions()
 v.invoke=async()=>({status:'uncertain'})
 await v.submitAnswers()
 assert.equal(v.details.history.length,0)
 assert.match(v.questionBlock(t,[]),/发送结果待核实/)
 assert.doesNotMatch(v.questionBlock(t,[]),/id="decisionForm"/)
})
test('只折叠能匹配的看板选择，原问题进展和本地送达状态分开显示',()=>{
 const {v}=make()
 const msg='【Dashboard 决策 #7 · e9 · 第2轮 · PRD】\n1. 搜索页面？ → 全部'
 assert.equal(v.decisionMessage(msg),false)
 v.details.history=[{i:0,r:2,eventId:'e9',pairs:[['搜索页面？','全部']],status:'sent',progress:'same'}]
 assert.equal(v.decisionMessage(msg),true)
 assert.equal(v.decisionMessage(msg.replace('#7','#8')),false)
 assert.match(v.historyPanels(0,2),/等待事项更新/)
 assert.equal(v.decisionMessage(msg+'，其他内容'),false)
 assert.equal(v.historyPanels(0,1),'')
 const h=v.details.history[0]
 for(const progress of ['updated','replaced','closed','answered']){
   h.progress=progress
   assert.match(v.historyPanels(0,2),/看板选择已发送/)
   assert.doesNotMatch(v.historyPanels(0,2),/已确认的决定|已落实/)
 }
 assert.match(v.historyPanels(0,2),/另有 Orca 原生答复/)
 h.status='uncertain'
 assert.match(v.historyPanels(0,2),/送达待核实/)
 assert.equal(v.decisionMessage(msg),false)
 h.pairs=[]
 assert.match(v.historyPanels(0,2),/旧版记录/)
})

test('换题、手动换树、丢失工作树或替换实例时，不转移未提交的答案',()=>{
 for(const [old,tree,changes] of [
   [{},{},{draftKey:'different'}],
   [{},{},{status:'blocked'}],
   [{},{treeProof:'confirmed'},{}],
   [{treeId:'previous',treePending:false},{},{}],
   [{missing:true},{},{}]
 ]){
   const {v,d,sent}=make()
   const next={...d,token:'y',draftKey:'same',...changes}
   v.formDraft(d)[0].selected=[1]
   v.keepDraftOnLink({treePending:true,...old},{treeId:'new',treeProof:'comment',...tree},{...d,draftKey:'same'},next)
   assert.equal(v.formDraft(next)[0].selected.length,0)
   assert.equal(sent.length,0)
 }
})
