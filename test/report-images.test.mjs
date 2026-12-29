import {test} from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {readReportImage} from '../report-images.mjs'

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=','base64')
async function fixture(t){
  const dir=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'sdd-images-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  const root=path.join(dir,'work'),vibe=path.join(root,'.vibe'),file=path.join(vibe,'SOLUTION.md')
  await fs.mkdir(vibe,{recursive:true})
  await fs.writeFile(file,'# 示例')
  return {dir,root,vibe,file,read:src=>readReportImage(root,file,src)}
}

test('预览使用报告的相对路径，兼容空格、中文及工作树内其他目录',async t=>{
  const {root,vibe,read}=await fixture(t)
  await fs.writeFile(path.join(vibe,'设计 图.PNG'),png)
  await fs.mkdir(path.join(root,'docs'))
  await fs.writeFile(path.join(root,'docs','图.png'),png)
  for(const src of ['./设计%20图.PNG','设计 图.PNG?raw=1','../docs/%E5%9B%BE.png#v1']){
    assert.deepEqual(await read(src),{dataUrl:'data:image/png;base64,'+png.toString('base64')})
  }
})

test('JPEG、GIF、WebP 按文件头和扩展名返回对应格式',async t=>{
  const {vibe,read}=await fixture(t)
  const jpeg=Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9','hex')
  const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')
  const webp=Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA','base64')
  for(const [ext,type,data] of [['JPG','jpeg',jpeg],['jpeg','jpeg',jpeg],['gif','gif',gif],['webp','webp',webp]]){
    const name='sample.'+ext
    await fs.writeFile(path.join(vibe,name),data)
    assert.deepEqual(await read(name),{dataUrl:'data:image/'+type+';base64,'+data.toString('base64')})
  }
})

test('阻止跨工作树、绝对路径、网络资源、隐藏目录和错误的报告路径',async t=>{
  const {dir,root,vibe,read}=await fixture(t)
  await fs.writeFile(path.join(dir,'x.png'),png)
  await fs.writeFile(path.join(vibe,'x.png'),png)
  for(const sub of ['.git','.ssh','node_modules','secrets']){
    await fs.mkdir(path.join(root,sub))
    await fs.writeFile(path.join(root,sub,'x.png'),png)
    await assert.rejects(read('../'+sub+'/x.png'))
  }
  for(const src of [null,{},'','../../x.png','..%2F..%2Fx.png','../../work/.vibe/x.png',
    path.join(vibe,'x.png'),'//example.com/x.png','https://example.com/x.png','file:///x.png',
    'data:image/png;base64,AA','C:\\x.png','%00x.png','%zz.png','%2f%2fexample.com/x.png']){
    await assert.rejects(read(src))
  }
  await assert.rejects(readReportImage(root,path.join(dir,'SOLUTION.md'),'x.png'))
})

test('拒绝软链、链接目录、硬链接、目录和超出 700 KiB 的图片',async t=>{
  const {dir,vibe,read}=await fixture(t)
  const outside=path.join(dir,'x.png')
  await fs.writeFile(outside,png)
  if(process.platform==='win32')await fs.link(outside,path.join(vibe,'link.png'))
  else await fs.symlink(outside,path.join(vibe,'link.png'))
  await fs.symlink(dir,path.join(vibe,'images'),process.platform==='win32'?'junction':'dir')
  await fs.link(outside,path.join(vibe,'hard.png'))
  await fs.mkdir(path.join(vibe,'folder.png'))
  for(const src of ['link.png','images/x.png','hard.png','folder.png'])await assert.rejects(read(src))
  const max=Buffer.alloc(700*1024)
  png.copy(max)
  await fs.writeFile(path.join(vibe,'huge.png'),max)
  assert(Buffer.byteLength(JSON.stringify(await read('huge.png')))<1024*1024)
  await fs.appendFile(path.join(vibe,'huge.png'),'X')
  await assert.rejects(read('huge.png'),/700 KiB/)
})

test('不显示伪装成图片的文件、SVG 或内容与扩展名不符的图片',async t=>{
  const {vibe,read}=await fixture(t)
  for(const [name,data] of [['bad.png','<svg onload="alert(1)"></svg>'],['bad.jpg',png],['raw.svg',png],['empty.webp','']]){
    await fs.writeFile(path.join(vibe,name),data)
    await assert.rejects(read(name))
  }
})
