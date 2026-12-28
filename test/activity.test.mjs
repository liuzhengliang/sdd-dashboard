import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'

const script=readFileSync(new URL('../activity.js',import.meta.url),'utf8')
const view={
 files:['PRD.md','SOLUTION.md','TDD.md','CR-REPORT.md','e2e-cases.md','knowledge-proposal.md','MERGE-PREVIEW.md'],
 cmd:()=>'', I:()=>'', drawer:{round:1},
 short:(s,l)=>s.length>l?s.slice(0,l)+'…':s,
 esc:s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;'),
 stages:['PRD','Design','TDD','CR','E2E','Knowledge','Merge']
}
vm.runInNewContext(readFileSync(new URL('../decision.js',import.meta.url),'utf8'),view)
vm.runInNewContext(script,view)
test('任意节点返工时，前置步骤沿用最近记录，后续步骤保持未开始',()=>{
 for(let at=0;at<view.stages.length;at++){
   const initial=view.stages.map((_,i)=>({i,r:1,state:'done'}))
   const current={i:at,r:2,state:'run'}
   const task={round:2,nodes:[...initial,current]}
   for(let i=0;i<view.stages.length;i++){
     const {state,record}=view.stepProgress(task,i)
     assert.equal(state,i<at?'done':i===at?'run':'idle')
     assert.equal(record,i<at?initial[i]:i===at?current:undefined)
   }
   assert.equal(task.nodes.length,initial.length+1)
 }
})
test('没有前置记录时只显示完成，不虚构派发，也不引用后续轮次的记录',()=>{
 const task={round:2,nodes:[{i:2,r:1,state:'replied'},{i:0,r:2,state:'wait'}]}
 const prior=view.stepProgress(task,0,1)
 assert.equal(prior.state,'done')
 assert.equal(prior.record,undefined)
 assert.equal(view.stepProgress(task,0).state,'wait')
 assert.equal(view.stepProgress(task,2).state,'idle')
})
test('归属待核实、独立对话和仅有用户决定时不推断前置节点完成',()=>{
 const task={round:1,nodes:[{i:2,r:1,state:'wait'}]}
 assert.equal(view.stepProgress({...task,uncertain:true},0).state,'unknown')
 assert.equal(view.stepProgress({...task,single:'TDD'},0).state,'idle')
 assert.equal(view.stepProgress({...task,nodes:[],at:2},0).state,'idle')
})
test('用户答复按原文展示，进入节点的选择不当作派发事实',()=>{
 const events=[{id:'e41',ask:{questions:[{prompt:'交付方式',options:[{label:'提交（建议）',detail:'合入主仓'},{label:'保留改动',detail:'只保留工作树'}]}]}},
 {user:true,answers:41,text:'保留改动'},{user:true,answers:'e43',text:'进入 Design（建议）'}]
 const decisions=view.decisionsFor(events)
 assert.equal(decisions.length,2)
 assert.equal(decisions[1][1],'进入 Design（建议）')
 assert.equal(decisions[0][0],'交付方式')
 assert.equal(decisions[0][1],'保留改动')
 assert.equal(view.optionDetails(events)[0].text,'保留改动  ·  只保留工作树')
})
test('多题答案、普通追问不混淆',()=>{
 const decisions=view.decisionsFor([{id:1,ask:{questions:[{prompt:'选哪项？'},{prompt:'目标范围？'}]}},{user:true,answers:'e1',text:'选哪项？ → A\n目标范围？ → B'},{user:true,text:'继续讨论'}])
 assert.equal(decisions.length,2)
 assert.equal(decisions[1][0],'目标范围？')
})
test('原样展示最近公开回复和此前记录，不分析验收文案、截句或筛选风险',()=>{
 const long='事项 7 · 轮次 1。\n'+'说明。'.repeat(160)+'构建尚未覆盖。'
 const n={i:6,r:1,summary:'验收通过',replies:[{text:'提交预览'},{text:long}]}
 const out=view.replyBlock(n)
 assert.ok(out.includes(long))
 assert.ok(out.includes('展开完整记录'))
 assert.ok(out.includes('提交预览'))
 assert.ok(!out.includes('验收通过'))
 assert.ok(view.replyBlock({i:0,summary:'已定稿。\n\n是否进入 Design？'}).includes('是否进入 Design？'))
})
test('只按固定产物名挂卡，正文提及其他文件不影响产物归属',()=>{
 view.details={files:['PRD.md','extra.md','SOLUTION.md']}
 const out=view.stageFiles({round:1},{r:1,i:0,replies:[{text:'.vibe/extra.md'}]})
 assert.match(out,/PRD.md/)
 assert.doesNotMatch(out,/extra.md|SOLUTION.md/)
})
test('单轮对话不从开头的 Bot 名猜归属，不按相同前缀丢弃后文',()=>{
 const prefix='Design 已完成 '+'相同记录前缀'.repeat(16)
 const nodes=[{i:1,r:1}]
 view.details={messages:[{user:false,text:prefix+'甲'}],log:[{i:1,r:1,user:false,text:prefix+'乙'}]}
 const group=view.groupDiscussion({nodes},nodes,true)
 assert.deepEqual(Array.from(group.last,m=>m.text),[prefix+'甲'])
 assert.deepEqual(Array.from(group.groups.get(nodes[0]),m=>m.text),[prefix+'乙'])
})
test('历史轮次隐藏当前产物，公开消息转义 HTML',()=>{
 assert.equal(view.stageFiles({round:2},{r:1},[]),'')
 assert.doesNotMatch(view.feedText('**<img onerror=alert(1)>**'),/<img/)
})
test('同一个节点多次派发，无法定位轮次的对话保留在主对话',()=>{
 view.details={messages:[{user:false,text:'Design 已完成'}],log:[]}
 const nodes=[{i:1,r:1},{i:1,r:2}]
 const group=view.groupDiscussion({nodes},nodes.slice(-1),true)
 assert.equal(group.last.length,1)
 assert.equal(group.groups.get(nodes[1]).length,0)
})
