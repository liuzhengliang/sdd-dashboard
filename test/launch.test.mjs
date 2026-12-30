import {test} from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {sandbox} from './launch-fixture.mjs'
import {boardPathMatches,createSender} from '../sender.mjs'
import {beginAttempt} from '../launch-trace.mjs'
import {samePath} from '../platform.mjs'

const win='C:\\Users\\测试 A\\.orca\\sdd-dashboard'
test('Windows 发件目录匹配不改变业务文件的严格路径规则',()=>{
  for(const p of ['c:/users/测试 A/.ORCA/SDD-Dashboard/',win+'\\','\\\\?\\'+win,win.toUpperCase()])assert(boardPathMatches(win,p))
  for(const p of ['D:'+win.slice(2),win+'1',win+'/../sdd-dashboard','\\\\pc\\share',win+' ',win+'/project',win+'/./'])assert(!boardPathMatches(win,p))
  assert(!boardPathMatches('/Users/test/.orca','/users/test/.orca'))
  assert(!samePath(win,win.toUpperCase()))
})
test('Windows 大小写或尾分隔符不同，忽略远程重名目录，仅在指定目录创建空终端',async()=>{
  const trace=beginAttempt({}),calls=[]
  const sender=createSender({dir:win,host:async()=>({workspaces:[{id:'other',path:win,hostId:'ssh:test'},
    {id:'here',path:'c:/users/测试 A/.ORCA/sdd-dashboard/',hostId:null}]}),run:async a=>{
      calls.push(a)
      if(a[1]==='list')return {terminals:[]}
      return {terminal:{worktreePath:win.toUpperCase(),handle:'sender'}}
    }})
  assert.equal(await sender(trace),'sender')
  assert.equal(trace.record.workspace.id,'here')
  assert.equal(trace.record.workspaceSnapshots[0].related[0].reason,'remote')
  assert.equal(trace.record.workspaceSnapshots[0].related[1].relation,'normalized')
  assert.deepEqual(calls,[['terminal','list','--worktree=path:'+win],['terminal','create','--worktree=path:'+win,'--title=SDD Dashboard · 发件箱']])
})
test('父目录承载编辑器，单独注册看板目录，恢复后只发一条',async t=>{
  const s=await sandbox(t)
  s.workspace=[{id:'parent',path:path.dirname(s.dir)},{id:'other',path:path.join(s.home,'project')}]
  const result=await s.send()
  assert.equal(result.chatId,'new1')
  const [a]=(await s.report()).launchAttempts
  assert.equal(a.workspace.source,'worktree.list')
  assert.equal(a.workspaceSnapshots[0].related[0].reason,'parent')
  assert(!JSON.stringify(a.workspaceSnapshots).includes('project'))
  assert.equal(a.steps.filter(x=>x.name==='repo.add').length,1)
  assert.equal(a.status,'accepted')
  assert.equal(s.sent.length,1)
})
test('工作区延迟注册，先等待再核实，不重复添加',async t=>{
  const s=await sandbox(t)
  s.workspace=[]
  const timer=setTimeout(()=>s.workspace.push(s.folder),75)
  t.after(()=>clearTimeout(timer))
  await s.send()
  assert.equal(s.sent.length,1)
  assert(!s.calls.some(a=>a[1]==='add'))
})
test('宿主未列出或查询报错，CLI 按专属目录核实',async t=>{
  const s=await sandbox(t)
  s.hostError=true;s.trees=[s.folder]
  await s.send()
  const [a]=(await s.report()).launchAttempts
  assert.equal(a.status,'accepted')
  assert.equal(a.steps.find(x=>x.name==='workspace.list').ok,false)
  assert.equal(a.workspace.source,'worktree.list')
  assert(!s.calls.some(a=>a[1]==='add'||a[1]==='open'))
})
test('Orca 只返回文件夹项目时使用本机 CLI 复核',async t=>{
  const s=await sandbox(t)
  s.workspace=[];s.repos=[{kind:'folder',path:s.dir,id:'repo'}]
  await s.send()
  assert.equal((await s.report()).launchAttempts[0].workspace.source,'repo.list')
  assert(!s.calls.some(a=>a[1]==='add'))
})
test('CLI 路径选择失败时使用已验证的工作区 ID',async t=>{
  const s=await sandbox(t)
  s.pathMissing=true;s.trees=[s.folder]
  await s.send()
  assert.equal((await s.report()).launchAttempts[0].workspace.selector,'id:'+s.folder.id)
  assert.equal(s.terminals.length,1)
})
test('旧 CLI 添加失败后，打开编辑器重新查询，再发送一次',async t=>{
  const s=await sandbox(t)
  s.workspace=[];s.noAdd=true;s.openCreates=true
  await s.send()
  assert.equal(s.sent.length,1)
  assert.equal(s.calls.filter(c=>c[1]==='open').length,1)
})
test('工作区始终未注册，等待有上限，不借用父目录，不反复创建',async()=>{
  const trace=beginAttempt({}),calls=[]
  const sender=createSender({dir:win,host:async()=>({workspaces:[{id:'p',path:'C:\\Users'}]}),wait:async()=>{},prepare:async()=>{},
    open:async()=>{},run:async args=>{calls.push(args);return {worktrees:[],repos:[]}}})
  await assert.rejects(sender(trace),e=>e.code==='sender_workspace_missing')
  assert.equal(calls.filter(a=>a[1]==='add').length,1)
  assert(!calls.some(a=>a[0]==='terminal'))
  assert.equal(trace.record.steps.filter(s=>s.name==='workspace.wait').length,5)
})
test('归档、Bot 主目录和同路径冲突时不派发',async t=>{
  for(const value of [{isArchived:true},{botHome:true},{id:'also'}]){
    const s=await sandbox(t)
    s.workspace=value.id?[s.folder,{...s.folder,...value}]:[{...s.folder,...value}]
    await assert.rejects(s.send(),/需求未发送/)
    assert.equal(s.sent.length,0);assert.equal(s.terminals.length,0)
  }
})
test('复用本轮已核实的发件终端，不复用同名或失效终端',async t=>{
  const s=await sandbox(t)
  s.terminals.push({handle:'thirdParty',title:'SDD Dashboard · 发件箱',worktreePath:s.dir})
  await s.send()
  await s.send({...s.req,text:'第二个需求'})
  assert.equal(s.terminals.length,2)
  assert(s.sent.every(x=>x.args.includes('--from=term_1')))
  s.terminals[1].orphaned=true
  await s.send({...s.req,text:'第三个需求'})
  assert.equal(s.terminals.length,3)
})
test('发件终端创建失败明确未发送，立即重试可成功，诊断跨重启',async t=>{
  const s=await sandbox(t)
  s.terminalError=true
  await assert.rejects(s.send(),/需求未发送/)
  assert.equal(s.sent.length,0)
  s.terminalError=false
  await s.send()
  assert.equal(s.sent.length,1)
  s.api=s.open()
  const d=await s.report()
  assert.deepEqual(d.launchAttempts.map(a=>a.status),['accepted','notSent'])
  const [sent,failed]=d.launchAttempts
  assert.equal(failed.failedStage,'terminal.create')
  assert.equal(failed.workspacePath,s.dir)
  assert.equal(sent.body,s.sent[0].body)
  assert.equal(sent.messageId,'msg_new1')
  assert(sent.steps.every(x=>Number.isFinite(x.ms)&&x.at&&x.ok))
  assert(sent.steps.some(x=>x.name==='chat.link'&&x.via==='receipt'))
})
test('宿主回传错误的终端归属，不发送',async t=>{
  const s=await sandbox(t)
  s.badTerminal={worktreePath:s.home}
  await assert.rejects(s.send(),/发件终端/)
  assert.equal(s.sent.length,0)
})
test('提交后回执超时，不自动重发，也不允许快速重复点击',async t=>{
  const s=await sandbox(t);s.sendError=true
  await assert.rejects(s.send(),/发送结果未核实/)
  await assert.rejects(s.send(),/刚处理过/)
  const r=await s.report()
  assert.equal(s.sent.length,1)
  assert.equal(r.launch.status,'unconfirmed')
  assert.deepEqual(r.launchAttempts.map(a=>a.status).sort(),['blocked','unconfirmed'])
})
test('投递前中断不发送，已受理后查询失败也不重发',async t=>{
  const s=await sandbox(t)
  await assert.rejects(s.api['chat.create'](s.req,{signal:{aborted:true}}),/需求未发送/)
  s.failAfter=true
  const result=await s.send()
  assert.equal(result.accepted,true)
  assert.equal(s.sent.length,1)
  assert((await s.report()).launchAttempts.some(a=>a.status==='accepted'&&a.steps.some(s=>s.name==='chats.after'&&!s.ok)))
})
test('发送中再次提交只派发一次',async t=>{
  const s=await sandbox(t)
  let release
  s.hold=new Promise(r=>{release=r})
  const first=s.send()
  while(!s.sent.length)await new Promise(r=>setImmediate(r))
  await assert.rejects(s.send(),/上一条请求/)
  release()
  assert.equal((await first).accepted,true)
  assert.equal(s.sent.length,1)
})
test('收据只有消息 ID，核实首条收件箱和聊天，日志可关联至需求并独立清除',async t=>{
  const s=await sandbox(t);s.indirect=true
  assert.equal((await s.send()).chatId,'new1')
  s.items=[{number:1,uid:'item-uid',version:1,owner:{name:'FeatureDev',botId:'b0'},chat:{id:'new1'},status:'in_progress',title:'笔记搜索',createdAt:3000}]
  await s.api['board.load']({force:true})
  s.paused=true
  await assert.rejects(s.send({...s.req,text:'另一条需求'}))
  const id={id:'i1',chatId:'new1'}
  const report=await s.report(id)
  assert.equal(report.launchAttempts.length,1)
  assert.equal(report.launchAttempts[0].requirement.number,1)
  assert(report.launchAttempts[0].steps.some(x=>x.name==='chat.link'&&x.via==='inbox'))
  await s.api['diagnostics.clear'](await s.api['diagnostics.inspect'](id))
  assert.equal((await s.report()).launchAttempts.length,1)
  assert.equal((await s.report()).launchAttempts[0].subject,'另一条需求')
})
test('日志存储失败不干扰正常发件',async t=>{
  const s=await sandbox(t);s.storageError=true
  assert((await s.send()).accepted)
  const report=await s.report()
  assert.equal(report.launchStorageError.message,'disk full')
  assert.equal(report.launchAttempts[0].status,'accepted')
})
test('校验失败仍有诊断，上限 12 条，清空后重启不再出现',async t=>{
  const s=await sandbox(t)
  for(let i=0;i<16;i++)await assert.rejects(s.send({...s.req,base:'not valid',text:'草稿'+i}))
  const report=await s.report()
  assert.equal(report.launchAttempts.length,12)
  assert(report.launchAttempts.every(x=>x.failedStage==='input.validate'&&x.status==='notSent'))
  await s.api['diagnostics.clear'](await s.api['diagnostics.inspect']({}))
  s.api=s.open()
  assert.deepEqual((await s.report()).launchAttempts,[])
})
