import {createRequire} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,mkdir,readFile,realpath,rm} from 'node:fs/promises'
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')

for(const [entry,width,colorScheme] of [['editor',1260,'dark'],['index',380,'light']]){
 test(entry+' · diagnosis uses visible states and exports the exact initial handoff',async t=>{
  const home=await realpath(await mkdtemp(path.join(tmpdir(),'sdd-diag-ui-')))
  await mkdir(path.join(home,'Downloads'))
  t.after(()=>rm(home,{force:true,recursive:true}))
  const item={number:1,uid:'feature-1',title:'笔记列表支持按作者搜索',chat:{id:'fd'},status:'needs_you',
    owner:{name:'FeatureDev',botId:'b0'},createdAt:1000}
  const body='笔记列表支持按作者搜索 <img src=x onerror="window.leak=true">\n目标仓库：示例项目\n\n本次通过 SDD Dashboard 跟进。'
  const talk=bot=>'orca_session_id:'+bot
  const mail=[{type:'handoff',from_handle:'term_sender',to_handle:talk('fd'),id:'msg_start',body,created_at:900}]
  const bots=TEAM.map((name,i)=>({id:'b'+i,name,agent:i===1?'codex':'claude'}))
  for(const [i,bot] of TEAM.slice(1,5).entries()){
   const id='msg_'+bot
   mail.push({type:'handoff',from_handle:talk('fd'),to_handle:talk(bot),id,created_at:1100+i*2000},
     {type:'reply',from_handle:talk(bot),to_handle:talk('fd'),id:id+'r',thread_id:id,created_at:1800+i*2000})
  }
  const calls=[]
  const api=createService({host:{call:async()=>null}},async a=>{
    calls.push(a)
    if(a[0]==='status')return {runtime:{appVersion:'1.4.326'}}
    if(a[0]==='worktree')return {worktrees:[]}
    if(a[0]==='agent'&&a[1]==='read')return {orcaSessionId:'fd',entries:[]}
    if(a[1]==='list')return {bots}
    if(a[1]==='item')return a[2]==='list'?{items:a[4]==='FeatureDev'?[item]:[]}:{item,events:[]}
    if(a[1]==='chats')return {chats:[{id:a[3]==='FeatureDev'?'fd':a[3]}]}
    if(a[1]==='run-list')return {runs:[]}
    if(a[1]==='worker-list')return {workers:[]}
    if(a[1]==='inbox')return {messages:mail.filter(m=>m.to_handle===a[3]),truncated:a[3]===talk('PRD')}
    throw Error('unexpected '+a.slice(0,2))
  },home)
  const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
  t.after(()=>browser.close())
  const page=await browser.newPage({viewport:{width,height:835},colorScheme})
  page.setDefaultTimeout(5000)
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.route(/^https?:/,r=>{errors.push('network');return r.abort()})
  await page.exposeFunction('requestLocal',(name,args)=>api[name](args))
  await page.addInitScript(()=>{window.orca={document:{get:async()=>({})},plugin:{request:window.requestLocal}}})
  await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
  const shot=async suffix=>{if(process.env.SDD_SHOTS)await page.screenshot({path:path.join(process.env.SDD_SHOTS,entry+'-diagnostic-'+suffix+'.png')})}
  await page.locator('.titleLink').click()
  const trigger=page.getByRole('button',{name:'诊断日志',exact:true})
  await page.locator('.pendingNode').waitFor()
  await shot('entry')
  await trigger.click()
  const diag=page.locator('.diagnosticModal')
  await diag.locator('.diagStep').first().waitFor()
  await page.waitForTimeout(220)
  await shot('preview')
  assert.equal(await diag.locator('.diagStep .pill.done').count(),3)
  assert.match(await diag.innerText(),/已复算 · 结果一致/)
  assert.match(await diag.innerText(),/PRD.*未返回的消息/)
  await diag.locator('summary').first().click()
  assert.equal(await diag.locator('pre').textContent(),body)
  assert.equal(await diag.locator('img').count(),0)
  await diag.getByRole('button',{name:'导出 JSON'}).click()
  const file=await diag.locator('.diagPath').innerText()
  assert.equal(path.dirname(file),path.join(home,'Downloads'))
  const report=JSON.parse(await readFile(file,'utf8'))
  assert.equal(report.launch.body,body)
  assert.equal(report.task.title,item.title)
  assert.equal(await diag.locator('.diagTarget').textContent(),item.title)
  assert.equal(report.check.matches,true)
  assert.deepEqual(report.ui.steps.map(x=>x.visible),['done','done','done','wait','idle','idle','idle'])
  assert(await diag.evaluate(x=>x.scrollWidth<=x.clientWidth+1))
  await diag.getByRole('button',{name:'清除本需求日志'}).click()
  await diag.waitFor({state:'hidden'})
  await page.locator('.pendingNode').click()
  await diag.getByRole('button',{name:'导出 JSON'}).waitFor()
  assert.equal(await diag.locator('pre').count(),0)
  assert.equal(await diag.locator('.diagStep .pill.done').count(),3)
  assert.equal(JSON.parse(await readFile(file,'utf8')).launch.body,body)
  await page.keyboard.press('Escape')
  await page.locator('[data-act=closeDrawer]').click()
  await page.locator('.syncAlert [data-act=diagnoseBoard]').click()
  await diag.locator('.speedRow').first().waitFor()
  await page.waitForTimeout(220)
  await shot('speed')
  assert.match(await diag.innerText(),/事项和聊天列表/)
  assert.match(await diag.innerText(),/16 次/)
  assert.match(await diag.innerText(),/列表渲染/)
  assert.match(await diag.locator('.diagRequirements').innerText(),/#001/)
  assert.match(await diag.locator('.diagRequirements').innerText(),/笔记列表支持按作者搜索/)
  assert(await diag.evaluate(x=>x.scrollWidth<=x.clientWidth+1))
  await diag.getByRole('button',{name:'清除全部日志'}).click()
  await diag.waitFor({state:'hidden'})
  await page.locator('.syncAlert [data-act=diagnoseBoard]').click()
  await diag.locator('.diagRequirements').waitFor()
  assert.equal(await diag.locator('.speedRow').count(),0)
  await diag.getByRole('button',{name:'导出 JSON'}).click()
  const cleared=JSON.parse(await readFile(await diag.locator('.diagPath').innerText(),'utf8'))
  assert.equal(cleared.requirements[0].title,item.title)
  assert.equal(cleared.requirements[0].history.length,0)
  assert.deepEqual(cleared.performance.views,[])
  assert.deepEqual(cleared.performance.records,[])
  assert.equal(calls.filter(a=>['send','check'].includes(a[1])).length,0)
  assert.deepEqual(errors,[])
 })
}
