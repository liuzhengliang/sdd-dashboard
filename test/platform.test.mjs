import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import {candidates,localPath,treeIdentity,samePath,overlaps,nested,treeName} from '../platform.mjs'
import {treeLinks,validTree} from '../tree-links.mjs'
import {verifyCheckout} from '../cleanup.mjs'
import {unlinkedTrees} from '../model.mjs'
import {parseResponse} from '../worker.mjs'

const win={platform:'win32',home:'C:\\Users\\开发 者',execPath:'E:\\Orca 目录\\Orca.exe',
  resources:'E:\\Orca 目录\\resources',env:{ProgramFiles:'C:\\Program Files',LOCALAPPDATA:'C:\\Users\\开发 者\\AppData\\Local',
  Path:';"D:\\命令 行";.;relative;\\\\remote\\bin;C:\\bin;E:\\Bad\\..\\bin'}}
test('Windows 按当前 Orca 安装包、用户安装和 PATH 找原生命令',()=>{
  const list=candidates('orca',win)
  assert.equal(list[0],'E:\\Orca 目录\\resources\\bin\\orca.exe')
  assert(list.includes('C:\\Users\\开发 者\\AppData\\Local\\Programs\\Orca\\resources\\bin\\orca.exe'))
  assert(list.includes('C:\\Program Files\\Orca\\resources\\bin\\orca.exe'))
  assert(list.includes('D:\\命令 行\\orca.exe'))
  assert(!list.includes(win.execPath))
  assert(list.every(p=>/^[a-z]:\\/i.test(p)&&!p.includes('Bad')&&p.endsWith('orca.exe')))
  const alternate='D:\\custom\\bin\\orca.exe'
  assert.equal(candidates('orca',{...win,env:{ORCA_CLI_COMMAND:alternate}})[0],alternate)
  assert(!candidates('orca',{...win,env:{ORCA_CLI_COMMAND:'D:\\custom\\orca.cmd'}}).some(p=>p.endsWith('cmd')))
  const noEnv=candidates('orca',{...win,resources:null,env:{}})
  assert.equal(noEnv[0],list[0])
  assert(noEnv.includes(list.find(x=>x.includes('AppData'))))
})
test('Git for Windows 只选可执行文件，忽略相对路径和网络共享',()=>{
  const list=candidates('git',win)
  assert(list.includes('C:\\Program Files\\Git\\cmd\\git.exe'))
  assert(list.includes('D:\\命令 行\\git.exe'))
  assert(list.every(x=>/^[a-z]:\\.+\\git.exe$/i.test(x)))
  assert(!list.some(p=>p.includes('remote')||p.includes('relative')))
})
test('macOS 用户应用目录、非默认安装位置和系统 Git',()=>{
  const mac={platform:'darwin',home:'/example/用户',env:{PATH:'./bin::/opt/local/bin'},
    execPath:'/Volumes/Tools/Orca.app/Contents/MacOS/Orca',resources:null}
  const list=candidates('orca',mac)
  assert.equal(list[0],'/Volumes/Tools/Orca.app/Contents/Resources/bin/orca')
  assert(list.includes('/Applications/Orca.app/Contents/Resources/bin/orca'))
  assert(list.includes('/example/用户/Applications/Orca.app/Contents/Resources/bin/orca'))
  assert(list.includes('/opt/local/bin/orca'))
  assert(list.every(path.posix.isAbsolute))
  assert.equal(candidates('git',mac)[0],'/usr/bin/git')
})
test('Windows BOM 与 CRLF 的 JSON 回执保持内容和路径不变',()=>{
  const result={path:'D:\\目录\\测试 one'}
  assert.deepEqual(parseResponse([],null,'\uFEFF'+JSON.stringify({ok:true,result})+'\r\n'),result)
})

const root='D:\\我的项目\\临时 工作树',slash='d:/我的项目/临时 工作树'
const w={repoId:'repository',repo:'示例项目',path:root,worktreeId:'repository::'+root,workspaceKind:'git',isMainWorktree:false,
  botOwner:{how:'created',botId:'f'},worktreeInstanceId:'one',bot:'FeatureDev',createdAt:10,branch:'refs/heads/task/test'}
const item={owner:{name:'FeatureDev',botId:'f'},uid:'u1',number:1,chat:{id:'chat'},createdAt:20}
test('盘符和分隔符可以不同，保留原有工作树 ID 与文件名',()=>{
  assert(localPath(root)&&samePath(root,slash))
  assert.equal(treeName(root),'临时 工作树')
  assert.equal(treeName('/work/反\\斜杠'),'反\\斜杠')
  assert(treeIdentity({...w,worktreeId:'repository::'+slash}))
  assert(!treeIdentity({...w,worktreeId:'other::'+root}))
  assert(!treeIdentity({...w,worktreeId:'repository::C:/我的项目/临时 工作树'}))
  assert.equal(unlinkedTrees([], [w])[0].slug,'临时 工作树')
  for(const p of ['C:project','\\repo','\\\\server\\share','//server/share','C:\\repo\\..\\x',
    'C:\\repo\\nul.txt','D:\\repo\\dir.','C:\\repo\\file:alt','../../other','',null])
    assert(!localPath(p),String(p))
})
test('原生链接可使用 Windows 路径且不混淆同名的另一块盘',()=>{
  assert(validTree(w))
  const other={...w,path:root.replace('D:','C:'),worktreeId:w.worktreeId.replace('D:','C:')}
  const linked={...item,links:[{path:slash}]}
  const t=treeLinks([linked],[other,w]).forItem(linked,false)
  assert.equal(t.treeId,w.worktreeId)
  assert.equal(t.slug,'临时 工作树')
  assert.equal(t.treeProof,'linked')
  assert.equal(t.path,root)
  const ref={...item,links:[{worktreeId:'repository::'+slash}]}
  assert.equal(treeLinks([ref],[w]).forItem(ref,false).treeId,w.worktreeId)
  const conflict={...item,number:2,uid:'u2',links:[{ref:w.worktreeId}]}
  assert.equal(treeLinks([ref,conflict],[w]).forItem(ref,false).treeId,'')
})
for(const kind of ['made','commented']){
 test('Windows 事项 '+kind+' 只按完整 ID 找到原实例，拒绝子路径与重名',()=>{
  const tree={...w,createdAt:kind==='made'?10:25}
  const match=(text,actorId='chat')=>{
    const event={kind,at:kind==='made'?20:30,actor:{kind:'bot',botId:'f',chatId:actorId},data:{[kind==='made'?'description':'text']:text}}
    return treeLinks([item],[tree],new Map(),new Map([[1,[event]]])).forItem(item,false)
  }
  const t=match('工作树 ID：repository::'+slash+'，已派发。')
  assert.equal(t.treeId,w.worktreeId)
  assert.equal(t.treeProof,'comment')
  assert.equal(match(w.worktreeId).treeInstance,'one')
  for(const v of [root,'repository::C:/我的项目/临时 工作树',w.worktreeId+'\\nested',w.worktreeId+'/child',w.worktreeId+'-old'])
    assert.equal(match(v).treeId,'')
  assert.equal(match(w.worktreeId,'other').treeId,'')
 })
}

const main={path:'C:\\代码\\notebook'}
const record=(p,branch='task/test',extra='')=>'worktree '+p+'\0HEAD 123\0branch refs/heads/'+branch+extra+'\0\0'
const list=record('c:/代码/notebook','main')+record(slash)
test('Git for Windows 的工作树列表、中文路径、盘符和分支一致时通过',()=>{
  const ref=w.branch+'\r\n'
  assert.equal(verifyCheckout(list,ref,w,main)[0],'worktree '+slash)
  assert.doesNotThrow(()=>verifyCheckout(list+record(slash+'-other'),ref,w,main))
  assert(!samePath('C:\\Task','C:\\task'))
  assert(overlaps('C:\\Task','c:/task'))
  assert(nested('C:\\Task','c:/task/sub'))
  assert(!nested('C:\\Task','C:\\Task2'))
})
test('错误分支、被锁定、同名冲突、嵌套目录、主仓错配均阻止清理',()=>{
  const check=(data,branch=w.branch,repo=main)=>assert.throws(()=>verifyCheckout(data,branch,w,repo),/不一致/)
  check(list,'refs/heads/main')
  check(list.replace('task/test','task/test\0locked'))
  check(list+record(root))
  check(list+record(slash+'\\nested'))
  check(list.replace('d:/','e:/'))
  check(list,w.branch,{path:'E:\\代码\\notebook'})
})
