// Isolated Dashboard rendering with in-memory tasks, messages and receipts.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import test from 'node:test'
const {chromium}=createRequire(import.meta.url)('playwright')

function fixture(){
  const tasks=Array.from({length:8},(_,k)=>({
    id:'i'+k,number:k+1,owner:'FeatureDev',chatId:'root'+k,title:'问题 '+k,
    at:k-1,round:2,state:'wait',updated:Date.now(),
    nodes:[{i:1,r:1,state:'replied'},...Array.from({length:k},(_,i)=>({i,r:2,state:i===k-1?'wait':'replied'}))]
  }))
  tasks.push({id:'solo',title:'独立设计',owner:'Design',single:'Design',at:1,round:1,state:'replied',
    nodes:[{i:1,r:1,state:'replied'}],updated:Date.now()})
  const history=[{eventId:'e1',i:1,r:1,status:'sent',progress:'closed',pairs:[['上轮问题','上轮选择']]}]
  window.sent=[]
  window.reads=0
  window.orca={document:{get:async()=>({})},plugin:{request:async(name,payload)=>{
    if(name==='board.load')return structuredClone({tasks,bots:[],projects:[],warnings:[],orphans:[],updated:Date.now()})
    const {id}=payload,t=tasks.find(x=>x.id===id)
    if(name==='task.detail'){
      reads++
      const messages=t.single?[{text:'独立回复'}]:[{user:true,text:'用户补充'},{text:'先前总控回复'},{text:'最新总控回复'}]
      const decision=t.state==='wait'?{status:'ready',token:id,eventId:'e2',i:t.at,r:2,
        questions:[{prompt:'本轮确认？',options:[{label:'本轮选择'}]}]}:null
      return structuredClone({id,nodes:t.nodes,messages,history,decision,log:[],files:[],hasMore:true})
    }
    if(name==='decision.submit'&&id==='i2'){
      sent.push(payload)
      history.push({eventId:'e2',i:1,r:2,status:'sent',progress:'closed',pairs:[['本轮确认？','本轮选择']]})
      t.nodes.at(-1).state='replied'
      t.nodes.push({i:2,r:2,state:'run'})
      t.at=2;t.state='run'
      return {status:'sent'}
    }
    throw Error('Unexpected request '+name)
  }}}
}

for(const [entry,colorScheme,width] of [['editor','dark',1250],['index','light',385]]){
  test(entry+' · pending form ends the feed and decisions stay with the originating node and round',async t=>{
    const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
    t.after(()=>browser.close())
    const page=await browser.newPage({viewport:{width,height:816},colorScheme})
    page.setDefaultTimeout(4000)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/^https?:/,r=>{errors.push('network request');return r.abort()})
    await page.addInitScript(fixture)
    await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
    const action=name=>page.locator('[data-act="'+name+'"]:visible').first()
    const list=page.locator('.activityList'),answer=page.locator('#answer')
    for(const k of [0,1,3,4,5,6,7,2]){
      await page.locator('.titleLink[data-id="i'+k+'"]').click()
      await answer.waitFor()
      assert.equal(await answer.count(),1)
      assert.equal(await list.locator(':scope > #answer:last-child').count(),1)
      assert.equal(await page.locator('.delivery #answer').count(),0)
      if(k!==2)await action('closeDrawer').click()
    }
    const summary=list.locator('details.coordinatorSummary').filter({hasText:'最新总控回复'})
    assert.match(await summary.locator(':scope > summary').innerText(),/FeatureDev 总结/)
    assert.equal(await summary.evaluate(el=>el.open),false)
    assert.match(await list.innerText(),/用户补充/)
    assert.doesNotMatch(await list.innerText(),/最新总控回复/)
    await summary.locator(':scope > summary').click()
    assert.match(await list.innerText(),/最新总控回复/)
    await action('latest').click()
    assert(await answer.evaluate(el=>el.getBoundingClientRect().top<document.querySelector('.decisionBar').getBoundingClientRect().top))
    await answer.getByRole('radio').check()
    await page.selectOption('#round','1')
    assert.equal(await answer.count(),0)
    await action('currentRound').click()
    assert(await answer.getByRole('radio').isChecked())
    const readsBefore=await page.evaluate(()=>reads)
    await action('submitAnswers').click()
    await page.locator('#decisionForm').waitFor({state:'hidden'})
    const design=list.locator('.delivery[data-stage="1"] .decisions')
    const archived=async()=>{
      assert.equal(await answer.count(),0)
      assert.equal(await design.count(),1)
      assert.match(await design.innerText(),/本轮选择/)
    }
    assert.equal(await page.evaluate(()=>reads),readsBefore)
    await archived() // Sent receipt, before any background refresh.
    await page.evaluate(()=>refresh(true))
    await archived() // New node and persisted record must not duplicate the receipt.
    assert.equal(await page.evaluate(()=>sent.length),1)
    assert.doesNotMatch(await list.innerText(),/上轮选择/)
    assert.equal(await list.locator('.delivery[data-stage="2"] .decisions').count(),0)
    await page.selectOption('#round','1')
    assert.match(await design.innerText(),/上轮选择/)
    assert.doesNotMatch(await list.innerText(),/本轮选择/)
    await page.evaluate(()=>openDrawer(byId('solo')))
    await list.getByText('独立回复').waitFor()
    assert.equal(await list.locator('details.coordinatorSummary').count(),0)
    assert.deepEqual(errors,[])
  })
}
