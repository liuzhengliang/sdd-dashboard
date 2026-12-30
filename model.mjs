import {treeName} from './platform.mjs'
// Only structural Orca events advance the workflow. A tree ID in an owner
// comment can identify an existing workspace, never an action or approval.
import {routeMail,time} from './evidence.mjs'
import {treeLinks as makeLinks} from './tree-links.mjs'
export const TEAM=['FeatureDev','PRD','Design','TDD','CR','E2E','Knowledge','Merge']
const STAGES=TEAM.slice(1)
const iconState={needs_you:'wait',working:'run',in_progress:'run',waiting:'hold',planned:'hold',done:'done',canceled:'cancel',cancelled:'cancel',blocked:'stop'}
const agentState={working:'run',blocked:'stop',permission:'wait',waiting:'wait',done:'done'}
export const short=(s='',n=280)=>String(s??'').length>n?String(s).slice(0,n)+'…':String(s??'')
const clean=t=>(t||'').replace(/^─+ From:[^\n]*?(?:─{3,}|$)\s*/,'').trim()
const eventKey=id=>String(id??'').replace(/^e(?=\d)/,'')
function records(events,route,standalone){
  const log=[],questions=new Map()
  for(const e of events){
    if(e.kind!=='commented'||!e.data)continue
    const {ask,requestId}=e.data,actor=e.actor?.kind
    const text=e.data.text?.trim()||ask?.context?.trim()||ask?.questions?.[0]?.prompt?.trim()||''
    const user=actor==='owner'||actor==='user'
    const answers=actor==='owner'?e.data.answers:undefined
    const at=time(e.at)
    // Owner answers stay beside the original question even after a re-dispatch.
    const ref=answers&&questions.get(eventKey(answers))
    const point=ref||standalone||route?.events.findLast(d=>d.at<=at)
    const i=point?.i??-1,r=point?.r||1
    if(ask&&e.id!=null&&actor==='bot')questions.set(eventKey(e.id),{i,r})
    log.push({i,r,user,actor,actorChatId:e.actor?.chatId,actorBotId:e.actor?.botId,
      text:short(text,4000),at,id:e.id,dispatch:false,...(ask!=null&&{ask}),
      ...(requestId!=null&&{requestId}),...(answers!=null&&{answers})})
  }
  return log
}

export function assemble(input){
  const {items,chats,trees,agents,events,bindings,treeLinks=makeLinks(items,trees,bindings,events)}=input
  const {routes,claimed,owners,dupes,byChat}=routeMail(input)
  const tasks=[]
  function make(owner,id,item=null){
    const route=routes.get(item?.number),chat=byChat.get(id)
    const single=owner!=='FeatureDev',a=agents.get(id)
    const shared=!!(dupes.has(id)||owners.get(id)>1||route?.shared||chat&&chat.bot!==owner)
    const standalone=single?{i:STAGES.indexOf(owner),r:1,chat:shared?'':id,startedAt:0,lastAt:0,
      failed:false,summary:'',dispatchIds:[],threadIds:[],verified:false}:null
    const nodes=standalone?[standalone]:route?.nodes||[]
    const latest=nodes.at(-1),at=latest?.i??-1,round=latest?.r||1
    const log=records(events.get(item?.number)||[],route,standalone)
    const historical=item&&id&&owners.get(id)===1&&!dupes.has(id)&&(!chat||item.chat?.gone)
    const wt=treeLinks.forItem(item,shared&&!historical,!shared)
    let state=item?iconState[item.status]||'hold':chat.closed?'done':a?.interrupted?'interrupted':agentState[a?.state]||'hold'
    if(standalone)standalone.state=state
    if(latest?.state==='interrupted'&&state==='run')state='interrupted'
    const question=item?.status==='needs_you'?item.question?.text:''
    const brief=question||item?.closeNote||item?.wait?.reason||log.at(-1)?.text||item?.description||
      (!item&&(chat?.lastSaid||clean(chat?.lastAsked)))||'暂无最新回复'
    const title=item?.title||short((chat?.title&&!chat.home?chat.title:'')||clean(chat?.lastAsked)||chat?.lastSaid||owner+' · 主对话',105)
    const t={id:item?'i'+item.number:'c'+id,number:item?.number||0,chatId:id||'',closed:!!chat?.closed,
      shared,owner,single:single?owner:'',title,at,round,state,phase:item?.status||a?.state||'',nodes,
      uncertain:!!route?.uncertain,...(route?.retained&&{retained:true}),...(route?.partial&&{partial:true,gapBots:route.gapBots,pendingRun:!!route.pendingRun}),updated:Math.max(time(item?.lastActivityAt||item?.updatedAt||chat?.lastActivityAt),
        latest?.lastAt||0,time(agents.get(latest?.chat)?.updatedAt)),start:time(item?.createdAt||chat?.lastActivityAt),
      brief:short(brief,300),...wt}
    tasks.push({t,log,question:short(question,12000),description:short(item?.description||'',2500),chat,route})
  }
  for(const item of items)make(item.owner.name,item.chat?.id,item)
  for(const c of chats){
    if(claimed.has(c.id)||owners.has(c.id)||dupes.has(c.id)||c.home&&!c.lastSaid&&!c.lastAsked)continue
    make(c.bot,c.id)
  }
  tasks.sort((a,b)=>b.t.updated-a.t.updated)
  return {tasks,orphans:unlinkedTrees(tasks,trees)}
}
export function unlinkedTrees(tasks,trees){
  const seen=new Set(tasks.map(x=>x.t.treeId))
  return trees.filter(w=>!seen.has(w.worktreeId)&&!w.botHome&&!w.isMainWorktree&&!w.isArchived&&TEAM.includes(w.bot)&&w.workspaceKind!=='folder')
    .map(w=>({id:'w'+Buffer.from(w.worktreeId).toString('base64url'),number:0,orphan:true,title:w.displayName||w.branch||w.path,owner:w.bot,single:w.bot==='FeatureDev'?'':w.bot,at:STAGES.indexOf(w.bot),state:'hold',nodes:[],round:1,updated:w.lastActivityAt||w.createdAt||0,repo:w.repo,branch:w.branch?.replace(/^refs\/heads\//,'')||'',treeId:w.worktreeId,path:w.path,slug:treeName(w.path),brief:'未关联到事项'}))
}
