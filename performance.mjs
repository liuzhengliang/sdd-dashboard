// Measure only work inside a board sync. Other requests may run concurrently
// (including sends), so never infer attribution from a global "loading" flag.
import {AsyncLocalStorage} from 'node:async_hooks'
import {performance} from 'node:perf_hooks'

const context=new AsyncLocalStorage()
const now=()=>performance.now()
const ms=n=>Math.round(n*10)/10
const key='diagnosis.performance.v1'
const labels={base:'Bot 和工作树列表',lists:'事项和聊天列表',history:'事项历史',mail:'编排消息',
  workers:'Worker 查询（并行）',assemble:'关联与节点判定',wait:'等待 Worker 收尾',
  local:'工作树核对与列表整理',logs:'诊断记录'}
const size=r=>['bots','worktrees','items','chats','events','messages','workers','entries','runs'].map(k=>r?.[k]?.length).find(Number.isInteger)
const active=()=>context.getStore()?.query
export function processStart(){const q=active();if(q)q.started=now()}
export function processEnd(bytes){
  const q=active()
  if(q?.started!=null){
    q.processMs=ms(now()-q.started)
    delete q.started
    q.bytes=bytes
  }
}
// Union, not sum. Four concurrent one-second CLI calls occupy one second.
function occupied(queries){
  let end=0,total=0
  for(const q of queries){
    const until=q.offsetMs+q.ms
    total+=Math.max(0,until-Math.max(end,q.offsetMs))
    end=Math.max(end,until)
  }
  return ms(total)
}
function describe(args){
  const [family,action,op]=args,bot=args.indexOf('--bot')
  const command=args.slice(0,family==='bot'&&action==='item'?3:2).join(' ')
  const target=bot>=0?args[bot+1]:op==='show'?args[3]:
    ['inbox','dispatch-show','run-show'].includes(action)?args[3]:action==='read'?op:''
  return {command,target:target||'',continued:args.includes('--cursor')||args.includes('--after')}
}
export function createProfiler(storage,run){
  let records=[],saveError='',pending
  const canStore=!!(storage?.get&&storage?.set)
  async function restore(){
    if(!canStore)return
    try{
      const saved=await storage.get(key)
      if(Array.isArray(saved))records=[...saved,...records].slice(-12)
    }catch(e){saveError=String(e.message||e)}
  }
  const ready=restore()
  function retain(sample){
    records.push(sample)
    records=records.slice(-12)
    // Never block board display on history maintenance. Keep recent individual
    // calls when full, retaining the older durations and counts separately.
    if(!canStore)return
    pending=(pending||ready).then(async()=>{
      const rows=records.map(r=>({...r}))
      for(const r of rows){
        if(Buffer.byteLength(JSON.stringify(rows))<100000)break
        if(r.queries?.length){
          r.omitted=(r.omitted||0)+r.queries.length
          r.queries=[]
        }
      }
      await storage.set(key,JSON.parse(JSON.stringify(rows)))
      saveError=''
    }).catch(e=>{saveError=String(e.message||e)})
  }
  async function query(args,...rest){
    const phase=context.getStore()
    if(!phase)return run(args,...rest)
    const start=now(),q={...describe(args),phase:phase.id,offsetMs:ms(start-phase.start)}
    phase.queries.push(q)
    try{
      const result=await context.run({query:q},()=>run(args,...rest))
      q.count=size(result)
      return result
    }catch(e){
      q.error={message:String(e?.message||e).slice(0,260),code:e?.code||''}
      throw e
    }finally{
      delete q.started
      q.ms=ms(now()-start)
    }
  }
  async function measure(force,load){
    const start=now(),at=Date.now(),phases=[],queries=[]
    const phase=async(id,fn)=>{
      const before=now(),p={id,label:labels[id],offsetMs:ms(before-start)}
      phases.push(p)
      try{return await context.run({id,start,queries},fn)}
      finally{p.ms=ms(now()-before)}
    }
    let result,error
    try{
      result=await load(force,phase)
      return result
    }catch(e){error=String(e?.message||e).slice(0,260);throw e}
    finally{
      const total=ms(now()-start)
      // A parallel request can still be pending if another one failed fast.
      const completed=queries.map(q=>Number.isFinite(q.ms)?q:{...q,started:undefined,
        pending:true,ms:ms(Math.max(0,total-q.offsetMs))})
      for(const p of phases){
        const calls=completed.filter(q=>q.phase===p.id)
        p.calls=calls.length
        p.cliBusyMs=occupied(calls)
        p.failed=calls.filter(q=>q.error).length
      }
      const slowest=[...completed].sort((a,b)=>b.ms-a.ms).slice(0,5)
      retain({at,updated:result?.updated||0,force,total,phases,calls:completed.length,cliBusyMs:occupied(completed),
        ...(error&&{error}),slowest,queries:completed.slice(0,1600),omitted:Math.max(0,completed.length-1600)})
    }
  }
  async function read(){
    await ready
    return {records:[...records],saveError}
  }
  // Only the rows from this sync may resolve IDs. A number can be reused
  // after a reset, so never relabel older timings using today's board.
  function associate(resolve){
    for(const q of context.getStore()?.queries||[]){
      const id=resolve(q.command,q.target)
      if(id)q.requirementId=id
    }
  }
  async function clear(){
    await (pending||ready)
    if(canStore)await storage.delete(key)
    records=[]
    saveError=''
  }
  return {query,measure,read,associate,clear}
}
