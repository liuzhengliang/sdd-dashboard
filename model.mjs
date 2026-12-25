// Pure mapping of Orca's local item, chat and worktree records. No filesystem or write access.
export const TEAM = ['FeatureDev','PRD','Design','TDD','CR','E2E','Knowledge','Merge']
const STAGES = TEAM.slice(1)
const nameOf = name => TEAM.find(x => x.toLowerCase() === String(name).toLowerCase())
const step = name => STAGES.indexOf(nameOf(name))
const iconState = {needs_you:'wait',in_progress:'run',waiting:'hold',planned:'hold',done:'done',canceled:'cancel',cancelled:'cancel',blocked:'stop'}
const agentState = {working:'run',blocked:'stop',permission:'wait',waiting:'wait',done:'done'}
export const short = (s='',n=280) => String(s??'').length>n ? String(s).slice(0,n)+'…' : String(s??'')
const clean = t => (t||'').replace(/^─+ From:[^\n]*?(?:─{3,}|$)\s*/,'').trim()
const idRx = /[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}/i
const pathToken = '(\\/[^\\n，。；;（）【】\`<>|\\s]+)'
const pathRx = new RegExp('(?:工作树(?:路径)?|worktree(?: path)?|任务树)\\s*[:：=]\\s*[\`"]?'+pathToken,'ig')
const namedTree = /([\da-f-]{20,})::(\/[^\n，。；;（）【】\`<>|\s]+)/ig
const lastMatch = (s,rx) => [...s.matchAll(rx)].at(-1)
function binding(text,trees,projects,links,number){
  const explicit = lastMatch(text,namedTree)
  const saved = lastMatch(text,pathRx)?.[1]
  const savedId = explicit?.[0]
  const path = explicit?.[2] || saved
  const exact = trees.filter(w=>!w.botHome&&!w.isMainWorktree && (
    w.linkedItems?.some(l=>number && (l.number===number||l.itemNumber===number)) ||
    links?.some(l=>[l.ref,l.worktreeId,l.id,l.path].some(v=>v&&(v===w.worktreeId||v===w.path)))
  ))
  // Never match a leaf folder, branch, or title alone. Different projects can use the same one.
  const tree = exact.length===1 ? exact[0] : savedId ? trees.find(w=>w.worktreeId===savedId)
    : path ? trees.find(w=>w.path===path&&!w.isMainWorktree) : trees.find(w=>!w.botHome&&!w.isMainWorktree&&text.includes(w.worktreeId))
  const literal = tree?.path || path || ''
  const repoId = tree?.repoId || explicit?.[1] || text.match(/(?:repo(?:sitory)?\s*id|仓库\s*ID)\s*[:：=]?\s*([a-f\d-]{20,})/i)?.[1]
  const project = projects.find(p=>p.id===repoId) || (!repoId && projects.find(p=>p.path&&text.includes('主仓路径：'+p.path+'\n')))
  const base = text.match(/(?:基准分支(?:及起点提交)?|基于分支|base branch)\s*[:：=]?\s*[\x60"]?([^\s，。；;（）\x60"]+)/i)?.[1]||''
  const branch = tree?.branch?.replace(/^refs\/heads\//,'')||text.match(/任务分支\s*[:：=]\s*[\x60"]?([^\s，。；;（）\x60"]+)/)?.[1]||''
  return {treeId:tree?.worktreeId||'',path:literal,missing:Boolean(literal&&!tree),repo:tree?.repo||project?.name||literal.split('/').at(-2)||'未关联仓库',slug:literal.split('/').at(-1)||'未关联工作树',branch,base}
}
const dispatch = /(?:派发记录|已派发(?:给)?|派给|重新派发|已交给|交回)\s*[:：·]?\s*(?:bot[:：])?(PRD|Design|TDD|CR|E2E|Knowledge|Merge)\b/i
const starter = /^(?:【|[（(]|\[)?(?:已进入\s*|进入\s*|节点[：:]\s*|收到\s*)?(PRD|Design|TDD|CR|E2E|Knowledge|Merge)\b/i
const roundIn = str=>Number(str.match(/(?:轮次\s*[:：]?\s*|第\s*)(\d{1,3})(?:\s*轮)?/)?.[1]||0)
function recordedRound(str) {
  return /轮次\s*[:：]?\s*\d+|第\s*\d+\s*轮/.test(str) ? roundIn(str.replace(/第\s*\d+\s*(?![\d\s轮])/g,'')) : 0
}
function records(item, events, owner, children, chat){
  const single = owner!=='FeatureDev', nodes = [], log = []
  let at=single?step(owner):-1, round=1
  function visit(i,r){
    let n=nodes.find(n=>n.i===i&&n.r===r)
    if(!n) {n={i,r,chat:'',summary:'',state:'hold',failed:false};nodes.push(n)}
    return n
  }
  if(single) visit(at,1).chat=chat?.id || item?.chat?.id || ''
  for(const e of events){
    const text=e.kind==='commented'?e.data?.text?.trim():''
    if(!text) continue
    const user=e.actor?.kind==='owner'
    const dispatchName=text.match(dispatch)?.[1]
    const stage=dispatchName||(!user && text.match(starter)?.[1])
    const change=stage&&!single
    if(change){
      at=step(stage)
      const r=recordedRound(text.slice(dispatchName?text.search(dispatch):0).slice(0,46))
      if(r>0) round=Math.max(r,round)
    }
    if(at>=0) {
      let n=visit(at,round)
      const cid=text.match(/(?:chat(?:Id)?|聊天(?:\s*ID)?)\s*[:：=]\s*([a-f\d-]{36})/i)?.[1]
      if(cid&&idRx.test(cid))n.chat=cid
      if(!user && (change||single)&&!dispatchName && !/^(?:进入|已进入)|^(?:\w+) (?:聊天|chat)[:：]/i.test(text)){
        n.summary=short(text,640)
        if(/不通过|阻断|未通过|阻塞项待|中断后待/.test(text.slice(0,48)))n.failed=true
        if(/已通过|审查通过|已完成|已解决|回写完成|(?:轮次\d+\s*)?通过（/.test(text.slice(0,48)))n.failed=false
      }
    }
    log.push({i:at,r:round,user,text:short(text,4000),at:e.at,id:e.id})
  }
  // A child's chat is evidence of a handoff too, even if the coordinator hasn't logged it yet.
  for(const child of children){
    let i=step(child.bot)
    if(i<0)continue
    let n=nodes.find(n=>n.i===i&&n.chat===child.id)
    if(!n) n=visit(i,recordedRound(child.title)||1)
    n.chat=child.id
    if(!n.summary)n.summary=short(child.lastSaid,420)
    for(const s of nodes)if(s.i===i&&!s.chat)s.chat=child.id
    if(at<0||(!item?.question && child.state==='working'&&child.lastActivityAt>Number(item?.updatedAt||0))){
      at=i; round=Math.max(round,n.r)
    }
  }
  if(item?.status==='needs_you'&&!single){
    const stage=item.question?.text?.trim().match(starter)?.[1]
    if(stage){at=step(stage);visit(at,round)}
  }
  if(at<0&&!single&&nodes.length)at=nodes.at(-1).i
  return {at,round,log,nodes}
}
function plainChatTitle(chat){
  return short((chat.title&&!chat.home?chat.title:'')||clean(chat.lastAsked)||chat.lastSaid||chat.bot+' · 主对话',105)
}
export function assemble({items,chats,trees,projects,agents,events}){
  const tasks=[], taken=new Set(), byChat=new Map(), byId=new Map()
  for(const row of chats){
    const c={...row,state:agents.get(row.id)?.state}; byChat.set(row.id,c)
  }
  for(const item of items){
    const id=item.chat?.id
    if(id) {taken.add(id);byId.set(id,(byId.get(id)||0)+1)}
  }
  const children=new Map()
  for(const item of items.filter(item=>item.owner.name==='FeatureDev')){
    const related=[]
    for(const c of byChat.values()){
      if(c.bot==='FeatureDev')continue
      const m=c.title?.match(/^FeatureDev\s*[:：]\s*(?:事项\s*#?|#)\s*(\d+)\b/i)
      if(m&&Number(m[1])===item.number){taken.add(c.id);related.push(c)}
    }
    children.set(item.number,related)
  }
  function make(owner,chat,item=null) {
    const id=item?'i'+item.number:'c'+chat.id
    const chatId=item?.chat?.id||chat?.id||''
    const ev=events.get(item?.number)||[]
    const {at,round,nodes,log}=records(item,ev,owner,children.get(item?.number)||[],chat)
    for(const n of nodes) if(n.chat) taken.add(n.chat)
    const text=[item?.description,...log.map(x=>x.text),...(!item?[chat?.lastAsked,chat?.lastSaid]:[])].filter(Boolean).join('\n')
    const wt=binding(text,trees,projects,item?.links,item?.number)
    const state=item?iconState[item.status]||'hold':chat.closed?'done':agentState[chat.state]||'hold'
    const question=item?.status==='needs_you'?item.question?.text:''
    for(const n of nodes){
      const active=n.i===at&&n.r===round
      n.state=active?state:n.failed?'stop':'done'
      if(active&&n.failed&&state==='run')n.state='stop'
      if(!n.summary&&n.chat) n.summary=short(byChat.get(n.chat)?.lastSaid,480)
      if(n.chat&&byChat.get(n.chat)?.bot!==STAGES[n.i])n.chat=''
    }
    const total=byId.get(chatId)||0
    const last=log.at(-1)?.text
    const brief=question||item?.closeNote||item?.wait?.reason||last||(!item&&chat?.lastSaid)||item?.description||clean(chat?.lastAsked)||'暂无最新回复'
    const t={id,number:item?.number||0,chatId,closed:!!chat?.closed,shared:total>1,owner,single:owner==='FeatureDev'?'':owner,
      title:item?.title||plainChatTitle(chat),at,round,state,phase:item?.status||chat?.state||'',nodes,updated:Number(item?.lastActivityAt||item?.updatedAt||chat?.lastActivityAt||0),
      start:Number(item?.createdAt||chat?.lastActivityAt||0),brief:short(brief,300),...wt}
    tasks.push({t,log,question:short(question,12000),description:short(item?.description||'',2500),chat})
  }
  for(const item of items)make(item.owner.name,byChat.get(item.chat?.id),item)
  for(const chat of byChat.values()) {
    if(taken.has(chat.id)||chat.home&&!chat.lastSaid&&!chat.lastAsked)continue
    if(chat.bot!=='FeatureDev'&&/^FeatureDev[:：]\s*(?:事项\s*#?|#)\s*\d+/.test(chat.title||''))continue
    make(chat.bot,chat)
  }
  tasks.sort((a,b)=>b.t.updated-a.t.updated)
  return {tasks,orphans:unlinkedTrees(tasks,trees)}
}

export function unlinkedTrees(tasks,trees){
  const seen=new Set(tasks.map(x=>x.t.treeId))
  return trees.filter(w=>!seen.has(w.worktreeId)&&!w.botHome&&!w.isMainWorktree&&!w.isArchived&&TEAM.includes(w.bot)&&w.workspaceKind!=='folder')
    .map(w=>({id:'w'+Buffer.from(w.worktreeId).toString('base64url'),number:0,orphan:true,title:w.displayName||w.branch||w.path,owner:w.bot,single:w.bot==='FeatureDev'?'':w.bot,at:step(w.bot),state:'hold',nodes:[],round:1,updated:w.lastActivityAt||w.createdAt||0,repo:w.repo,branch:w.branch?.replace(/^refs\/heads\//,'')||'',treeId:w.worktreeId,path:w.path,slug:w.path.split('/').at(-1),brief:'未关联到事项'}))
}
