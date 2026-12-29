// Isolated webview, no Orca or actual Bot, both platform keyboard conventions.
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import test from 'node:test'
const {chromium}=createRequire(import.meta.url)('playwright')

for(const [os,modifier,hint] of [['Windows','Control','Ctrl + K'],['macOS','Meta','⌘ K']]){
  test(os+' · 显示平台快捷键，新建和提交各执行一次',async t=>{
    const browser=await chromium.launch({executablePath:process.env.SDD_CHROME||undefined})
    t.after(()=>browser.close())
    const page=await browser.newPage({viewport:{width:1250,height:820},colorScheme:'dark'})
    page.setDefaultTimeout(4500)
    const errors=[]
    page.on('pageerror',e=>errors.push(e.message))
    await page.route(/^https?:/,r=>{errors.push('network');return r.abort()})
    await page.addInitScript(platform=>{
      Object.defineProperty(navigator,'userAgentData',{value:{platform}})
      Object.defineProperty(navigator,'platform',{value:platform==='Windows'?'Win32':'MacIntel'})
      const project={id:'p1',name:'示例笔记',base:'main',path:platform==='Windows'?'D:\\项目\\测试 work':'/example/测试 work'}
      window.sent=[]
      window.orca={document:{get:async()=>({})},plugin:{request:async (name,data)=>{
        if(name==='board.load')return {tasks:[],orphans:[],warnings:[],projects:[project],bots:[{name:'FeatureDev'}],updated:Date.now()}
        if(name==='chat.create'){window.sent.push(data);return {chatId:'sample'}}
        throw Error('Unexpected call '+name)
      }}}
    },os)
    await page.goto(new URL('../editor.html',import.meta.url).href)
    const badge=page.locator('#side .compose kbd')
    await badge.waitFor()
    assert.equal(await badge.innerText(),hint)
    assert(await badge.evaluate(el=>el.closest('button').scrollWidth<=el.closest('button').clientWidth+1))
    await page.keyboard.press(modifier+'+k')
    await page.locator('#newRepo').selectOption('p1')
    await page.locator('#first').fill('按作者筛选笔记')
    await page.keyboard.press(modifier+'+Enter')
    await page.waitForFunction(()=>window.sent.length>0)
    assert.deepEqual(await page.evaluate(()=>window.sent),[{text:'按作者筛选笔记',project:'p1',base:'main'}])
    assert.deepEqual(errors,[])
  })
}
