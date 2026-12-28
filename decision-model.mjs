import {TEAM} from './model.mjs'
import {safe} from './logs.mjs'

const eventId=id=>/^(?:e)?[1-9]\d*$/.test(String(id))?'e'+String(id).replace(/^e/,''):''
const singleLine=s=>typeof s==='string'?s.replace(/[\r\n\u2028\u2029]+/g,' ').trim():''
const botComment=(row,e)=>e?.actor==='bot'&&!e.user&&!e.answers&&!e.dispatch&&
  e.actorBotId===row.item.owner?.botId&&e.actorChatId===row.item.chat?.id

// These wording checks only affect the in-panel review step.
function actions(text){
  return String(text??'').normalize('NFKC').replace(/[\u200b-\u200f\ufeff*'"\x60]/g,'')
    .replace(/(?:不(?:会|要|用|需要|允许|得)?|未(?:曾|做)?|无需|禁止|没有|尚未|别|无|暂不|do not|don't|dont|without|never|no|not)\s*(?:执行|进行|再|直接|自动|额外|新|任何|远程|本地|to|a )*\s*(?:推送|提交|合并|删除|登录|授权|提升权限|权限|(?:git\s+)?(?:push(?:ing)?|commit|merge|delete)\b)/ig,' ')
}
export function sensitiveDecision(text){
  return /提交|合并|合入|写入主仓|回写|写回|授权|发布|上线|外发|上传|发送给|删除|(?:改|更新|新增|补充|写入|调整).{0,12}(?:文档|知识库)|\b(?:commit|merge|publish|deploy|release|delete|upload|write[- ]?back)\b/i.test(actions(text))
}

function decision(raw){
  const prompt=singleLine(raw?.prompt)
  if(!prompt||!Array.isArray(raw.options)||raw.options.length>8)return null
  const recommended=raw.recommended??-1
  if(!Number.isInteger(recommended)||recommended < -1||recommended>=raw.options.length)return null
  const labels=new Set(),options=[]
  for(const [index,o] of raw.options.entries()){
    const label=singleLine(o?.label)
    if(!label||labels.has(label))return null
    labels.add(label)
    options.push({label,detail:o.detail||'',recommended:index===recommended})
  }
  return {prompt,options,recommended,multi:raw.multi===true}
}

function fromEvent(row,e){
  const id=eventId(e?.id)
  if(!id||!botComment(row,e)||!Number.isInteger(e.i)||e.i< -1||e.i>=TEAM.length-1||
    !Number.isSafeInteger(e.r)||e.r<1)return null
  // The event is already sanitized by eventData. Never copy raw item text,
  // which can contain additional fields or differ on an older host.
  const context=e.ask?.context||''
  const raw=e.ask==null?[{prompt:e.text,options:[]}]:e.ask.questions
  if(!Array.isArray(raw)||!raw.length||raw.length>5)return null
  const questions=raw.map(decision)
  if(questions.includes(null)||new Set(questions.map(q=>q.prompt)).size!==questions.length)return null
  return {eventId:id,i:e.i,r:e.r,context,questions}
}

// The latest comment need not be the open ask: item.question points to the
// question event, while lastEventId usually points to a later STATUS event.
export function currentAsk(row){
  const {item,t,log=[]}=row
  const q=item?.question
  if(item?.status!=='needs_you'||!q||q.partiallyAnswered||t?.shared||
    t?.number!=null&&t.number!==item.number||t?.chatId&&t.chatId!==item.chat?.id)return null
  const target=eventId(q.eventId)
  if(!target)return null
  const text=safe(q.text).trim()
  const matches=log.filter(e=>eventId(e.id)===target)
  if(matches.length!==1)return null
  const e=matches[0],ask=fromEvent(row,e)
  if(!ask||item.waitingAsk&&eventId(item.waitingAsk)!==ask.eventId||
    t?.round!=null&&ask.r!==t.round||t?.at!=null&&ask.i!==t.at)return null
  if(log.slice(log.indexOf(e)+1).some(x=>x.ask||eventId(x.answers)===ask.eventId))return null
  if(!e.ask&&(q.decisions?.length||!text||text!==e.text||text.length>1800))return null
  if(q.decisions?.length&&q.decisions.length!==ask.questions.length)return null
  const prompts=ask.questions.map(q=>q.prompt)
  const labels=ask.questions.flatMap(q=>q.options.map(o=>o.label))
  const details=ask.questions.flatMap(q=>q.options.map(o=>o.detail))
  // Image questions need their original attachments. Wording never hides the form.
  const blockedReason=q.images?.length?'问题含图片，请到 Orca 原界面查看并确认。':''
  // The phase and question structure impose the review requirement. Wording
  // may add a precaution, never grant approval or exempt a later stage.
  const sensitive=ask.i>=5||ask.questions.some(q=>!q.options.length)||
    [...prompts,...labels,...details].some(sensitiveDecision)
  return {...ask,sensitive,...(blockedReason&&{blockedReason})}
}

export function decisionHeading(number,ask){
  return '【Dashboard 决策 #'+number+' · '+ask.eventId+' · 第'+ask.r+'轮 · '+TEAM[ask.i+1]+'】'
}
export function answerBlock(number,ask,lines){
  if(!Array.isArray(lines)||lines.length!==ask.questions.length||lines.some(s=>!singleLine(s)))
    throw new Error('请逐题填写答案。')
  return [decisionHeading(number,ask),...ask.questions.map((q,k)=>
    (k+1)+'. '+singleLine(q.prompt)+' → '+singleLine(lines[k]))].join('\n')
}

// A persisted selection is bound to the immutable question event, its stage
// and its ordered options. A changed label must never re-label an old choice.
export function decisionScope(item,ask){
  return [item.uid,item.owner?.botId,item.chat?.id,ask.eventId,ask.i,ask.r,ask.context,ask.questions]
}

function localChoices(ask,record){
  const choices=record.choices
  if(!Array.isArray(choices)||choices.length!==ask.questions.length)return null
  const pairs=[]
  for(const [k,q] of ask.questions.entries()){
    const selected=choices[k]?.selected,extra=choices[k]?.extra
    if(!Array.isArray(selected)||typeof extra!=='boolean'||(!extra&&!selected.length)||
       (!q.multi&&selected.length>1)||new Set(selected).size!==selected.length||
       selected.some(n=>!Number.isSafeInteger(n)||n<0||n>=q.options.length))return null
    const labels=selected.map(n=>q.options[n].label)
    if(extra)labels.push(labels.length?'另有补充，见原对话':'自填回答，见原对话')
    pairs.push([q.prompt,labels.join('、')])
  }
  return pairs
}

// Delivery and the item's subsequent activity are separate facts. An owner
// answer can differ from the local selection. A Bot comment proves neither.
function questionProgress(row,e,record){
  const {item,log}=row
  const id=eventId(e.id),current=eventId(item.question?.eventId)
  if(item.status==='needs_you'&&current===id){
    return item.version>record.version?'updated':'same'
  }
  if(log.slice(log.indexOf(e)+1).some(a=>a.actor==='owner'&&a.user&&
    !a.dispatch&&!a.ask&&eventId(a.answers)===id&&Number(eventId(a.id).slice(1))>Number(id.slice(1))))
    return 'answered'
  if(current&&current!==id)return 'replaced'
  if(item.status!=='needs_you')return 'closed'
  return 'unknown'
}

export function decisionHistory(row,records,hash){
  const {item,log=[],t}=row
  if(!item?.uid||!item.owner?.botId||!item.chat?.id||t?.shared||t?.uncertain||
     t?.number!==item.number||t?.chatId!==item.chat.id||!records)return []
  const byId=new Map()
  for(const e of log){
    const id=eventId(e.id)
    if(id&&Object.hasOwn(records,id))byId.set(id,byId.has(id)?null:e)
  }
  const history=[]
  for(const [id,e] of byId){
    const ask=fromEvent(row,e),record=records[id]
    if(!ask||!['sent','uncertain'].includes(record?.status)||!Number.isSafeInteger(record.at))continue
    // Old v1 receipts contain no option indexes. Preserve delivery only.
    const legacy=!record.scope&&!record.choices&&typeof record.digest==='string'
    if(!legacy&&(!Number.isSafeInteger(record.version)||record.version>item.version||
       record.scope!==hash(decisionScope(item,ask))))continue
    const pairs=legacy?[]:localChoices(ask,record)
    if(!pairs)continue
    history.push({i:ask.i,r:ask.r,eventId:id,at:record.at,pairs,status:record.status,
      selected:legacy?[]:record.choices.map(x=>x.selected),
      progress:questionProgress(row,e,record)})
  }
  return history.sort((a,b)=>a.at-b.at)
}
