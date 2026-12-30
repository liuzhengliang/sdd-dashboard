'use strict';
const newTaskShortcut=/Win/i.test(navigator.userAgentData?.platform||navigator.platform||'')?'Ctrl + K':'⌘ K';
const $=q=>document.querySelector(q),$$=q=>Array.from(document.querySelectorAll(q));
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons={
plus:'M12 5v14M5 12h14',close:'M6 6l12 12M6 18L18 6',arrow:'M4 12h16m-6-6 6 6-6 6',right:'m9 6 6 6-6 6',left:'m15 6-6 6 6 6',down:'m6 9 6 6 6-6',out:'M5 19 19 5H7m12 0v12',check:'m4 12 5 5L20 6',tick:'M21.6 12a9.6 9.6 0 1 1-19.2 0 9.6 9.6 0 1 1 19.2 0ZM7.7 12l3 3 5.6-6',
idle:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0Z',wait:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2',run:'M12 3a9 9 0 1 1-9 9M4 8l.2-.4M7.5 4.4l.4-.2',stop:'M8 2h8l6 6v8l-6 6H8l-6-6V8ZM12 7v6m0 4v.01',notice:'M12 5v8m0 5v.01',dot:'M12 12h.01', grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',inbox:'M3 12l3-8h12l3 8v8H3zM3 12h5l1 3h6l1-3h5',branch:'M6 3v12m0 0a3 3 0 1 1 0 6 3 3 0 0 1 0-6Zm12-6a3 3 0 1 1 0-6 3 3 0 1 1 0 6Zm0 0c0 6-3 9-9 9',folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM3 10h18',repo:'M5 19V5a2 2 0 0 1 2-2h12v18H7a2 2 0 1 1 0-4h12M9 3v8l2-1.5 2 1.5V3',search:'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16.1 16.1 21 21',sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5',moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',
chat:'M20.5 11a8.6 8.6 0 0 1-8.8 8.6 10.5 10.5 0 0 1-4.1-.85L3 20l1.25-4.4A8.7 8.7 0 1 1 20.5 11ZM8.5 11.3h.01m3.49 0h.01m3.49 0h.01', list:'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',board:'M3 4h4v16H3zM10 4h4v10h-4zM17 4h4v13h-4z',help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1-1.5 2.4m0 3v.01',reset:'M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5M12 7v5l3 2',menu:'M3 5h18M3 12h18M3 19h18',sort:'M12 4v16m-6-6 6 6 6-6',sortup:'M12 4v16m-6-10 6-6 6 6',
send:'M12 20V4M5 11l7-7 7 7',paper:'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6M9 17h4',copy:'M9 9h12v12H9zM15 6V3H3v12h3',flow:'M5 7v10m14-10v10M9 5h6M9 19h6M2 2h6v6H2zM16 2h6v6h-6zM2 16h6v6H2zM16 16h6v6h-6z',history:'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3 2',return:'M9 5l-6 6 6 6M3 11h12a5 5 0 1 1 0 10h-1',box:'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10',play:'M6 4v16l13-8Z',bulb:'M9 18h6m-5 3h4m-5-6c0-2-4-2-4-7a7 7 0 1 1 14 0c0 5-4 5-4 7',flask:'M9 3h6M10 3v7L4 19a1.3 1.3 0 0 0 1.1 2h13.8a1.3 1.3 0 0 0 1.1-2l-6-9V3M8 14h8',go:'M14 3h7v7M21 3 11 13M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6',
};
const I=(key,n=17,cls='')=>`<svg class="ic ${cls}" aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24"><path d="${icons[key]||icons.dot}"/></svg>`;
const mark=`<svg class="brandmark" width="33" height="33" viewBox="0 0 36 36" aria-hidden="true"><defs><linearGradient id="lo" x1="0" x2=".75" y1="0" y2="1"><stop stop-color="#8478ff"/><stop offset="1" stop-color="#5042dd"/></linearGradient></defs><rect width="36" height="36" rx="10.5" fill="url(#lo)"/><path d="M11 11h14a5 5 0 0 1 5 5v5a5 5 0 0 1-5 5H15l-5 4v-4a5 5 0 0 1-4-5v-5a5 5 0 0 1 5-5Z" fill="white"/><path d="M18 8v5" stroke="white" stroke-width="2"/><circle cx="18" cy="7.5" r="2" fill="#fff"/><path d="M13.5 17v3m9-3v3" stroke="#5950e8" stroke-width="3.2" stroke-linecap="round"/></svg>`;

const team=['FeatureDev','PRD','Design','TDD','CR','E2E','Knowledge','Merge'],stages=team.slice(1);
const cn=['需求梳理','方案设计','功能开发','代码审查','用例编写','知识回写','本地合并'];
const palette=[['#7e71f6','#5446cf','#e4ddff'],['#47beb4','#157d80','#c4fff2'],['#a185ff','#7752cc','#f3dfff'],['#5ba3f8','#2563c9','#d0edff'],['#f08093','#cb4d6d','#ffe1eb'],['#ffb452','#d8851d','#fff2bd'],['#57c894','#228557','#d0ffe1'],['#6e8fdc','#465cb3','#dfe6ff']];
// The native dark theme uses one line icon per role. Keep the original artwork in light mode.
Object.assign(icons,{
  saveDiagnostic:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  trash:'M3 6h18M9 6V3h6v3M5.5 6l1 13.2A2 2 0 0 0 8.5 21h7a2 2 0 0 0 2-1.8l1-13.2M10 10v7m4-7v7',
  home:'M3 10.4 12 3l9 7.4V20a1 1 0 0 1-1 1h-5.5v-7h-5v7H4a1 1 0 0 1-1-1Z',
  previous:'M20 12H4m7-7-7 7 7 7',
  FeatureDev:'M4 5h5v5H4zM15 14h5v5h-5zM6.5 10v4a2.5 2.5 0 0 0 2.5 2.5h6M9 7.5h6a2.5 2.5 0 0 1 2.5 2.5v4',
  PRD:'M8 3H5a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V4a1 1 0 0 0-1-1h-3M9 2h6a1 1 0 0 1 1 1v2a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Zm-1 9h8m-8 4h6',
  Design:'m3 21 3-9 8-4 2 2-4 8-9 3Zm0 0 6-6m4-9 3-3 5 5-3 3-5-5ZM10 14a1.1 1.1 0 1 0 .01 0Z',
  TDD:'m7 6-5 6 5 6m10-12 5 6-5 6M14 3l-4 18',
  CR:'M18.5 10.75a7.75 7.75 0 1 1-15.5 0 7.75 7.75 0 0 1 15.5 0ZM16.5 16.5 21 21M7.5 11l2 2 4-4',
  E2E:'M8 3h8m-6 0v6l-6 9q-1 3 2 3h12q3 0 2-3l-6-9V3M7 14h10',
  Knowledge:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14',
  Merge:'M8 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Zm0 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm13-5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM5.5 8.5v7M16 13c-6 0-6-7-8-7'
})

function face(name,n=26){
 const j=team.indexOf(name),[c,b,l]=palette[j]||palette[0];
 const antenna=[`<path d="M18 10V4M24 10V4"/><circle cx="18" cy="4" r="2.4"/><circle cx="24" cy="4" r="2.4"/>`,`<path d="M21 12V5"/><rect x="17" y="2" width="8" height="5" rx="2.5"/>`,`<path d="M16 11l-3-6m13 6 3-6"/><circle cx="12" cy="5" r="2.8"/><circle cx="30" cy="5" r="2.8"/>`,`<path d="M12 10V5h18v5M16 5V3m10 2V3"/>`,`<path d="M14 11 9 5 8 16M28 11l5-6 1 11" fill="${c}"/>`,`<path d="M21 11V6"/><circle cx="21" cy="5" r="3.5"/>`,`<path d="M21 11Q9 11 12 4q8-1 9 7 1-10 11-9 0 9-11 9Z"/>`,`<path d="M14 9V4m14 5V4M17 9h8"/><rect x="12" y="2" width="4" height="3" rx="1"/><rect x="26" y="2" width="4" height="3" rx="1"/>`][j];
 return `${I(name,Math.round(n*.7),'roleGlyph')}<svg class="botface" aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 42 42">
 <g fill="${c}" stroke="${b}" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.9">${antenna}</g>
 <rect x=".6" y="17" width="40.8" height="12" rx="4.5" fill="${b}"/>
 <rect x="4.2" y="9.1" width="33.6" height="28" rx="${j===3?7:11}" fill="${b}"/><rect x="4.2" y="8" width="33.6" height="26.4" rx="${j===3?7:11}" fill="${c}"/>
 <path d="M10 13q1.6-2.7 6-2.7h6" fill="none" stroke="#fff" stroke-opacity=".56" stroke-width="2" stroke-linecap="round"/>
 <rect x="8" y="14.5" width="26" height="16.5" rx="${j===3?5:7.6}" fill="#21273e"/>
 ${j===4?`<path d="M13 20l4 1.6v3m12-4.6-4 1.6v3" fill="none" stroke="${l}" stroke-width="2.8" stroke-linecap="round"/>`:j===6?`<path d="M13 24q2-6 5 0m6 0q2-6 5 0" fill="none" stroke="${l}" stroke-width="2.7" stroke-linecap="round"/>`:`<rect x="13" y="19.2" width="4.2" height="7" rx="2.1" fill="${l}"/><rect x="24.8" y="19.2" width="4.2" height="7" rx="2.1" fill="${l}"/>`}
 ${[0,2,6].includes(j)?'<path d="M18.8 26q2 2.5 4.4 0" fill="none" stroke="#f4efff" stroke-linecap="round" stroke-width="1.5"/>':''}
 ${j===2?'<path d="M11 26h2m16 0h2" stroke="#ed92b6" stroke-width="1.7" stroke-linecap="round"/>':''}
 <path d="M17 36h8" stroke="${b}" stroke-width="3" stroke-linecap="round"/></svg>`
}
const dataStatus={run:['进行中','run'],wait:['待确认','wait'],stop:['已阻塞','stop'],done:['已完成','tick'],idle:['未开始','idle'],hold:['待跟进','history'],cancel:['已取消','close'],unknown:['待核实','help'],review:['待验收','history'],replied:['已回复','chat'],interrupted:['已中断','stop']};
const pill=s=>`<span class="pill ${s}">${I(dataStatus[s][1],13,s==='run'?'spin':'')}${dataStatus[s][0]}</span>`;
const signal=s=>`<i class="spot signal ${s}"></i>`;
const labels=['需求范围与验收标准','实现方案与设计取舍','实现与测试记录','代码审查报告','端到端测试用例','知识库更新清单','本地合并预览'];
const files=['PRD.md','SOLUTION.md','TDD.md','CR-REPORT.md','e2e-cases.md','knowledge-proposal.md','MERGE-PREVIEW.md'];
const stHint=['梳理使用场景、业务范围和验收条件。','分析影响范围，确定接口和页面的配合方式。','按已确认的方案开发，核对用例与实现。','检查代码差异、回归风险和测试覆盖。','整理正常操作、边界输入和异常场景的用例。','分析本次变更对知识库的影响，确认后再回写。','整理交付预览，按你的决定保留工作树或在本地合并。'];
const short=(t,n=40)=>t.length>n?t.slice(0,n)+'…':t;
const clock=stamp=>new Date(stamp).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
const ago=x=>{let d=Math.max(0,(Date.now()-x)/60000);return d<1?'刚刚':d<60?Math.floor(d)+' 分钟前':d<1440?Math.floor(d/60)+' 小时前':Math.floor(d/1440)+' 天前'};
const invoke=(name,data={})=>orca.plugin.request(name,data,{timeoutMs:60000})
const who=t=>t.uncertain?'待核实':t.single||stages[t.at]||'FeatureDev', route=t=>t.single?[t.at]:[0,1,2,3,4,5,6]
const num=t=>t.number?'#'+String(t.number).padStart(3,'0'):t.orphan?'未关联':t.pendingRequirement?'待建项':'对话'
const pathOf=t=>t.path||'尚未关联工作树'
const stateText=t=>short(t.brief||'',112)
const nodeState=(t,i)=>stepProgress(t,i).state
const visibleStates=rows=>['run','wait','stop','unknown','interrupted','replied','hold','done','cancel'].filter(k=>
  ['run','wait','stop','done'].includes(k)||rows.some(t=>t.state===k))
let tasks=[],orphans=[],projects=[],bots=[],warnings=[],lastUpdate=0,unavailable='',loading=false,sending=false,details=null,preview=null,follow='',seq=0
let byId=id=>[...tasks,...orphans].find(t=>t.id===id)
const tickTime=x=>x?new Date(x).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false}):''
const requirements=()=>tasks.filter(t=>t.owner==='FeatureDev'&&(t.number||t.pendingRequirement))
const canChat=t=>t.chatId&&!t.closed&&!t.shared&&!['wait','stop','cancel','interrupted','unknown'].includes(t.state)
const treeDisabled=t=>t.treeId?'':'disabled'
const treeTitle=t=>t.missing?'原工作树已移除或不在本机列表':!t.treeId?'未关联工作树':'打开工作树'
const canBindTree=t=>Boolean(t?.number&&t.owner==='FeatureDev'&&!t.treeId)
const canReviewTree=t=>canBindTree(t)||t?.treeProof==='comment'
const treeCredit=t=>t.treeProof==='confirmed'?'已手动关联':t.treeProof==='linked'?'Orca 已关联':t.treeProof==='comment'?'已按事项中的工作树 ID 自动关联':''
function treeAction(t,allowBind=false){
 if(allowBind&&canBindTree(t)){
   const label=t.treePending?'核对工作树':'关联工作树'
   return `<button class="action bindTree" ${cmd('chooseTree',t)} aria-label="${label}" title="${label}">${I('branch',16)}<span class="folder-label">${label}</span></button>`
 }
 const title=[treeTitle(t),treeCredit(t),pathOf(t)].filter(Boolean).join(' · ')
 return `<button class="action" ${cmd('tree',t)} ${treeDisabled(t)} aria-label="${treeTitle(t)}" title="${esc(title)}">${I('folder',16)}<span class="folder-label">${t.missing?'已移除':treeTitle(t)}</span>${t.treeId?I('out',14):''}</button>`
}
const tips=s=>String(s?.message||s||'暂时无法读取 Orca 数据。')

let view='all',scopeBot='',current=null,layout='list',statusFilter='any',repo='*',query='',descending=true,drawer=null,modal=null,mobileNav=false,drafts={},draftNew=null,focusBefore=null,oldFocus=null,toastTimer;
const currentTask=()=>byId(current)||tasks[0],currentSkin=()=>document.documentElement.dataset.skin;
// Theme changes in Orca update the frame's html class in place. The sun/moon
// button is an override for this view only, until the next host theme change.
const html=document.documentElement
const nativeSkin=()=>html.classList.contains('dark')?'dark':html.classList.contains('light')?'light':window.matchMedia?.('(prefers-color-scheme: dark)')?.matches?'dark':'light'
let orcaSkin=nativeSkin()
function applySkin(mode){
  html.dataset.host=orcaSkin
  html.dataset.skin=mode
  reportView.themeChanged()
  if($('#top .sync'))menu()
}
applySkin(orcaSkin)
new MutationObserver(()=>{
  const next=nativeSkin()
  if(next!==orcaSkin){orcaSkin=next;applySkin(next)}
}).observe(html,{attributes:true,attributeFilter:['class']})

// Page choices and drawer tabs have separate histories. A preview lives on
// top of the drawer, so going back only dismisses the preview.
const pages=[],tabs=[]
let searchSession=false,drawerOrigin=null
const capturePage=()=>({view,scopeBot,current,layout,statusFilter,repo,query,descending,y:window.scrollY})
const tabScroll=()=>$('.activityScroll,.fileList')
function samePage(a,b){return a&&b&&['view','scopeBot','current','layout','statusFilter','repo','query','descending'].every(k=>a[k]===b[k])}
function rememberPage(){
 const snap=capturePage()
 if(!samePage(snap,pages.at(-1)))pages.push(snap)
 if(pages.length>50)pages.shift()
 searchSession=false
}
function rememberTab(){
 if(!drawer)return
 tabs.push({...drawer,scroll:tabScroll()?.scrollTop||0})
 if(tabs.length>24)tabs.shift()
}
function canReturn(){
 return Boolean(modal||drawer||pages.some(p=>!samePage(p,capturePage()))||view!=='all'||query||repo!=='*'||statusFilter!=='any'||layout!=='list'||!descending)
}
function navigation(layer=false){
 return `<nav class="pageNav" aria-label="看板导航"><button class="way" data-act="previous" aria-label="返回" title="返回上一页" ${layer||canReturn()?'':'disabled'}>${I('previous',16)}<span>返回</span></button><button class="way" data-act="home" aria-label="首页" title="回到首页，清除筛选">${I('home',15)}<span>首页</span></button></nav>`
}
function updateBack(){
 const button=$('#top [data-act=previous]')
 if(button)button.disabled=!canReturn()
}
function restorePage(p){
 ;({view,scopeBot,current,layout,statusFilter,repo,query,descending}=p)
 searchSession=false
 paint()
 window.scrollTo({top:p.y||0,behavior:'instant'})
}
function home(){
 if(sending)return
 if(modal)dismiss()
 if(drawer)closeDrawer()
 mobileMenu(false)
 pages.length=0;tabs.length=0;drawerOrigin=null;searchSession=false
 current=null
 nav('all')
}
function previous(){
 if(sending)return
 if(modal==='diagnosis'&&diagnosticView?.fromNew){diagnosticView=null;newDialog();return}
 if(modal){dismiss();return}
 if(drawer){
   const prior=tabs.pop()
   if(prior&&prior.id===drawer.id){
     const {scroll,...target}=prior
     drawer=target
     drawDrawer()
     const pane=tabScroll()
     if(pane)pane.scrollTop=scroll
   }else closeDrawer()
   return
 }
 if($('#side').classList.contains('show')){mobileMenu(false);return}
 const now=capturePage()
 while(pages.length){
   const p=pages.pop()
   if(!samePage(p,now)){restorePage(p);return}
 }
 home()
}
function toast(txt){clearTimeout(toastTimer);$('#toast').textContent=txt;$('#toast').classList.add('seen');toastTimer=setTimeout(()=>$('#toast').classList.remove('seen'),2700)}
function tool(act,icon,label,extra='',className=''){return `<button class="square ${className}" data-act="${act}" aria-label="${esc(label)}" title="${esc(label)}" ${extra}>${I(icon,17)}</button>`}
const choice=(k,v,on)=>`<option value="${esc(k)}" ${on===k?'selected':''}>${esc(v)}</option>`;
const opts=(a,k)=>a.map(x=>choice(x,x,k)).join('');
const cmd=(act,t,add='')=>`data-act="${act}" data-id="${esc(t.id)}" ${add}`;
function botStatus(b){
 const bot=bots.find(v=>v.name===b)
 if(!bot||bot.paused)return 'cancel'
 if(unavailable)return 'unknown'
 return bot.activity||'unknown'
}
function menu(){
 const historyOpen=scopeBot||$('#side .team')?.open
 const searchFor=view==='all'?'需求':'任务'
 const count=tasks.filter(t=>t.state==='wait').length;
 $('#side').innerHTML=`<button class="brand" data-act="home" title="回到首页" aria-label="SDD Dashboard 首页">${mark}${I('FeatureDev',22,'brandGlyph')}<span class="logoText">SDD Dashboard</span></button>
 <button class="action prime compose" data-act="new" aria-label="新建需求" title="新建需求">${I('plus',20)}<span>新建需求</span><kbd>${newTaskShortcut}</kbd></button>
 <nav class="navlist">${[['all','grid','需求列表',requirements().length],['wait','inbox','待我确认',count]].map(([k,ic,label,n])=>`<button class="navrow ${view===k?'on':''}" data-act="nav" data-to="${k}" title="${label}" aria-label="${label}" ${view===k?'aria-current="page"':''}>${I(ic,18)}<span>${label}</span><span class="navcount ${k==='wait'&&n?'attn':''}">${n}</span></button>`).join('')}</nav>
 <details class="team" ${historyOpen?'open':''}><summary class="row teamlabel between" title="按 Bot 查看历史记录" aria-label="Bot 记录"><b>Bot 记录</b><span class="small">${I('down',14)}</span></summary>
 ${team.map(n=>{const s=botStatus(n),text=s==='idle'?'空闲':s==='cancel'?'不可用':s==='unknown'?'状态待核实':s==='wait'?'等待输入':dataStatus[s][0];return `<button data-act="bot" class="botrow ${scopeBot===n?'on':''}" data-bot="${n}" title="${n} · ${text}" aria-label="${n} · ${text}">${face(n,25)}<span>${n}</span><span class="statuslamp" data-state="${text}">${s==='idle'?'<i class="spot no"></i>':signal(s)}</span></button>`}).join('')}</details>
 <div class="sidefoot row between"><button class="plain" data-act="help" aria-label="使用说明" title="使用说明">${I('help',17)}<span>使用说明</span></button>${tool('diagnoseBoard','pulse','看板诊断日志')}${tool('refresh','reset','刷新看板')}</div>`;
 const label={all:'需求列表',wait:'待我确认',bot:scopeBot}[view];
 $('#top').innerHTML=`<div class="row gap12 grow topLeft">${tool('menu','menu','打开导航','','toggleMobile')}${navigation()}<h1 class="cut">${label}</h1><button class="demo sync" data-act="refresh" title="刷新本机数据">${I(loading?'run':'reset',13,loading?'spin':'')}<span>${loading?'读取中':lastUpdate?clock(lastUpdate):'刷新'}</span></button></div>
 <label class="searchbox row">${I('search',16)}<input id="search" type="text" autocomplete="off" aria-label="搜索${searchFor}、分支或工作树" placeholder="搜索${searchFor}${window.innerWidth<800?'或分支':'、分支或工作树'}" value="${esc(query)}"><kbd ${query?'hidden':''}>/</kbd><button id="clear" data-act="clear" type="button" class="square" aria-label="清空搜索" ${query?'':'hidden'}>${I('close',14)}</button></label>
 ${!isEditor?tool('expand','out','打开完整看板','','bordered'):''}${tool('skin',currentSkin()==='light'?'moon':'sun',currentSkin()==='light'?'切换深色模式':'切换浅色模式','','bordered')}<button class="action prime newmobile mobile" data-act="new" aria-label="新建需求">${I('plus',20)}</button>`;
}
function pipeline(t){
 if(t.single)return `<button class="singleFlow" ${cmd('node',t,'data-step="'+t.at+'"')}>${face(t.single,40)}<div class="grow"><h4>${t.single} · 独立对话</h4><div class="small mut subtext">${stHint[t.at]}</div></div><span class="link small">节点动态</span>${I('right',15)}</button>`;
 return `<div class="pipeline" role="group" aria-label="点击节点查看执行记录">${stages.map((b,i)=>{
 const {state:s,record}=stepProgress(t,i),live=!t.uncertain&&i===t.at&&t.state!=='done',kind=s==='done'?'past':live?'live':'';
 const action=record&&record.r!==t.round?'查看第 '+record.r+' 轮动态':!record&&s==='done'?'暂无执行记录':'查看节点动态'
 return `<button class="pipestep ${kind} ${s}" ${cmd('node',t,`data-step="${i}" data-round="${record?.r||t.round}"`)} ${!record&&s==='done'?'disabled':''} aria-label="${b} ${cn[i]} · ${dataStatus[s][0]}，${action}" title="${b} · ${dataStatus[s][0]} · ${action}">
 ${i?`<span class="rail ${s==='done'&&nodeState(t,i-1)==='done'?'passed':''}"></span>`:''}<span class="orb">${face(b,34)}${s==='idle'?'':`<span class="pin">${I(s==='done'?'check':dataStatus[s][1],11,s==='run'?'spin':'')}</span>`}</span><strong>${b}</strong><span class="cn">${cn[i]}</span></button>`}).join('')}</div>`
}
function repoLine(t){return `<div class="metas"><button class="row cut" ${cmd('tree',t)} ${treeDisabled(t)} title="查看 ${esc(t.repo)} 的任务工作树">${I('repo',15)}<span class="cut">${esc(t.repo)}</span></button><i class="metadiv"></i><button class="row cut" ${cmd('tree',t)} ${treeDisabled(t)} title="${esc(pathOf(t))}">${I('branch',15)}<span class="cut mono">${esc(t.branch||t.slug)}</span></button>${t.round>1?`<span class="repeat" title="查看执行轮次">${I('return',13)}第 ${t.round} 轮</span>`:''}</div>`}
function focusPanel(t){
 const label={wait:'去确认',run:'查看记录',stop:'查看阻塞',done:t.path?'查看产物':'查看记录',hold:'查看记录',cancel:'查看记录'}[t.state]||'查看记录',act={wait:'chat',run:'node',stop:'node',done:t.path?'files':'chat',hold:'chat',cancel:'chat'}[t.state]||'node';
 return `<section id="selected" class="focusbox" aria-label="当前选中的任务"><div class="row between fhead"><div class="grow"><div class="row gap12"><span class="idt focusnumber">${num(t)}</span><h2 class="cut" title="${esc(t.title)}">${esc(t.title)}</h2>${pill(t.state)}</div>${repoLine(t)}</div>
 <div class="row fbuttons">${treeAction(t)}${t.treeId?`<button class="action fileQuick" ${cmd('files',t)} title="预览任务产物">${I('paper',16)}产物</button>`:''}<button class="action prime" ${cmd('chat',t)}>${I('chat',16)}${!canChat(t)?'查看对话':'继续对话'}</button></div></div>
 ${pipeline(t)}
 <div class="focusfoot ${t.state}">${I(dataStatus[t.state][1],17,t.state==='run'?'spin':'')}<div class="stageNote grow"><span class="stage">${who(t)}</span><span class="cut" title="${esc(stateText(t))}">${esc(stateText(t))}</span></div><button class="row go" ${cmd(act,t)}>${label}${I('right',15)}</button></div></section>`
}
function inScope(t){
 return (view!=='wait'||t.state==='wait')&&(!scopeBot||(scopeBot==='FeatureDev'?!t.single:who(t)===scopeBot||t.nodes.some(n=>stages[n.i]===scopeBot)))&&(repo==='*'||t.repo===repo)&&(!query.trim()||[t.title,t.brief,t.repo,pathOf(t),t.branch,num(t),'#'+t.id,who(t),cn[t.at],t.base,t.owner, t.nodes.map(n=>stages[n.i]).join(' ')].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
}

function repoButton(t,compact=false){
 return `<button class="treeLink" ${cmd('tree',t)} ${treeDisabled(t)} title="${treeTitle(t)} · ${esc(pathOf(t))}" aria-label="打开 ${esc(t.repo)} 的工作树 ${esc(t.slug)}">${I('branch',15)}<span class="treetext"><span class="repoLabel cut">${esc(t.repo)}</span>${compact?'':`<span class="branchLabel cut">${esc(t.missing?"已移除 · "+t.slug:t.slug)}</span>`}</span>${t.treeId?I('out',12,'external'):''}</button>`
}
const agentLink=t=>`<button class="nodeLink" ${cmd('node',t)} title="查看 ${who(t)} 节点详情">${t.uncertain?I('help',16):face(who(t),23)}<span>${who(t)}</span>${t.round>1?I('return',12):''}</button>`;
function tableList(items){
 const homeList=view==='all',label=homeList?'需求':'任务'
 return `<div class="tablewrap"><div class="taskrow head"><span>${label}名称</span><span>项目/工作树</span><span>当前节点</span><span>${label}状态</span><button class="row sortby updatedCol" data-act="sort" title="按更新时间${descending?'升序':'降序'}排列">更新${I(descending?'sort':'sortup',13)}</button><span></span></div>
 ${items.map(t=>`<div class="taskrow ${!homeList&&current===t.id?'active':''}" ${cmd('select',t)}>
 <button class="titleLink" ${cmd('select',t)} ${homeList?'aria-haspopup="dialog"':`aria-pressed="${current===t.id}"`} title="${esc(t.title)} · 点击查看流程"><span class="idt">${num(t)}</span><span class="cut">${esc(t.title)}</span></button>
 ${repoButton(t)}${agentLink(t)}
 <button class="statusCell" ${cmd('chat',t)} title="查看任务动态">${pill(t.state)}</button><span class="smltime updatedCol">${ago(t.updated)}</span><div class="rowaction">${tool('chat','chat','打开对话 '+num(t),`data-id="${esc(t.id)}"`)}${trash(t)}</div>
 </div>`).join('')}</div>`
}
function kanban(items){
 return `<div class="boardwrap">${(view==='wait'?['wait']:statusFilter==='any'?visibleStates(items):[statusFilter]).map(s=>{
 const list=items.filter(t=>t.state===s);
 return `<div class="lane"><div class="laneHead">${signal(s)}${dataStatus[s][0]}<span class="number">${list.length}</span></div>
 ${list.map(t=>`<article class="boarditem ${t.id===current?'active':''}" ${cmd('select',t)}><div class="row between"><span class="idt">${num(t)}</span><span class="smltime">${ago(t.updated)}</span></div>
 <h4><button ${cmd('select',t)}>${esc(t.title)}</button></h4>${repoButton(t,true)}
 <div class="trackTiny ${t.state}">${route(t).map(i=>`<span class="${nodeState(t,i)==='done'?'past':!t.uncertain&&i===t.at?'on':''}"></span>`).join('')}</div>
 <div class="boardbot">${agentLink(t)}<div class="row">${tool('chat','chat','查看对话 '+num(t),`data-id="${esc(t.id)}"`)}${trash(t)}</div></div></article>`).join('')||'<div class="laneEmpty">暂无任务</div>'}</div>`}).join('')}</div>`
}
function results(){
 if(!lastUpdate){
   $('#main').innerHTML=unavailable?notice():`<div class="emptylist" role="status">${I('run',24,'spin')}<b>正在读取 Orca 任务与工作树…</b></div>`
   return
 }
 const homeList=view==='all'
 const rows=homeList?requirements():tasks
 const pool=rows.filter(inScope),items=pool.filter(t=>statusFilter==='any'||t.state===statusFilter).sort((a,b)=>(descending?1:-1)*(b.updated-a.updated||a.id.localeCompare(b.id)));
 if(!homeList&&items.length&&!items.some(t=>t.id===current))current=items[0].id;
 updateBack()
 const controls=`<div class="taskbar"><div class="tabset">${(view==='wait'?['any']:['any',...visibleStates(pool)]).map(k=>`<button data-act="filter" data-val="${k}" aria-pressed="${statusFilter===k}" class="filter ${statusFilter===k?'active':''}">${k==='any'?(view==='wait'?'等待我的决定':homeList?'全部需求':'全部任务'):dataStatus[k][0]}<span class="number">${k==='any'?pool.length:pool.filter(t=>t.state===k).length}</span></button>`).join('')}</div><div class="asideActions"><label class="selectbox hasicon">${I('repo',14)}<select id="repoFilter" aria-label="按项目筛选">${choice('*','所有项目',repo)}${opts([...new Set(rows.map(t=>t.repo))],repo)}</select>${I('down',14)}</label>
 ${homeList?'':`<div class="seg"><button data-act="layout" data-val="list" class="${layout==='list'?'active':''}" title="列表" aria-label="列表" aria-pressed="${layout==='list'}">${I('list',17)}</button><button data-act="layout" data-val="board" class="${layout==='board'?'active':''}" title="看板" aria-label="看板" aria-pressed="${layout==='board'}">${I('board',16)}</button></div>`}</div></div>`;
 let hero=scopeBot?`<div class="scope">${face(scopeBot,36)}<div class="grow"><h3>${scopeBot}</h3><p>${scopeBot==='FeatureDev'?'协调七个节点，跟进需求与用户确认。':stHint[stages.indexOf(scopeBot)]+' 下方列出参与过的任务。'}</p></div></div>`:'';
 if(items.length&&!homeList)hero+=focusPanel(currentTask())
 const emptyHome=homeList&&!rows.length&&!unavailable
 const emptyText=emptyHome?'暂无需求':homeList?'没有符合条件的需求':view==='wait'&&!pool.length&&!query&&repo==='*'?'暂时没有需要你确认的任务':'没有符合条件的任务'
 const emptyAction=emptyHome?`<button class="action prime" data-act="new">${I('plus',16)}新建需求</button>`:`<button class="action" data-act="nav" data-to="all">查看全部需求</button>`
 const list=items.length?(homeList||layout==='list'?tableList(items):kanban(items)):`<div class="emptylist">${I(emptyHome?'list':'search',26)}<b>${emptyText}</b>${emptyAction}</div>`
 const unit=homeList?'需求':'任务'
 const hint=homeList?'点击需求查看流程与动态':'点击任务切换流程，点击节点查看执行记录'
 $('#main').innerHTML=notice()+hero+controls+list+`<footer class="tablefoot"><span>${items.length} 个${unit} · Orca 本机</span><button data-act="help">${hint}</button></footer>`
}
function paint(){menu();results()}
function clearFilters(){query='';statusFilter='any';repo='*';descending=true}
function showTask(id,scroll=true){
 current=id;
 if(!inScope(currentTask())||statusFilter!=='any'&&currentTask().state!==statusFilter){view='all';scopeBot='';clearFilters()}
 paint();if(scroll)window.scrollTo({top:0,behavior:'instant'});
}
function nav(v,b=''){view=v;scopeBot=b;if(v==='all')layout='list';clearFilters();paint();window.scrollTo(0,0);$('#side').classList.remove('show')}
function notice(){
 const note=unavailable||warnings.join(' ')
 return note?`<div class="syncAlert"><span class="grow">${esc(note)}</span><button class="link" data-act="diagnoseBoard">看板诊断</button><button class="link" data-act="refresh">重新读取</button></div>`:''
}
function openDrawer(t,tab='feed',idx=t.at,round=t.round){
 if(!t)return
 if(!drawer){
   focusBefore=document.activeElement
   drawerOrigin=capturePage()
   tabs.length=0
 }else if(drawer.id===t.id&&(drawer.tab!==tab||drawer.idx!==idx||drawer.round!==round))rememberTab()
 if(drawer?.id!==t.id)details=null
 current=t.id;results()
 drawer={id:t.id,tab:tab==='files'?'files':'feed',idx,round,
   target:tab==='chat'?'end':tab==='node'?idx:tab==='feed'&&['run','wait','stop'].includes(t.state)?'current':'top'}
 drawDrawer(true);fetchDetail()
}
async function fetchDetail(previousTask){
 if(!drawer)return
 const id=drawer.id,version=++seq
 try{
   const data=await invoke('task.detail',{id})
   if(!drawer||drawer.id!==id||version!==seq)return
   const key=JSON.stringify(byId(id))
   if(details&&drawer.version===key&&JSON.stringify(details)===JSON.stringify(data))return
   if((modal||editingDecision()||decisionBusy||document.activeElement?.id==='chattext')&&details)return
   if(drawer.tab==='feed'&&details&&data.decision?.status==='ready'&&data.decision?.eventId!==details.decision?.eventId)drawer.target='current'
   keepDraftOnLink(previousTask,byId(id),details?.decision,data.decision)
   drawer.version=key;details=data
   watchDecision(id,data.decision)
 }catch(e){
   if(!drawer||drawer.id!==id||version!==seq)return
   if(details&&!details.error){toast(tips(e));return}
   details={error:tips(e),id,files:[],messages:[],nodes:[],log:[]}
 }
 const box=tabScroll()
 const scroll=drawer.target==null&&box&&box.scrollHeight-box.scrollTop>box.clientHeight+42?box.scrollTop:null
 const expanded=$$('.activityScroll details[open]').map(x=>x.dataset.fold).filter(Boolean)
 if(box&&scroll===null&&box.scrollHeight>box.clientHeight&&drawer.tab==='feed'&&drawer.target==null)drawer.target='end'
 drawDrawer(false,expanded)
 const fresh=tabScroll()
 if(fresh&&scroll!=null)fresh.scrollTop=scroll
}

function closeDrawer(){
 ++seq
 const origin=drawerOrigin,openedId=drawer?.id
 ++decisionWatch
 clearTimeout(decisionTimer)
 drawerOrigin=null;tabs.length=0;drawer=null;details=null
 $('#layer').innerHTML='';$('#app').inert=false;document.body.classList.remove('lock')
 if(origin)restorePage(origin)
 if(focusBefore?.isConnected)focusBefore.focus({preventScroll:true})
 else $$('#main .titleLink').find(x=>x.dataset.id===openedId)?.focus({preventScroll:true})
}
function drawDrawer(initial=false,expanded=[]){
 const d=drawer,t=byId(d.id)
 if(initial){$('#layer').innerHTML='<div class="veil" data-act="back"><section class="drawer activityDrawer" role="dialog" aria-modal="true" aria-labelledby="taskname"></section></div>';$('#app').inert=true;document.body.classList.add('lock')}
 $('.drawer').innerHTML=activityHeader(t,d)+`<div class="drawerBody">${!details?loadingPanel():details.error?loadingPanel(details.error):d.tab==='files'?filePage(t):activityPage(t,d)}</div>`
 if(initial)$('.drawer [data-act=closeDrawer]').focus({preventScroll:true})
 if($('.activityScroll')){
   // Restore open records before measuring where the last question starts.
   if(expanded.length)for(const fold of $$('.activityScroll details'))if(expanded.includes(fold.dataset.fold))fold.open=true
   connectActivity(d)
 }
}
function loadingPanel(error=''){
 return `<div class="emptylist">${I(error?'notice':'run',22,error?'':'spin')}<b>${esc(error)||'正在读取任务记录…'}</b>${error?'<button class="action" data-act="retry">重试</button>':''}</div>`
}
function fileLink(t,file){
 const i=files.findIndex(x=>x.toLowerCase()===file.toLowerCase())
 const label=i>=0?labels[i]+' · '+stages[i]:file.toLowerCase()==='requirements.md'?'原始需求 · 任务输入':'工作树文档'
 return `<button class="filelink" ${cmd('file',t)} data-file="${esc(file)}"><span class="filetile">${I('paper',19)}</span><span class="grow"><b class="row cut">${esc(file)}</b><span class="meta">${label}</span></span>${I('right',16)}</button>`
}
function filePage(t){
 const order=['requirements.md',...files.map(f=>f.toLowerCase())]
 const rank=f=>{const i=order.indexOf(f.toLowerCase());return i<0?100:i}
 return `<div class="fileList scroll"><div class="row between wrap"><h3 class="row">${I('folder',19)}.vibe/</h3>${t.path?`<button class="small row link" ${cmd('copy',t)}>${I('copy',14)}复制路径</button>`:''}</div>
 <p class="mut small any subtext mono">${treeCredit(t)?esc(treeCredit(t))+' · ':''}${esc(pathOf(t))}
 ${t.treeId&&t.treeProof==='comment'?`<button class="link small" ${cmd('chooseTree',t)}>核对关联</button>`:''}</p>
 ${[...details.files].sort((a,b)=>rank(a)-rank(b)).map(f=>fileLink(t,f)).join('')||`<div class="emptylist">${I('folder',26)}${t.missing?'原工作树已移除或不在本机列表，仍可查看节点动态。':!t.treeId?'尚未关联工作树。':'暂未找到 .vibe 目录中的 Markdown 产物。'}${canBindTree(t)?'<small>可在右上角选择工作树。</small>':''}</div>`}
 ${details.files.length?'<p class="formnote subtext">点击预览当前文件。也可以在 Orca 编辑器中打开。</p>':''}</div>`
}
function overlay(type,inside,kind='',preserve=false){
 reportView.close()
 if(!modal)oldFocus=document.activeElement;
 modal=type;$('#app').inert=true;$('#layer').inert=true;document.body.classList.add('lock');
 $('#over').innerHTML=`<div class="veil middle nest" data-act="dim"><section class="modal ${kind} scroll" role="dialog" aria-modal="true" aria-labelledby="modalTitle"><div class="modalNav">${navigation(true)}${tool('closeModal','close',type==='work'?'关闭预览':'关闭窗口')}</div>${inside}</section></div>`;
 if(!preserve)$('#over [data-act=closeModal]')?.focus({preventScroll:true});
}
function dismiss(){
 if(deleting||treeReview?.saving)return
 diagnosticView=null
 treeReview=null
 stopHistory()
 reportView.close()
 decisionReview=null;deletion=null;preview=null;$('#over').innerHTML='';modal=null;$('#app').inert=!!drawer;$('#layer').inert=false;if(!drawer)document.body.classList.remove('lock');if(oldFocus?.isConnected)oldFocus.focus({preventScroll:true})
}
const mh=(title,sub='')=>`<div class="dialogTop"><div class="grow"><h2 id="modalTitle">${title}</h2>${sub?`<div class="small mut subtext">${sub}</div>`:''}</div></div>`;

// A new selection starts empty. A comment match can only confirm its existing instance.
let treeReview=null,refreshAfterBinding=false
const treeHeading=(state,title)=>mh(title,esc(state.label))
const treeFooter=(action,label,enabled=true,back=false)=>`<footer class="drawerFooter">
 <button class="action" data-act="${back?'changeTree':'closeModal'}">${back?'重新选择':'取消'}</button>
 <button class="action prime" data-act="${action}" ${enabled?'':'disabled'}>${label}</button></footer>`
function treeProblem(state,message){
 if(state!==treeReview)return
 state.selection=null
 overlay('chooseTree',treeHeading(state,'核对工作树')+
 `<p class="formbody treeMessage" role="alert">${esc(message)}</p>${treeFooter('chooseTree','重新读取')}`,'treeModal')
}
async function chooseTree(t){
 if(!canReviewTree(t)||drawer?.id!==t.id){
   if(modal==='chooseTree')dismiss()
   await refresh(true)
   return
 }
 const state=treeReview={id:t.id,chatId:t.chatId,label:num(t)+' · '+t.title}
 overlay('chooseTree',treeHeading(state,'关联工作树')+
 `<p class="formbody treeMessage" role="status">${I('run',16,'spin')} 正在读取本机工作树…</p>`,'treeModal')
 try{
   const {trees,token}=await invoke('tree.options',{id:t.id})
   if(state!==treeReview||modal!=='chooseTree')return
   if(!trees?.length)return treeProblem(state,'暂无可关联的工作树。已建树时，请稍后重新读取。')
   if(!token||trees.some(w=>!w.id||!w.path||w.instance==null))return treeProblem(state,'工作树信息不完整，请重新读取。')
   Object.assign(state,{trees,token})
   if(t.treeId&&t.treeProof==='comment'){
     if(trees.length!==1||trees[0].id!==t.treeId||trees[0].instance!==t.treeInstance)
       return treeProblem(state,'工作树已变化，请刷新后核对。')
     return reviewTree(state,trees[0])
   }
   showTrees(state)
 }catch(e){treeProblem(state,tips(e))}
}
function treeDetails(tree){
 return `<span class="bindingInfo"><strong>${esc(tree.repo||'未标注项目')}</strong>
 <span class="bindingBranch">${I('branch',14)}${esc(tree.branch||'未指定分支')}</span>
 <span class="bindingPath">${esc(tree.path)}</span></span>`
}
function showTrees(state){
 state.selection=null
 overlay('chooseTree',treeHeading(state,'关联工作树')+
 `<div class="formbody treeBody scroll"><p>按项目、任务分支和完整路径选择这条需求的工作树。</p>
 <div class="treeOptions" role="radiogroup" aria-label="可关联的工作树">${state.trees.map((tree,i)=>
   `<label class="treeOption"><input type="radio" name="treeChoice" value="${i}">${treeDetails(tree)}</label>`).join('')}</div></div>
 ${treeFooter('previewTree','核对关联',false)}`,'treeModal')
}
function previewTree(){
 const state=treeReview,input=$('#over input[name=treeChoice]:checked')
 if(!state||!input||modal!=='chooseTree')return
 const tree=state.trees[Number(input.value)]
 if(!tree)return
 reviewTree(state,tree)
}
function reviewTree(state,tree){
 state.selection=tree
 overlay('reviewTree',treeHeading(state,'核对工作树')+
 `<div class="formbody treeBody scroll"><div class="treeOption chosen">${treeDetails(tree)}</div>
 <p>请确认这棵工作树专用于本需求。关联只保存在本机看板中，代码和分支保持不变。删除需求时会单独核对是否移除工作树。</p></div>
 ${treeFooter('bindTree','确认关联',true,!byId(state.id)?.treeId)}`,'treeModal')
}
async function bindTree(){
 const state=treeReview
 if(!state?.selection||state.saving||modal!=='reviewTree')return
 const t=byId(state.id)
 if(drawer?.id!==state.id||!canReviewTree(t)||t.chatId!==state.chatId)
   return treeProblem(state,'需求关联已变化，请重新读取。')
 state.saving=true
 const button=$('#over [data-act=bindTree]')
 button.disabled=true
 button.textContent='正在关联…'
 const {id,token,selection:{id:treeId,instance}}=state
 try{
   const saved=await invoke('tree.bind',{id,treeId,instance,token})
   if(saved?.ok!==true)throw Error('未能核实关联结果，请重新读取。')
 }catch(e){
   state.saving=false
   return treeProblem(state,tips(e))
 }
 state.saving=false
 if(state!==treeReview)return
 dismiss()
 toast('工作树已关联')
 if(loading)refreshAfterBinding=true
 else await refresh(true)
}

let deletion=null,deleting=false
const trash=t=>t.orphan?'':tool('remove','trash','删除任务 '+num(t),`data-id="${esc(t.id)}"`,'trash')
const cancelDeletion=`<button class="action" data-act="closeModal">取消</button>`
function deleteLine(icon,title,content=''){
 return `<div class="deleteLine">${I(icon,16)}<div><b>${esc(title)}</b>${content}</div></div>`
}

function deletionTitle(t){return t.number?'删除任务 '+num(t):'删除独立对话'}
function historyChoices(p){
 if(!p.chats.some(c=>!c.keep||c.keep==='已关闭'))return ''
 return `<div class="historyChoices" aria-label="聊天处理方式">${[['permanent','永久删除聊天'],['close','关闭并保留历史']].map(([mode,label])=>`<button data-act="historyMode" data-val="${mode}" aria-pressed="${p.mode===mode}">${label}</button>`).join('')}</div>`
}
function waitForChildren(p,c){
 return p.mode==='permanent'&&c.bot==='FeatureDev'&&p.chats.some(x=>!x.keep&&x.bot!=='FeatureDev')
}
function historyQueue(p,targets,keep,verified){
 const total=verified+targets.length
 return `<div class="historyQueue">
   <div class="row between"><b>${total>1?'逐条删除聊天':'在 Orca 删除原聊天'}</b><span class="historyCount">${verified} / ${total} 已核实</span></div>
   ${targets.some(c=>waitForChildren(p,c))?'<p><b>先删除并核实子 Bot 的支线聊天，最后删除 FeatureDev 对话。</b></p>':''}
   <p>点「定位聊天」，在 Orca 左侧对应聊天的 <b>⋯</b> 菜单选 <b>删除聊天</b>。只有你能在 Orca 里确认，删除后无法恢复。</p>
   <div class="historyTargets">${targets.map(c=>`<div class="historyTarget" data-slot="${c.slot}"><div class="grow"><b class="row">${I(c.bot,15)}${esc(c.bot)}</b><div class="historySubject">${esc(c.title||p.title)}</div>${c.closed?'<small>已关闭，定位会重新打开</small>':''}</div><button class="action" data-act="locateChat" data-val="${c.slot}" ${!p.review||waitForChildren(p,c)?'disabled':''}>${waitForChildren(p,c)?'等待支线删除':'定位聊天'} ${I('out',13)}</button></div>`).join('')}</div>
   <p id="historyStatus" role="status" aria-live="polite">${p.number?'核实聊天已删除后，再确认清理任务。':'看板核实后会自动移除这条对话。'}</p>
   ${keep?`<p>保留 ${keep}</p>`:''}
 </div>`
}
function stopHistory(){
 clearTimeout(deletion?.timer)
 if(deletion)deletion.watch=null
}
function checkLater(request,watch){
 if(request===deletion&&request.watch===watch&&!document.hidden)
   request.timer=setTimeout(()=>checkHistory(request,watch),3500)
}
function historyStatus(text,warn=false){
 const line=$('#historyStatus')
 if(line){line.textContent=text;line.classList.toggle('warn',warn)}
}
async function locateHistory(slot){
 const request=deletion,p=request?.plan
 if(!p?.review||!p.chats.some(c=>c.slot===slot&&!c.keep&&!waitForChildren(p,c))||request.locating)return
 stopHistory()
 const watch=request.watch={id:p.id,review:p.review,slot}
 request.locating=true
 $$('.historyTarget').forEach(el=>el.classList.toggle('following',Number(el.dataset.slot)===slot))
 $$('.historyTarget button').forEach(b=>b.disabled=true)
 historyStatus('正在核对归属并打开原聊天…')
 try{
   await invoke('task.locateChat',watch)
   if(deletion!==request||request.watch!==watch)return
   historyStatus('等待你在 Orca 中删除这条聊天，随后自动核实。')
   checkLater(request,watch)
 }catch(e){
   if(deletion===request){historyStatus(tips(e),true);stopHistory();allowHistoryRetry()}
 }finally{
   request.locating=false
   if(deletion===request)$$('.historyTarget button').forEach(b=>{
     const c=p.chats.find(x=>x.slot===Number(b.dataset.val))
     b.disabled=!c||waitForChildren(p,c)||Boolean(request.watch&&request.watch.slot!==c.slot)
   })
 }
}
async function checkHistory(request,watch){
 if(request!==deletion||!watch||watch!==request.watch||request.locating||watch.checking)return
 clearTimeout(request.timer)
 watch.checking=true
 try{
   const result=await invoke('task.checkHistory',{id:watch.id,review:watch.review,slot:watch.slot})
   if(request!==deletion||watch!==request.watch)return
   if(result.present===true){
     if(result.closed)historyStatus('这条聊天已关闭，历史仍在。请在 Orca 选择「删除聊天」。',true)
     else historyStatus('这条聊天仍在 Orca 中。删除后看板会自动核实。')
     checkLater(request,watch)
     return
   }
   if(result.present!==false)throw Error('未能核实聊天状态，请重新检查。')
   stopHistory()
   const p=request.plan
   const verified=(request.verified||0)+1
   if(p.number&&result.taskPresent){
     await previewDelete(byId(p.id)||p,'permanent',verified)
     return
   }
   dismiss()
   if(drawer)closeDrawer()
   delete drafts[p.id]
   await refresh(true)
   if(byId(p.id)||unavailable)toast('已核实聊天移除，请刷新核对任务状态。')
   else toast(p.number?'聊天已移除，原事项不在列表。请在 Orca 核对工作树目录。':'聊天已从 Orca 和看板移除')
 }catch(e){
   if(deletion===request&&watch===request.watch){historyStatus(tips(e),true);stopHistory();allowHistoryRetry()}
 }finally{watch.checking=false}
}
function allowHistoryRetry(){
 const button=$('#over [data-act=checkHistory]')
 if(button){button.dataset.act='recheck';button.textContent='重新检查'}
}
function reviewHistory(){
 if(deletion?.locating)return
 const d=deletion
 if(!d)return
 const targets=d.plan.chats.filter(c=>!c.keep)
 if(d.watch){checkHistory(d,d.watch);return}
 if(targets.length===1){
   d.watch={id:d.id,review:d.plan.review,slot:targets[0].slot}
   historyStatus('正在核对 Orca 聊天列表…')
   checkHistory(d,d.watch)
 }else previewDelete(byId(d.id)||d.plan,d.mode,d.verified)
}
function deletionDetails(p,verified=0){
 const {tree:w}=p,stop=p.blocked.length>0
 const rank=c=>p.mode==='permanent'&&c.bot==='FeatureDev'?team.length:team.indexOf(c.bot)
 const chats=[...p.chats].sort((a,b)=>rank(a)-rank(b))
 const close=chats.filter(c=>!c.keep),keep=chats.filter(c=>c.keep)
 const labels=arr=>arr.map(c=>esc(c.bot)+(c.keep?'（'+esc(c.keep)+'）':'')).join('、')
 const waiting=p.mode==='permanent'&&close.length>0
 const choices=historyChoices(p)
 const details=close.length?`<details class="deleteChats"><summary>${labels(close)}</summary>${close.map(c=>`<p>${esc(c.bot)} · ${esc(c.title||'独立对话')}</p>`).join('')}</details>`:''
 const rows=[
   p.number?deleteLine('grid','从看板移除这条任务',`<p>${p.cancel?'清理任务时先尝试取消未结束的事项。Orca 拒绝后会停止。':'保留 Orca 里的事项记录。'}</p>`):'',
   waiting?'':deleteLine('chat',close.length?'关闭 '+close.length+' 个对话，保留历史':verified?'已核实移除 '+verified+' 条聊天':keep.length?'保留对话和历史':'未找到待删除的聊天',details+(keep.length?`<p>保留 ${labels(keep)}</p>`:'')),
   !p.number&&!w.path?'':deleteLine('branch',w.keep?(w.path?'保留工作树':'工作树'):'移除工作树',`${w.path?`<p class="deletePath">${esc(w.path)}</p>`:''}${w.branch?`<p class="deleteRef">${esc(w.branch)}</p>`:''}${w.keep?`<p>${esc(w.keep)}</p>`:`<p>${w.reports?'包含 '+w.reports+' 份 .vibe 文档。':''}${w.terminals&&!stop?'移除时会停止树内的 '+w.terminals+' 个终端。':''}目录移除后无法从看板恢复。</p>`}`)
 ].join('')
 const changed=!w.keep&&(w.dirty||w.ignored)
 const alarm=changed?`<div class="deleteWarning">
   <b>${w.dirty?'删除会丢弃 '+w.dirty+' 项未提交或未跟踪的改动':'工作树包含 Git 忽略的文件'}</b>
   <p>${w.ignored?w.ignored+' 个被忽略的文件或目录会随工作树移除。':''}请先备份要保留的文件。</p>
   <details><summary>查看变更清单${w.dirty+w.ignored>w.files.length?'（前 '+w.files.length+' 项）':''}</summary>
   <div class="changeFiles scroll">${w.files.map(f=>`<div><span>${esc(f.status==='!!'?'忽略':f.status==='??'?'新增':f.status.trim())}</span>${esc(f.name)}</div>`).join('')}</div></details>
   </div>`:''
 const reason=stop?`<div class="deleteStop" role="alert"><div class="row between"><b>${p.historyBlocked?'暂不能清理任务':'暂不能移除工作树'}</b>${waiting&&p.review?'<button class="link" data-act="recheck">重新检查</button>':''}</div>${p.blocked.map(s=>`<p>${esc(s)}</p>`).join('')}</div>`:''
 const branch=!waiting&&!stop&&!w.keep?`<label class="deleteBranch"><input type="checkbox" id="removeBranch">同时删除本地分支（仅限 Orca 确认已合并）</label>`:''
 const confirm=!waiting&&!stop&&p.challenge?`<label class="deleteType">输入 <strong>${esc(p.challenge)}</strong> 确认丢弃上述内容<input id="deleteText" type="text" spellcheck="false" autocomplete="off" placeholder="${esc(p.challenge)}"></label>`:''
 const history=waiting?historyQueue(p,close,labels(keep),verified):''
 const leave=verified||waiting?'<button class="action" data-act="closeModal">返回看板</button>':cancelDeletion
 const action=p.mode==='close'&&close.length?'确认关闭并移除':!w.keep?'确认移除工作树':'从看板移除'
 return `<div class="deleteBody">${choices}${reason}${history}${rows}${alarm}${branch}${confirm}</div>
 <footer class="deleteFooter">${w.path&&!w.keep?`<button class="link" data-act="inspectTree" data-id="${esc(p.id)}">打开工作树 ${I('out',13)}</button>`:''}
 ${leave}${waiting&&p.review?`<button class="action prime" data-act="checkHistory">核实删除结果</button>`:stop?`<button class="action prime" data-act="recheck">重新检查</button>`:`<button class="action danger" data-act="confirmDelete" ${p.challenge||!p.token?'disabled':''}>${I('trash',15)}${action}</button>`}</footer>`
}
function deleteProblem(request,error){
 stopHistory()
 deletion={id:request.id,heading:request.heading,mode:request.mode,verified:request.verified}
 overlay('delete',request.heading+`<div class="deleteBody"><div class="deleteStop" role="alert"><b>未完成删除</b><p>${esc(tips(error))}</p></div></div><footer class="deleteFooter">${cancelDeletion}<button class="action prime" data-act="recheck">重新检查</button></footer>`,'deleteModal')
}
async function previewDelete(t,mode='permanent',verified=0){
 if(!t||t.orphan||deleting||sending)return
 const previousReview=deletion?.plan?.review
 stopHistory()
 const request=deletion={id:t.id,mode,verified,heading:mh(deletionTitle(t),esc(t.title))}
 overlay('delete',request.heading+`<div class="deleteBody"><p class="row" role="status">${I('run',15,'spin')}正在核对会话和工作树…</p></div><footer class="deleteFooter">${cancelDeletion}</footer>`,'deleteModal')
 try{
   const p=await invoke('task.previewDelete',{id:t.id,mode,previousReview:previousReview||''})
   if(modal!=='delete'||deletion!==request)return
   request.heading=mh(deletionTitle(p),esc(p.title))
   request.plan=p
   request.verified=p.verified??verified
   overlay('delete',request.heading+deletionDetails(p,request.verified),'deleteModal')
   $('#over .deleteFooter [data-act=closeModal]')?.focus({preventScroll:true})
 }catch(e){if(modal==='delete'&&deletion===request)deleteProblem(request,e)}
}
async function confirmDelete(){
 const request=deletion,p=request?.plan,confirmation=$('#deleteText')?.value||''
 if(modal!=='delete'||deleting||!p?.token||p.blocked.length||confirmation!==p.challenge)return
 deleting=true
 const branch=$('#removeBranch')?.checked===true
 $$('.deleteModal button,.deleteModal input').forEach(b=>b.disabled=true)
 $('#over [data-act=confirmDelete]').innerHTML=I('run',15,'spin')+'删除中…'
 try{
   const receipt=await invoke('task.delete',{id:p.id,token:p.token,branch,confirmation})
   deleting=false
   dismiss()
   if(drawer)closeDrawer()
   delete drafts[p.id]
   tasks=tasks.filter(t=>t.id!==p.id)
   if(current===p.id)current=tasks[0]?.id||null
   paint()
   const notes=receipt.steps.filter(s=>!s.startsWith('已关闭 '))
   if(receipt.closed)notes.unshift('已关闭 '+receipt.closed+' 个对话，历史仍可查看')
   if(p.tree.keep&&p.tree.path)notes.push('已保留关联的工作树')
   if(notes.length)overlay('receipt',mh('已从看板移除 '+num(p),esc(p.title))+`<div class="deleteBody">${notes.map(note=>deleteLine('tick',note)).join('')}</div><footer class="deleteFooter"><button class="action prime" data-act="closeModal">完成</button></footer>`,'deleteModal')
   else toast('任务已从看板移除')
   await refresh(true)
 }catch(e){
   deleting=false
   deleteProblem(request,e)
   await refresh(true)
 }
}

function help(){
 const parts=[['chat','新建需求','填写需求描述，可指定目标项目和基准分支。提交后，Orca 会新开一段 FeatureDev 对话。'],['history','追踪每个节点','点顶部节点查看进度和回执。当前节点之前的步骤都显示「已完成」。最后一步 Merge 在事项结项后显示「已完成」。返工时，点沿用的节点可回看上次记录。FeatureDev 总结默认折叠。点「最新动态」可直达底部待确认卡，回答发送后可在原节点回看。展开 Worker 查看执行状态。「待验收」表示 Worker 已完成，Bot 还没发回回执。点「详细日志」查看工具状态和事项记录。派发回前面的节点时，可切换轮次。'],['branch','查看工作树与文档','点击工作树直接跳到对应目录。点击任务动态里的产物，预览当前 .vibe 文档。点击图表可放大、缩放和拖动，点「源码」可核对 Mermaid 内容。移除工作树后只能看保留的事项记录。'],['grid','任务从哪里来','看板读取本机 8 个 Bot 的事项和聊天。每个事项显示为一个任务，派发给子 Bot 的聊天归到对应节点。首页展示 FeatureDev 的事项和看板刚提交的需求。普通聊天在「Bot 记录」里查看。先按 Orca 的关联记录定位工作树，缺少关联时自动核对 FeatureDev 在事项里写的完整工作树 ID。有冲突时再手动核对。'],['trash','删除任务','永久删除时，先处理支线聊天，最后处理 FeatureDev。点「定位聊天」，在 Orca 原聊天的菜单里选「删除聊天」。看板会核对包括已关闭聊天在内的完整列表。保留历史可选「关闭并保留历史」。专用工作树另行确认，主聊天和共用聊天保留。'],['wait','待确认与刷新','直接在动态里回答 FeatureDev 的问题。可选推荐项，也可以自填，全部答完再提交。重要操作会再次请你核对。已发送后等待 Bot 回应，别重复提交。遇到无法核实的问题，可从原对话处理。']];
 parts.push(['pulse','诊断日志','打开需求点「诊断」，查看该需求的节点判定、状态变化和首条消息。侧栏底部的脉冲图标可查看全部需求和列表耗时。两处均可导出或清除对应的诊断日志，已导出的文件会保留。'])
 overlay('help',mh('SDD Dashboard','<span class="helpMeta"><span>开发者 <strong>liuzhengliang</strong></span><span>v1.8.4 · Orca 本机</span></span>')+`<div class="formbody">${parts.map(([ic,h,p])=>`<div class="infoBlock"><span class="helpico">${I(ic,19)}</span><div><b>${h}</b><p>${p}</p></div></div>`).join('')}<div class="row between"><span class="mut small">返回可逐层退回，首页会清除筛选。</span><button class="action prime" data-act="closeModal">知道了</button></div></div>`)
}
const exampleRequirement='订单列表支持按交付日期筛选'
function newDialog(){
 const project=projects.find(x=>x.id===draftNew?.repo)||projects.find(x=>x.name===repo)
 draftNew={repo:project?.id||'',base:project&&draftNew?.repo===project.id?draftNew.base:project?.base||'',text:draftNew?.text||''}
 const choices=projects.map(p=>choice(p.id,p.name+(projects.filter(x=>x.name===p.name).length>1?' · '+p.path:''),draftNew.repo)).join('')

 overlay('new',mh('新建需求')+
 `<div class="formbody requestForm">
 <div class="row between"><label for="first" class="label">需求描述</label><button data-act="example" class="idea">填入示例</button></div>
 <div class="editor"><textarea id="first" placeholder="例如，${exampleRequirement}" maxlength="3000" required>${esc(draftNew.text)}</textarea></div>
 <div class="formgrid"><div><label class="label" for="newRepo">目标项目</label><div class="field">${I('repo',16)}<select id="newRepo">${choice('','不指定项目',draftNew.repo)+choices}</select></div></div>
 <div><label class="label" for="base">基准分支</label><div class="field">${I('branch',16)}<input id="base" value="${esc(draftNew.base)}" autocomplete="off" maxlength="120" placeholder="可选，默认当前分支"></div></div></div>
 <div class="launchError" role="alert" hidden><span></span><button class="link" data-act="diagnoseBoard">查看诊断日志</button></div>
 <div class="bottomline"><span id="recipient" role="status"></span><button data-act="create" class="action prime" disabled>${I('send',16)}<span>提交需求</span></button></div>
 </div>`);
 updateNew();$('#first').focus({preventScroll:true})
}
function updateNew(){
 const available=bots.some(v=>v.name==='FeatureDev'&&!v.paused)
 const recipient=$('#recipient')
 recipient.classList.toggle('unavailable',!available)
 recipient.textContent=available?'发送给 FeatureDev，后续在本页确认':'FeatureDev 不可用，请检查 Bot 状态'
 $('#base').disabled=!draftNew.repo||sending
 $('#first').disabled=sending
 $('#newRepo').disabled=sending
 const send=$('[data-act=create]')
 send.disabled=sending||!available||!draftNew.text.trim()
 send.querySelector('span').textContent=sending?'发送中…':'提交需求'
}
async function createTask(){
 if(sending||modal!=='new'||$('[data-act=create]').disabled)return
 $('.launchError').hidden=true
 sending=true;updateNew()
 try{
   const {base,repo:project,text}=draftNew
   const result=await invoke('chat.create',{base:base.trim(),project,text})
   draftNew=null
   if(modal==='new')dismiss()
   if(drawer)closeDrawer()
   nav('all');follow=result.chatId
   toast(result.chatId?'需求已发送给 FeatureDev。':'已发送给 FeatureDev，创建事项后将显示在首页。')
   await refresh(true)
   setTimeout(()=>refresh(true),3200)
 }catch(e){
   if(modal==='new'&&$('.launchError')){
     $('.launchError span').textContent=tips(e)
     $('.launchError').hidden=false
   }else toast(tips(e))
 }
 finally{sending=false;if(modal==='new')updateNew()}
}
async function sendChat(){
 if(sending||!drawer||!canChat(byId(drawer.id)))return
 const id=drawer.id,text=drafts[id]?.trim()
 if(!text)return
 sending=true
 $('#chattext').disabled=true;$('[data-act=send]').disabled=true
 try{
  await invoke('chat.reply',{id,text});delete drafts[id]
  if(drawer?.id===id&&$('#chattext'))$('#chattext').value=''
  toast('已发送到原对话。');await refresh(true);setTimeout(()=>refresh(true),3500)
 }catch(e){toast(tips(e))}
 finally{sending=false;if(drawer?.id===id&&$('#chattext')){$('#chattext').disabled=false;$('[data-act=send]').disabled=!drafts[id]?.trim()}}
}

async function openWork(t,file){
 if(!details?.files.includes(file))return
 const job=preview={id:t.id,file}
 overlay('work',`<div class="dialogTop"><div class="grow"><div class="row gap12"><span class="idt focusnumber">${num(t)}</span><h2 class="cut" id="modalTitle">${esc(t.title)}</h2></div><div class="metas">${I('repo',15)}${esc(t.repo)}<i class="metadiv"></i>${I('branch',15)}<span class="mono cut">${esc(t.branch)}</span></div></div></div>
 <div class="pathline">${I('folder',17)}<div class="grow mono">${esc(pathOf(t))}</div>${tool('copy','copy','复制工作树路径',`data-id="${esc(t.id)}"`)}${treeAction(t)}</div>
 <div class="explorer"><div class="folderpane scroll"><div class="row dirTitle">${I('down',14)}${I('folder',16)}.vibe/</div>
 ${details.files.map(f=>`<button class="filetab ${f===file?'on':''}" ${cmd('file',t)} data-file="${esc(f)}" aria-pressed="${f===file}">${I('paper',14)}${esc(f)}</button>`).join('')}</div>
 <div class="docpane scroll"><div class="dochead"><b class="windowTitle">${esc(file)}</b><button class="row link small" ${cmd('editor',t)} data-file="${esc(file)}">在 Orca 打开 ${I('go',14)}</button></div><article class="md">读取中…</article></div></div>
 <footer class="drawerFooter"><span class="small mut" id="docnote">工作树当前文件 · 只读预览</span><button class="action" data-act="closeModal">返回任务</button></footer>`,'work',modal==='work')
 $('.filetab.on')?.scrollIntoView?.({block:'nearest',inline:'nearest'})
 try{
  const result=await invoke('report.read',job)
  if(preview!==job||modal!=='work')return
  reportView.open($('.md'),result.text,job)
  if(result.truncated)$('#docnote').textContent='仅预览前 160 KB，完整内容请在 Orca 打开。'
 }catch(e){if(preview===job&&modal==='work')$('.md').textContent=tips(e)}
}
async function copyPath(t){
 try{await navigator.clipboard.writeText(t.path);toast('已复制工作树路径')}catch{
   const el=document.createElement('textarea');($('.pathline')||$('.fileList')).append(el);el.value=t.path;el.select()
   try{if(!document.execCommand('copy'))throw Error();toast('已复制工作树路径')}catch{toast('请选择路径文字复制')}finally{el.remove()}
 }
}

async function jump(name,payload){
 try{await invoke(name,payload)}catch(e){toast(tips(e))}
}
async function refresh(force=false){
 if(loading||decisionBusy||editingDecision())return
 const began=performance.now(),metric={at:Date.now(),force}
 loading=true
 const btn=$('.sync')
 if(btn)btn.innerHTML=I('run',13,'spin')+'同步中'
 try{
   const data=await invoke('board.load',{force})
   metric.requestMs=Math.round(performance.now()-began)
   metric.updated=data.updated
   metric.mode=data.loadMode
   metric.rows=data.tasks.length
   if(decisionBusy||editingDecision())return
   const old=currentTask()
   const oldDrawer=drawer&&byId(drawer.id)
   ;({tasks,orphans,projects,bots,warnings,updated:lastUpdate}=data)
   unavailable=''
   if(follow){
     const t=tasks.find(t=>t.chatId===follow&&t.owner==='FeatureDev'&&!t.shared)
     if(t){
       current=t.id;follow=''
       if(!drawer&&!modal&&view==='all'&&!query)openDrawer(t,'feed')
     }
   }
   if(!byId(current)){
     const next=old?.chatId&&tasks.find(t=>t.chatId===old.chatId)
     current=next?.id||tasks[0]?.id||null
   }
   if(drawer&&!byId(drawer.id)){
     const next=oldDrawer?.chatId&&tasks.find(t=>t.chatId===oldDrawer.chatId)
     if(next){drawer.id=next.id;drawer.round=next.round;drawer.idx=next.at;details=null}
     else{if(modal)dismiss();closeDrawer()}
   }
   if(!drawer&&!modal&&force&&query&&!tasks.some(inScope))statusFilter='any'
   if(oldDrawer&&drawer&&!modal&&!decisionBusy&&!editingDecision()&&document.activeElement?.id!=='chattext') {
      const row=byId(drawer.id)
      if(oldDrawer&&drawer.round===oldDrawer.round&&row&&oldDrawer.round!==row.round){
        drawer.round=row.round;drawer.idx=row.at;drawer.target='current'
      }
      await fetchDetail(oldDrawer)
   }
 }catch(e){unavailable=tips(e);metric.error=unavailable;metric.requestMs??=Math.round(performance.now()-began)}
 finally{
   loading=false
   const wasSearch=document.activeElement?.id==='search',pos=wasSearch?$('#search').selectionStart:0
   const paintAt=performance.now()
   paint()
   metric.domMs=Math.round(performance.now()-paintAt)
   metric.totalMs=Math.round(performance.now()-began)
   viewMetrics.push(metric)
   if(viewMetrics.length>15)viewMetrics.shift()
   if(!document.hidden)requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(!document.hidden)metric.frameMs=Math.round(performance.now()-began)
   }))
   if(wasSearch){$('#search').focus();$('#search').setSelectionRange(pos,pos)}
   if(modal==='new')updateNew()
   if(refreshAfterBinding){refreshAfterBinding=false;refresh(true)}
 }
}

function mobileMenu(open){$('#side').classList.toggle('show',open)}
document.addEventListener('click',e=>{
 if(deleting||decisionBusy||treeReview?.saving){e.preventDefault();return}
 const x=e.target.closest('[data-act]');if(!x||x.disabled)return;if(sending&&['new','create','send','dim','closeModal','example','previous','home'].includes(x.dataset.act))return;
 const {act,id,to,bot,step,val,file,round}=x.dataset,t=id?byId(id):currentTask();
 if(['back','dim'].includes(act)&&e.target!==x)return;
 if(x.closest('#side')||act==='navclose')mobileMenu(false);
 if(['nav','bot','filter','layout','sort','clear'].includes(act)||(act==='select'&&view!=='all'&&t.id!==current))rememberPage()
 switch(act){
 case 'previous':previous();break
 case 'home':home();break
 case 'nav':nav(to);break;
 case 'bot':nav('bot',bot);break;
 case 'menu':mobileMenu(true);break;
 case 'navclose':break;
 case 'skin':applySkin(currentSkin()==='dark'?'light':'dark');break;
 case 'clear':query='';menu();results();$('#search').focus();break;
 case 'sort':descending=!descending;results();break;
 case 'layout':layout=val;results();break;
 case 'filter':statusFilter=val;results();break;
 case 'select':if(view==='all'||view==='wait'||t.id===current)openDrawer(t,'feed');else showTask(t.id);break;
 case 'node':case 'chat':case 'files':openDrawer(t,act,step===undefined?t.at:Number(step),Number(round)||t.round);break;
 case 'step':
   if(round&&Number(round)!==drawer.round){
     rememberTab()
     drawer.round=Number(round);drawer.target=Number(step)
     drawDrawer()
   }else jumpActivity(Number(step))
   break
 case 'latest':jumpActivity('end');break
 case 'diagnose':openDiagnostics(t);break
 case 'diagnoseBoard':openDiagnostics();break
 case 'exportDiagnostics':exportDiagnostics(x);break
 case 'clearDiagnostics':clearDiagnostics(x);break
 case 'copyDiagnosticPath':copyDiagnosticPath();break
 case 'pickRecommended':applySuggestions();break
 case 'clearChoice':clearDecisionAnswer(+val);break
 case 'locateChoice':focusUnanswered();break
 case 'submitAnswers':submitAnswers(false);break
 case 'approveChoice':submitAnswers(true);break
 case 'currentRound':{const row=byId(drawer.id);drawer.round=row.round;drawer.idx=row.at;drawer.target='current';drawDrawer();break}
 case 'syncDecision':syncDecision();break
 case 'log':openLog(t,step===undefined?null:Number(step),Number(round)||t.round);break
 case 'logFilter':filterLog(val);break
 case 'tab':if(drawer.tab!==val){if(val==='feed'&&tabs.at(-1)?.tab==='feed'){previous();break}
 rememberTab();drawer.tab=val;drawDrawer()}break
 case 'chooseTree':chooseTree(t);break
 case 'previewTree':previewTree();break
 case 'changeTree':if(treeReview)showTrees(treeReview);break
 case 'bindTree':bindTree();break
 case 'tree':case 'editor':jump('tree.open',{id,file:file||null});break
 case 'original':jump('chat.open',{id,i:step===undefined?null:Number(step),r:Number(round)||t.round});break
 case 'file':openWork(t,file);break
 case 'copy':copyPath(t);break
 case 'retry':fetchDetail();break
 case 'expand':jump('board.open',{});break
 case 'refresh':refresh(true);break
 case 'remove':previewDelete(t);break
 case 'historyMode':if(deletion&&!deletion.locating&&val!==deletion.mode)previewDelete(byId(deletion.id),val,deletion.verified);break
 case 'locateChat':locateHistory(Number(val));break
 case 'checkHistory':reviewHistory();break
 case 'recheck':if(byId(deletion?.id))previewDelete(byId(deletion.id),deletion.mode,deletion.verified);else {dismiss();refresh(true)}break
 case 'confirmDelete':confirmDelete();break
 case 'inspectTree':dismiss();jump('tree.open',{id});break
 case 'help':help();break

 case 'new':newDialog();break;
 case 'example':draftNew.text=exampleRequirement;$('#first').value=draftNew.text;updateNew();$('#first').focus();break;
 case 'create':createTask();break;
 case 'send':sendChat();break;
 case 'back':case 'closeDrawer':closeDrawer();break;
 case 'dim':case 'closeModal':dismiss();break;
 }
});
document.addEventListener('input',e=>{
 let x=e.target
 if(x.closest('#decisionForm'))editDecision(x)
 if(x.id==='deleteText')$('#over [data-act=confirmDelete]').disabled=deleting||x.value!==deletion?.plan?.challenge
 if(x.id==='search'){if(!searchSession)rememberPage();searchSession=true;query=x.value;$('#clear').hidden=!query;$('.searchbox kbd').hidden=!!query;results()}
 if(x.id==='first'||x.id==='base'){draftNew[x.id==='first'?'text':'base']=x.value;updateNew()}
 if(x.id==='chattext'){drafts[drawer.id]=x.value;$('[data-act=send]').disabled=!x.value.trim()}
});
document.addEventListener('focusout',e=>{if(e.target.id==='search')searchSession=false})
document.addEventListener('change',e=>{
 const x=e.target;
 if(x.name==='treeChoice'&&treeReview&&modal==='chooseTree'){
   const button=$('#over [data-act=previewTree]')
   if(button)button.disabled=!treeReview.trees?.[Number(x.value)]||!x.checked
 }
 if(x.id==='repoFilter'){rememberPage();repo=x.value;statusFilter='any';results()}
 if(x.id==='newRepo'){draftNew.repo=x.value;draftNew.base=projects.find(p=>p.id===x.value)?.base||'';$('#base').value=draftNew.base;updateNew()}
 if(x.id==='round'){drawer.round=+x.value;drawer.target='top';let t=byId(drawer.id);drawer.idx=drawer.round===t.round?t.at:(t.nodes.filter(n=>n.r===drawer.round).at(-1)?.i??t.at);drawDrawer()}
});
document.addEventListener('keydown',e=>{
 if(deleting||decisionBusy||treeReview?.saving){e.preventDefault();return}
 if(e.isComposing||e.keyCode===229)return;
 if(e.altKey&&e.key==='ArrowLeft'&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)&&canReturn()){
   e.preventDefault();previous();return
 }
 if(e.key==='Escape'){
 e.preventDefault();if(sending)return;if(modal)dismiss();else if(drawer)closeDrawer();else if($('#side').classList.contains('show'))mobileMenu(false);else if(query)$('#clear').click();else document.activeElement.blur();return
 }
 if(e.key==='Tab'&&(modal||drawer)){
 let all=[...(modal?$('.modal'):$('.drawer')).querySelectorAll('a[href],button:not(:disabled),input,textarea,select')].filter(x=>x.getClientRects().length);
 if(!all.length)return;
 if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===all.at(-1)){e.preventDefault();all[0].focus()}
 }
 if(modal==='new'&&(e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();createTask();return}
 if(drawer&&!modal&&e.target.id==='chattext'&&e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat();$('#chattext')?.focus();return}
 if(modal||drawer)return;
 if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();mobileMenu(false);newDialog()}
 if(e.key==='/'&&!e.ctrlKey&&!e.metaKey&&!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)){e.preventDefault();$('#search').focus()}
});
const isEditor=document.body.dataset.mode==='editor'
async function boot(){
 paint()
 const first=refresh()
 if(isEditor){
   // The entry file is only a launcher. Mark the editor ready with its first real view.
   await Promise.race([first,new Promise(resolve=>setTimeout(resolve,2200))])
   try{await orca.document.get()}catch{}
 }
 await first
 setInterval(()=>{if(!document.hidden&&!modal&&!sending&&document.activeElement?.id!=='chattext')refresh()},30000)
 document.addEventListener('visibilitychange',()=>{
   if(document.hidden)return
   if(deletion?.watch)checkHistory(deletion,deletion.watch)
   else if(!modal&&!sending)refresh()
 })
}
boot()
