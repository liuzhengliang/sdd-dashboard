'use strict';
let diagnosticView=null
const viewMetrics=[]
const diagnosticTime=at=>at?new Date(at).toLocaleString('zh-CN',{hour12:false}):'暂无同步'
function launchPanel(list=[]){
 if(!list.length)return ''
 const labels={'preparing':'准备中断或尚未完成','blocked':'已拦截','unconfirmed':'投递未核实','notSent':'未发送','accepted':'已发送'}
 const names={'board.sync':'同步看板','bot.list':'核对 FeatureDev','input.validate':'检查项目、分支和描述','chats.before':'读取原聊天',
  'workspace.list':'核对工作区','workspace.prepare':'准备专用目录','board.open':'打开完整看板','workspace.wait':'等待工作区',
  'worktree.list':'交叉核对工作树','repo.list':'核对文件夹项目','repo.add':'注册专用文件夹','terminal.list':'检查发件终端',
  'terminal.create':'创建发件终端','terminal.reuse':'复用发件终端','orchestration.send':'派发给 FeatureDev',
  'chats.after':'读取新聊天','chat.inbox':'核对消息','chat.link':'关联聊天','pending.save':'保存待建记录'}
 const rows=list.map((a,i)=>{
   const problem=a.status!=='accepted'
   const steps=a.steps.map(s=>`<li><span>${s.ok?'✓':'!'} ${esc(names[s.name]||s.name)}${s.matches!=null?' · 匹配 '+esc(s.matches)+' 项':''} · ${esc(s.ms)} ms</span>${s.error?`<div>${esc(s.error.message)}</div>`:''}</li>`).join('')
   return `<details class="launchEntry" ${i===0&&problem?'open':''}>
     <summary><b>${esc(labels[a.status]||a.status)}</b><span>${esc(a.subject||'新建需求')}</span></summary>
     <small>${esc(diagnosticTime(a.at))}${a.ms!=null?' · '+esc(a.ms)+' ms':''}</small>
     ${a.error?`<p>${esc(a.error.message)}</p>`:''}<ul>${steps}</ul></details>`
 }).join('')
 return `<details class="diagFold launchPanel" ${list[0].status==='accepted'?'':'open'}>
 <summary>${I('send',15)} 新建需求记录<small>最近 ${list.length} 次</small>${I('down',13)}</summary>${rows}</details>`
}
function diagnosticContent(d,task){
 const changed=d.steps.some(s=>s.mismatch)
 const warn=changed||d.issues.length||d.errors.length||d.matches===false
 const label=task?num(task)+' · 第 '+d.round+' 轮':'看板 · '+d.count+' 条需求'
 const title=mh('诊断日志',esc(label+'　'+diagnosticTime(d.at)+'　v'+d.version+' · Orca '+d.orca))
 const index=task?`<h3 class="diagTarget">${esc(d.requirements[0].title)}</h3>`:d.count?
   `<details class="diagFold diagRequirements" ${d.count<=4?'open':''}><summary>${I('list',15)} 报告中的需求<small>${d.count} 条</small>${I('down',13)}</summary>
    <ul>${d.requirements.map(r=>`<li><code>${esc(num(r))}</code><span>${esc(r.title)}</span><small>${r.first==='dashboard'?'首条已记录':r.first==='inbox'?'收件箱原文':'无首条记录'}</small>${pill(r.state)}</li>`).join('')}</ul>
    ${d.count>d.requirements.length?'<small>仅预览前 100 条，导出包含完整清单。</small>':''}</details>`:''
 const rows=d.steps.map(s=>`<div class="diagStep">
  <b>${esc(s.bot)}</b>${pill(s.state)}
  <span>${s.mismatch?'页面显示「'+esc(dataStatus[s.visible]?.[0])+'」 · ':''}${esc(s.why)}</span>
 </div>`).join('')
 const findings=d.issues.map(x=>`<li><strong>${esc(x.bot||'FeatureDev')}</strong>　${esc(x.why)}</li>`).join('')
 const intro=`<section class="diagNotice ${warn?'flag':''}"><div>${I(warn?'notice':'tick',16)}<b>${esc(d.headline)}</b></div>
  ${findings?'<ul>'+findings+'</ul>':''}${d.priorProblem?`<small>报告包含上次异常记录 · ${esc(diagnosticTime(d.priorProblem))}</small>`:''}</section>`
 const a=d.launch
 const launchStatus=!a||a.source==='unavailable'?'未找到':a.status==='unconfirmed'?'投递未核实':a.status==='notSent'?'未发送':a.status==='preparing'?'准备中断或尚未完成':
   a.source==='inbox'?(a.dashboardMarker?'Orca 原消息':'终端派发 · 来源待核实'):a.matchedInbox===true?'已核对原消息':a.matchedInbox===false?'两份原文不同':'发送记录'
 const first=a?`<details class="diagFold"><summary>${I('chat',15)} ${task?'新建需求时的首条消息':'最近一次新建需求'}<small>${launchStatus}</small>${I('down',13)}</summary>
  ${a.id?`<small>${esc([a.at&&diagnosticTime(a.at),a.id].filter(Boolean).join(' · '))}</small>`:''}<pre>${esc(a.body||a.reason)}</pre></details>`:''
 const events=d.history.map(h=>{
   const last=h.last?esc(h.last[0])+' · '+esc(dataStatus[h.last[2]]?.[0]):'未派发'
   return `<li><time>${esc(diagnosticTime(h.at))}</time><span>第 ${h.round} 轮　${last}${h.issue?' · '+esc(h.issue):''}</span></li>`
 }).join('')
 const sync=[...new Set([...d.errors,...d.warnings])]
 return title+`<div class="diagBody scroll">${task?index:''}${intro}${task?'':index}
  ${rows?`<section class="diagGrid"><h3>节点判定 <small>${d.matches===true?'已复算 · 结果一致':d.matches===false?'复算结果有差异':'待建项'}</small></h3>${rows}</section>`:''}
  ${task?first:''}
  ${launchPanel(d.launchAttempts)}
  ${performancePanel(d.performance,!task)}
  ${task?'':first}
  ${events?`<details class="diagFold"><summary>${I('history',15)} 状态变化<small>最近 ${d.history.length} 条</small>${I('down',13)}</summary><ul>${events}</ul></details>`:''}
  ${sync.length?`<details class="diagFold" ${!task?'open':''}><summary>${I('notice',15)} 看板同步提示<small>${sync.length} 条</small>${I('down',13)}</summary><ul>${sync.map(x=>'<li>'+esc(x)+'</li>').join('')}</ul></details>`:''}
  </div><footer class="drawerFooter diagFooter">
  <div class="grow" id="diagnosticResult" role="status">报告含真实数据，请仅分享给可信的人。<br>清除仅影响本机诊断记录，保留需求和已导出文件。</div>
  <div class="diagButtons"><button class="action clearLog" data-act="clearDiagnostics" title="${task?'清除这条需求的诊断记录，保留看板计时':'清除全部需求的诊断记录及看板计时'}，无法撤销">${I('trash',15)} ${task?'清除本需求日志':'清除全部日志'}</button>
  <button class="action prime" data-act="exportDiagnostics">${I('saveDiagnostic',15)} 导出 JSON</button></div></footer>`
}
async function openDiagnostics(t){
 $('#toast').classList.remove('seen')
 const view=diagnosticView={fromNew:modal==='new'}
 const args=t?{id:t.id,chatId:t.chatId,round:drawer?.round||t.round,
  screen:$$('.flowSteps [data-step]').map(x=>x.dataset.state),screenAt:lastUpdate,uiError:details?.error||unavailable||''}:{uiError:unavailable||''}
 overlay('diagnosis',mh('诊断日志')+loadingPanel(),'diagnosticModal')
 try{
   const d=await invoke('diagnostics.inspect',{...args,views:viewMetrics})
   if(diagnosticView!==view||modal!=='diagnosis')return
   view.token=d.token
   view.scope=d.scope
   overlay('diagnosis',diagnosticContent(d,t),'diagnosticModal')
 }catch(e){
   if(diagnosticView===view&&modal==='diagnosis')overlay('diagnosis',mh('诊断日志')+
     `<div class="formbody any">${esc(tips(e))}</div>`,'diagnosticModal')
 }
}
async function exportDiagnostics(button){
 const view=diagnosticView
 if(!view?.token||button.disabled||view.busy)return
 view.busy=true
 const clear=$('.clearLog')
 clear.disabled=true
 button.disabled=true
 try{
   const result=await invoke('diagnostics.export',{token:view.token})
   if(diagnosticView!==view||modal!=='diagnosis')return
   view.file=result.file
   $('#diagnosticResult').innerHTML=`<b>已保存到本机</b><div class="diagPath">${esc(view.file)}</div>`
   button.dataset.act='copyDiagnosticPath'
   button.innerHTML=I('copy',15)+' 复制路径'
 }catch(e){
   if(diagnosticView===view&&modal==='diagnosis')$('#diagnosticResult').textContent=tips(e)
 }finally{button.disabled=clear.disabled=view.busy=false}
}
async function clearDiagnostics(button){
 const view=diagnosticView
 if(!view?.token||button.disabled||view.busy)return
 const other=$('.diagButtons .prime')
 button.disabled=other.disabled=view.busy=true
 try{
   const result=await invoke('diagnostics.clear',{token:view.token,scope:view.scope})
   if(!result?.cleared||result.scope!==view.scope)throw Error('清除结果未确认，请重新打开诊断日志。')
   if(view.scope==='board')viewMetrics.length=0
   if(diagnosticView!==view||modal!=='diagnosis')return
   dismiss()
   toast(view.scope==='board'?'已清除全部诊断日志和查询计时':'已清除本需求的诊断日志')
 }catch(e){
   if(diagnosticView===view&&modal==='diagnosis')$('#diagnosticResult').textContent='未能完成清除。'+tips(e)
 }finally{button.disabled=other.disabled=view.busy=false}
}
async function copyDiagnosticPath(){
 const file=diagnosticView?.file
 if(!file)return
 try{await navigator.clipboard.writeText(file);toast('已复制诊断文件路径')}
 catch{const node=$('.diagPath');if(node){getSelection().selectAllChildren(node);toast('已选中路径，可手动复制')}}
}

function performancePanel(data,expanded){
 if(!data?.current)return ''
 const elapsed=n=>Number.isFinite(n)?(n>=1000?(n/1000).toFixed(2)+' 秒':n+' ms'):'—'
 const {current,view,slowest}=data
 function table(sample){
   const bar=p=>Math.min(100,Math.max(0,100*p.ms/Math.max(1,sample.total)))
   const list=sample.phases.map(p=>`<div class="speedRow" title="${esc(p.label)} · ${p.calls} 次 CLI 调用">
     <span>${esc(p.label)}</span><small>${p.calls?esc(p.calls)+' 次':'—'}</small>
     <i><i style="width:${bar(p)}%"></i></i><b>${elapsed(p.ms)}</b></div>`).join('')
   const long=sample.slowest.map(q=>`<div class="slowCall"><code>${esc(q.command)} ${esc(q.target||'')}</code>
    <span>${q.error?'失败 · ':''}${elapsed(q.ms)}</span></div>`).join('')
   return `<section class="speedTable"><header><b>${elapsed(sample.total)}</b> · ${esc(sample.calls)} 次 CLI 调用 · 有命令在执行的时间 ${elapsed(sample.cliBusyMs)}</header>
    ${list}${long?'<h4>最慢的查询</h4>'+long:''}
    <p>多条命令可同时执行。Worker 与事项历史、编排消息并行查询，各段耗时不能相加。</p></section>`
 }
 const mode={fresh:'重新查询',joined:'复用进行中的查询',cache:'使用缓存'}[view?.mode]||'列表'
 return `<details class="diagFold speedFold" ${expanded?'open':''}>
   <summary>${I('pulse',16)} 列表加载耗时<small>上次查询 ${elapsed(current.total)}</small>${I('down',13)}</summary>
   ${view?`<p class="viewTiming">${mode} · 面板等待 ${elapsed(view.requestMs)} · 列表渲染 ${elapsed(view.domMs)} · 到界面更新 ${elapsed(view.frameMs??view.totalMs)}</p>`:''}
   <h4>最近一次后台查询 · ${esc(diagnosticTime(current.at))}</h4>${table(current)}
   ${slowest?`<details class="diagFold"><summary>最近 ${data.count} 次中最慢的一次<small>${elapsed(slowest.total)}</small>${I('down',13)}</summary><h4>${esc(diagnosticTime(slowest.at))}</h4>${table(slowest)}</details>`:''}
 </details>`
}
