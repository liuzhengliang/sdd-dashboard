// A lamp describes the Bot's local chat sessions, never an item's workflow.
// Keep one observation per session. An equal-time disagreement is not idle.
import {time} from './evidence.mjs'
const signals={working:'run',permission:'wait',waiting:'wait',blocked:'stop',done:'idle',settled:'idle',interrupted:'interrupted'}
export function sessionStates(trees,chats){
  const agents=new Map()
  function observe(a){
    if(!a.id)return
    const old=agents.get(a.id)
    const at=time(a.updatedAt),prior=time(old?.updatedAt)
    if(!old||at>prior)agents.set(a.id,a)
    else if(at===prior&&(old.state!==a.state||!!old.interrupted!==!!a.interrupted))
      agents.set(a.id,{id:a.id,updatedAt:at,state:'unknown'})
  }
  for(const t of trees)for(const a of t.agents)observe(a)
  for(const c of chats){
    const turn=c.lastTurn
    if(!turn||c.closed||!time(turn.at)||!Object.hasOwn(signals,turn.state))continue
    const prev=agents.get(c.id)
    if(prev&&time(prev.updatedAt)>=time(turn.at))continue
    const state=turn.state==='settled'?(turn.outcome==='success'?'done':'unknown'):turn.state
    observe({id:c.id,state,updatedAt:turn.at,source:'lastTurn'})
  }
  return agents
}
export function botActivity(bots,chats,agents,errors=[],truncated=false){
  const seen=new Set(),ambiguous=new Set()
  for(const c of chats){
    if(seen.has(c.id))ambiguous.add(c.id)
    seen.add(c.id)
  }
  for(const bot of bots){
    const counts={}
    const add=s=>{counts[s]=(counts[s]||0)+1}
    const unavailable=errors.some(e=>e.scope==='bot chats'&&e.bot===bot.name)
    if(unavailable||truncated)add('unknown')
    for(const c of chats){
      if(c.bot!==bot.name||c.closed)continue
      if(ambiguous.has(c.id)||c.botId&&c.botId!==bot.id){add('unknown');continue}
      const a=agents.get(c.id)
      // Empty home chats have never started an agent.
      if(!a&&c.home&&!c.lastTurn&&!c.lastAsked&&!c.lastSaid)continue
      const signal=a?.interrupted?'interrupted':Object.hasOwn(signals,a?.state)?signals[a.state]:'unknown'
      add(signal)
    }
    bot.activity=bot.paused?'cancel':['run','wait','stop','interrupted','unknown'].find(k=>counts[k])||'idle'
    bot.sessions=counts
  }
}
