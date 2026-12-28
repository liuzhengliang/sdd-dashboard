import {promises as fs,constants} from 'node:fs'
import path from 'node:path'

// Base64 plus message overhead must stay below the 1 MiB Orca bridge limit.
const limit=700*1024
const invalid=()=>{throw Error('仅支持当前工作树内的普通 PNG、JPEG、GIF 或 WebP 图片。')}

// Resolve against the validated .vibe report, never against the process directory.
function imagePath(root,file,src){
  if(typeof root!=='string'||!path.isAbsolute(root)||typeof file!=='string'||
    path.dirname(file)!==path.join(root,'.vibe')||!/\.md$/i.test(file)||
    typeof src!=='string'||!src||src.length>2048)invalid()
  let rel
  try{rel=decodeURIComponent(src.split(/[?#]/,1)[0])}catch{invalid()}
  if(!rel||/^[\s/~]|[\\:\x00-\x1f\x7f]/.test(rel))invalid()
  const parts=['.vibe']
  for(const part of rel.split('/')){
    if(!part||part==='.')continue
    if(part==='..'){
      if(!parts.length)invalid()
      parts.pop()
      continue
    }
    if(part.startsWith('.')&&(parts.length||part!=='.vibe'))invalid()
    if(/^(?:node_modules|credentials?|secrets?)$/i.test(part))invalid()
    parts.push(part)
  }
  const target=path.join(root,...parts)
  const ext=path.extname(target).slice(1).toLowerCase()
  if(!/^(png|jpe?g|gif|webp)$/.test(ext))invalid()
  return {target,type:ext==='jpg'?'jpeg':ext}
}

function matches(bytes,type){
  if(bytes.length<20)return false
  const header=bytes.toString('latin1',0,16)
  switch(type){
    case 'png':return header.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')
    case 'jpeg':return header.startsWith('\xff\xd8\xff')&&bytes.at(-2)===255&&bytes.at(-1)===217
    case 'gif':return /^GIF8[79]a/.test(header)
    case 'webp':return /^RIFF[\s\S]{4}WEBPVP8[ LX]/.test(header)&&bytes.readUInt32LE(4)===bytes.length-8
  }
}

export async function readReportImage(root,file,src){
  const {target,type}=imagePath(root,file,src)
  const expected=await fs.lstat(target).catch(invalid)
  if(!expected.isFile()||expected.nlink!==1||(await fs.realpath(target).catch(()=>''))!==target)invalid()
  const handle=await fs.open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK).catch(invalid)
  try{
    const stat=await handle.stat()
    if(stat.ino!==expected.ino||stat.dev!==expected.dev||stat.nlink!==1)invalid()
    if(stat.size>limit)throw Error('仅预览不超过 700 KiB 的本地图片。')
    const bytes=Buffer.alloc(stat.size)
    const {bytesRead}=await handle.read(bytes,0,bytes.length,0)
    if(bytesRead!==stat.size||!matches(bytes,type))invalid()
    return {dataUrl:'data:image/'+type+';base64,'+bytes.toString('base64')}
  }finally{await handle.close()}
}
