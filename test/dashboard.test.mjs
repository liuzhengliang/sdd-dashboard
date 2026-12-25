import {test} from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import {TEAM,assemble} from '../model.mjs'
import {createService} from '../worker.mjs'

function fake(){
 const calls=[]
 const bots=TEAM.map((name,i)=>({name,id:'b'+i}))
 const folder={kind:'folder',id:'folder:sdd',path:path.join(os.homedir(),'.orca','sdd-dashboard')}
 const chats=TEAM.map((bot,i)=>({id:'chat'+i,title:'单独任务'+i,bot,closed:false,lastActivityAt:100}))
 const worker=createService({host:{call:async op=>{
    if(op==='workspace.list')return {workspaces:[folder]}
    if(op==='project.list')return {projects:[{id:'myProject',name:'示例',kind:'git',path:'/tmp/example',hostId:'local'}]}
    throw Error('Unknown '+op)
 }}},async(args,body)=>{
   calls.push({args,body})
   const type=args.slice(0,2).join(' ')
   switch(type){
     case 'bot list':return {bots}
     case 'worktree ps':return {worktrees:[]}
     case 'bot item':return {items:[]}
     case 'bot chats':return {chats:chats.filter(c=>c.bot===args[3])}
     case 'terminal list':return {terminals:[]}
     case 'terminal create':assert(!args.join(' ').includes('--command'));assert(args.includes('--worktree=path:'+folder.path));return {terminal:{handle:'term:test'}}
     case 'orchestration send':chats.push({id:'fresh',title:'新需求',bot:'FeatureDev',closed:false});return {chatId:'fresh'}
     case 'agent send':return {accepted:true}
     default:throw Error('Unexpected action '+type)
   }
 })
 return {worker,calls}
}
test('读取不发信，只有手动发送才新建聊天。同一条不重发',async()=>{
 const {worker,calls}=fake()
 const data=await worker['board.load']({})
 assert.equal(data.tasks.length,8)
 assert(!calls.some(c=>['terminal','orchestration','agent'].includes(c.args[0])))
 const req={bot:'FeatureDev',text:'新需求\n$(echo 1) 你好',project:'myProject',base:'main'}
 const result=await worker['chat.create'](req)
 assert.equal(result.chatId,'fresh')
 const sent=calls.find(c=>c.args[0]==='orchestration')
 assert(sent.args.includes('--to=bot:FeatureDev')&&sent.args.includes('new')&&sent.args.includes('handoff'))
 assert(sent.body.includes('$(echo 1)')&&sent.body.includes('/tmp/example')&&sent.body.includes('main'))
 await assert.rejects(()=>worker['chat.create'](req))
 await assert.rejects(()=>worker['chat.create']({...req,bot:'other'}))
 assert.equal(calls.filter(c=>c.args[0]==='orchestration').length,1)
})
test('追问仅发往原会话，不接收随意指定的会话或文件路径',async()=>{
 const {worker,calls}=fake()
 await worker['board.load']({})
 await worker['chat.reply']({id:'cchat1',text:'跟进'})
 assert.deepEqual(calls.at(-1).args,['agent','send','orca_session_id:chat1','--text=跟进'])
 await assert.rejects(()=>worker['chat.reply']({id:'other',text:'跟进'}))
 await assert.rejects(()=>worker['report.read']({id:'cchat1',file:'../secret.md'}))
 await assert.rejects(()=>worker['tree.open']({id:'cchat1'}))
})
test('同名工作树不会跨仓关联，子节点归档，CR 回退保留轮次',()=>{
 const item={owner:{name:'FeatureDev'},title:'同名任务',chat:{id:'Home'},links:[]}
 const a='11111111-1111-1111-1111-111111111111::/a/task'
 const b='22222222-2222-2222-2222-222222222222::/b/task'
 const items=[{...item,number:1,status:'in_progress',description:'工作树 ID：'+a},{...item,number:2,status:'needs_you',description:'工作树 ID：'+b,question:{text:'Design 待确认'}}]
 const events=new Map([[1,['派发记录：PRD · 轮次1','CR 不通过','派发记录：Design · 轮次2'].map((text,i)=>({kind:'commented',actor:{kind:'bot'},data:{text},at:i}))]])
 const {tasks}=assemble({items,events,agents:new Map(),projects:[],chats:[{bot:'Design',id:'d1',title:'FeatureDev: 事项1 · Design · 轮次2'}],trees:[{worktreeId:a,path:'/a/task'}]})
 assert.equal(tasks.length,2)
 assert(tasks.every(r=>r.t.shared))
 assert.equal(tasks[1].t.treeId,'')
 assert(tasks[1].t.missing)
 assert.equal(tasks[1].t.state,'wait')
 assert.equal(tasks[0].t.round,2)
 assert.equal(tasks[0].t.nodes.find(n=>n.i===3).state,'stop')
 assert.equal(tasks[0].t.at,1)
})
