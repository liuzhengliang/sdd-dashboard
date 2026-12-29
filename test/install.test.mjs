import {test} from 'node:test'
import assert from 'node:assert/strict'
import {promises as fs} from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {pathToFileURL} from 'node:url'
import {createService,dashboardKey,prepareBoard} from '../worker.mjs'

async function temporaryHome(t){
  const home=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'sdd-test-home-')))
  t.after(()=>fs.rm(home,{force:true,recursive:true}))
  return home
}
const plugin=(key,status='running')=>({pluginKey:key,name:'SDD Dashboard',status})
for(const key of ['local.sdd-dashboard','demo-owner.sdd-dashboard']){
  test('首次打开和再次打开看板 · '+key,async t=>{
    const home=await temporaryHome(t),calls=[]
    const svc=createService({},async args=>{
      calls.push(args)
      if(args[1]==='list')return {plugins:[plugin(key),plugin('old.sdd-dashboard','disabled')]}
      assert.equal(args[1],'open')
    },home)
    assert.deepEqual(await fs.readdir(home),[])
    await svc['board.open']()
    const file=path.join(home,'.orca','sdd-dashboard','SDD Dashboard.sddboard')
    assert.deepEqual(JSON.parse(await fs.readFile(file,'utf8')),{})
    assert.deepEqual(calls,[['plugin','list'],['plugin','open',key,'--editor',file]])
    await fs.writeFile(file,'{"existing":true}')
    await svc['board.open']()
    assert.equal(await fs.readFile(file,'utf8'),'{"existing":true}')
  })
}
test('本地版和社区版共存时找到当前安装，不猜测归属不明的版本',async()=>{
  const run=async()=>({plugins:[plugin('local.sdd-dashboard'),plugin('publisher.sdd-dashboard')]})
  const url=pathToFileURL('/plugins/publisher.sdd-dashboard/hash/worker.mjs')
  assert.equal(await dashboardKey(run,url),'publisher.sdd-dashboard')
  await assert.rejects(()=>dashboardKey(run,pathToFileURL('/tmp/source/worker.mjs')),/多个/)
  await assert.rejects(()=>dashboardKey(async()=>({plugins:[plugin('publisher.other')]})),/找不到/)
})
test('拒绝链接入口，不能覆盖其他文件',async t=>{
  const home=await temporaryHome(t)
  const file=await prepareBoard(home)
  const victim=path.join(home,'other')
  await fs.writeFile(victim,'keep')
  await fs.unlink(file)
  if(process.platform==='win32')await fs.link(victim,file)
  else await fs.symlink(victim,file)
  await assert.rejects(()=>prepareBoard(home),/普通文件/)
  assert.equal(await fs.readFile(victim,'utf8'),'keep')
})
test('链接目录不能把看板入口写到其他地方',async t=>{
  const home=await temporaryHome(t)
  const other=path.join(home,'other')
  await fs.mkdir(other)
  await fs.symlink(other,path.join(home,'.orca'),process.platform==='win32'?'junction':'dir')
  await assert.rejects(()=>prepareBoard(home),/普通目录/)
  assert.deepEqual(await fs.readdir(other),[])
})
