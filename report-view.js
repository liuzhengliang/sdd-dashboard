'use strict'

// Reports are local, untrusted documents. Never attach their HTML, SVG nodes,
// links or URLs to the page. Only passive images generated locally are shown.
const reportView=(()=>{
  let active=null, viewer=null, serial=0
  const titles={sequenceDiagram:'时序图',flowchart:'流程图',graph:'流程图',classDiagram:'类图',
    stateDiagram:'状态图',erDiagram:'实体关系图',gantt:'甘特图',mindmap:'思维导图',pie:'饼图',journey:'用户旅程'}
  const glyph=(d,size=15)=>'<svg class="ic" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>'
  const expand=glyph('M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4')
  const code=glyph('m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16')
  const areaButtons='<button type="button" class="diagramSource" aria-pressed="false">'+code+'源码</button>'+
    '<button type="button" class="diagramExpand" disabled>'+expand+'放大</button>'

  function documentHTML(text,session){
    const md=markdownit({html:false,linkify:false,typographer:false})
    const rules=md.renderer.rules, fence=rules.fence
    rules.link_open=(tokens,i)=>'<span class="docReference" title="'+esc(tokens[i].attrGet('href'))+'">'
    rules.link_close=()=>'</span>'
    rules.table_open=()=>'<div class="mdtbl"><table>'
    rules.table_close=()=>'</table></div>'
    rules.image=(tokens,i)=>{
      const t=tokens[i],src=t.attrGet('src'),alt=t.content||'文档图片'
      if(!src||/^(?:[a-z][\w+.-]*:|[\\/])/i.test(src))
        return '<span class="docUnavailable">'+esc(alt)+' · 仅预览本地相对路径图片</span>'
      if(session.pictures.length>=24)return '<span class="docUnavailable">图片过多，请在原文件中查看</span>'
      const k=session.pictures.push({src,alt})-1
      return '<span class="docImage" data-picture="'+k+'">'+esc(alt)+' · 读取中…</span>'
    }
    rules.fence=(tokens,i,options,env,self)=>{
      const t=tokens[i]
      if(!/^mermaid(?:\s|$)/i.test(t.info.trim()))return fence(tokens,i,options,env,self)
      const source=t.content.trimEnd(), k=session.charts.push({source})-1
      const type=source.match(/^\s*(\w+)/m)?.[1], name=titles[type]||'Mermaid 图表'
      return '<figure class="diagramCard" data-chart="'+k+'">'+
        '<figcaption><strong>'+I('flow',15)+name+' <small>'+String(k+1).padStart(2,'0')+'</small></strong>'+areaButtons+'</figcaption>'+
        '<div class="diagramDisplay"><span class="diagramPending">正在绘图…</span></div>'+
        '<pre class="diagramCode" hidden><code>'+esc(source)+'</code></pre></figure>'
    }
    return md.render(text)
  }

  function configure(dark){
    const ink=dark?'#e2e7ef':'#303d54', line=dark?'#65768e':'#96a7be'
    const fill=dark?'#303f52':'#edf3ff', border=dark?'#86abdb':'#6185bc'
    const paper=dark?'#26282b':'#ffffff'
    mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,
      theme:'base',htmlLabels:false,maxTextSize:32000,maxEdges:500,
      fontFamily:'-apple-system, BlinkMacSystemFont, "PingFang SC", Arial, sans-serif',
      themeVariables:{darkMode:dark,background:paper,mainBkg:fill,primaryColor:fill,primaryBorderColor:border,
        primaryTextColor:ink,secondaryColor:dark?'#31443e':'#e2f5ea',tertiaryColor:dark?'#453d53':'#f1edff',
        textColor:ink,lineColor:line,edgeLabelBackground:paper,actorBkg:fill,actorBorder:border,
        actorTextColor:ink,actorLineColor:line,signalColor:ink,signalTextColor:ink,
        labelBoxBkgColor:fill,labelBoxBorderColor:border,labelTextColor:ink,loopTextColor:ink,
        noteBkgColor:dark?'#4e432c':'#fff2c8',noteTextColor:ink,noteBorderColor:dark?'#cba663':'#d5ae58'},
      sequence:{wrap:true,width:196,actorMargin:32,wrapPadding:8,mirrorActors:false,useMaxWidth:false},
      flowchart:{htmlLabels:false,useMaxWidth:false}})
  }

  function chartControls(chart,card){
    const source=card.querySelector('.diagramSource'),zoom=card.querySelector('.diagramExpand')
    const display=card.querySelector('.diagramDisplay'),pre=card.querySelector('pre')
    const showCode=on=>{
      source.setAttribute('aria-pressed',String(on))
      source.innerHTML=on?I('flow',15)+'图表':code+'源码'
      display.hidden=on
      pre.hidden=!on
      zoom.hidden=on
    }
    source.onclick=()=>showCode(pre.hidden)
    zoom.onclick=()=>enlarge(chart.image)
    return Object.assign(chart,{card,zoom,display,pre,sourceButton:source,showCode})
  }

  function picture(src,alt){
    const image=new Image()
    image.alt=alt
    image.draggable=false
    image.src=src
    return image
  }
  function thumbnail(image){
    const button=document.createElement('button')
    button.type='button'
    button.className='docThumbnail'
    button.title='点击放大'
    button.setAttribute('aria-label','放大查看'+image.alt)
    button.append(image)
    button.onclick=()=>enlarge(image)
    return button
  }

  async function draw(session){
    const generation=++session.generation
    const stale=()=>active!==session||session.generation!==generation
    if(!session.charts.length)return
    const theme=currentSkin()
    for(const [k,chart] of session.charts.entries()){
      if(stale())return
      const {source,display,zoom,card,pre,sourceButton}=chart
      if(card.dataset.theme===theme||card.dataset.failed)continue
      try{
        if(k>=32||source.length>32000)throw Error('图表超出预览限制')
        if(!k||!session.configured||session.configured!==theme){
          configure(theme==='dark')
          session.configured=theme
        }
        // No live SVG DOM or event bindings. Even a diagram with its own
        // click targets can only be viewed as a static image.
        const {svg}=await mermaid.render('sddFigure'+(++serial),source)
        if(stale())return
        const image=picture('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg),
          card.querySelector('strong').textContent.trim())
        await image.decode()
        if(stale())return
        const previous=chart.image
        chart.image=image
        display.replaceChildren(thumbnail(image))
        zoom.disabled=false
        card.dataset.theme=theme
        if(previous&&viewer?.image===previous)viewer.update(image)
      }catch(error){
        if(stale())return
        card.dataset.failed='true'
        pre.hidden=false
        sourceButton.hidden=zoom.hidden=true
        display.hidden=false
        display.classList.add('docUnavailable')
        display.textContent='图表未能渲染，已显示源码。'+String(error.message||'').split('\n')[0].slice(0,110)
      }
    }
  }
  async function loadPictures(session){
    for(const [k,{src,alt}] of session.pictures.entries()){
      if(session!==active)return
      const slot=session.host.querySelector('[data-picture="'+k+'"]')
      try{
        const {dataUrl}=await invoke('report.image',{...session.job,src})
        if(session!==active)return
        const image=picture(dataUrl,alt)
        await image.decode()
        if(session===active)slot.replaceChildren(thumbnail(image))
      }catch(error){
        slot.classList.add('docUnavailable')
        slot.textContent=alt+' · '+(error.name==='EncodingError'?'图片无法解码':tips(error))
      }
    }
  }

  function open(host,text,job){
    close()
    const session=active={host,job,pictures:[],charts:[],generation:0}
    host.innerHTML=documentHTML(text,session)||'<p>文档为空。</p>'
    host.querySelectorAll('[data-chart]').forEach(card=>chartControls(session.charts[card.dataset.chart],card))
    draw(session)
    loadPictures(session)
  }
  function close(){
    active=null
    viewer?.dialog.close()
    viewer=null
  }
  function themeChanged(){
    if(active)draw(active)
  }

  function enlarge(image){
    if(!image||viewer)return
    const dialog=document.createElement('dialog')
    dialog.className='figureViewer'
    dialog.setAttribute('aria-label','放大查看'+image.alt)
    dialog.innerHTML='<header><strong class="cut">'+esc(image.alt)+'</strong>'+
      '<button data-zoom="out" aria-label="缩小" title="缩小 (−)">'+glyph('M5 12h14',18)+'</button>'+
      '<button data-zoom="actual" title="原始大小 (1)">100%</button>'+
      '<button data-zoom="in" aria-label="放大" title="放大 (+)">'+I('plus',18)+'</button>'+
      '<button data-zoom="fit" title="适应窗口 (0)">'+expand+'适应</button>'+
      '<button data-zoom="close" autofocus aria-label="关闭大图" title="关闭 (Esc)">'+I('close',18)+'</button></header>'+
      '<div class="figureStage"></div><footer>滚轮缩放 · 拖动平移 · 双击切换原始大小</footer>'
    const area=dialog.querySelector('.figureStage'),percent=dialog.querySelector('[data-zoom=actual]')
    const frame=image.cloneNode()
    area.append(frame)
    document.body.append(dialog)
    dialog.showModal()
    let x=0,y=0,scale=1,drag=null,auto=true
    const fitScale=()=>Math.max(.01,Math.min((area.clientWidth-32)/image.naturalWidth,(area.clientHeight-32)/image.naturalHeight,2))
    const limit=(value,bound)=>Math.min(bound,Math.max(-bound,value))
    function paint(){
      const w=scale*image.naturalWidth,h=scale*image.naturalHeight
      x=limit(x,Math.max(0,(w-area.clientWidth)/2+24))
      y=limit(y,Math.max(0,(h-area.clientHeight)/2+24))
      // Resize vectors at their target resolution so zoomed labels stay sharp.
      frame.style.width=w+'px'
      frame.style.height=h+'px'
      frame.style.left=((area.clientWidth-w)/2+x)+'px'
      frame.style.top=((area.clientHeight-h)/2+y)+'px'
      percent.textContent=Math.round(scale*100)+'%'
    }
    function fit(){
      auto=true
      scale=fitScale()
      x=y=0
      paint()
    }
    function zoom(to,point){
      const next=Math.max(Math.min(.1,fitScale()),Math.min(6,to)),rect=area.getBoundingClientRect()
      const px=point?point.clientX-rect.left-rect.width/2:0,py=point?point.clientY-rect.top-rect.height/2:0
      x=px+(x-px)*next/scale
      y=py+(y-py)*next/scale
      scale=next
      auto=false
      paint()
    }
    const operations={in:()=>zoom(scale*1.25),out:()=>zoom(scale/1.25),actual:()=>zoom(1),fit,close:()=>dialog.close()}
    dialog.onclick=e=>{
      if(e.target===dialog)dialog.close()
      const action=e.target.closest('[data-zoom]')?.dataset.zoom
      if(action)operations[action]()
    }
    dialog.onkeydown=e=>{
      e.stopPropagation()
      const op={Escape:'close','+':'in','=':'in','-':'out','0':'fit','1':'actual'}[e.key]
      if(op){e.preventDefault();operations[op]()}
      if(e.altKey&&e.key==='ArrowLeft'){e.preventDefault();dialog.close()}
      if(e.key.startsWith('Arrow')){
        e.preventDefault()
        x+=e.key==='ArrowLeft'?64:e.key==='ArrowRight'?-64:0
        y+=e.key==='ArrowUp'?64:e.key==='ArrowDown'?-64:0
        paint()
      }
    }
    area.onwheel=e=>{
      e.preventDefault()
      zoom(scale*Math.exp(-limit(e.deltaY*(e.deltaMode?16:1),180)*.0025),e)
    }
    area.ondblclick=e=>Math.abs(scale-1)<.01?fit():zoom(1,e)
    area.onpointerdown=e=>{
      if(e.button!==0)return
      drag={id:e.pointerId,x:e.clientX-x,y:e.clientY-y}
      area.setPointerCapture(e.pointerId)
    }
    area.onpointermove=e=>{
      if(drag?.id!==e.pointerId)return
      x=e.clientX-drag.x
      y=e.clientY-drag.y
      paint()
    }
    area.onlostpointercapture=()=>{drag=null}
    const resize=new ResizeObserver(()=>auto?fit():paint())
    resize.observe(area)
    viewer={image,dialog,update(next){
      viewer.image=image=next
      frame.src=next.src
      auto?fit():paint()
    }}
    dialog.onclose=()=>{
      resize.disconnect()
      if(viewer?.dialog===dialog)viewer=null
      dialog.remove()
    }
    fit()
  }
  return {open,close,themeChanged}
})()
