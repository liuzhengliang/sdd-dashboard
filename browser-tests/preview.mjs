// Uses a read-only Orca substitute. No local task data unless an explicit
// Markdown path is supplied via SDD_REPORT. Optional snapshots via SDD_SHOTS.
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {test} from 'node:test'
const {chromium}=createRequire(import.meta.url)('playwright')
const fence=code=>'~~~mermaid\n'+code+'\n~~~'
const sample=['sequenceDiagram\nparticipant A as 用户\nA->>B: 搜索','flowchart LR\nA[开始] --> B[结束]',
  'classDiagram\nAnimal <|-- Duck','stateDiagram-v2\n[*] --> A','erDiagram\nCUSTOMER ||--o{ ORDER : places'].map(fence).join('\n\n')
const extra=['# 预览','|A|B|\n|---|---|\n|1|2|','- **列表**','~~~js\nconst a="<script>"\n~~~',
  '<img src="https://example.invalid/track" onerror="window.leak=true">',
  '[链接](https://example.invalid/track)','![本机](a.png)','![外链](https://example.invalid/x.png)',
  fence('not-a-diagram <button data-act="remove">'),fence('flowchart TD\nA-->B')].join('\n\n')
const text=process.env.SDD_REPORT?readFileSync(process.env.SDD_REPORT,'utf8'):sample
const count=(text.match(/^(?:~~~|\x60\x60\x60)mermaid/gm)||[]).length
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

for(const [entry,skin,width,height] of [['editor','dark',1380,900],['index','light',440,805]]){
 test(entry+' renders '+count+' diagrams, zoom, source, theme change, safe images and invalid syntax',async t=>{
   const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
   t.after(()=>browser.close())
   const page=await browser.newPage({viewport:{width,height},colorScheme:skin})
   const snapshot=async name=>{if(process.env.SDD_SHOTS)await page.screenshot({path:process.env.SDD_SHOTS+'/'+entry+'-'+name+'.png'})}
   const errors=[]
   page.setDefaultTimeout(4500)
   page.on('pageerror',error=>errors.push(error.message))
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,180))})
   await page.route(/^https?:/,route=>{errors.push('network request');return route.abort()})
   await page.addInitScript(({text,extra,png})=>{
     window.orca={document:{get:async()=>({})},plugin:{request:async (name,data)=>{
       if(name==='board.load')return {tasks:[],orphans:[],projects:[],bots:[],warnings:[],updated:Date.now()}
       if(name==='report.read')return {text:data.file==='SOLUTION.md'?text:extra}
       if(name==='report.image'&&data.src==='a.png')return {dataUrl:png}
       throw Error('Unexpected request '+name)
     }}}
   },{text,extra,png})
   await page.goto(new URL('../'+entry+'.html',import.meta.url).href)
   const openFile=file=>page.evaluate(async file=>{
     details={files:['PRD.md','SOLUTION.md','TDD.md']}
     await openWork({id:'t1',number:1,title:'笔记列表支持按作者和标签筛选',repo:'示例笔记本',
       branch:'note-filters',path:'/workspaces/notebook/note-filters',treeId:'test'},file)
   },file)
   await openFile('SOLUTION.md')
   const cards=page.locator('.diagramCard')
   const first=cards.first()
   try{
    await page.waitForFunction(n=>document.querySelectorAll('.diagramCard[data-theme]').length===n,count)
    await first.evaluate(el=>el.scrollIntoView({block:'center'}))
    await page.waitForTimeout(240)
    await snapshot('report')
    assert.equal(await page.locator('.docpane').evaluate(el=>el.scrollWidth<=el.clientWidth+1),true)
    await first.locator('.diagramSource').click()
    assert.match(await first.locator('pre:visible').innerText(),/sequenceDiagram/)
    await first.locator('.diagramSource').click()
    await first.locator('img').click()
    const dialog=page.locator('.figureViewer')
    await dialog.waitFor()
    await snapshot('fit')
    const image=dialog.locator('img')
    const originalWidth=(await image.boundingBox()).width
    await dialog.locator('[data-zoom=in]').click()
    assert((await image.boundingBox()).width>originalWidth)
    await dialog.locator('[data-zoom=actual]').click()
    const scale=dialog.locator('[data-zoom=actual]')
    assert.equal(await scale.textContent(),'100%')
    await page.mouse.move(width/2,height/2)
    await page.mouse.wheel(0,-155)
    await page.waitForFunction(()=>document.querySelector('[data-zoom=actual]').textContent!=='100%')
    if(process.env.SDD_REPORT){
      const x=(await image.boundingBox()).x
      await page.mouse.down()
      await page.mouse.move(width/2+80,height/2+60,{steps:4})
      await page.mouse.up()
      assert((await image.boundingBox()).x>x)
    }
    await snapshot('zoom')
    await dialog.locator('[data-zoom=fit]').click()
    await page.evaluate(()=>applySkin(currentSkin()==='dark'?'light':'dark'))
    await page.waitForFunction(([skin,n])=>document.querySelectorAll('.diagramCard[data-theme="'+skin+'"]').length===n,[skin==='dark'?'light':'dark',count])
    assert.equal(await image.getAttribute('src'),await first.locator('img').getAttribute('src'))
    await page.keyboard.press('Escape')
    await dialog.waitFor({state:'detached'})
    assert(await first.isVisible())
    await openFile('PRD.md')
    await page.locator('.docImage img').waitFor()
    await page.locator('.diagramCard[data-failed] pre:visible').waitFor()
    assert.equal(await page.locator('.md a,.md [data-act],.md script').count(),0)
    assert.equal(await page.locator('.md table,.md li,.md pre code.language-js').count(),3)
    await page.locator('.diagramCard[data-theme] img').waitFor()
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.modal').count(),0)
    assert.deepEqual(errors,[])
   }catch(e){
    await snapshot('failed')
    console.log(errors,await page.locator('.docUnavailable,.diagramPending').allTextContents())
    throw e
   }
 })
}
