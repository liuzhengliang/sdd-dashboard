// Isolated plugin frames with a fake host. Never starts Orca or touches a real tree.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import test from 'node:test'
const {chromium}=createRequire(import.meta.url)('playwright')
for(const [entry,colorScheme,width] of [['editor','dark',1250],['index','light',385]]){
 test(entry+' · verified states, latest responses, rounds and manual tree review',async t=>{
   const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
   t.after(()=>browser.close())
   const page=await browser.newPage({viewport:{width,height:816},colorScheme})
   const errors=[]
   page.setDefaultTimeout(3500)
   page.on('pageerror',e=>errors.push(e.message))
   await page.route(/^https?:/,r=>{errors.push('network request');return r.abort()})
   await page.addInitScript(()=>{
     const trees=[{repo:'示例工程',branch:'task/query',path:'/example/project-a',id:'a',instance:'instance-a'},
       {repo:'示例 <img> 工程',branch:'task/query-2',path:'/example/project-b/'+('folder/'.repeat(14)),id:'b',instance:'instance-b'}]
     const task={number:1,id:'i1',chatId:'root',title:'笔记列表支持按作者和标签筛选',owner:'FeatureDev',state:'unknown',
       at:-1,round:2,treePending:true,uncertain:true,treeProof:'',treeId:'',repo:'待关联',slug:'待关联',updated:Date.now(),
       nodes:[{i:0,r:1,state:'replied'},{i:1,r:1,state:'replied'},{i:2,r:1,state:'replied'},{i:3,r:1,state:'unknown'},
       {i:1,r:2,state:'replied',startedAt:1000},{i:2,r:2,state:'interrupted'}]}
     window.mock={calls:[],task,trees,refuse:true}
     window.orca={document:{get:async()=>({})},plugin:{request:async (name,payload)=>{
       mock.calls.push({name,payload})
       if(name==='board.load')return structuredClone({tasks:[task],orphans:[],warnings:[],bots:[],projects:[],updated:Date.now()})
       if(name==='task.detail')return {nodes:task.nodes.map(n=>({...n,replies:n.i===1?[{text:'先前记录'},{text:'节点结论。'.repeat(110)+'构建尚未覆盖。'}]:[]})),
         messages:[{text:'Design 已完成。'}],log:[{i:2,r:2,text:'验收通过。'},{i:3,r:1,text:'CR 不通过。'}],
         files:task.treeId?['SOLUTION.md','OTHER.md']:[],history:[]}
       if(name==='tree.options')return {trees,token:'review-1'}
       if(name==='tree.bind'){
         if(mock.refuse){mock.refuse=false;throw Error('工作树已变化')}
         const selected=trees.find(x=>x.id===payload.treeId&&x.instance===payload.instance)
         Object.assign(task,{treeId:selected.id,treeInstance:selected.instance,treeProof:'confirmed',treePending:false,path:selected.path,repo:selected.repo,slug:'project-b'})
         return {ok:true}
       }
       throw Error('Unexpected request '+name)
     }}}
   })
   const button=act=>page.locator('[data-act="'+act+'"]:visible').first()
   const snapshot=async name=>{if(process.env.SDD_SHOTS)await page.screenshot({path:process.env.SDD_SHOTS+'/'+entry+'-'+name+'.png'})}
   await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
   await page.locator('.titleLink').click()
   const strip=page.locator('.flowStrip')
   await strip.waitFor()
   assert.match(await page.locator('.transfer').first().innerText(),/FeatureDev 已派发给 Design/)
   assert.match(await strip.textContent(),/已派发 2 \/ 7/)
   assert.doesNotMatch(await strip.textContent(),/已完成|未开始/)
   assert.match(await strip.textContent(),/待核实/)
   assert.match(await strip.textContent(),/已中断/)
   assert.match(await strip.textContent(),/已回复/)
   assert.equal(await page.locator('.delivery[data-stage="0"]').count(),0)
   await page.locator('.flowSteps [data-step="1"]').click()
   assert.equal(await page.locator('.flowSteps [data-step="1"]').getAttribute('aria-current'),'step')
   await page.locator('.publicReply .longPublic summary').first().click()
   assert.match(await page.locator('.publicReply').first().innerText(),/构建尚未覆盖/)
   assert.doesNotMatch(await page.locator('.delivery[data-stage="1"]').innerText(),/Design 已完成/)
   await page.selectOption('#round','1')
   assert.match(await page.locator('.returnInfo').innerText(),/第 2 轮从 Design 继续/)
   assert.doesNotMatch(await page.locator('.returnInfo').innerText(),/退回/)
   await page.selectOption('#round','2')
   await snapshot('flow')
   await button('chooseTree').click()
   const view=page.locator('.treeModal'),inputs=view.getByRole('radio')
   await inputs.last().waitFor()
   assert.equal(await view.locator('img').count(),0)
   assert.equal(await view.locator('input:checked').count(),0)
   assert(await button('previewTree').isDisabled())
   await inputs.last().check()
   assert.equal(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
   await snapshot('tree')
   await button('previewTree').click()
   assert.match(await view.innerText(),/project-b/)
   assert.doesNotMatch(await view.innerText(),/project-a/)
   await button('changeTree').click()
   assert.equal(await view.locator('input:checked').count(),0)
   assert.equal(await page.evaluate(()=>mock.calls.filter(c=>c.name==='tree.bind').length),0)
   await inputs.last().check()
   await button('previewTree').click()
   await button('bindTree').click()
   await view.getByRole('alert').waitFor()
   assert.match(await view.innerText(),/工作树已变化/)
   await view.locator('[data-act=chooseTree]').click()
   await inputs.last().check()
   await button('previewTree').click()
   await button('bindTree').click()
   await page.locator('.drawerTools [data-act=tree]').waitFor()
   assert.equal(await page.locator('[data-act=chooseTree]').count(),0)
   assert.deepEqual(await page.evaluate(()=>mock.calls.filter(c=>c.name==='tree.bind').at(-1).payload),
     {id:'i1',treeId:'b',token:'review-1',instance:'instance-b'})
   assert.equal(await page.locator('.outputs button').count(),1)
   await button('tab').click()
   assert.match(await page.locator('.fileList').innerText(),/已手动关联/)
   assert.match(await page.locator('.fileList').innerText(),/OTHER.md/)
   await t.test('自动关联直接打开工作树和产物，手动确认仅在用户核对后写入',async()=>{
     await page.evaluate(async()=>{
       mock.trees.splice(0,1)
       mock.task.treeInstance=mock.trees[0].instance
       mock.task.treeProof='comment'
       mock.calls=[]
       await refresh(true)
     })
     const open=page.locator('.drawerTools [data-act=tree]')
     assert(await open.isEnabled())
     assert.match(await open.getAttribute('title'),/自动关联/)
     assert.equal(await page.locator('.drawerTools [data-act=chooseTree]').count(),0)
     assert.match(await page.locator('.fileList').innerText(),/SOLUTION.md/)
     await page.locator('.fileList [data-act=chooseTree]').click()
     await view.locator('[data-act=bindTree]').waitFor()
     assert.match(await view.innerText(),/project-b/)
     assert.equal(await page.evaluate(()=>mock.calls.filter(c=>c.name==='tree.bind').length),0)
     await view.getByRole('button',{name:'取消',exact:true}).click()
     await page.locator('.fileList [data-act=chooseTree]').click()
     await view.locator('[data-act=bindTree]').click()
     await page.locator('.fileList').getByText(/已手动关联/).waitFor()
     assert.equal(await page.evaluate(()=>mock.calls.filter(c=>c.name==='tree.bind').length),1)
   })
   const preview=await page.evaluate(()=>{
     const p={number:1,mode:'permanent',review:'review',tree:{keep:'未关联工作树'},blocked:[],
       chats:[{slot:0,bot:'FeatureDev'},{slot:1,bot:'TDD'},{slot:2,bot:'PRD'}]}
     const checks=()=>{
       const el=document.createElement('div')
       el.innerHTML=deletionDetails(p)
       return Array.from(el.querySelectorAll('[data-act=locateChat]'),x=>[x.dataset.val,x.disabled])
     }
     const before=checks()
     p.chats=p.chats.slice(0,1)
     return [before,checks()]
   })
   assert.deepEqual(preview,[[['2',false],['1',false],['0',true]],[['0',false]]])
   assert.deepEqual(errors,[])
 })
}
