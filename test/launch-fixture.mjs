// Isolated in-memory Orca host. All filesystem writes go to a new temporary home.
import assert from 'node:assert/strict'
import {mkdtemp,realpath,mkdir,readFile,rm} from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'

export async function sandbox(t){
  const home=await realpath(await mkdtemp(path.join(os.tmpdir(),'board-launch-')))
  t.after(()=>rm(home,{recursive:true,force:true}))
  await mkdir(path.join(home,'Downloads'))
  const dir=path.join(home,'.orca','sdd-dashboard')
  const folder={id:'local-id::'+dir,hostId:'local',path:dir}
  const state={home,dir,folder,workspace:[folder],trees:[],repos:[],calls:[],sent:[],store:new Map(),chats:[],terminals:[],items:[],
    req:{project:'p',base:'main',text:'笔记列表按作者搜索'}}
  const host={call:async name=>{
    if(name==='project.list')return {projects:[{id:'p',name:'示例',path:home,kind:'git'}]}
    if(name==='workspace.list'){
      if(state.hostError)throw Error('host offline')
      return {workspaces:state.workspace}
    }
    throw Error(name)
  }}
  const storage={keys:async()=>[...state.store.keys()],get:async k=>structuredClone(state.store.get(k)),
    set:async(k,v)=>{if(state.storageError&&k.includes('launches'))throw Error('disk full')
      state.store.set(k,structuredClone(v))},delete:async k=>state.store.delete(k)}
  const run=async(args,body)=>{
    state.calls.push(args)
    const action=args.slice(0,2).join(' ')
    switch(action){
      case 'bot list':return {bots:TEAM.map((name,i)=>({name,id:'b'+i,paused:!i&&!!state.paused}))}
      case 'worktree ps':return {worktrees:[]}
      case 'bot item':return args[2]==='list'?{items:args[4]==='FeatureDev'?state.items:[]}:{item:state.items[0],events:[]}
      case 'bot chats':if(state.failAfter&&state.sent.length)throw Error('history missing')
        return {chats:args[3]==='FeatureDev'?state.chats:[]}
      case 'worktree list':return {worktrees:state.trees}
      case 'repo list':return {repos:state.repos}
      case 'repo add':
        assert.deepEqual(args,['repo','add','--path',dir,'--kind','folder'])
        if(state.noAdd)throw Error('old CLI')
        state.trees.push(folder)
        return {repo:{id:'local-id'}}
      case 'plugin list':return {plugins:[{name:'SDD Dashboard',status:'running',pluginKey:'local.sdd-dashboard'}]}
      case 'plugin open':if(state.openCreates)state.workspace.push(folder);return {}
      case 'terminal list':
        if(state.pathMissing&&args[2].includes('=path:'))throw Object.assign(Error('missing'),{code:'selector_not_found'})
        return {terminals:state.terminals}
      case 'terminal create':{
        assert(!args.some(x=>x.startsWith('--command')))
        assert(['--worktree=path:'+dir,'--worktree=id:'+folder.id].includes(args[2]))
        if(state.terminalError)throw Error('terminal offline')
        const terminal={worktreePath:dir,title:'SDD Dashboard · 发件箱',handle:'term_'+state.terminals.length,...state.badTerminal}
        state.terminals.push(terminal)
        return {terminal}
      }
      case 'orchestration send':{
        state.sent.push({args,body})
        if(state.sendError)throw Error('timeout')
        if(state.hold)await state.hold
        const chatId='new'+state.sent.length
        state.chats.push({id:chatId,home:false,closed:false,bot:'FeatureDev'})
        return state.indirect?{messageId:'msg_from'}:{chatId,messageId:'msg_'+chatId}
      }
      case 'orchestration inbox':return {messages:state.indirect?[{id:'msg_from',from_handle:'term_0',to_handle:'orca_session_id:new1',type:'handoff'}]:[]}
      case 'orchestration worker-list':return {workers:[]}
      case 'status':return {runtime:{appVersion:'test'}}
      default:throw Error('unexpected '+action)
    }
  }
  state.open=(factory=createService)=>factory({host,storage},run,home)
  state.api=state.open()
  state.send=(req=state.req)=>state.api['chat.create'](req)
  state.report=async (arg={})=>{
    const view=await state.api['diagnostics.inspect'](arg)
    const {file}=await state.api['diagnostics.export'](view)
    return JSON.parse(await readFile(file,'utf8'))
  }
  return state
}
