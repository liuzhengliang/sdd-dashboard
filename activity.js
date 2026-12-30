'use strict';
// One scroll surface. The flow, task navigation and reply bar stay outside it.
function activityHeader(t,d){
 const showFiles=d.tab==='files'
 return `<header class="drhead">
  <div class="row drawTop">${navigation(true)}<div class="row drawerMeta"><span class="idt focusnumber">${num(t)}</span>${pill(t.state)}</div>
  <div class="row drawerTools">
   ${t.owner==='FeatureDev'&&(t.number||t.pendingRequirement)?`<button class="action diagnose" ${cmd('diagnose',t)} aria-label="诊断日志" title="诊断日志">${I('pulse',16)}<span>诊断</span></button>`:''}
   <button class="action" data-act="tab" data-val="${showFiles?'feed':'files'}">${I(showFiles?'history':'paper',15)}${showFiles?'动态':'产物'+(details?.files?.length?' '+details.files.length:'')}</button>
   ${treeAction(t,true)}${trash(t)}${tool('closeDrawer','close','关闭任务')}</div></div>
  <div class="feedTitle"><h2 id="taskname" class="cut" title="${esc(t.title)}">${esc(t.title)}</h2>${repoLine(t)}</div>
 </header>`
}
// Progress follows the selected round. Links point to real deliveries only.
const nodeFor=(t,i,r=t.round)=>t.nodes.find(n=>n.i===i&&n.r===r)
function stepProgress(t,i,r=t.round,record=nodeFor(t,i,r)){
 const done=!t.single&&(!t.uncertain||t.pendingRun||t.retained)&&t.nodes.some(n=>n.r===r&&n.i>i)
 const state=done?'done':record?.state||(t.uncertain&&r===t.round?'unknown':'idle')
 if(done&&!record)record=t.nodes.findLast(n=>n.r<r&&n.i===i)
 return {state,record}
}
function flowStrip(t,d,nodes){
 const rounds=[...new Set([...t.nodes.map(n=>n.r),t.round])].sort((a,b)=>b-a)
 const steps=route(t)
 const pending=(t.uncertain||t.partial)&&d.round===t.round
 const gap=t.gapBots?.length?t.gapBots.join('、')+' 记录待核实':'节点待核实'
 return `<section class="flowStrip">
 <div class="flowLabel"><strong>${t.single?'独立对话':'执行流程'}</strong>${t.single?'':`<span>${rounds.length>1?'本轮':''}已派发 ${nodes.length} / ${steps.length}</span>`}
 ${pending?`<button class="pendingNode" ${cmd('diagnose',t)} title="查看诊断日志">${esc(gap)} ${I('right',12)}</button>`:''}
 ${rounds.length>1?`<select id="round" aria-label="执行轮次">${rounds.map(r=>choice(r,'第 '+r+' 轮',d.round)).join('')}</select>`:''}
 <button data-act="latest" title="跳到本轮最后一条动态">最新动态 ${I('down',14)}</button></div>
 <nav class="flowSteps ${t.single?'solo':''}" aria-label="执行流程">${steps.map(i=>{
   const {state:s,record}=stepProgress(t,i,d.round,nodes.find(x=>x.i===i))
   const inherited=record&&record.r!==d.round
   const label=stages[i]+' · '+cn[i]+' · '+dataStatus[s][0]
   const hint=inherited?'，查看第 '+record.r+' 轮动态':s==='replied'?'，仅表示收到回复':s==='done'&&!record?'，暂无执行记录':''
   return `<button data-act="step" data-step="${i}" data-state="${s}" title="${label+hint}" aria-label="${label}${inherited?hint:record?'，跳到动态':''}" ${record?'data-round="'+record.r+'"':'disabled'}>
    <b>${I(stages[i],15)}${stages[i]}</b>${pill(s)}</button>`
 }).join('')}</nav></section>`
}
function activityFooter(t){
 if(t.startError)return '<footer class="feedFooter" role="alert"><span>'+I('notice',15)+' '+esc(t.startError)+'</span></footer>'
 const wait=t.state==='wait',chat=canChat(t)
 if(wait&&details.decision&&drawer.round===t.round)return decisionFooter(t,details.decision)
 if(wait&&details.decision&&drawer.round!==t.round)return `<footer class="feedFooter"><span>正在查看历史轮次</span><button class="action" data-act="currentRound">回到待确认问题 ${I('right',14)}</button></footer>`
 const title=wait?'去 Orca 确认':'原对话'
 const jump=`<button class="action ${wait?'prime':''}" ${cmd('original',t)} ${t.chatId?'':'disabled'} title="${title}">${I('chat',14)}${title}${I('out',13)}</button>`
 return `<footer class="feedFooter">${chat?`<div class="replyLine"><textarea rows="1" maxlength="3000" aria-label="继续当前对话" placeholder="回复 ${esc(t.owner)}…" id="chattext" ${sending?'disabled':''}>${esc(drafts[t.id]||'')}</textarea>
 <button class="action prime send" data-act="send" aria-label="发送消息" title="发送消息 · Shift + Enter 换行" ${!sending&&drafts[t.id]?.trim()?'':'disabled'}>${I('send',16)}</button></div>`:
 `<span>${wait?'请在原对话中确认，进度会自动更新。':t.shared?'共用对话，仅展示当前事项。':t.closed?'对话已关闭，可在 Orca 查看历史。':'请在原对话中处理。'}</span>`}${jump}</footer>`
}
function entryTime(at){
 return at?`<time title="${tickTime(at)}">${new Date(at).toDateString()===new Date().toDateString()?clock(at):tickTime(at)}</time>`:''
}
function logButton(t,n){
 const name=n?stages[n.i]:t.owner
 return `<button class="logButton" ${cmd('log',t)} ${n?'data-step="'+n.i+'" data-round="'+n.r+'"':''} aria-label="${esc(name)} 详细日志" title="查看公开回复、判断依据与工具状态">${I('list',15)}详细日志</button>`
}
function feedText(s){
 return esc(s).replace(/\x60([^\x60\n]+)\x60/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>')
}
// Preserve the public payload. A reply is evidence of communication only.
// The UI neither selects sentences nor infers acceptance from their wording.
function publicText(text,fold){
 if(!text)return ''
 const body='<div class="publicBody">'+feedText(text)+'</div>'
 if(text.length<=420&&text.split('\n').length<=6)return body
 return `<div class="longPublic"><details data-fold="${fold}"><summary><span>展开完整记录</span><span>收起记录</span>${I('down',13)}</summary></details>${body}</div>`
}
const workerLabels={run:'运行中',queued:'排队中',wait:'等待处理',stop:'执行失败',done:'已完成',cancel:'已取消',unknown:'待核实'}
function workerGroup(src,owner,fold){
 const list=src?.workers
 if(!list?.length)return ''
 const total=src.workerCount||list.length
 const items=list.map(w=>{
   const state=Object.hasOwn(workerLabels,w.state)?w.state:'unknown'
   const title=w.depth>1?'子 Worker':'Worker'
   const stamp=[w.startedAt&&tickTime(w.startedAt),w.endedAt&&tickTime(w.endedAt)].filter(Boolean).join(' → ')
   return `<li><div class="workerLine"><b>${title}</b><span class="workerStatus ${state}">${workerLabels[state]}</span>${w.replaced?'<small>已重试</small>':''}<time>${esc(stamp)}</time></div>
    <div class="workerRefs">派发 <code>${esc(w.dispatchId)}</code>　任务 <code>${esc(w.taskId)}</code>${w.parentId?'　上级 <code>'+esc(w.parentId)+'</code>':''}</div></li>`
 }).join('')
 const counts=Object.entries(workerLabels).flatMap(([k,label])=>{
   const size=list.filter(w=>w.state===k).length
   return size?[`<span class="workerStatus ${k}">${label}${total>1?' '+size:''}</span>`]:[]
 }).join('')
 const note=src.state==='review'?'等待 '+owner+' 验收':total>list.length?'显示最近 '+list.length+' 个':''
 return `<details class="workerGroup" data-fold="workers-${fold}"><summary>${I('branch',14)}<b>Worker${total>1?' · '+total:''}</b>${counts}${note?'<small>'+esc(note)+'</small>':''}${I('down',13)}</summary><ul>${items}</ul></details>`
}
function progressBlock(n){
 const progress=(n.progress||[]).filter(m=>m.text)
 if(!progress.length)return ''
 const last=progress.at(-1),key='progress-'+n.i+'-'+n.r
 return `<section class="publicProgress"><h4>公开进度 ${entryTime(last.at)}</h4>${publicText(last.text,key)}
  ${progress.length>1?`<details class="priorReplies" data-fold="${key}-earlier"><summary>此前进度 · ${progress.length-1} ${I('down',13)}</summary>
    ${progress.slice(0,-1).map(x=>`<div>${entryTime(x.at)}<div class="publicBody">${feedText(x.text)}</div></div>`).join('')}</details>`:''}</section>`
}
function replyBlock(n){
 const replies=(n.replies||[]).filter(x=>x.text)
 const last=replies.at(-1)
 const fold='reply-'+n.r+'-'+n.i
 if(!last){
   if(n.summary)return `<section class="publicReply"><h4>节点记录</h4>${publicText(n.summary,fold)}</section>`
   if(n.progress?.length||n.workers?.length)return ''
   return '<p class="mut">'+(n.state==='run'?'正在处理，收到回执后会在这里更新。':'暂未读到本轮回执。')+'</p>'
 }
 return `<section class="publicReply"><h4>最近回执</h4>${publicText(last.text,fold)}
 ${replies.length>1?`<details class="priorReplies" data-fold="${fold}-earlier"><summary>此前回复 · ${replies.length-1} ${I('down',13)}</summary>
 ${replies.slice(0,-1).map(x=>`<div>${entryTime(x.at)}<div class="publicBody">${feedText(x.text)}</div></div>`).join('')}</details>`:''}</section>`
}
const sameEvent=(id,reference)=>id!=null&&reference!=null&&String(id).replace(/^e(?=\d)/,'')===String(reference).replace(/^e(?=\d)/,'')
function decisionsFor(rows){
 const decisions=[]
 for(const e of rows.filter(x=>x.user&&x.answers)){
   const questions=rows.find(q=>sameEvent(q.id,e.answers))?.ask?.questions||[]
   const text=e.text||''
   const lines=text.split('\n')
   if(questions.length>1&&questions.length===lines.length&&lines.every((x,i)=>x.startsWith(questions[i].prompt+' → '))){
     for(const [i,q] of questions.entries())decisions.push([q.prompt,lines[i].slice((q.prompt+' → ').length)])
   }else decisions.push([questions.length===1?questions[0].prompt:'',text])
 }
 return decisions
}
function decisionBlock(pairs){
 if(!pairs.length)return ''
 return `<section class="decisions"><h4>Orca 原生答复</h4><dl>${pairs.map(([prompt,value])=>
  `<div><dt>${esc(prompt||'你的选择')}</dt><dd>${I('check',14)}<span>${esc(value)}</span></dd></div>`).join('')}</dl></section>`
}
function questionBlock(t,rows){
 if(t.state!=='wait')return ''
 if((details.history||[]).some(isCurrentReceipt))return ''
 if(details.decision)return decisionPanel(t,details.decision)
 const pending=rows.filter(x=>x.ask&&!rows.some(y=>sameEvent(x.id,y.answers))).at(-1)
 const ask=pending?.ask
 const question=details.question||pending?.text||t.brief
 return `<section class="pending" id="answer"><h4>${I('wait',15)}需要你确认</h4>
 ${ask?.questions?.length?`${ask.context?`<p>${feedText(ask.context)}</p>`:''}<ol>${ask.questions.map(q=>`<li><b>${esc(q.prompt)}</b>${q.multi?'（多选）':''}
 ${q.options.map(o=>`<div class="askChoice"><strong>${esc(o.label)}</strong>${o.detail?' · '+esc(o.detail):''}</div>`).join('')}</li>`).join('')}</ol>`:`<p>${feedText(question)}</p>`}</section>`
}
function conversationRows(records,t){
 return records.map(m=>`<div class="talkLine ${m.user?'isUser':''}"><div class="talkAuthor">${m.user?'你':face(t.owner,23)+' '+esc(t.owner)}${entryTime(m.at)}</div><div>${feedText(m.text)}</div></div>`).join('')
}
function stageFiles(t,n){
 if(n.r!==t.round||!files[n.i])return ''
 const attached=details.files.filter(file=>files[n.i].toLowerCase()===file.toLowerCase())
 return attached.length?`<div class="outputs"><b>产物</b>${attached.map(f=>`<button ${cmd('file',t)} data-file="${esc(f)}" title="预览当前工作树中的 ${esc(f)}">${I('paper',14)}${esc(f)}${I('right',13)}</button>`).join('')}</div>`:''
}
function stageCard(t,n,rows,discussion){
 const bot=stages[n.i],time=n.replies?.at(-1)?.at||n.lastAt||n.startedAt
 const comments=discussion.length?`<section class="stageComments"><h4>事项评论</h4>${coordinatorFeed(discussion,t,'comments-'+n.r+'-'+n.i)}</section>`:''
 return `<article class="delivery" data-stage="${n.i}" aria-label="${bot} 动态">
 <header><span class="whoIcon">${face(bot,26)}</span><strong>${bot}</strong><span class="roleName">${cn[n.i]}</span>${pill(n.state)}${entryTime(time)}${logButton(t,n)}</header>
 <div class="deliveryBody">
 ${stageFiles(t,n)}${workerGroup(n,bot,n.r+'-'+n.i)}${replyBlock(n)}${progressBlock(n)}${decisionBlock(decisionsFor(rows))}${historyPanels(n.i,n.r)}
 ${comments}</div></article>`
}
function earlierTalk(rows,t,fold){
 return rows.length>1?`<details class="subTalk" data-fold="${fold}"><summary>查看此前 ${rows.length-1} 条记录 ${I('down',13)}</summary>${conversationRows(rows.slice(0,-1),t)}</details>`:''
}
function coordinatorFeed(rows,t,fold){
 if(!rows.length)return ''
 const earlier=earlierTalk(rows,t,fold)
 const last=rows.at(-1)
 return `${earlier}<div class="talkLine ${last.user?'isUser':''}"><div class="talkAuthor">${last.user?'你':face(t.owner,23)+' '+esc(t.owner)}${entryTime(last.at)}</div>${publicText(last.text,fold+'-last')}</div>`
}
// Collapse consecutive coordinator messages together. User follow-ups,
// independent chats and the node's own replies keep their normal presentation.
function coordinatorTail(rows,t,round){
 if(t.single||t.owner!=='FeatureDev'||!t.number)return coordinatorFeed(rows,t,'coordinator')
 const parts=[]
 for(let start=0;start<rows.length;){
   let end=start+1
   if(rows[start].user){
     parts.push(conversationRows([rows[start]],t))
   }else{
     while(end<rows.length&&!rows[end].user)end++
     const group=rows.slice(start,end),last=group.at(-1)
     const key='summary-'+round+'-'+end+'-'+(last.at||0)
     parts.push(`<details class="coordinatorSummary" data-fold="${key}">
       <summary>${face(t.owner,22)}<strong>FeatureDev 总结</strong>${entryTime(last.at)}${I('down',14)}</summary>
       <div class="publicBody">${feedText(last.text)}</div>
       ${earlierTalk(group,t,key+'-earlier')}
     </details>`)
   }
   start=end
 }
 return parts.join('')
}
function roundNodes(t,d){
 return route(t).map(i=>nodeFor(t,i,d.round)).filter(Boolean)
 .map(n=>details.nodes.find(e=>e.i===n.i&&e.r===n.r)||n)
}
const atNode=(row,n)=>row.i===n.i&&row.r===n.r
function groupDiscussion(t,nodes,isLatest){
 const groups=new Map(nodes.map(n=>[n,[]])),last=[],first=[]
 // Untagged replies stay with their author even when they mention a Bot.
 for(const m of details.messages){
   if(!isLatest||decisionMessage(m.text))continue
   if(t.single&&!m.user&&nodes[0]?.progress?.some(p=>p.at===m.at&&p.text===m.text))continue
   const node=nodes.find(n=>atNode(m,n))
   if(node)groups.get(node).push(m)
   else last.push(m)
 }
 for(const e of details.log){
   if(e.ask||e.answers||e.dispatch||decisionMessage(e.text))continue
   const node=nodes.find(n=>atNode(e,n))
   if(node&&!(details.closedAt&&e.at>details.closedAt))groups.get(node).push(e)
   else if(e.r===drawer.round){
     if(!nodes.length||(e.at&&e.at<nodes[0].startedAt))first.push(e)
     else last.push(e)
   }
 }
 return {groups,last,first}
}
function activityPage(t,d){
 const nodes=roundNodes(t,d),latest=d.round===t.round
 const {groups,last,first}=groupDiscussion(t,nodes,latest)
 const current=latest&&!t.uncertain?nodes.find(n=>n.i===t.at):null
 const question=latest&&t.state==='wait'?questionBlock(t,details.log.filter(e=>current?atNode(e,current):e.r===d.round)):''
 const events=nodes.map(n=>{
   const rows=details.log.filter(e=>atNode(e,n))
   const transfer=t.single?'':`<div class="transfer">${I('arrow',14)}<span>${n.startedAt?'FeatureDev 已派发给 ':''}<b>${stages[n.i]}</b>${n.startedAt?'':' 的记录'}</span>${entryTime(n.startedAt)}</div>`
   return transfer+stageCard(t,n,rows,groups.get(n))
 }).join('')
 const nextRound=t.nodes.filter(n=>n.r>d.round).sort((a,b)=>a.r-b.r||a.i-b.i).at(0)
 const summary=latest&&details.closeNote?`<div class="finishNote">${I(t.state==='done'?'tick':'paper',18)}<div><strong>${t.state==='cancel'?'事项已取消':t.state==='done'?'事项已结束':'事项记录'}</strong>${publicText(details.closeNote,'closed')}</div>${entryTime(details.closedAt)}</div>`:''
 return flowStrip(t,d,nodes)+`<div class="activityScroll scroll" tabindex="0" role="region" aria-label="动态">
 <div class="activityList">
 <div class="feedStart">${face(t.owner,24)}<b>${esc(t.owner)}</b><span>${t.single?'独立对话':d.round>1?'第 '+d.round+' 轮动态':t.number?'接收需求':'对话动态'}</span>${entryTime(d.round>1?nodes.find(n=>n.r===d.round)?.startedAt:t.start)}${t.single?'':logButton(t,null)}</div>
 ${!t.single&&details.description&&d.round===1?`<details class="introInfo" data-fold="intro"><summary>需求信息 ${I('down',14)}</summary><p>${feedText(details.description)}</p></details>`:''}
 ${latest&&!t.single?workerGroup(details,t.owner,'owner'):''}
 ${coordinatorFeed(first,t,'opening')}${historyPanels(-1,d.round)}${decisionBlock(decisionsFor(details.log.filter(e=>e.i<0&&e.r===d.round)))}${events}
 ${nextRound?`<p class="returnInfo">${I('return',14)} 第 ${nextRound.r} 轮从 ${stages[nextRound.i]} 继续。可在顶部切换轮次。</p>`:''}
 ${coordinatorTail(last,t,d.round)}${summary}
 ${!first.length&&!events&&!last.length&&!question&&!details.question&&!summary?`<p class="mut">${esc(details.description||t.brief||'暂无动态')}</p>`:''}
 ${details.hasMore?'<p class="formnote">更早的事项记录可在 Orca 查看。</p>':''}
 ${question}
 </div></div>${activityFooter(t)}`
}
function activeStep(i){
 if(!drawer)return
 drawer.idx=i
 for(const btn of $$('.flowSteps button'))btn.setAttribute('aria-current',Number(btn.dataset.step)===i?'step':'false')
}
function jumpActivity(target){
 const pane=$('.activityScroll')
 if(!pane)return
 const question=$('#answer')||(target==='current'&&$('#currentReceipt'))
 const toQuestion=question&&['end','current'].includes(target)
 const stage=target==='current'?byId(drawer.id).at:target
 const card=toQuestion?question:typeof stage==='number'&&$('.delivery[data-stage="'+stage+'"]')
 if(card){
   pane.scrollTop+=card.getBoundingClientRect().top-pane.getBoundingClientRect().top-12
   const box=card.closest('.delivery')
   if(toQuestion||box){
    const idx=toQuestion?byId(drawer.id).at:Number(box.dataset.stage)
    pane.dataset.selectedTop=String(pane.scrollTop)
    pane.dataset.selectedStage=String(idx)
    activeStep(idx)
    if(box&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)
      box.animate?.([{backgroundColor:'var(--pale)'},{backgroundColor:'var(--paper)'}],{duration:600})
   }
 }else {
   delete pane.dataset.selectedStage
   pane.scrollTop=target==='top'?0:pane.scrollHeight
   if(target==='end'&&$('.delivery'))activeStep(Number($$('.delivery').at(-1).dataset.stage))
 }
}
function connectActivity(d){
 if($('#decisionForm'))syncChoices()
 const pane=$('.activityScroll'),cards=$$('.delivery')
 const track=()=>{
   if(!pane.isConnected||!cards.length)return
   if(pane.dataset.selectedStage&&Math.abs(Number(pane.dataset.selectedTop)-pane.scrollTop)<1){
     activeStep(Number(pane.dataset.selectedStage));return
   }
   delete pane.dataset.selectedStage
   const line=pane.getBoundingClientRect().top+Math.min(84,pane.clientHeight*.28)
   const card=(pane.scrollTop>0&&pane.scrollHeight-pane.scrollTop-pane.clientHeight<2?cards.at(-1):cards.filter(x=>x.getBoundingClientRect().top<=line).at(-1))||cards[0]
   activeStep(Number(card.dataset.stage))
 }
 pane.addEventListener('scroll',track,{passive:true})
 jumpActivity(d.target??'top')
 d.target=null
 track()
}
// Explain choices using published option descriptions, never generated rationales.
function optionDetails(rows){
 const chosen=[]
 for(const answer of rows.filter(x=>x.user&&x.answers)){
   const ask=rows.find(x=>sameEvent(x.id,answer.answers))?.ask
   if(!ask)continue
   const values=answer.text.split('\n').map(v=>v.split(' → ').at(-1).trim())
   for(const [i,q] of ask.questions.entries()){
     const value=ask.questions.length===values.length?values[i]:ask.questions.length===1?answer.text:''
     const picked=q.options?.filter(o=>o.detail&&(q.multi?value.split(/,\s*/).includes(o.label):o.label===value))||[]
     if(picked.length)chosen.push({at:answer.at,title:q.prompt,kind:'user',
       text:picked.map(o=>o.label+'  ·  '+o.detail).join('\n')})
   }
 }
 return chosen
}
function logEntry(e){
 const icon=e.kind==='user'?'chat':e.kind==='assistant'?'bulb':e.kind==='tool'?'flow':'arrow'
 return `<div class="record"><span>${I(icon,16)}</span><div><header><strong>${esc(e.title)}</strong>${entryTime(e.at)}</header><div class="recordText">${feedText(e.text)}</div></div></div>`
}
function executionEntries(list){
 let html=''
 for(let k=0;k<list.length;){
   const e=list[k]
   if(e.kind!=='tool'){html+=logEntry(e);k++;continue}
   let tail=k+1
   while(list[tail]?.kind==='tool')tail++
   const batch=list.slice(k,tail)
   const failed=batch.filter(x=>['failed','error','denied'].includes(x.state)).length
   html+=`<details class="toolGroup" ${batch.length<4?'open':''}><summary>${I('flow',15)}工具调用 · ${batch.length}
   ${failed?`<em>${failed} 条异常</em>`:''}<span class="cut">${esc([...new Set(batch.map(x=>x.title))].slice(0,5).join(' · '))}</span>${I('down',15)}</summary>
   <ol>${batch.map(x=>`<li><code>${esc(x.title)}</code>${entryTime(x.at)}<span class="${['failed','error','denied'].includes(x.state)?'bad':''}">${esc(x.text)}</span></li>`).join('')}</ol></details>`
   k=tail
 }
 return html
}
function filterLog(value){
 const dialog=$('.logModal')
 if(!dialog)return
 for(const group of dialog.querySelectorAll('[data-log-group]'))group.hidden=value!=='all'&&group.dataset.logGroup!==value
 for(const btn of dialog.querySelectorAll('[data-act="logFilter"]'))btn.setAttribute('aria-pressed',String(btn.dataset.val===value))
 $('.logScroll').scrollTop=0
}
async function openLog(t,i,r){
 const n=i===null?null:details.nodes.find(x=>x.i===i&&x.r===r)
 const bot=i===null?t.owner:stages[i],canOpen=i===null?t.chatId:n?.canOpen
 const origin=canOpen?`<button class="action" ${cmd('original',t)} ${i===null?'':'data-step="'+i+'" data-round="'+r+'"'}>原对话 ${I('out',14)}</button>`:''
 const rows=details.log.filter(x=>i===null||x.i===i&&x.r===r)
 const chosen=optionDetails(rows).concat(historyLog(i,r))
 const records=rows.map(x=>({at:x.at,kind:x.user?'user':'status',
    title:(i===null&&x.i>=0?stages[x.i]+' · ':'')+(x.answers?'你的决定':x.user?'你的消息':x.ask?'提请确认':x.dispatch?'交接说明':'事项评论'),text:x.text}))
 if((i===null||i===6&&r===t.round)&&details.closeNote)records.push({title:'结项记录',text:details.closeNote,at:details.closedAt,kind:'status'})
 records.sort((a,b)=>a.at-b.at)
 const saved=n?.replies||[]
 const workerSource=n||details
 const workerLog=workerGroup(workerSource,bot,'log')
 overlay('log',`<header class="logHeading">${face(bot,32)}<div class="grow"><h2 id="modalTitle">${esc(bot)} 执行日志</h2><div class="small mut cut">${num(t)} · ${i===null?'总控对话':'第 '+r+' 轮'} · ${esc(t.title)}</div></div>${origin}</header>
 <div id="logFilters"></div><div class="logScroll scroll"><div class="emptylist">${I('run',18,'spin')}正在读取 ${esc(bot)} 的公开记录…</div></div>`,'logModal')
 const host=$('.logScroll')
 let data
 try{data=await invoke('task.logs',{id:t.id,i,r})}catch(e){data={entries:[],note:tips(e)}}
 if(!host.isConnected||modal!=='log')return
 const entries=data.entries.length?data.entries:saved.map(x=>({...x,kind:'assistant',title:bot+' 回执'}))
 const messages=entries.filter(x=>x.kind==='assistant'||x.kind==='user'),tools=entries.filter(x=>x.kind==='tool')
 const filters=[['all','全部',null],['workers','Worker',workerSource.workerCount||workerSource.workers?.length||0],['responses','公开对话',messages.length],['decisions','决策',chosen.length],['tools','工具',tools.length],['item','事项',records.length]]
 $('#logFilters').innerHTML=filters.filter(x=>x[2]!==0).map(([k,l,c])=>`<button data-act="logFilter" data-val="${k}" aria-pressed="${k==='all'}" ${c===0?'disabled':''}>${l}${c===null?'':' '+c}</button>`).join('')
 const info=data.note||(!entries.length&&!records.length?'还没有公开记录。':'')
 host.innerHTML=`<p class="logInfo">这里展示 Bot 公开的判断依据和执行记录。工具仅显示 Orca 提供的名称和状态。${info?`<strong>${esc(info)}</strong>`:''}</p>
 ${workerLog?'<div data-log-group="workers">'+workerLog+'</div>':''}
 <div data-log-group="all">${executionEntries(entries)}</div>
 <div data-log-group="responses" hidden>${messages.map(logEntry).join('')}</div>
 <div data-log-group="decisions">${chosen.length?'<h3>你的选择与选项说明</h3>'+chosen.map(logEntry).join(''):''}</div>
 <div data-log-group="tools" hidden>${executionEntries(tools)}</div>
 <div data-log-group="item">${records.length?'<h3>事项记录</h3>'+records.map(logEntry).join(''):''}</div>`

}
