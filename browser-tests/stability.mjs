// Run the installed UI and worker logic together. Only the host data is fake.
import {createRequire} from 'node:module'
import test from 'node:test'
import assert from 'node:assert/strict'
import {scenario,ask,handle} from '../test/flow-fixture.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
for(const [entry,width,colorScheme] of [['editor',1350,'dark'],['index',390,'light']]){
 test(entry+' · 006 独立子事项与 Run 返工，状态灯、轮次、回执、决策和诊断一致',async t=>{
   const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
   t.after(()=>browser.close())
   const page=await browser.newPage({viewport:{width,height:870},colorScheme})
   page.setDefaultTimeout(4500)
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   await page.route(/^https?:/,r=>{errors.push('outbound');return r.abort()})
   const f=scenario()
   let api=f.open()
   await page.exposeFunction('localRequest',(name,args)=>api[name](args))
   await page.addInitScript(()=>{window.orca={document:{get:async()=>({})},plugin:{request:window.localRequest}}})
   const url=new URL('../'+entry+'.html',import.meta.url).href
   const states=()=>page.locator('.flowSteps [data-step]').evaluateAll(rows=>rows.map(x=>x.dataset.state))
   const shot=async part=>{if(process.env.SDD_SHOTS)await page.screenshot({path:process.env.SDD_SHOTS+'/'+entry+'-183-'+part+'.png'})}
   await page.goto(url)
   await page.locator('.titleLink').first().waitFor()
   assert.equal(await page.locator('.titleLink').count(),1)
   const lamp=name=>page.locator('.botrow[data-bot="'+name+'"] .statuslamp').getAttribute('data-state')
   assert.equal(await lamp('TDD'),'进行中')
   assert.equal(await lamp('FeatureDev'),'空闲')
   if(entry==='editor')await page.locator('details.team summary').click()
   await shot('list')
   await page.locator('.titleLink').first().click()
   await page.locator('#round').waitFor()
   assert.deepEqual(await states(),['done','done','run','idle','idle','idle','idle'])
   assert.equal(await page.locator('#round').inputValue(),'2')
   assert.match(await page.locator('.delivery[data-stage="1"]').innerText(),/receipt again/)
   assert.doesNotMatch(await page.locator('.delivery[data-stage="1"]').innerText(),/private|receipt dr/)
   await page.locator('.flowSteps [data-step="1"]').click()
   await shot('rework')
   await page.locator('#round').selectOption('1')
   assert.deepEqual(await states(),['done','done','done','replied','idle','idle','idle'])
   assert.match(await page.locator('.delivery[data-stage="1"]').innerText(),/receipt dr/)
   await page.locator('#round').selectOption('2')
   await page.locator('[data-act=diagnose]').first().click()
   const diag=page.locator('.diagnosticModal')
   await diag.locator('.diagStep').first().waitFor()
   assert.equal(await diag.locator('.pill.done').count(),2)
   assert.match(await diag.innerText(),/结果一致/)
   assert.doesNotMatch(await diag.innerText(),/页面显示/)
   await page.keyboard.press('Escape')
   // A user decision must go to #006, never the participating child issues.
   ask(f)
   f.simulateAnswer=true
   f.agents[3].state='done'
   api=f.open()
   await page.reload()
   await page.locator('.titleLink').first().click()
   await page.locator('#decisionForm').waitFor()
   assert.equal(await lamp('TDD'),'空闲')
   assert.equal((await states())[2],'wait')
   await page.locator('[data-act=pickRecommended]').click()
   assert.equal(f.calls.filter(a=>a[1]==='send').length,0)
   await page.locator('[data-act=submitAnswers]').click()
   await page.locator('.delivery[data-stage="2"]').getByText(/看板选择已发送/).waitFor()
   assert.equal(await page.locator('#decisionForm').count(),0)
   await shot('submitted')
   assert.deepEqual(f.calls.filter(a=>a[1]==='send').map(a=>a[2]),[handle(0)])
   assert.deepEqual(errors,[])
 })
}
