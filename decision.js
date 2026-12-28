'use strict'
// Unsubmitted choices only live in this frame.
const decisionDrafts=new Map()
let decisionBusy=false,decisionTimer,decisionReview=null,decisionWatch=0
const editingDecision=()=>!!document.activeElement?.matches('#decisionForm input[type="text"]')
const hasChoice=a=>!!(a.selected.length||a.text.trim())
const suggested=q=>Number.isInteger(q.recommended)&&q.options[q.recommended]?q.recommended:q.options.findIndex(o=>o.recommended)
function keepDraftOnLink(before,after,prev,next){
 if(!before?.treePending||before.treeId||before.missing||!after?.treeId||!['linked','comment'].includes(after.treeProof))return
 if(prev?.status!=='ready'||next?.status!=='ready'||!prev.draftKey||prev.draftKey!==next.draftKey)return
 const lines=decisionDrafts.get(prev.token)
 if(!lines||prev.token===next.token)return
 decisionDrafts.delete(prev.token)
 decisionDrafts.set(next.token,lines)
}
function formDraft(d){
 let lines=decisionDrafts.get(d.token)
 if(!lines){
   if(decisionDrafts.size>=24)decisionDrafts.delete(decisionDrafts.keys().next().value)
   lines=d.questions.map(()=>({selected:[],text:''}))
   decisionDrafts.set(d.token,lines)
 }
 return lines
}
function liveDecision(){
 const d=details?.decision
 if(!drawer||!d||d.status!=='ready'||drawer.tab!=='feed'||drawer.id!==details.id)return null
 const t=byId(drawer.id)
 if(t?.state!=='wait'||drawer.round!==t.round||!$('#decisionForm'))return null
 return d
}
function displayDecision(q,a){
 const labels=a.selected.map(k=>q.options[k]?.label).filter(Boolean).join('、')
 const text=a.text.trim()
 return labels&&text?labels+'（补充：'+text+'）':labels||text
}
function decisionField(d,q,k,line){
 const title='第 '+(k+1)+' 题'
 const choices=q.options.map((o,j)=>{
   const recommended=suggested(q)===j
   const label=recommended?o.label.replace(/\s*[（(](?:建议|推荐|recommended)[)）]\s*$/i,''):o.label
   return `<label class="choiceRow"><input type="${q.multi?'checkbox':'radio'}" name="pick-${k}" value="${j}" ${line.selected.includes(j)?'checked':''}>
   <span><strong>${esc(label||o.label)}</strong>${recommended?'<em>推荐</em>':''}${o.detail?`<small>${esc(o.detail)}</small>`:''}</span></label>`
 }).join('')
 const text=`<input type="text" maxlength="500" autocomplete="off" aria-label="${title}自填回答" placeholder="${choices?'填写其他回答，或补充所选项':'填写你的回答'}" value="${esc(line.text)}">`
 return `<fieldset class="answerField" data-k="${k}" aria-labelledby="q-${k}">
   <div class="askTitle"><span class="itemNo">${k+1}</span><strong id="q-${k}">${esc(q.prompt)}</strong>${q.multi?'<em>多选</em>':''}
   <button class="clearPick" data-act="clearChoice" data-val="${k}" title="清空本题" aria-label="清空${title}" ${hasChoice(line)?'':'hidden'}>清空</button></div>
   <div class="answerOptions">${choices}${choices?`<details data-fold="fill-${k}" ${line.text?'open':''}><summary>${I('plus',13)}自填或补充</summary>${text}</details>`:text}</div>
 </fieldset>`
}
function decisionPanel(t,d){
 const ready=d.status==='ready',blocked=d.status==='blocked',uncertain=d.status==='uncertain'
 const headline=ready?(stages[d.i]||'FeatureDev')+' · 需要你确认':blocked?'请在 Orca 确认':uncertain?'发送结果待核实':'已发送，等待 FeatureDev 处理'
 const icon=ready?'wait':blocked||uncertain?'notice':'tick'
 const title=`<div class="answerHeading">${I(icon,16)}<strong>${headline}</strong>${ready?`<span>${d.questions.length} 个问题</span>`:entryTime(d.at)}</div>`
 if(!ready){
   const block=blocked?(details.question||d.context||t.brief):''
   return `<section id="answer" class="decisionBox ${blocked||uncertain?'checkAgain':'received'}">${title}
    <p class="decisionContext">${esc(d.note||'可在本页查看进度，请勿重复发送。')}</p>
    ${d.pairs?.length?`<details class="justSent"><summary>查看本次选择 ${I('down',13)}</summary>${d.pairs.map(([q,value])=>`<div><span>${esc(q)}</span>${esc(value)}</div>`).join('')}</details>`:''}
    ${block?`<div class="fallbackAsk">${feedText(block)}</div>`:''}</section>`
 }
 const lines=formDraft(d)
 const context=(d.context||'').trim().replace(/(\.vibe\/[\w.-]+)\s*[（(]\/[^()\s（）]*?\/\1[)）]/g,'$1')
 return `<section class="decisionBox" id="answer" aria-label="待确认问题">${title}
   ${context&&context!==d.questions[0]?.prompt?`<div class="decisionContext">${feedText(context)}</div>`:''}
   <div id="decisionForm">${d.questions.map((q,k)=>decisionField(d,q,k,lines[k])).join('')}</div>
 </section>`
}
function decisionFooter(t,d){
 const open=`<button class="square fallbackChat" title="打开 FeatureDev 原对话" aria-label="打开原对话" ${cmd('original',t)} ${t.chatId?'':'disabled'}>${I('chat',16)}</button>`
 const check=`<button class="action" data-act="syncDecision">${I('reset',14)}刷新</button>`
 if(d.status!=='ready'){
   const blocked=d.status==='blocked'
   return `<footer class="feedFooter decisionBar"><span class="grow">${blocked?'此问题请到原对话处理':d.status==='uncertain'?'请先核对回执，避免重复提交':'正在跟踪处理进度'}</span>${check}
   <button class="action ${blocked?'prime':''}" ${cmd('original',t)} ${t.chatId?'':'disabled'}>原对话 ${I('out',13)}</button></footer>`
 }
 const hasSuggested=!d.sensitive&&d.questions.some(q=>suggested(q)>=0)
 return `<footer class="feedFooter decisionBar">
 <p class="answerError" role="alert" hidden></p>
 <div class="barLine">${open}<button class="answerProgress" data-act="locateChoice" title="跳到第一道未回答的问题"><span aria-live="polite"></span>${I('down',13)}</button>
 <span class="grow barMessage" role="status"></span>${hasSuggested?`<button class="action fillRecommended" data-act="pickRecommended" title="只为没回答的题选择推荐项，不会发送">采用推荐</button>`:''}
 <button class="action prime" data-act="submitAnswers" disabled>${I('send',15)}<span>提交决定</span></button></div></footer>`
}
function syncChoices(){
 const d=liveDecision()
 if(!d)return
 const lines=formDraft(d),fields=$$('#decisionForm .answerField')
 for(const [k,field] of fields.entries()){
   const a=lines[k],answered=hasChoice(a)
   field.classList.toggle('hasPick',answered)
   field.querySelector('.clearPick').hidden=!answered
   for(const inp of field.querySelectorAll('input[value]:not([type=text])'))inp.checked=a.selected.includes(+inp.value)
   const text=field.querySelector('input[type=text]')
   if(text.value!==a.text)text.value=a.text
 }
 const count=lines.filter(hasChoice).length,complete=count===lines.length
 const msg=$('.barMessage')
 if(msg)msg.textContent=''
 const bar=$('.decisionBar'),progress=bar.querySelector('.answerProgress')
 progress.querySelector('span').textContent=`已选 ${count} / ${lines.length}`
 progress.title=complete?'回到第一题':'跳到第一道未回答的问题'
 const fill=bar.querySelector('.fillRecommended')
 if(fill){
   fill.disabled=decisionBusy||!lines.some((a,k)=>!hasChoice(a)&&suggested(d.questions[k])>=0)
   fill.textContent=count&&!complete?'其余用推荐':'采用推荐'
 }
 const send=bar.querySelector('[data-act=submitAnswers]')
 send.disabled=decisionBusy||!complete
 send.querySelector('span').textContent=decisionBusy?'提交中…':d.sensitive||lines.some(a=>a.text.trim())?'核对决定':'提交决定'
 send.title=complete?'将本组回答发给 FeatureDev':'请先回答全部问题'
}
function editDecision(x){
 const d=liveDecision()
 if(!d||decisionBusy||x.tagName!=='INPUT')return
 const field=x.closest('fieldset'),a=formDraft(d)[Number(field.dataset.k)]
 a.text=field.querySelector('input[type=text]').value
 a.selected=Array.from(field.querySelectorAll('input:checked'),i=>Number(i.value))
 $('.answerError').hidden=true
 syncChoices()
}
function clearDecisionAnswer(k){
 const d=liveDecision()
 if(!d)return
 formDraft(d)[k]={selected:[],text:''}
 $('.answerError').hidden=true
 syncChoices()
}
function applySuggestions(){
 const d=liveDecision()
 if(!d||d.sensitive)return
 const lines=formDraft(d)
 let changed=0
 for(const [k,line] of lines.entries()){
   const j=suggested(d.questions[k])
   if(!hasChoice(line)&&j>=0){line.selected=[j];changed++}
 }
 syncChoices()
 if(changed)$('.barMessage').textContent=`已填入 ${changed} 项推荐，尚未提交`
 if(lines.some(a=>!hasChoice(a)))focusUnanswered()
}
function focusUnanswered(){
 const d=liveDecision()
 if(!d)return
 const first=formDraft(d).findIndex(a=>!hasChoice(a))
 if(first<0){jumpActivity('current');return}
 const pane=$('.activityScroll'),field=$$('#decisionForm fieldset')[first]
 if(!pane||!field)return
 pane.scrollTop+=field.getBoundingClientRect().top-pane.getBoundingClientRect().top-14
 field.querySelector('input')?.focus({preventScroll:true})
}
function showDecisionReview(t,d,answers){
 decisionReview={id:t.id,token:d.token,answers}
 const summary=d.questions.map((q,k)=>{
   const marked=answers[k]
   const descriptions=marked.selected.map(i=>q.options[i].detail).filter(Boolean)
   return `<div><dt>${esc(q.prompt)}</dt><dd>${esc(displayDecision(q,marked))}</dd>${descriptions.map(x=>`<dd class="mut">${esc(x)}</dd>`).join('')}</div>`
 }).join('')
 overlay('decision',mh('核对本次决定',esc(num(t)+' · '+(stages[d.i]||'FeatureDev')+' · '+t.title))+
 `<div class="confirmAnswers scroll">${d.sensitive?`<p>${I('notice',17)}仅确认下面列出的操作，提交后 FeatureDev 将按你的选择处理。</p>`:''}
 <dl>${summary}</dl></div>
 <footer class="drawerFooter"><button class="action" data-act="closeModal">返回修改</button><button class="action prime" data-act="approveChoice">确认并提交</button></footer>`,'decisionReview')
}


async function submitAnswers(reviewed=false){
 if(decisionBusy)return
 const d=liveDecision()
 if(!d){if(modal==='decision')dismiss();toast('问题已变化，请刷新后再选择。');syncDecision();return}
 const t=byId(drawer.id),id=t.id,token=d.token
 const answers=formDraft(d).map(a=>({selected:a.selected.slice(),text:a.text.trim()}))
 if(!answers.every(hasChoice)){focusUnanswered();return}
 if(reviewed){
   const snapshot=decisionReview
   if(modal!=='decision'||snapshot?.id!==id||snapshot.token!==token||JSON.stringify(snapshot.answers)!==JSON.stringify(answers)){
     if(modal==='decision')dismiss()
     toast('选择已变化，请重新核对。');return
   }
   dismiss()
 }else if(d.sensitive||answers.some(a=>a.text)){
   showDecisionReview(t,d,answers);return
 }
 decisionBusy=true
 ++seq
 clearTimeout(decisionTimer)
 const freeze=on=>{
   for(const node of $$('#decisionForm fieldset, #round'))node.disabled=on
   const box=$('#decisionForm')
   if(box)box.setAttribute('aria-busy',String(on))
   syncChoices()
 }
 freeze(true)
 const stillOpen=()=>drawer?.id===id&&details?.decision?.token===token
 let failure=''
 try{
   const result=await invoke('decision.submit',{id,token,answers,confirmSensitive:reviewed})
   decisionDrafts.delete(token)
   if(!stillOpen())return
   const status=result?.status==='sent'?'sent':'uncertain'
   const pairs=d.questions.map((q,k)=>[q.prompt,displayDecision(q,answers[k])])
   details.decision={...d,status,note:result?.note,at:result?.at,token:'',pairs}
   // Bridge the time to the next host refresh without persisting answer text.
   // A delivery receipt belongs to the original question, not the next stage.
   if(status==='sent'&&!(details.history||[]).some(isCurrentReceipt)){
     const {i,r,eventId}=d
     const receipt={i,r,eventId,at:result.at,pairs,status,progress:'same',selected:answers.map(a=>a.selected)}
     details.history=[...(details.history||[]),receipt]
   }
   drawer.target='current'
   drawDrawer()
   watchDecision(id,details.decision)
 }catch(e){
   failure=tips(e)
 }finally{
   decisionBusy=false
   if(stillOpen()){
     freeze(false)
     if(failure){
       const el=$('.answerError')
       if(el){el.textContent=failure;el.hidden=false}
       toast(failure)
       syncDecision()
     }
   }
 }
}
async function syncDecision(){
 if(!drawer||loading||decisionBusy||modal)return
 await refresh(true)
}
function watchDecision(id,d){
 const generation=++decisionWatch
 clearTimeout(decisionTimer)
 const sent=['sent','uncertain'].includes(d?.status)
 const t=byId(id)
 if(!sent&&!(t?.owner==='FeatureDev'&&(t.pendingRequirement||t.state==='run')))return
 // Temporarily speed up only the foreground task. Return to the normal
 // 30-second cadence when the handoff has had time to settle.
 const delays=sent?[3000,5000,8000,12000,18000,24000]:[8000,12000,18000,24000]
 const start=Date.now()
 const next=()=>{
   if(generation!==decisionWatch||!delays.length||Date.now()-start>95000||drawer?.id!==id||details?.decision!==d)return
   decisionTimer=setTimeout(async()=>{
     if(generation!==decisionWatch||drawer?.id!==id||details?.decision!==d)return
     if(!document.hidden&&!sending&&document.activeElement?.id!=='chattext')await syncDecision()
     next()
   },delays.shift())
 }
 next()
}
// Suppress only duplicate presentation of this plugin's own choice block.
// This never creates a receipt or changes the status of an item.
function decisionMessage(text){
 if(!text?.startsWith('【Dashboard 决策 #'))return false
 return (details.history||[]).some(h=>{
   if(!h.pairs.length||h.status!=='sent')return false
   const lines=h.pairs.map(([prompt,answer],k)=>`${k+1}. ${prompt} → ${answer}`)
   const block=`【Dashboard 决策 #${byId(drawer.id).number} · ${h.eventId} · 第${h.r}轮 · ${stages[h.i]||'FeatureDev'}】\n`+lines.join('\n')
   return text===block||text.startsWith(block+'\n\n这是我在 SDD Dashboard 对本次问题的回答。')
 })
}
function historyCaption(h){
 const delivery=h.status==='sent'?'看板选择已发送':'本地选择 · 送达待核实'
 const update={same:'等待事项更新',updated:'事项已更新，问题仍待答',replaced:'已切换问题',closed:'原问题已结束',answered:'该问题另有 Orca 原生答复'}
 return delivery+(update[h.progress]?' · '+update[h.progress]:'')
}
function isCurrentReceipt(h){
 const d=details.decision
 return d?.status==='sent'&&h.status==='sent'&&h.i===d.i&&h.r===d.r&&sameEvent(h.eventId,d.eventId)
}
function historyPanels(i,r){
 return (details.history||[]).filter(h=>h.i===i&&h.r===r).map(h=>{
   const content=h.pairs.map(([prompt,value])=>
    `<div><dt>${esc(prompt)}</dt><dd>${I('history',14)}<span>${esc(value)}</span></dd></div>`).join('')
   return `<section class="decisions unverified"${isCurrentReceipt(h)?' id="currentReceipt"':''}><h4>${historyCaption(h)}</h4>${content?'<dl>'+content+'</dl>':'<p class="mut">旧版记录只保留了发送状态。</p>'}</section>`
 }).join('')
}
function historyLog(i,r){
 return (details.history||[]).filter(h=>i===null||h.i===i&&h.r===r).flatMap(h=>{
   const ask=details.log.find(e=>sameEvent(e.id,h.eventId))?.ask
   return h.pairs.map(([prompt,value],k)=>{
     const opts=ask?.questions?.[k]?.options||[]
     const detail=(h.selected?.[k]||[]).map(index=>opts[index]?.detail).filter(Boolean).join('、')
     return {at:h.at,kind:'user',title:historyCaption(h)+' · '+prompt,text:value+(detail?'  ·  '+detail:'')}
   })
 })
}
