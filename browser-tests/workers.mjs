// Isolated dashboard fixtures only. Neither Orca nor a real worker is started.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import test from 'node:test'
const {chromium}=createRequire(import.meta.url)('playwright')

for(const [entry,colorScheme,width] of [['editor','dark',1250],['index','light',385]]){
 test(entry+' · Worker progress, receipts and round isolation',async t=>{
   const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
   t.after(()=>browser.close())
   const page=await browser.newPage({viewport:{width,height:816},colorScheme})
   const errors=[]
   page.setDefaultTimeout(4000)
   page.on('pageerror',e=>errors.push(e.message))
   await page.route(/^https?:/,r=>{errors.push('network request');return r.abort()})
   await page.addInitScript(()=>{
     const at=Date.now()-60000
     const worker=(id,state,depth=1)=>({dispatchId:'ctx_'+id,taskId:'task_'+id,
       startedAt:at,endedAt:state==='run'?0:at+1000,state,depth})
     const progress='已完成所有步骤 <img src="https://example.invalid" onerror="window.injected=true">'
     const nodes=[
       {i:2,r:1,state:'replied',replies:[{at,text:'首轮回执'}],workers:[worker('first','done')],workerState:'done'},
       {i:1,r:2,state:'replied',replies:[{at,text:'设计回执'}],workers:[worker('design','done')],workerState:'done'},
       {i:2,r:2,state:'run',progress:[{at,text:progress}],workers:[worker('second','run'),worker('nested','done',2)],workerState:'run'}
     ].map(n=>({startedAt:at,progress:[],replies:[],...n,workerCount:n.workers.length}))
     window.mock={nodes,calls:[]}
     window.orca={document:{get:async()=>({})},plugin:{request:async (name,payload)=>{
       mock.calls.push({name,payload})
       if(name==='board.load'){
         const task={number:1,id:'i1',chatId:'root',title:'测试需求',owner:'FeatureDev',state:'run',round:2,
           at:2,repo:'示例工程',slug:'demo',treeId:'',updated:Date.now(),
           nodes:nodes.map(({i,r,state})=>({i,r,state}))}
         return {tasks:[task],orphans:[],warnings:[],bots:[],projects:[],updated:Date.now()}
       }
       if(name==='task.detail')return structuredClone({nodes,workers:[worker('root','done')],workerCount:1,
         workerState:'done',messages:[],log:[],files:[],history:[]})
       if(name==='task.logs'&&payload.i===2&&payload.r===2)
         return {entries:[{at,kind:'assistant',title:'公开回复',text:progress}]}
       throw Error('Unexpected request '+name)
     }}}
   })
   await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
   await page.locator('.titleLink').click()
   const tdd=page.locator('.delivery[data-stage="2"]')
   const design=page.locator('.delivery[data-stage="1"]')
   const flow=page.locator('.flowSteps [data-step="2"]')
   const group=tdd.locator('.workerGroup')
   const progress=tdd.locator('.publicProgress')
   await flow.click()
   assert.equal(await page.locator('html').getAttribute('data-skin'),colorScheme)
   assert.match(await flow.innerText(),/进行中/)
   assert.equal(await progress.isVisible(),true)
   assert.match(await progress.innerText(),/已完成所有步骤 <img/)
   assert.doesNotMatch(await tdd.innerText(),/暂无公开回复|待核实/)
   assert.equal(await progress.locator('img').count(),0)
   assert.match(await design.textContent(),/ctx_design/)
   assert.doesNotMatch(await design.textContent(),/ctx_second|ctx_first|ctx_nested|已完成所有步骤/)
   assert.match(await page.locator('.activityList').textContent(),/ctx_root/)
   assert.doesNotMatch(await tdd.textContent(),/ctx_root|ctx_first|ctx_design|首轮回执/)
   if(!await group.locator('summary').evaluate(el=>el.parentElement.open))
     await group.locator('summary').click()
   assert.match(await group.innerText(),/ctx_second/)
   assert.match(await group.innerText(),/ctx_nested/)
   assert(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   if(process.env.SDD_SHOTS)await page.screenshot({path:process.env.SDD_SHOTS+'/'+entry+'-workers.png'})
   await tdd.locator('.logButton').click()
   const log=page.locator('.logModal [data-log-group="all"]')
   assert.match(await log.innerText(),/已完成所有步骤 <img/)
   assert.equal(await log.locator('img').count(),0)
   await page.keyboard.press('Escape')
   await page.selectOption('#round','1')
   assert.match(await tdd.textContent(),/首轮回执/)
   assert.match(await tdd.textContent(),/ctx_first/)
   assert.doesNotMatch(await tdd.textContent(),/ctx_second|ctx_nested|已完成所有步骤/)
   await page.selectOption('#round','2')
   assert.match(await tdd.textContent(),/ctx_second/)
   // Worker success alone cannot create a formal reply or advance to CR.
   await page.evaluate(async()=>{
     const n=mock.nodes.at(-1)
     Object.assign(n,{state:'review',workerState:'done'})
     Object.assign(n.workers[0],{state:'done',endedAt:Date.now()})
     await refresh(true)
   })
   assert.match(await flow.innerText(),/待验收/)
   assert.doesNotMatch(await flow.innerText(),/进行中|已回复|已完成|待核实/)
   assert.match(await page.locator('.flowSteps [data-step="3"]').innerText(),/未开始/)
   assert.equal(await page.evaluate(()=>!!window.injected),false)
   assert.deepEqual(await page.evaluate(()=>mock.calls.filter(c=>!['board.load','task.detail','task.logs'].includes(c.name))),[])
   assert.deepEqual(errors,[])
 })
}
