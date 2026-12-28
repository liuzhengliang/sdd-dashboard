import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'
import {treeLinks} from '../tree-links.mjs'
import {mkdtemp,rm,writeFile,mkdir,realpath} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'

const fd='11111111-1111-1111-1111-111111111111'
const prd='22222222-2222-2222-2222-222222222222'
const chat=id=>'orca_session_id:'+id
const botOwner={botId:'b0',originChatSessionId:fd,how:'created'}
const makeItem=()=>({uid:'uid-one',number:1,version:5,status:'in_progress',createdAt:1000,owner:{name:'FeatureDev',botId:'b0'},chat:{id:fd,kind:'chat'},title:'DO_NOT_STORE'})
const createTree=(root='/project/a',instance='identity-one')=>({workspaceKind:'git',repo:'测试项目',repoId:'r',
  worktreeId:'r::'+root,worktreeInstanceId:instance,path:root,branch:'refs/heads/task/a',bot:'FeatureDev',
  isMainWorktree:false,botOwner,linkedItems:[],agents:[]})
function mock(){
 const item=makeItem(),store=new Map(),calls=[]
 const state={item,store,calls,trees:[],chats:[{id:fd,bot:'FeatureDev',home:false},{id:prd,bot:'PRD',home:false}],
  mail:[{id:'msg_task',from_handle:chat(fd),to_handle:chat(prd),type:'handoff',subject:'PRIVATE_TITLE',body:'PRIVATE_INPUT',created_at:1200,sequence:1},
  {id:'msg_answer',from_handle:chat(prd),to_handle:chat(fd),type:'status',body:'PRIVATE_REPLY',payload:JSON.stringify({botAnswer:{requestId:'msg_task'}}),created_at:1300,sequence:2}]}
 const storage={get:async k=>structuredClone(store.get(k)),set:async(k,v)=>store.set(k,structuredClone(v)),keys:async()=>[...store.keys()],delete:async k=>store.delete(k)}
 const run=async a=>{
  calls.push(a)
  switch(a.slice(0,2).join(' ')){
   case 'bot list':return {bots:TEAM.map((name,i)=>({name,id:'b'+i}))}
   case 'bot item':return a[2]==='list'?{items:a[4]==='FeatureDev'?[structuredClone(item)]:[]}:{item:structuredClone(item),events:[]}
   case 'bot chats':return {chats:state.chats.filter(c=>c.bot===a[3])}
   case 'worktree ps':return {worktrees:structuredClone(state.trees)}
   case 'orchestration inbox':
     if(state.outage)throw Error('offline')
     assert.equal(a[2],'--terminal');assert(a.includes('--full'))
     return {messages:state.mail.filter(m=>m.to_handle===a[3])}
   case 'agent read':return {orcaSessionId:a[2],entries:[]}
   default:throw Error('禁止写操作 '+a.join(' '))
  }
 }
 state.open=()=>createService({host:{call:async()=>null},storage},run)
 return state
}

test('不读取聊天标题或评论中的线索，真实交接仍归入一个事项，重启恢复且不存正文',async()=>{
 const s=mock(),svc=s.open()
 const {tasks}=await svc['board.load']()
 assert.equal(tasks.length,1);assert.equal(tasks[0].nodes[0].state,'replied')
 const d=await svc['task.detail']({id:'i1'})
 assert.deepEqual(d.nodes[0].replies,[{text:'PRIVATE_REPLY',at:1300}])
 const kept=JSON.stringify([...s.store]);assert.match(kept,/msg_task/);assert.doesNotMatch(kept,/DO_NOT_STORE|PRIVATE_/)
 assert.equal(s.calls.some(a=>a[1]==='send'||a[1]==='check'),false)
 s.mail=[]
 s.chats[1].title='FeatureDev: 事项 #77 · Merge · 第 9 轮'
 const restored=await s.open()['board.load']()
 assert.equal(restored.tasks.length,1);assert.deepEqual(restored.tasks[0].nodes,tasks[0].nodes)
 s.item.uid='new-id'
 assert.equal((await s.open()['board.load']()).tasks.find(x=>x.number===1).nodes.length,0)
})
test('暂时无法读取收件箱时保留核实过的历史并提示，不授权删除',async()=>{
 const s=mock()
 await s.open()['board.load']()
 s.outage=true
 const result=await s.open()['board.load']()
 assert(result.warnings.length)
 assert(result.tasks[0].uncertain)
 assert.equal(result.tasks[0].nodes.length,1)
 const preview=await s.open()['task.previewDelete']({id:'i1',mode:'close'})
 assert(preview.blocked.length);assert(!preview.token)
})
test('消息缺失或冲突不能用同标题绕过，旧线程不能授权其他事项',async()=>{
 const s=mock()
 await s.open()['board.load']()
 s.mail=[{...s.mail[0],id:'msg_other',from_handle:chat('other')}]
 const t=(await s.open()['board.load']()).tasks.find(t=>t.number===1)
 assert(t.uncertain);assert.equal(t.nodes.length,0)
})
test('两个需求并行，分别按各自事项原聊天的 ID 匹配，重复引用同一棵树时不盲选',()=>{
 const a=makeItem(),b={...makeItem(),number:2,uid:'uid-two',chat:{id:'fd2'}}
 const tree=name=>({...createTree('/'+name+'/同名',name),createdAt:2000,botOwner:{botId:'b0',how:'created'}})
 const first=tree('first'),second=tree('second')
 const mention=(item,w)=>({kind:'commented',actor:{kind:'bot',botId:'b0',chatId:item.chat.id},at:3000,data:{text:w.worktreeId}})
 const events=new Map([[1,[mention(a,first)]],[2,[mention(b,second)]]])
 const match=()=>treeLinks([a,b],[second,first],new Map(),events)
 const both=match()
 assert.equal(both.forItem(a,false).treeId,first.worktreeId)
 assert.equal(both.forItem(b,false).treeId,second.worktreeId)
 assert.equal(both.forItem(a,true).treeId,'')
 events.set(2,[mention(b,first)])
 assert.equal(match().forItem(a,false).treeId,'')
 assert.equal(match().forItem(b,false).treeId,'')
 first.linkedItems=[{number:1,uid:a.uid}]
 assert.equal(match().forItem(a,false).treeProof,'linked')
 assert.equal(match().forItem(b,false).treeId,'')
})
test('独立工作树可从 Orca 创建者会话自动绑定。其他项目同名或相同 Bot 不会错绑',()=>{
 const first=createTree(),item=makeItem()
 const other={...createTree('/other/a'),botOwner:{...botOwner,originChatSessionId:'different'}}
 const result=treeLinks([item],[first,other]).forItem(item,false)
 assert.equal(result.treeId,first.worktreeId)
 assert.equal(result.treeInstance,'identity-one')
 assert.equal(result.treeProof,'linked')
 const replaced={...first,worktreeInstanceId:'replacement'}
 for(const w of [other,{...first,botOwner:undefined},{...first,isMainWorktree:true},{...first,botHome:true},{...first,bot:'PRD'},
   {...first,linkedItems:[{number:8}]},{...first,botOwner:{...botOwner,botId:'b1'}}]){
   assert.equal(treeLinks([item],[w]).forItem(item,false).treeId,'')
 }
 assert(!treeLinks([item],[replaced],new Map([[1,{instance:'identity-one',id:replaced.worktreeId,proof:'linked'}]])).forItem(item,false).treeId)
 assert(!treeLinks([item],[first,createTree('/other/b')]).forItem(item,false).treeId)
})
async function fixture(t,explicit){
 const s=mock()
 const dir=await realpath(await mkdtemp(path.join(tmpdir(),'sdd-link-')))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const w=createTree(dir)
 if(!explicit)delete w.botOwner
 s.trees.push(w)
 await mkdir(dir+'/.vibe')
 await writeFile(dir+'/.vibe/PRD.md','文档')
 return {s,w,svc:s.open()}
}
test('零关联时需人工选定工作树，票据随事项版本和工作树变化而失效，重开保留',async t=>{
 const {s,w,svc}=await fixture(t,false)
 const id='i1'
 assert(!(await svc['board.load']()).tasks[0].treeId)
 const options=await svc['tree.options']({id})
 assert.equal(options.trees.length,1)
 const choice={id,instance:w.worktreeInstanceId,treeId:w.worktreeId,token:options.token}
 await assert.rejects(()=>svc['tree.bind']({...choice,treeId:'different'}))
 await assert.rejects(()=>svc['tree.bind']({...choice,instance:'different'}))
 s.item.version++
 await assert.rejects(()=>svc['tree.bind'](choice))
 const updated=await svc['tree.options']({id})
 await svc['tree.bind']({...choice,token:updated.token})
 const fresh=s.open(),row=(await fresh['board.load']()).tasks[0]
 assert.equal(row.treeProof,'confirmed');assert.equal(row.treeId,w.worktreeId)
 assert.deepEqual((await fresh['task.detail']({id})).files,['PRD.md'])
 assert.equal((await fresh['report.read']({id,file:'PRD.md'})).text,'文档')
})
test('路径相同但实例被替换，禁止打开、读文件、读图和静默继承',async t=>{
 const {s,w,svc}=await fixture(t,true)
 assert((await svc['board.load']()).tasks[0].treeId)
 w.worktreeInstanceId='replaced'
 const q={id:'i1',file:'PRD.md',src:'x.png'}
 await assert.rejects(()=>svc['report.image'](q))
 await assert.rejects(()=>svc['report.read'](q))
 await assert.rejects(()=>svc['tree.open'](q))
 assert.equal((await s.open()['board.load']()).tasks[0].treeId,'')
})
test('有多个原生候选时，人工选择只允许在这些候选间核对，并能重新恢复',()=>{
 const a=createTree('/a'),b=createTree('/b','two'),c={...createTree('/c','three'),botOwner:undefined}
 const item=makeItem(),trees=[a,b,c],links=treeLinks([item],trees)
 assert(!links.forItem(item,false).treeId)
 assert(links.selectable(a,item)&&links.selectable(b,item)&&!links.selectable(c,item))
 const saved=new Map([[1,{id:b.worktreeId,instance:b.worktreeInstanceId,proof:'confirmed'}]])
 assert.equal(treeLinks([item],trees,saved).forItem(item,false).treeId,b.worktreeId)
})
