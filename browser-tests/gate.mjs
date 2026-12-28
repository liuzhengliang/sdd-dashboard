// Use the real decision parser and panel with private, in-memory fixtures only.
import {mkdtemp,realpath,rm,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import test from 'node:test'
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')

async function fixture(afterPrd=[],{lastReplied=false,status='working',path,visible=false}={}){
  const root='featuredev-chat',child='prd-chat'
  const context='本轮 PRD 已验收。筛选条件可清空和重置；沿用现有数据权限。'
  const questions=[{prompt:'是否进入下一节点 Design？',recommended:0,options:[
    {label:'进入 Design 节点',detail:'基于已确认的 PRD 设计技术方案，只维护 .vibe/SOLUTION.md'},
    {label:'先修改 PRD',detail:'请说明需要调整的地方'}
  ]}]
  const item={number:1,uid:'sample',version:3,lastEventId:'e7',status:'needs_you',title:'测试筛选条件',
    owner:{name:'FeatureDev',botId:'FeatureDev'},chat:{id:root,kind:'chat'},question:{eventId:'e6',text:context}}
  const events=[{id:'e6',kind:'commented',actor:{kind:'bot',botId:'FeatureDev',chatId:root},at:1800,
    data:{text:context,ask:{context,questions}}}]
  const chats=[{bot:'FeatureDev',id:root},{bot:'PRD',id:child}]
  const handoff={id:'msg_prd',type:'handoff',from_handle:'orca_session_id:'+root,to_handle:'orca_session_id:'+child,created_at:1100}
  const mail=[handoff,{id:'msg_prd_reply',type:'reply',thread_id:handoff.id,created_at:1600,
    from_handle:handoff.to_handle,to_handle:handoff.from_handle}]
  const worktrees=[]
  if(path){
    const worktreeId='repo::'+path
    item.createdAt=1000
    item.description=worktreeId
    events.unshift({id:'e1',kind:'made',actor:events[0].actor,at:1000,data:{description:worktreeId}})
    if(visible)worktrees.push({worktreeId,path,repoId:'repo',repo:'示例项目',workspaceKind:'git',isMainWorktree:false,
      botOwner:{botId:'FeatureDev',how:'created'},bot:'FeatureDev',worktreeInstanceId:'tree1',branch:'refs/heads/task/filter',createdAt:900})
  }
  if(afterPrd.length){
    item.status=status
    delete item.question
    for(const [index,bot] of afterPrd.entries()){
      const id=bot.toLowerCase()+'-chat',at=2400+index*2000
      if(!chats.some(c=>c.id===id))chats.push({bot,id})
      const sent={...handoff,id:'msg_stage_'+index,to_handle:'orca_session_id:'+id,created_at:at}
      mail.push(sent)
      if(index<afterPrd.length-1||lastReplied){
        mail.push({id:sent.id+'_reply',type:'reply',thread_id:sent.id,created_at:at+500,
          from_handle:sent.to_handle,to_handle:sent.from_handle})
      }else worktrees.push({worktreeId:id,path:'/example/'+id,bot,botHome:true,
        agents:[{orcaSessionId:id,state:'working',updatedAt:at+200}]})
    }
  }
  const run=async args=>{
    switch(args.slice(0,2).join(' ')){
      case 'bot list':return {bots:TEAM.map(name=>({name,id:name}))}
      case 'bot item':return args[2]==='list'?{items:args[4]==='FeatureDev'?[item]:[]}:{item,events}
      case 'bot chats':return {chats:chats.filter(c=>c.bot===args[3])}
      case 'worktree ps':return {worktrees}
      case 'orchestration worker-list':return {workers:[]}
      case 'orchestration inbox':return {messages:mail.filter(m=>m.to_handle===args[3])}
      case 'agent read':return {orcaSessionId:args[2].split(':')[1],entries:[]}
      default:throw Error('Unexpected command '+args[0])
    }
  }
  const storage={get:async()=>null,keys:async()=>[],set:async()=>{},delete:async()=>{}}
  const service=createService({host:{call:async()=>null},storage},run)
  const board=await service['board.load'](),detail=await service['task.detail']({id:'i1'})
  if(!afterPrd.length)assert.equal(detail.decision.status,'ready',detail.decision.note)
  return {board,detail}
}

for(const [entry,colorScheme,width] of [['editor','dark',1250],['index','light',385]]){
  test(entry+' · PRD filter reset does not block the Design decision or auto-send it',async t=>{
    const path=await realpath(await mkdtemp(join(tmpdir(),'sdd-refresh-')))
    t.after(()=>rm(path,{recursive:true,force:true}))
    await mkdir(join(path,'.vibe'))
    await writeFile(join(path,'.vibe','REQUIREMENTS.md'),'示例需求')
    const data=await fixture([],{path})
    const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
    t.after(()=>browser.close())
    const page=await browser.newPage({viewport:{width,height:816},colorScheme})
    await page.clock.install()
    const errors=[]
    page.setDefaultTimeout(4000)
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/^https?:/,r=>{errors.push('network request');return r.abort()})
    await page.addInitScript(data=>{
      window.snapshot=data
      window.unexpected=[]
      window.orca={document:{get:async()=>({})},plugin:{request:async(name,payload)=>{
        const {board,detail}=window.snapshot
        if(name==='board.load')return structuredClone(board)
        if(name==='task.detail'&&payload.id===detail.id)return structuredClone(detail)
        window.unexpected.push(name)
        throw Error('Unexpected request '+name)
      }}}
    },data)
    await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
    await page.locator('.titleLink').click()
    const question=page.locator('.activityList > #answer:last-child')
    assert.match(await question.innerText(),/可清空和重置；沿用现有数据权限/)
    assert.match(await question.innerText(),/是否进入下一节点 Design？/)
    const enter=question.getByRole('radio',{name:/进入 Design 节点/})
    const revise=question.getByRole('radio',{name:/先修改 PRD/})
    const submit=page.locator('[data-act="submitAnswers"]')
    assert(await enter.isVisible()&&await revise.isVisible())
    assert(await submit.isDisabled())
    await page.locator('[data-act="pickRecommended"]').click()
    assert(await enter.isChecked()&&await submit.isEnabled())
    await revise.click()
    assert(await revise.isChecked()&&!await enter.isChecked())
    await enter.click()
    assert(await enter.isChecked()&&!await revise.isChecked())
    assert.match(await page.locator('.flowSteps [data-step="1"]').innerText(),/未开始/)
    await t.test('30 秒同步补上工作树和产物，保留同一问题的选择和补充，不自动提交',async()=>{
      const linked=await fixture([],{path,visible:true})
      assert.notEqual(data.detail.decision.token,linked.detail.decision.token)
      assert(await page.locator('.drawerTools [data-act=chooseTree]').isVisible())
      const extra=question.locator('input[type=text]')
      await question.locator('summary').click()
      await extra.fill('保留我的补充')
      await extra.blur()
      await page.evaluate(next=>{window.snapshot=next},linked)
      await page.clock.fastForward(30000)
      await page.locator('.drawerTools [data-act=tree]').waitFor()
      assert.match(await page.locator('.feedTitle').textContent(),/示例项目/)
      assert.match(await page.locator('.drawerTools [data-act=tab]').textContent(),/产物 1/)
      assert(await enter.isChecked()&&!await revise.isChecked())
      assert.equal(await extra.inputValue(),'保留我的补充')
      assert.deepEqual(await page.evaluate(()=>window.unexpected),[])
    })
    const advance=async (steps,options)=>page.evaluate(async data=>{window.snapshot=data;await refresh(true)},await fixture(steps,options))
    await t.test('only the Design handoff completes PRD in both the flow and the activity',async()=>{
      const states=async i=>page.locator('.flowSteps [data-step="'+i+'"] .pill,.delivery[data-stage="'+i+'"] header .pill').allInnerTexts()
      assert.deepEqual(await states(0),['待确认','待确认'])
      await advance(['Design'])
      assert.deepEqual(await states(0),['已完成','已完成'])
      assert.deepEqual(await states(1),['进行中','进行中'])
    })
    await t.test('rework inherits prior progress, while links open the latest genuine delivery in its own round',async()=>{
      const states=()=>page.locator('.flowSteps .pill').allInnerTexts()
      const delivery=()=>page.locator('.delivery').evaluateAll(cards=>cards.map(c=>Number(c.dataset.stage)))
      const step=i=>page.locator('.flowSteps [data-step="'+i+'"]')
      const round=page.locator('#round')
      const back=page.locator('.drawer [data-act="previous"]')
      const openPrior=async(i,r)=>{
        assert.match(await step(i).getAttribute('title'),new RegExp('第 '+r+' 轮'))
        await step(i).click()
        assert.equal(await round.inputValue(),String(r))
        assert.equal(await step(i).getAttribute('aria-current'),'step')
        assert.equal(await page.locator('.delivery[data-stage="'+i+'"] .logButton').getAttribute('data-round'),String(r))
      }
      const reroute=['Design','TDD','CR','Design']
      await advance(reroute)
      assert.equal(await round.inputValue(),'2')
      assert.match(await page.locator('.flowLabel').innerText(),/本轮已派发 1 \/ 7/)
      assert.deepEqual(await states(),['已完成','进行中','未开始','未开始','未开始','未开始','未开始'])
      assert.deepEqual(await delivery(),[1])
      if(process.env.SDD_SHOTS)await page.screenshot({path:process.env.SDD_SHOTS+'/'+entry+'-rework.png'})
      await openPrior(0,1)
      assert.deepEqual(await states(),['已完成','已完成','已完成','已回复','未开始','未开始','未开始'])
      assert.deepEqual(await delivery(),[0,1,2,3])
      await back.click()
      assert.equal(await round.inputValue(),'2')
      assert.deepEqual(await delivery(),[1])
      await advance([...reroute,'TDD','CR','TDD'])
      assert.equal(await round.inputValue(),'3')
      assert.deepEqual(await states(),['已完成','已完成','进行中','未开始','未开始','未开始','未开始'])
      assert.deepEqual(await delivery(),[2])
      await openPrior(1,2)
      assert.deepEqual(await delivery(),[1,2,3])
      assert.deepEqual(await states(),['已完成','已完成','已完成','已回复','未开始','未开始','未开始'])
      await back.click()
      assert.equal(await round.inputValue(),'3')
      assert.deepEqual(await delivery(),[2])
    })
    await t.test('Merge stays replied until the item closes, then completes in both the flow and the activity',async()=>{
      const steps=['Design','TDD','CR','E2E','Knowledge','Merge']
      const states=()=>page.locator('.drawerMeta .pill,.flowSteps [data-step="6"] .pill,.delivery[data-stage="6"] header .pill').allInnerTexts()
      await advance(steps,{lastReplied:true})
      assert.deepEqual(await states(),['进行中','已回复','已回复'])
      await advance(steps,{lastReplied:true,status:'done'})
      assert.deepEqual(await states(),['已完成','已完成','已完成'])
      assert.deepEqual(await page.locator('.flowSteps .pill').allInnerTexts(),Array(7).fill('已完成'))
    })
    assert.deepEqual(await page.evaluate(()=>window.unexpected),[])
    assert.deepEqual(errors,[])
  })
}
