import {treeIdentity,treeName,linksTree} from './platform.mjs'
// A worktree path can be reused. Require the current instance as well as its
// project and workspace id, including immediately before opening an artifact.
import {hash,time} from './evidence.mjs'
export const instance=w=>w.worktreeInstanceId||w.identity?.instanceId||''
export const validTree=w=>w?.workspaceKind==='git'&&w.isMainWorktree===false&&!w.botHome&&!w.isArchived&&
  treeIdentity(w)&&!!instance(w)
const madeBy=(w,item)=>w.botOwner?.how==='created'&&!!item?.owner.botId&&
  w.botOwner.botId===item.owner.botId&&w.botOwner.originChatSessionId===item.chat?.id&&!!item.chat?.id
const explicit=(w,item)=>w.linkedItems?.some(l=>(l.number??l.itemNumber)===item.number&&(!l.uid||l.uid===item.uid))||
  linksTree(item,w)
const agrees=(w,item)=>!(w.bot&&w.bot!==item.owner.name)&&
  !(w.botOwner?.botId&&w.botOwner.botId!==item.owner.botId)&&
  !(w.botOwner?.originChatSessionId&&w.botOwner.originChatSessionId!==item.chat?.id)&&
  !w.linkedItems?.some(l=>(l.number??l.itemNumber)!==item.number||l.uid&&l.uid!==item.uid)

// Look up an existing Orca ID literally. Never take a path, branch or
// project name from prose. A suffix such as "-old" or "/src" is not a match.
function includesTreeId(text,id){
  // CLI output and Markdown may use different separators for the same full ID.
  if(/::[a-z]:[\\/]/i.test(id)){
    const slash=s=>s.replaceAll('\\','/').replace(/::[a-z]:\//gi,m=>m.toUpperCase())
    text=slash(text)
    id=slash(id)
  }
  const delimiter=/[\s`'"“”‘’【】《》()（）[\]{}<>，。；：、,;|*]/
  for(let at=text.indexOf(id);at!==-1;at=text.indexOf(id,at+1)){
    const end=at+id.length
    if(at&&!delimiter.test(text[at-1])&&!':='.includes(text[at-1]))continue
    if(end===text.length||delimiter.test(text[end])||text[end]==='.'&&(!text[end+1]||/\s/.test(text[end+1])))return true
  }
  return false
}
function itemTree(item,events,trees){
  if(!events?.length||!item.uid||item.owner.name!=='FeatureDev'||!item.owner.botId||!item.chat?.id||item.chat.gone)return
  const created=time(item.createdAt)
  const own=[]
  for(const e of events){
    if(e.actor?.kind!=='bot'||e.actor.botId!==item.owner.botId||e.actor.chatId!==item.chat.id)continue
    const text=e.kind==='made'?e.data?.description:e.kind==='commented'?e.data?.text:null
    if(typeof text==='string'&&text.includes('::'))own.push({text,at:time(e.at),made:e.kind==='made'})
  }
  if(!created||!own.length)return
  // A tree created first can be identified by its ID at item creation.
  // A later comment alone must not pick up an unrelated older checkout.
  let candidate
  for(const w of trees){
    const built=time(w.createdAt)
    if(!built||!validTree(w)||!agrees(w,item)||w.botOwner?.how!=='created'||w.botOwner.botId!==item.owner.botId)continue
    const refs=own.filter(e=>e.at>=built&&includesTreeId(e.text,w.worktreeId))
    if(!refs.length)continue
    if(candidate)return
    if(!refs.some(e=>e.made?built<=created:built>=created))return
    candidate=w
  }
  return candidate
}

export function treeLinks(items,trees,bindings=new Map(),events=new Map()){
  const matches=new Map(),claims=new Map(),byId=new Map()
  const mentions=new Map()
  for(const w of trees){
    if(byId.has(w.worktreeId))byId.set(w.worktreeId,null)
    else byId.set(w.worktreeId,w)
  }
  for(const item of items){
    const saved=bindings.get(item.number)
    const linked=trees.filter(w=>validTree(w)&&(explicit(w,item)||madeBy(w,item)))
    const ids=new Set([...linked.map(w=>w.worktreeId),...(saved?.id?[saved.id]:[])])
    for(const id of ids){
      const set=claims.get(id)||new Set()
      set.add(item.uid||item.number);claims.set(id,set)
    }
    // The 'comment' proof covers both kinds of item text. Neither grants removal.
    const fallback=!linked.length&&saved?.proof!=='confirmed'&&itemTree(item,events.get(item.number),trees)
    if(fallback)mentions.set(fallback.worktreeId,(mentions.get(fallback.worktreeId)||0)+1)
    matches.set(item.number,{saved,linked,fallback})
  }
  const allowed=(w,item)=>validTree(w)&&byId.get(w.worktreeId)===w&&agrees(w,item)&&
    ![...claims.get(w.worktreeId)||[]].some(u=>u!==(item.uid||item.number))
  function forItem(item,shared,allowComment=true){
    const {saved,linked,fallback}=matches.get(item?.number)||{}
    const selected=byId.get(saved?.id)
    // Conflicting evidence or a replacement checkout always needs a new decision.
    const chosen=saved?.proof==='confirmed'&&selected&&instance(selected)===saved.instance&&
      (!linked?.length||linked.includes(selected))
    const candidate=linked?.length===1?linked[0]:
      allowComment&&fallback&&mentions.get(fallback.worktreeId)===1?fallback:null
    const w=shared||!item?null:chosen?selected:candidate&&(!saved||
      saved.id===candidate.worktreeId&&saved.instance===instance(candidate))?candidate:null
    const tree=w&&allowed(w,item)?w:null
    return {treeId:tree?.worktreeId||'',treeInstance:tree?instance(tree):'',
      treeProof:tree?(chosen?'confirmed':tree===fallback?'comment':'linked'):'',treePending:!!item&&item.owner.name==='FeatureDev'&&!tree,
      path:tree?.path||'',missing:!!saved&&!selected&&!tree,repo:tree?.repo||'未关联项目',
      slug:tree?treeName(tree.path):'未关联工作树',branch:tree?.branch?.replace(/^refs\/heads\//,'')||'',base:''}
  }
  function selectable(w,item){
    const candidates=matches.get(item?.number)?.linked||[]
    return allowed(w,item)&&(!candidates.length||candidates.includes(w))
  }
  return {forItem,selectable}
}

export function treeService({fresh,store,physical,invalidate}){
  let saving=false
  const check=async id=>{
    const state=await fresh(),row=state.rows.get(id),item=row?.item,t=row?.t
    if(!store.canSave)throw Error('看板本地存储不可用，无法保存关联。')
    if(!item?.uid||!item.chat?.id||t.owner!=='FeatureDev'||t.shared||(t.treeId&&t.treeProof!=='comment')||state.incomplete)
      throw Error('事项或工作树信息不完整或已变化，请刷新后核对。')
    const list=state.trees.filter(w=>state.treeLinks.selectable(w,item)&&w.bot===t.owner&&
      (!t.treeId||w.worktreeId===t.treeId&&instance(w)===t.treeInstance))
    const trees=[]
    for(const w of list)if(await physical(w.path))trees.push({id:w.worktreeId,path:w.path,
      branch:w.branch?.replace(/^refs\/heads\//,'')||'',repo:w.repo||w.repoId,instance:instance(w)})
    trees.sort((a,b)=>a.path.localeCompare(b.path))
    return {item,trees,token:hash([item.uid,item.version,item.chat.id,trees])}
  }
  return {
    async options({id}){const {trees,token}=await check(id);return {trees,token}},
    async bind({id,treeId,instance,token}){
      if(saving)throw Error('关联正在保存，请勿重复提交。')
      saving=true
      try{
        const result=await check(id)
        if(!token||token!==result.token||!result.trees.some(x=>x.id===treeId&&x.instance===instance))
          throw Error('事项或工作树发生变化，请重新核对。')
        const record=await store.read(result.item)
        await store.write(result.item,{...record,tree:{id:treeId,instance,proof:'confirmed'}})
        invalidate()
        return {ok:true}
      }finally{saving=false}
    }
  }
}
