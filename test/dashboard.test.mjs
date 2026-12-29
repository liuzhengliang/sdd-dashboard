import {test} from 'node:test'
import assert from 'node:assert/strict'
import os from 'node:os'
import path from 'node:path'
import {TEAM,assemble} from '../model.mjs'
import {createService} from '../worker.mjs'

const projectPath=path.join(os.tmpdir(),'示例 project')
function fake({storage,items=[],extraChats=[],pendingRead,pendingState}={}){
 const calls=[]
 const bots=TEAM.map((name,i)=>({name,id:'b'+i}))
 const folder={kind:'folder',id:'folder:sdd',path:path.join(os.homedir(),'.orca','sdd-dashboard')}
 const chats=TEAM.map((bot,i)=>({id:'chat'+i,title:'单独任务'+i,bot,closed:false,lastActivityAt:100}))
 chats.push(...extraChats)
 const worker=createService({storage,host:{call:async op=>{
    if(op==='workspace.list')return {workspaces:[folder]}
    if(op==='project.list')return {projects:[{id:'myProject',name:'示例',kind:'git',path:projectPath,hostId:'local'}]}
    throw Error('Unknown '+op)
 }}},async(args,body)=>{
   calls.push({args,body})
   const type=args.slice(0,2).join(' ')
   switch(type){
     case 'bot list':return {bots}
     case 'orchestration worker-list':return {workers:[]}
     case 'worktree ps':return {worktrees:pendingState?[{agents:[{orcaSessionId:'fresh',state:pendingState}]}]:[]}
     case 'agent read':return pendingRead
     case 'bot item':return args[2]==='show'
       ?{item:items.find(x=>x.number===Number(args[3])),events:[]}
       :{items:items.filter(x=>x.owner.name===args[4])}
     case 'bot chats':return {chats:chats.filter(c=>c.bot===args[3])}
     case 'terminal list':return {terminals:[]}
     case 'terminal create':assert(!args.join(' ').includes('--command'));assert(args.includes('--worktree=path:'+folder.path));return {terminal:{handle:'term:test'}}
     case 'orchestration send':chats.push({id:'fresh',title:'新需求',bot:'FeatureDev',closed:false});return {chatId:'fresh'}
     case 'agent send':return {accepted:true}
     default:throw Error('Unexpected action '+type)
   }
 })
 return {worker,calls,bots}
}
test('读取不发信，只有手动发送才新建聊天。同一条不重发',async()=>{
 const {worker,calls}=fake()
 const data=await worker['board.load']({})
 assert.equal(data.tasks.length,8)
 assert(!calls.some(c=>['terminal','orchestration','agent'].includes(c.args[0])&&c.args.slice(0,2).join(' ')!=='orchestration worker-list'))
 const req={text:'新需求\n$(echo 1) 你好',project:'myProject',base:'main'}
 const result=await worker['chat.create'](req)
 assert.equal(result.chatId,'fresh')
 const sent=calls.find(c=>c.args[0]==='orchestration'&&c.args[1]==='send')
 assert(sent.args.includes('--to=bot:FeatureDev')&&sent.args.includes('new')&&sent.args.includes('handoff'))
 assert.equal(sent.body.split('\n\n').at(-1),'本次通过 SDD Dashboard 跟进。需要我决定时，请在本聊天的同一事项上用「需要你」逐题列出问题、选项和推荐项。当前节点完成后，再单独询问是否进入下一节点。')
 assert(sent.body.includes('$(echo 1)')&&sent.body.includes(projectPath)&&sent.body.includes('main'))
 await assert.rejects(()=>worker['chat.create'](req))
 await assert.rejects(()=>worker['chat.create']({...req,bot:'Design',text:'禁止改派'}),/只能派发给 FeatureDev/)
 assert.equal(calls.filter(c=>c.args[0]==='orchestration'&&c.args[1]==='send').length,1)
})
test('只标记从看板提交的需求，重启后仍可见，建成事项后仅一行',async()=>{
 const data=new Map()
 const storage={keys:async()=>[...data.keys()],set:async(k,v)=>data.set(k,v),delete:async k=>data.delete(k)}
 const req={project:'',base:'',text:'新需求'}
 const {worker}=fake({storage})
 await worker['chat.create'](req)
 const fresh=await worker['board.load']({force:true})
 assert.deepEqual(fresh.tasks.filter(t=>t.pendingRequirement).map(t=>t.chatId),['fresh'])
 assert.equal(data.size,1)
 assert(!JSON.stringify([...data]).includes(req.text))
 const extraChats=[{bot:'FeatureDev',id:'fresh',title:req.text}]
 const afterRestart=await fake({storage,extraChats}).worker['board.load']()
 assert.deepEqual(afterRestart.tasks.filter(t=>t.pendingRequirement).map(t=>t.chatId),['fresh'])
 const items=[{number:42,uid:'demo',title:req.text,status:'in_progress',owner:{name:'FeatureDev'},chat:{id:'fresh'}}]
 const board=await fake({storage,items,extraChats}).worker['board.load']()
 assert.deepEqual(board.tasks.filter(t=>t.chatId==='fresh').map(t=>t.number),[42])
 assert(!board.tasks.some(t=>t.pendingRequirement))
 assert.equal(data.size,0)
})
test('打开表单后 FeatureDev 暂停、缺失或重名时不发送，不改派其他 Bot',async()=>{
 for(const scenario of ['paused','missing','duplicate']){
   const {worker,calls,bots}=fake()
   await worker['board.load']({})
   const index=bots.findIndex(b=>b.name==='FeatureDev')
   if(scenario==='paused')bots[index].paused=true
   if(scenario==='missing')bots.splice(index,1)
   if(scenario==='duplicate')bots.push({name:'FeatureDev',id:'second'})
   await assert.rejects(()=>worker['chat.create']({project:'',text:'新需求',base:''}),/FeatureDev/)
   assert(!calls.some(c=>['terminal','orchestration','agent'].includes(c.args[0])&&c.args.slice(0,2).join(' ')!=='orchestration worker-list'))
 }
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
test('同名工作树和标题不能跨仓归属，两个事项共用聊天时拒绝依据评论归属',()=>{
 const item={owner:{name:'FeatureDev'},title:'同名任务',chat:{id:'Home'},links:[]}
 const a='11111111-1111-1111-1111-111111111111::/a/task'
 const b='22222222-2222-2222-2222-222222222222::/b/task'
 const items=[{...item,number:1,status:'in_progress',description:'工作树 ID：'+a},{...item,number:2,status:'needs_you',description:'工作树 ID：'+b,question:{text:'Design 待确认'}}]
 const events=new Map([[1,['派发记录：PRD · 轮次1','CR 不通过','派发记录：Design · 轮次2'].map((text,i)=>({kind:'commented',actor:{kind:'bot'},data:{text},at:i}))]])
 const {tasks}=assemble({items,events,agents:new Map(),projects:[],chats:[{bot:'FeatureDev',id:'Home'},{bot:'Design',id:'d1',title:'FeatureDev: 事项1 · Design · 轮次2'}],trees:[{worktreeId:a,path:'/a/task'}]})
 assert.equal(tasks.length,3)
 assert(tasks.filter(r=>r.t.number).every(r=>r.t.shared&&r.t.uncertain&&!r.t.treeId&&!r.t.nodes.length))
 assert.equal(tasks.find(r=>r.t.number===2).t.state,'wait')
})

test('建项前的对话结束不能判成交付，模型掉线显示阻塞，过期错误不会覆盖后续回复',async()=>{
 const storageMap=new Map()
 const storage={keys:async()=>[...storageMap.keys()],set:async(k,v)=>storageMap.set(k,v),delete:async k=>storageMap.delete(k)}
 await fake({storage}).worker['chat.create']({text:'测试',project:'',base:''})
 const extraChats=[{bot:'FeatureDev',id:'fresh',title:'新需求'}]
 const err={kind:'error',text:'API Error: Connection dropped (ECONNRESET) private detail'}
 const read={orcaSessionId:'fresh',entries:[err]}
 for(const [pendingRead,status] of [[read,'stop'],[{...read,state:'working'},'run'],[{...read,orcaSessionId:'wrong'},'hold'],[{...read,entries:[err,{kind:'message',text:'继续'}]},'hold'],[undefined,'hold']]){
   const {worker,calls}=fake({storage,extraChats,pendingRead,pendingState:'done'})
   const board=await worker['board.load']()
   const t=board.tasks.find(t=>t.pendingRequirement)
   assert.equal(t.state,status)
   if(status==='stop')assert.match(t.startError,/模型连接中断/)
   else assert(!t.startError)
   assert(!JSON.stringify(t).includes('private detail'))
   assert.deepEqual(calls.filter(x=>x.args[0]==='agent').map(x=>x.args),[['agent','read','orca_session_id:fresh','--limit','2']])
 }
})
