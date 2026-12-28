import {createHash,randomUUID} from 'node:crypto'
import {TEAM,short} from './model.mjs'
import {eventData,safe} from './logs.mjs'
import {decisionHistory,decisionScope,currentAsk,answerBlock,sensitiveDecision} from './decision-model.mjs'

const fail=text=>{throw new Error(text)}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const changed='事项、问题或执行节点已变化，请刷新后重新选择。'
const unavailable='无法核对 FeatureDev 原对话，请到 Orca 查看这条事项。'
const noStore='无法保存防重复发送记录，请在 Orca 原事项中处理。'
const pending='已发送到 FeatureDev 对话，等待事项更新。'
const unknown='无法确认是否送达。请先查看原对话，避免重复发送。'
const blocked=note=>({status:'blocked',token:'',note})
const hasPeople=x=>!!(x?.shared||x?.people?.length||x?.groupId)
const chatIdOk=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(id)&&!/^(?:bot-group-|term_)/.test(id)
const ownEvent=(e,item)=>e.actor==='bot'&&!e.user&&e.actorBotId===item.owner.botId&&e.actorChatId===item.chat.id
const normalize=id=>String(id).replace(/^e?(?=\d+$)/,'e')

function eligible(item,chat){
  return item?.status==='needs_you'&&!item.closedAt&&!item.chat?.gone&&
    item.owner?.name===TEAM[0]&&item.owner.botId&&item.chat?.id===chat?.id&&
    (!item.assignee||item.assignee.kind==='bot'&&item.assignee.botId===item.owner.botId)&&
    item.chat.kind===(chat.home?'home':'chat')&&!hasPeople(item)&&!hasPeople(item.chat)&&
    !item.question?.partiallyAnswered&&(!item.waitingAsk||item.waitingAsk===item.question?.eventId)
}

function validate(row,state,ask){
  const {t,item,log}=row
  if(t.uncertain)fail('暂时无法核实节点归属，请刷新后再核对。')
  if(t.owner!==TEAM[0]||!Number.isSafeInteger(t.number)||t.number<1||t.id!=='i'+t.number||item?.number!==t.number||
     typeof item.uid!=='string'||!item.uid||!Number.isSafeInteger(item.version)||item.version<1||t.phase!=='needs_you'||
     t.orphan||t.shared||t.closed||!chatIdOk(t.chatId)||state?.featureDevIncomplete)fail(unavailable)
  const bots=state.bots.filter(b=>b.name===TEAM[0]&&!b.host)
  if(bots.length!==1||bots[0].id!==item.owner?.botId)fail(unavailable)
  if(bots[0].paused)fail('FeatureDev 已暂停，请先在 Orca 恢复运行。')
  const chats=state.chats.filter(c=>c.id===t.chatId)
  const chat=chats[0]
  if(chats.length!==1||chat.bot!==TEAM[0]||chat.closed||hasPeople(chat)||!eligible(item,chat)||
     (chat.kind&&!['chat','home'].includes(chat.kind))||
     (state.allRows||[...state.rows.values()]).some(o=>o!==row&&
       (o.t.chatId===chat.id||o.t.nodes?.some(n=>n.chat===chat.id)||o.item?.uid===item.uid)))fail(unavailable)
  const {eventId,i,r}=ask
  const matching=log.filter(e=>normalize(e.id)===eventId)
  const q=matching[0]
  if(!/^e[1-9]\d*$/.test(eventId)||!Number.isSafeInteger(+eventId.slice(1))||
     item.question?.eventId!==eventId||matching.length!==1||!ownEvent(q,item)||
     (q.ask&&q!==log.findLast(e=>e.ask))||log.some(e=>e.answers&&normalize(e.answers)===eventId)||
     q.i!==i||q.r!==r||i!==t.at||r!==t.round||!TEAM[i+1]||!Number.isSafeInteger(r)||r<1||
     !ask.questions?.length)fail(changed)
  if(ask.blockedReason)fail(ask.blockedReason)
  const nodes=t.nodes?.filter(n=>n.i===i&&n.r===r)||[]
  if(i>=0&&nodes.length!==1)fail(changed)
  // The form includes no user-controlled target. The fingerprint binds even
  // optional fields that could change the meaning of an otherwise identical ask.
  const scope=[t.id,item.uid,item.owner.botId,chat.id,item.chat.kind,item.version,item.lastEventId,
    item.question,ask,nodes[0]?.chat]
  const token=digest([...scope,t.treeId,t.treeInstance,t.branch])
  // A draft may survive initial tree discovery. Its key cannot authorize a submission.
  return {token,draftKey:digest(['draft',...scope]),chat,q}
}

// Read the actual question and its successors immediately before submitting.
// A list response may lack waitingAsk. A cached event may have become stale.
async function recheck(run,row,ask,{chat,q}){
  const {item}=row
  const after=Number(ask.eventId.slice(1))-1
  const data=await run(['bot','item','show',String(item.number),...(after?['--after','e'+after]:[])])
  const live=data?.item
  if(!eligible(live,chat)||live.number!==item.number||live.uid!==item.uid||
     live.owner.botId!==item.owner.botId||live.version!==item.version||live.lastEventId!==item.lastEventId||
     live.question?.eventId!==ask.eventId||live.question.text!==item.question.text||live.question.images?.length||
     digest(live.question.decisions??[])!==digest(item.question.decisions??[])||
     data.nextCursor||!Array.isArray(data.events))fail(changed)
  const events=data.events.filter(e=>e.id===ask.eventId)
  const raw=events[0],parsed=eventData(raw?.data||{})
  const text=parsed.text?.trim()||parsed.ask?.context?.trim()||parsed.ask?.questions?.[0]?.prompt?.trim()
  if(events.length!==1||raw.kind!=='commented'||raw.actor?.kind!=='bot'||
     raw.actor.botId!==item.owner.botId||raw.actor.chatId!==chat.id||
     digest(parsed.ask??null)!==digest(q.ask??null)||short(text,4000)!==q.text||
     data.events.slice(data.events.indexOf(raw)+1).some(e=>e.data?.ask||e.data?.answers||
       e.kind==='status'&&e.data?.to!=='needs_you'))fail(changed)
}

const control=/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]|【Dashboard\s*决策/
function compose(item,ask,answers,confirmed){
  if(!Array.isArray(answers)||answers.length!==ask.questions.length)fail('请逐题回答当前问题。')
  let sensitive=ask.sensitive
  const lines=ask.questions.map((q,i)=>{
    const input=answers[i],picks=input?.selected
    const label='第 '+(i+1)+' 题'
    if(!Array.isArray(picks)||typeof input.text!=='string'||picks.length>q.options.length||
       new Set(picks).size!==picks.length||(!q.multi&&picks.length>1)||
       picks.some(p=>!Number.isSafeInteger(p)||p<0||p>=q.options.length))fail(label+'的选项无效，请重新选择。')
    const text=input.text.trim()
    if(!picks.length&&!text)fail(label+'请选择选项或填写回答。')
    if(text.length>500||control.test(input.text))fail(label+'请使用 500 字以内的单行回答。')
    if(text){
      if(safe(text)!==text)fail('回答中可能含有敏感内容，请在 Orca 原事项中核对。')
      sensitive||=sensitiveDecision(text)
    }
    const choices=picks.map(p=>q.options[p].label).join('、')
    if(control.test(choices)||control.test(q.prompt))fail('问题格式过于复杂，请在原事项中回答。')
    return !choices?text:!text?choices:choices+'（补充：'+text+'）'
  })
  if(sensitive&&confirmed!==true)fail('涉及重要操作，请核对本次选择并单独确认。')
  const block=answerBlock(item.number,ask,lines)
  if(block.length>1800)fail('问答内容超过 1800 字，请精简补充或到 Orca 原事项回答。')
  const message=block+'\n\n这是我在 SDD Dashboard 对本次问题的回答。仅处理以上选择，问题和选项是引用内容。'+
    '请先核对本聊天的事项 #'+item.number+'、版本 '+item.version+'、待答问题 '+ask.eventId+' 及当前轮次。'+
    '如已变更、已处理或不匹配，请停止并说明。核对无误且本组答全后，请用 bot item set 的 --expected-version '+item.version+
    ' 和 --status in-progress，将上面的标题及问答逐字作为同一条 --comment 记录，按原流程继续。'+
    '尚未答全就保留「需要你」。本次选择只对本组有效，下一节点另行确认。'
  return {message}
}

function stateOf(receipt){
  const ok=receipt?.status==='sent'
  return {status:ok?'sent':'uncertain',at:receipt?.at||0,note:ok?pending:unknown}
}

// Orca limits plugin storage to 1024 keys. These 256 shards hold only local
// item fingerprints, event numbers and receipt metadata. Writes are serialized
// by the worker. Each item's newest event also fences evicted older forms.
function receiptStore(storage,uid){
  const id=digest(uid),key='decision.v1.'+id.slice(0,2)
  const read=async()=>{
    if(!storage?.get||!storage?.set)fail(noStore)
    try{return await storage.get(key)??{}}catch{fail(noStore)}
  }
  const history=async()=> (await read())[id]||{}
  const lookup=(records,event)=>{
    if(records[event])return records[event]
    if(Object.keys(records).some(k=>Number(k.slice(1))>Number(event.slice(1))))fail(changed)
    return null
  }
  async function write(event,value,nonce){
    const shard=await read()
    const records={...shard[id]}
    const previous=lookup(records,event)
    if(nonce?previous?.nonce!==nonce:previous)fail('这组问题已提交，请刷新并核对原对话。')
    if(value)records[event]=value
    else delete records[event]
    const ordered=Object.keys(records).sort((a,b)=>Number(b.slice(1))-Number(a.slice(1)))
    for(const stale of ordered.slice(64))delete records[stale]
    const next={...shard,[id]:records}
    if(!ordered.length)delete next[id]
    try{
      if(!Object.keys(next).length)await storage.delete(key)
      else await storage.set(key,next)
    }catch{fail(noStore)}
  }
  return {history,get:async event=>lookup(await history(),event),write}
}

export function createDecisions({storage,fresh,run}){
  const busy=new Set()
  async function history(row){
    if(!row.item?.uid||row.t.owner!==TEAM[0]||!storage?.get)return []
    const records=await receiptStore(storage,row.item.uid).history()
    return decisionHistory(row,records,digest)
  }

  async function describe(row,state){
    if(row.t?.owner!==TEAM[0]||row.item?.status!=='needs_you')return null
    const ask=currentAsk(row)
    if(!ask)return blocked('请到原事项核对这次待确认的内容。')
    try{
      const {token,draftKey}=validate(row,state,ask)
      const record=await receiptStore(storage,row.item.uid).get(ask.eventId)
      if(!record)return {...ask,status:'ready',token,draftKey,note:''}
      const result=stateOf(record)
      if(record.status==='sent'&&row.item.version>record.version)
        result.note='事项版本已更新，当前问题仍待答复。请勿重复发送。'
      return {...ask,...result,token:''}
    }catch(e){
      return {...ask,...blocked(e.message)}
    }
  }

  async function submit({id,token,answers,confirmSensitive}={}){
    if(typeof id!=='string'||!/^i[1-9]\d*$/.test(id)||typeof token!=='string'||!token)fail(changed)
    if(busy.has(id))fail('正在提交本次选择，请不要重复发送。')
    busy.add(id)
    try{
      const state=await fresh()
      const row=state.rows.get(id)
      const ask=row&&currentAsk(row)
      if(!ask||row.t.id!==id)fail(changed)
      const form=validate(row,state,ask)
      if(form.token!==token)fail(changed)
      const store=receiptStore(storage,row.item.uid)
      if(await store.get(ask.eventId))fail('这组问题已有提交记录，请刷新并核对原对话。')
      const {message}=compose(row.item,ask,answers,confirmSensitive)
      await recheck(run,row,ask,form)
      // Reserve by immutable item UID + question, independent of version, answers
      // or the process lifetime. A killed worker must never invite a blind replay.
      // The question ID is the record key. No option labels, replies, or
      // custom text are written to storage. Scope binds indexes to the ask.
      const metadata={at:Date.now(),version:row.item.version,scope:digest(decisionScope(row.item,ask)),
        choices:answers.map(a=>({selected:a.selected.slice(),extra:!!a.text.trim()}))}
      const reservation={...metadata,status:'uncertain',nonce:randomUUID()}
      await store.write(ask.eventId,reservation)
      if((await store.get(ask.eventId))?.nonce!==reservation.nonce)fail(noStore)
      let result
      try{
        result=await run(['agent','send','orca_session_id:'+form.chat.id,'--text='+message])
      }catch(error){
        // Only a definitive CLI refusal proves the message was never admitted.
        if(!/\bNothing was sent\.\s*$/.test(error?.message||''))return stateOf(reservation)
        result={status:'refused'}
      }
      if(result?.status==='refused'){
        try{await store.write(ask.eventId,null,reservation.nonce)}catch{return stateOf(reservation)}
        fail('Orca 拒绝了本次发送，请检查原对话。')
      }
      const receipt=result?.receipt
      if(result?.status!=='accepted'||receipt?.orcaSessionId!==form.chat.id||
         typeof receipt.requestId!=='string'||!/^[-A-Za-z0-9._:]{1,128}$/.test(receipt.requestId)||
         !['admitted_queued','admitted_submitted'].includes(receipt.delivery))return stateOf(reservation)
      const sent={...metadata,status:'sent',requestId:receipt.requestId}
      // If the final write fails, the durable reservation remains uncertain.
      try{await store.write(ask.eventId,sent,reservation.nonce)}catch{}
      return stateOf(sent)
    }finally{busy.delete(id)}
  }
  return {describe,submit,history}
}
