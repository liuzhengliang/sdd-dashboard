import {createRequire} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {readFile,readdir} from 'node:fs/promises'
import {sandbox} from '../test/launch-fixture.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
for(const [entry,width,os,colorScheme] of [['editor',1280,'Windows','dark'],['index',390,'macOS','light']]){
 test(os+' '+entry+' · 未发送可立即重试，保留草稿并导出完整诊断',async t=>{
   const s=await sandbox(t)
   s.terminalError=true
   const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
   t.after(()=>browser.close())
   const page=await browser.newPage({viewport:{width,height:810},colorScheme})
   page.setDefaultTimeout(6000)
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   await page.route(/^https?:/,r=>{errors.push('unexpected external request');return r.abort()})
   await page.exposeFunction('requestLocal',(name,args)=>s.api[name](args))
   await page.addInitScript(platform=>{
     Object.defineProperty(navigator,'userAgentData',{value:{platform}})
     Object.defineProperty(navigator,'platform',{value:platform==='Windows'?'Win32':'MacIntel'})
     window.orca={document:{get:async()=>({})},plugin:{request:window.requestLocal}}
   },os)
   await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
   const modifier=os==='Windows'?'Control':'Meta'
   await page.locator('#side .compose').waitFor({state:'attached'})
   const shot=async n=>{if(process.env.SDD_SHOTS){await page.waitForTimeout(300);await page.screenshot({path:path.join(process.env.SDD_SHOTS,entry+'-launch-'+n+'.png')})}}
   await page.keyboard.press(modifier+'+k')
   await page.locator('#newRepo').selectOption('p')
   const text='笔记列表支持按作者搜索 <img src=x onerror="window.bad=1">'
   await page.locator('#first').fill(text)
   await page.keyboard.press(modifier+'+Enter')
   const alert=page.locator('.launchError')
   await alert.waitFor()
   assert.match(await alert.innerText(),/需求未发送/)
   assert.doesNotMatch(await alert.innerText(),/核对原对话/)
   assert.equal(await page.locator('#first').inputValue(),text)
   assert.equal(s.sent.length,0)
   await shot('failed')
   await alert.locator('button').click()
   const panel=page.locator('.launchPanel')
   await panel.waitFor()
   assert.match(await panel.innerText(),/创建发件终端/)
   assert.match(await panel.innerText(),/未发送/)
   assert.equal(await panel.locator('img').count(),0)
   assert(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+2))
   await shot('trace')
   await page.locator('[data-act=exportDiagnostics]').click()
   await page.locator('.diagPath').waitFor()
   const downloads=path.join(s.home,'Downloads')
   const file=(await readdir(downloads))[0]
   const report=JSON.parse(await readFile(path.join(downloads,file),'utf8'))
   assert.equal(report.launchAttempts[0].failedStage,'terminal.create')
   assert(report.launchAttempts[0].body.includes(text))
   assert.equal(report.launch.status,'notSent')
   s.terminalError=false
   await page.locator('#over [data-act=previous]').click()
   assert.equal(await page.locator('#first').inputValue(),text)
   await page.locator('[data-act=create]').click()
   await page.locator('#first').waitFor({state:'detached'})
   assert.equal(s.sent.length,1)
   assert(!await page.evaluate(()=>window.bad))
   assert.deepEqual(errors,[])
 })
}
