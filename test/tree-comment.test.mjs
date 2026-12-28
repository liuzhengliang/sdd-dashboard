import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,realpath,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {TEAM} from '../model.mjs'
import {createService} from '../worker.mjs'

// No Orca process or real repository. Expose only read operations to the worker.
async function fixture(t,{chatVisible=true}={}){
 const root=await realpath(await mkdtemp(join(tmpdir(),'sdd-tree-evidence-')))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const now=Date.now(),repoId=randomUUID(),bots=TEAM.map(name=>({name,id:randomUUID()}))
 const owner={name:'FeatureDev',botId:bots.find(b=>b.name==='FeatureDev').id}
 const chat={id:randomUUID(),kind:'chat',bot:owner.name,lastActivityAt:now}
 const item={uid:randomUUID(),number:1,title:'筛选笔记',owner,chat:{id:chat.id,kind:'chat'},links:[],
   createdAt:now-80000,updatedAt:now,lastEventId:3,status:'in_progress'}
 const actor={kind:'bot',botId:owner.botId,chatId:chat.id}
 const worktrees=[]
 async function tree(name){
   const path=join(root,name)
   await mkdir(join(path,'.vibe'),{recursive:true})
   await writeFile(join(path,'.vibe','PRD.md'),'产物 '+name)
   const w={repoId,repo:'示例工程',bot:'FeatureDev',path,worktreeId:repoId+'::'+path,worktreeInstanceId:randomUUID(),
     branch:'refs/heads/task/'+name.replaceAll(' ','-'),createdAt:now-60000,workspaceKind:'git',isMainWorktree:false,linkedItems:[],
     botOwner:{botId:owner.botId,how:'created',placement:'top-level'}}
   worktrees.push(w)
   return w
 }
 const w=await tree('note-search')
 const event={kind:'commented',actor,id:3,at:now-10000,data:{text:'工作树 ID：'+w.worktreeId+'，已派发。'}}
 const events=[event],data=new Map()
 const storage={keys:async()=>[...data.keys()],get:async k=>structuredClone(data.get(k)),
   set:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k)}
 function start(){
   return createService({storage,host:{call:async()=>null}},async args=>{
     switch(args.slice(0,2).join(' ')){
       case 'bot list':return {bots}
       case 'bot chats':return {chats:chatVisible&&args[3]===chat.bot?[chat]:[]}
       case 'bot item':return args[2]==='list'?{items:args[4]===owner.name?[item]:[]}:{item,events}
       case 'worktree ps':return {worktrees}
       case 'orchestration inbox':return {messages:[]}
       case 'orchestration worker-list':return {workers:[]}
       case 'agent read':return {orcaSessionId:chat.id,entries:[]}
       default:throw Error('Unexpected command '+args.join(' '))
     }
   })
 }
 return {w,event,events,item,tree,start}
}

async function task(service){
 const board=await service['board.load']({force:true})
 assert.deepEqual(board.warnings,[])
 assert.equal(board.tasks.length,1)
 return board.tasks[0]
}

test('FeatureDev 本事项原聊天给出的完整工作树 ID 可定位项目和产物，重载后仍可读取',async t=>{
 const {w,event,start,tree}=await fixture(t)
 await tree('note-search-extra')
 for(const text of [event.data.text,'本次工作树为 `'+w.worktreeId+'`。']){
   event.data.text=text
   const service=start(),row=await task(service)
   assert.equal(row.treeId,w.worktreeId)
   assert.equal(row.treeInstance,w.worktreeInstanceId)
   assert.equal(row.repo,w.repo)
   assert.equal(row.branch,'task/note-search')
   assert.deepEqual((await service['task.detail']({id:row.id})).files,['PRD.md'])
   assert.equal((await service['report.read']({id:row.id,file:'PRD.md'})).text,'产物 note-search')
 }
})

test('同一路径换成新工作树实例后，拒绝用旧评论打开产物或在重启后自动关联',async t=>{
 const {w,start}=await fixture(t)
 const service=start(),row=await task(service)
 assert.equal(row.treeId,w.worktreeId)
 w.worktreeInstanceId=randomUUID()
 await assert.rejects(service['report.read']({id:row.id,file:'PRD.md'}),/工作树/)
 assert.equal((await task(start())).treeId,'')
})

test('Orca 原生事项链接或创建聊天 ID 优先于评论中提到的另一个工作树',async t=>{
 for(const source of ['item','chat']){
   const {tree,item,start}=await fixture(t)
   const native=await tree('native')
   if(source==='item')item.links.push({ref:native.worktreeId})
   else native.botOwner.originChatSessionId=item.chat.id
   const service=start(),row=await task(service)
   assert.equal(row.treeId,native.worktreeId)
   assert.equal(row.treeProof,'linked')
   assert.equal((await service['report.read']({id:row.id,file:'PRD.md'})).text,'产物 native')
 }
})

test('完整 ID 包含空格和中文，紧跟换行或同时重复出现时仍可唯一识别',async t=>{
 const {event,start,tree}=await fixture(t)
 const w=await tree('笔记 查询')
 const id=w.worktreeId
 for(const text of [id+'\n下一行', '工作树 ID：'+id+'\n重复确认 `'+id+'`。']){
   event.data.text=text
   const service=start(),row=await task(service)
   assert.equal(row.treeId,id)
   assert.equal((await service['report.read']({id:row.id,file:'PRD.md'})).text,'产物 笔记 查询')
 }
})

test('原聊天已不存在时不采信评论，即使作者和原聊天 ID 都匹配',async t=>{
 const {start}=await fixture(t,{chatVisible:false})
 const service=start(),row=await task(service)
 assert.equal(row.treeId,'')
 assert.deepEqual((await service['task.detail']({id:row.id})).files,[])
})

test('已手工确认的关联不会被后续指向其他工作树的评论覆盖',async t=>{
 const {item,event,events,tree,start}=await fixture(t)
 const manual=await tree('manual')
 events.length=0
 const service=start(),{id}=await task(service)
 const {token}=await service['tree.options']({id})
 await service['tree.bind']({id,token,treeId:manual.worktreeId,instance:manual.worktreeInstanceId})
 events.push({...event,id:++item.lastEventId,at:event.at+5000})
 const row=await task(start())
 assert.equal(row.treeId,manual.worktreeId)
 assert.equal(row.treeProof,'confirmed')
})

test('评论关联的 PRD 可读，人工确认时只允许同一棵工作树，重载保留确认结果',async t=>{
 const {w,tree,start}=await fixture(t)
 const other=await tree('unrelated')
 const service=start(),{id,treeProof}=await task(service)
 assert.equal(treeProof,'comment')
 assert.deepEqual((await service['task.detail']({id})).files,['PRD.md'])
 const {trees,token}=await service['tree.options']({id})
 assert.deepEqual(trees.map(x=>[x.id,x.instance]),[[w.worktreeId,w.worktreeInstanceId]])
 await assert.rejects(service['tree.bind']({id,token,treeId:other.worktreeId,instance:other.worktreeInstanceId}),/核对/)
 await service['tree.bind']({id,token,treeId:w.worktreeId,instance:w.worktreeInstanceId})
 const row=await task(start())
 assert.equal(row.treeId,w.worktreeId)
 assert.equal(row.treeProof,'confirmed')
})

test('不接受无权评论、相似路径、早于建树的评论或多个工作树 ID',async t=>{
 const {w,event,start,tree}=await fixture(t)
 const {actor,at,data}=event
 const other=await tree('another-search')
 for(const change of [
   {actor:{...actor,kind:'owner'}},
   {actor:{...actor,botId:randomUUID()}},
   {actor:{...actor,chatId:randomUUID()}},
   {at:w.createdAt-5000},
   {data:{text:w.path}},
   {data:{text:w.worktreeId+'-suffix'}},
   {data:{text:w.worktreeId+'/nested'}},
   {data:{text:'x'+w.worktreeId}},
   {data:{text:'记录：'+w.worktreeId+'，'+other.worktreeId+'。'}}
 ]){
   Object.assign(event,{actor,at,data},change)
   const service=start(),row=await task(service)
   assert.equal(row.treeId,'',JSON.stringify(change))
   assert.deepEqual((await service['task.detail']({id:row.id})).files,[])
 }
})

test('先建工作树再建事项，只有建项描述给出完整 ID，评论只有简称',async t=>{
 const {item,w,event,events,tree,start}=await fixture(t)
 w.createdAt=item.createdAt-15000
 const other=await tree('example-extra')
 other.createdAt=item.createdAt-1000
 item.description='任务工作树：'+w.worktreeId+'\n工作树路径：'+w.path
 event.data.text='已创建工作树，已派发 PRD。'
 events.unshift({id:1,kind:'made',at:item.createdAt,actor:event.actor,data:{description:item.description}})
 const service=start(),row=await task(service)
 assert.equal(row.treeId,w.worktreeId)
 assert.equal(row.treeInstance,w.worktreeInstanceId)
 assert.equal(row.treeProof,'comment') // same read-only guarantee as an exact ID in a comment
 assert.equal(row.repo,w.repo)
 const details=await service['task.detail']({id:row.id})
 assert.deepEqual(details.files,['PRD.md'])
 assert.equal(details.log.length,1)
 assert.equal(details.log[0].text,event.data.text)
 assert.equal((await task(start())).treeId,w.worktreeId)
 w.worktreeInstanceId=randomUUID()
 assert.equal((await task(start())).treeId,'')
})

test('建项描述只采信原 Bot 和聊天在建项时写入的唯一完整 ID',async t=>{
 const {item,w,event,events,tree,start}=await fixture(t)
 const other=await tree('example-alt')
 w.createdAt=other.createdAt=item.createdAt-15000
 const actor=event.actor
 item.description=w.worktreeId
 const made={id:1,kind:'made',at:item.createdAt,actor,data:{description:item.description}}
 for(const patch of [
   {actor:{...actor,kind:'owner'}},
   {actor:{...actor,botId:randomUUID()}},
   {actor:{...actor,chatId:randomUUID()}},
   {kind:'commented',data:{text:'只有简称'}},
   {data:{description:w.path}},
   {data:{description:w.worktreeId+'-suffix'}},
   {data:{description:w.worktreeId+'；'+other.worktreeId}},
   {at:w.createdAt-1}
 ]){
   events.splice(0,events.length,{...made,...patch})
   assert.equal((await task(start())).treeId,'')
 }
 events[0]=made
 w.createdAt=item.createdAt+1
 assert.equal((await task(start())).treeId,'')
 w.createdAt=0
 assert.equal((await task(start())).treeId,'')
})

test('建项和后续评论分别指向两棵工作树时不猜测，原生关联优先',async t=>{
 const {item,w,event,events,tree,start}=await fixture(t)
 const before=await tree('before')
 before.createdAt=item.createdAt-15000
 item.description=before.worktreeId
 events.unshift({id:1,kind:'made',at:item.createdAt,actor:event.actor,data:{description:item.description}})
 assert.equal((await task(start())).treeId,'')
 item.links=[{ref:w.worktreeId}]
 assert.equal((await task(start())).treeProof,'linked')
})
