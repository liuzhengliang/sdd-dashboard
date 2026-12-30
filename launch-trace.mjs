import {randomUUID} from 'node:crypto'

// New requirements have no item yet. Keep a small separate journal, including
// failures, and link a successful attempt only by its confirmed chat ID.
const key='diagnosis.launches.v1'
const MAX=12, budget=96000
const size=x=>Buffer.byteLength(JSON.stringify(x))
const copy=x=>JSON.parse(JSON.stringify(x))
export const failure=e=>({code:String(e?.code||'').slice(0,80),message:String(e?.message||e).slice(0,700)})
export function beginAttempt(input){
  const {project,base,text}=input||{}
  const record={attemptId:randomUUID(),at:Date.now(),status:'preparing',
    projectId:typeof project==='string'?project.slice(0,500):'',base:typeof base==='string'?base.slice(0,140):'',
    subject:typeof text==='string'?Array.from(text.trim().replace(/\s+/g,' ')).slice(0,62).join(''):'',steps:[]}
  async function step(name,fn,details={}){
    const s={name,at:Date.now(),...details}
    record.steps.push(s)
    try{
      const value=await fn(s)
      s.ok=true
      return value
    }catch(e){s.ok=false;s.error=failure(e);throw e}
    finally{s.ms=Date.now()-s.at}
  }
  return {record,step}
}

function limit(rows){
  rows=rows.slice(0,MAX)
  while(rows.length>1&&size(rows)>budget)rows.pop()
  if(rows.length&&size(rows)>budget){
    const x=rows[0]
    rows=[{...x,compact:true,workspaceSnapshots:undefined,steps:x.steps.map(({name,at,ms,ok,error})=>({name,at,ms,ok,error}))}]
    if(size(rows)>budget)rows=[{attemptId:x.attemptId,at:x.at,status:x.status,chatId:x.chatId,compact:true,steps:[]}]
  }
  return rows
}

export function launchHistory(storage){
  const persist=storage?.get&&storage?.set&&storage?.delete
  let rows=[],issue=null,serial=Promise.resolve()
  const queue=fn=>{
    const job=serial.then(fn)
    serial=job.catch(e=>{issue=failure(e)})
    return job
  }
  if(persist)queue(async()=>{
    const value=await storage.get(key)
    if(Array.isArray(value))rows=limit(value.filter(x=>x&&typeof x.attemptId==='string'&&Array.isArray(x.steps)))
  })
  async function write(){
    if(!persist)return
    if(rows.length)await storage.set(key,copy(rows))
    else await storage.delete(key)
    issue=null
  }
  // Never convert a storage outage into a failed handoff.
  function save(record){
    const snapshot=copy(record)
    return queue(async()=>{
      rows=limit([snapshot,...rows.filter(x=>x.attemptId!==snapshot.attemptId)].sort((a,b)=>b.at-a.at))
      await write()
    }).catch(()=>{})
  }
  async function read(chatId){
    await serial
    return {launchAttempts:copy(chatId===undefined?rows:rows.filter(r=>chatId&&r.chatId===chatId)),
      ...(issue&&{launchStorageError:issue})}
  }
  function clear(chatId){
    return queue(async()=>{
      const next=chatId?rows.filter(r=>r.chatId!==chatId):[]
      if(chatId&&next.length===rows.length)return
      rows=next
      await write()
    })
  }
  return {save,read,clear}
}
