import {setTimeout as sleep} from 'node:timers/promises'
import {lstat,realpath,stat} from 'node:fs/promises'
import {localPath} from './platform.mjs'

const title='SDD Dashboard · 发件箱'
const local=w=>(!w.hostId||w.hostId==='local')&&!w.sshConnectionId&&!w.remoteHostId
const problem=(code,message)=>Object.assign(Error(message),{code})
// Only for locating our own sender. Never apply these rules to opening,
// reading or deleting a user's project or worktree.
function key(p){
  if(typeof p!=='string')return ''
  p=p.replace(/^\\\\\?\\(?=[a-z]:[\\/])/i,'')
  if(!localPath(p)||p.split(/[\\/]/).some(s=>s==='.'||s==='..'))return ''
  const win=/^[a-z]:/i.test(p)
  if(win)return p.replaceAll('\\','/').replace(/\/+/g,'/').replace(/\/$/,'').toLowerCase()
  return p.replace(/\/$/,'')
}
export const boardPathMatches=(a,b)=>!!key(a)&&key(a)===key(b)
// A Windows alias may differ in case, but must identify the same physical
// directory. Don't resolve a symlink or a junction as a sender workspace.
export async function boardPhysical(file){
  const item=await lstat(file,{bigint:true})
  if(item.isSymbolicLink())return false
  const resolved=await realpath(file)
  if(!boardPathMatches(file,resolved))return false
  if(file===resolved)return true
  const target=await stat(resolved,{bigint:true})
  return item.dev===target.dev&&item.ino===target.ino
}
const absent=e=>['selector_not_found','worktree_not_found','workspace_not_found'].includes(e?.code)
const unavailable=()=>problem('sender_workspace_missing','Orca 未能提供看板专用工作区。请查看新建需求诊断。')
function select(rows,dir,source,trace,s){
  if(!Array.isArray(rows))throw problem('invalid_workspace_list','工作区列表不完整。')
  const expected=key(dir)
  const selected=[],related=[]
  for(const w of rows){
    if(!w)continue
    const p=key(w.path)
    const match=p&&p===expected
    const relation=match?(w.path===dir?'exact':'normalized'):p&&expected.startsWith(p+'/')?'parent':
      p&&p.endsWith('/.orca/sdd-dashboard')?'otherHome':''
    if(!relation&&!/sdd[- ]dashboard/i.test(w?.name||w?.path||''))continue
    const reason=!local(w)?'remote':w.isArchived?'archived':w.botHome?'botHome':!match?(relation||'differentPath'):'eligible'
    related.push({path:w.path,id:w.id||w.worktreeId,kind:w.kind,hostId:w.hostId??null,relation,reason})
    if(reason==='eligible')selected.push(w)
  }
  const snapshots=trace.record.workspaceSnapshots??=[]
  const snapshot={source,count:rows.length,related:related.slice(0,24),omitted:Math.max(0,related.length-24)}
  let i=snapshots.findIndex(x=>JSON.stringify(x)===JSON.stringify(snapshot))
  if(i<0)i=snapshots.push(snapshot)-1
  Object.assign(s,{snapshot:i,count:rows.length,matches:selected.length,localCount:rows.filter(r=>r&&local(r)).length})
  if(!selected.length&&related.some(r=>['exact','normalized'].includes(r.relation)&&['archived','botHome'].includes(r.reason)))
    throw problem('ineligible_workspace','看板目录已归档或属于 Bot，请先核对工作区。')
  if(selected.length>1)throw problem('ambiguous_workspace','发现多个同路径的本地看板工作区，请在 Orca 核对。')
  return selected[0]
}

export function createSender({host,run,dir,prepare,open,wait=sleep}){
  let handle
  async function resolve(trace){
    const {record,step}=trace
    record.workspacePath=dir
    if(!key(dir))throw problem('invalid_board_path','请使用本机用户目录打开看板。')
    const pauses=[0,160,350,700,1200,1800]
    let opened=false,registered=false,prepared=false,lastError
    for(let n=0;n<pauses.length;n++){
      if(n)await step('workspace.wait',()=>wait(pauses[n]),{delay:pauses[n]})
      if(Date.now()-record.at>25000)break
      const attempt=n+1
      const query=async(name,fn,field)=>step(name,async s=>{
        const result=await fn()
        s.truncated=!!result.truncated
        return select(result[field],dir,name,trace,s)
      },{attempt}).catch(e=>{
        if(['ambiguous_workspace','ineligible_workspace'].includes(e.code))throw e
        lastError=e
        return undefined
      })
      const folder=await query('workspace.list',()=>host('workspace.list'),'workspaces')
      let tree,repo
      const checked=new Set()
      async function probe(w,source){
        if(!w)return
        // Prefer the exact, local path. An opaque id is used only if the
        // local CLI confirms the same directory but cannot select it by path.
        const selectors=['path:'+dir]
        if(w.path!==dir&&boardPathMatches(w.path,dir))selectors.push('path:'+w.path)
        if(source==='worktree.list'&&typeof w.id==='string'&&w.id.includes('::')&&
          boardPathMatches(w.id.slice(w.id.indexOf('::')+2),dir))selectors.push('id:'+w.id)
        if(/^folder:[\w.-]+$/.test(w.id))selectors.push(w.id)
        for(const selector of selectors){
          if(checked.has(selector))continue
          checked.add(selector)
          const arg='--worktree='+selector
          try{
            const terminals=await step('terminal.list',async s=>{
              const r=await run(['terminal','list',arg])
              if(!Array.isArray(r?.terminals))throw problem('invalid_terminals','无法核对发件终端。')
              s.count=r.terminals.length
              s.truncated=!!r.truncated
              return r.terminals
            },{source,selector,attempt})
            record.workspace={source,id:w.id,path:w.path,selector,attempt}
            return {w,arg,terminals}
          }catch(e){if(!absent(e))throw e;lastError=e}
        }
      }
      const direct=await probe(folder,'workspace.list')
      if(direct)return direct
      // The host may return a parent, a truncated list, or have a stale view.
      // Ask the CLI independently before attempting to register anything.
      if(!prepared){
        await step('workspace.prepare',prepare)
        prepared=true
      }
      tree=await query('worktree.list',()=>run(['worktree','list','--limit','500']),'worktrees')
      const found=await probe(tree,'worktree.list')
      if(found)return found
      if(!folder&&!tree){
        let complete=false
        repo=await query('repo.list',async()=>{
          const r=await run(['repo','list'])
          complete=Array.isArray(r?.repos)&&!r.truncated
          return r
        },'repos')
        const registeredFolder=await probe(repo,'repo.list')
        if(registeredFolder)return registeredFolder
        if(!repo&&complete&&!registered){
          if(n===0)continue // let an in-flight editor registration finish
          // Opening a .sddboard can select an ancestor. Register only the
          // dashboard folder, never open a shell in that ancestor or the project.
          registered=true
          try{
            await step('repo.add',async s=>{
              const r=await run(['repo','add','--path',dir,'--kind','folder'])
              s.id=r?.repo?.id||r?.id
            },{attempt})
            continue
          }catch(e){lastError=e} // concurrent registration or older CLI: re-read
        }
        if(!repo&&!opened){
          opened=true
          try{await step('board.open',open,{attempt})}catch(e){lastError=e}
        }
      }
    }
    if(lastError&&!absent(lastError))throw lastError
    throw unavailable()
  }
  return async trace=>{
    const {w,arg,terminals}=await resolve(trace)
    if(Date.now()-trace.record.at>35000)throw problem('sender_timeout','发件准备超时，请重新提交。')
    const belongs=t=>local(t)&&!t.orphaned&&
      (t.worktreePath?boardPathMatches(t.worktreePath,dir):t.worktreeId===w.id)
    if(handle&&terminals.some(t=>t.handle===handle&&t.title===title&&belongs(t))){
      await trace.step('terminal.reuse',()=>handle,{handle})
      return handle
    }
    // Never adopt a terminal solely because it has a matching title.
    return trace.step('terminal.create',async s=>{
      const {terminal:t}=await run(['terminal','create',arg,'--title='+title])
      const idPath=typeof t?.worktreeId==='string'&&t.worktreeId.includes('::')?t.worktreeId.slice(t.worktreeId.indexOf('::')+2):''
      if(!t?.handle||!local(t)||t.orphaned||t.worktreePath&&!boardPathMatches(t.worktreePath,dir)||
         idPath&&!boardPathMatches(idPath,dir))
        throw problem('invalid_sender','未能核实看板专用发件终端。')
      s.handle=t.handle
      s.worktreeId=t.worktreeId
      handle=t.handle
      return handle
    })
  }
}
