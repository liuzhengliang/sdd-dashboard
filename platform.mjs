import path from 'node:path'
import os from 'node:os'
import {constants,promises as fs} from 'node:fs'

// Orca IDs stay opaque when sent back to the host. Only compare equivalent
// separators and drive letters; never guess a branch, repo or path from a title.
const drive=p=>typeof p==='string'&&/^[a-z]:[\\/]/i.test(p)
export function localPath(p){
  if(typeof p!=='string'||!p||p.includes('\0'))return false
  if(p.startsWith('/')&&!p.startsWith('//'))return true
  if(!drive(p))return false
  return !p.slice(3).split(/[\\/]/).some(s=>/[. ]$|[<>:"|?*\x00-\x1f]/.test(s)||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))
}
const pathKey=p=>drive(p)?p[0].toUpperCase()+p.slice(1).replaceAll('\\','/'):p
export const samePath=(a,b)=>!!a&&!!b&&pathKey(a)===pathKey(b)
// A case-only difference can block deletion, but cannot authorize it.
const conflictKey=p=>drive(p)?pathKey(p).toLowerCase():p
export const overlaps=(a,b)=>!!a&&!!b&&conflictKey(a)===conflictKey(b)
export const nested=(parent,child)=>!!parent&&!!child&&conflictKey(child).startsWith(conflictKey(parent).replace(/\/$/,'')+'/')
export const treeName=p=>drive(p)?path.win32.basename(p):path.posix.basename(p)
function referencesId(value,w){
  return typeof value==='string'&&value.startsWith(w.repoId+'::')&&samePath(value.slice(w.repoId.length+2),w.path)
}
export const treeIdentity=w=>!!w?.repoId&&localPath(w.path)&&referencesId(w.worktreeId,w)
export const linksTree=(item,w)=>item?.links?.some(link=>
  [link.ref,link.worktreeId,link.id,link.path].some(v=>samePath(v,w.path)||referencesId(v,w)))

export async function physical(p){
  if(!localPath(p)||(process.platform==='win32')!==drive(p))return false
  return samePath(await fs.realpath(p).catch(()=>''),p)
}

// Windows has no portable O_NOFOLLOW. Check the actual handle against the
// original file and recheck its canonical path before reading even one byte.
export async function openRegular(file){
  const invalid=()=>{throw Error('文件已变化或不是当前工作树内的普通文件。')}
  if(!await physical(file))invalid()
  const before=await fs.lstat(file,{bigint:true})
  if(!before.isFile()||before.nlink!==1n)invalid()
  const h=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW??0)|(constants.O_NONBLOCK??0))
  try{
    const after=await h.stat({bigint:true})
    if(!after.isFile()||after.nlink!==1n||before.ino!==after.ino||before.dev!==after.dev||!await physical(file))invalid()
    return h
  }catch(e){await h.close();throw e}
}

// Prefer the native launcher shipped with this Orca. Never run a GUI, .cmd,
// shell string, or a relative PATH entry from a project directory.
export function candidates(tool,{platform=process.platform,env=process.env,home=os.homedir(),
    resources=process.resourcesPath,execPath=process.execPath}={}){
  const win=platform==='win32', p=win?path.win32:path.posix
  const allowed=file=>localPath(file)&&drive(file)===win
  const files=new Set(),name=tool+(win?'.exe':'')
  const local=env.LOCALAPPDATA||p.join(home,'AppData','Local')
  const programDirs=[env.ProgramW6432,env.ProgramFiles,env['ProgramFiles(x86)']]
  if(win&&drive(home))programDirs.push(home.slice(0,2)+'\\Program Files')
  const add=(base,...tail)=>{
    if(!allowed(base))return
    const file=p.join(base,...tail)
    if(p.basename(file).toLowerCase()===name)files.add(file)
  }
  if(tool==='orca'){
    add(env.ORCA_CLI_COMMAND)
    add(env.ORCA_CLI_BIN_DIR,name)
    for(const r of [resources,env.ORCA_APP_RESOURCES_PATH])add(r,'bin',name)
    if(allowed(execPath)){
      const app=p.dirname(execPath)
      if(win)add(app,'resources','bin',name)
      else add(app,'..','Resources','bin',name)
      // A helper process may be nested inside the bundle.
      const match=win?execPath.match(/^(.+?\\resources)\\/i):execPath.match(/^(.+?\.app\/Contents)\//)
      if(match)add(match[1],...(win?[]:['Resources']),'bin',name)
    }
    if(win){
      for(const base of [p.join(local,'Programs'),...programDirs])
        add(base,'Orca','resources','bin',name)
    }else{
      add('/Applications/Orca.app/Contents/Resources/bin',name)
      add(home,'Applications','Orca.app','Contents','Resources','bin',name)
    }
  }else if(tool==='git'){
    if(win){
      for(const base of [...programDirs,p.join(local,'Programs')])
        for(const bin of ['cmd','bin'])add(base,'Git',bin,name)
    }else for(const base of ['/usr/bin','/opt/homebrew/bin','/usr/local/bin'])add(base,name)
  }else throw Error('未知命令。')
  for(const entry of (env.PATH||env.Path||'').split(p.delimiter)){
    const dir=entry.replace(/^"(.+)"$/,'$1')
    if(!allowed(dir))continue
    if(win&&tool==='orca')add(dir,'resources','bin',name)
    add(dir,name)
  }
  return [...files]
}

async function executable(file){
  try{
    if(!(await fs.stat(file)).isFile())return false
    await fs.access(file,constants.X_OK)
    if(process.platform==='win32'&&path.basename(file).toLowerCase()==='orca.exe'){
      // A PATH entry may point at the desktop app rather than resources/bin.
      const launcher=await fs.realpath(file)
      if((await fs.stat(path.join(path.dirname(launcher),'resources','app.asar')).catch(()=>null))?.isFile())return false
    }
    return true
  }catch{return false}
}
const resolved=new Map()
export async function command(tool){
  const cached=resolved.get(tool)
  if(cached&&await executable(cached))return cached
  for(const file of candidates(tool))if(await executable(file)){
    resolved.set(tool,file)
    return file
  }
  throw Error(tool==='git'?'找不到 Git，请安装 Git 并重新启动 Orca。':
    '找不到本机 Orca CLI。请在 Orca 设置 → 通用中启用命令行工具，再重启 Orca。')
}
