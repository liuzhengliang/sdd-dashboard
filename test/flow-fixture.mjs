// No CLI: model Orca's full JSON envelopes. Everything stays in this process.
import {createService} from '../worker.mjs'
import {TEAM} from '../model.mjs'
export const sid=i=>'00000000-0000-4000-8000-00000000000'+i
export const handle=i=>'orca_session_id:'+sid(i)
const address=i=>typeof i==='number'?handle(i):i
export const entry=(key,from,to,at,ref='',type=ref?'status':'handoff')=>({
  id:'msg_'+key,type,from_handle:address(from),to_handle:address(to),created_at:at,sequence:at,
  thread_id:ref?'msg_'+ref:null,subject:'subject '+key,body:'receipt '+key,
  payload:ref?JSON.stringify({requestId:'msg_'+ref,botAnswer:{}}):'{}',
  run_id:typeof from==='string'||typeof to==='string'?'run_1':'run_unbound'
})
export const makeItem=(n,i,bot=i)=>({uid:'issue-'+n,number:n,version:1,status:'in_progress',createdAt:1000,
  title:'Demo '+n,owner:{name:TEAM[bot],botId:'b'+bot},chat:{id:sid(i),kind:'chat'},lastActivityAt:11000})
export function scenario(factory=createService){
  const data=new Map(),calls=[]
  const chats=TEAM.map((bot,i)=>({bot,id:sid(i),home:false,closed:false,lastActivityAt:11000}))
  const items=[makeItem(6,0),makeItem(7,1),makeItem(8,2)]
  const mail=[entry('p',0,1,2000),entry('pr',1,0,2500,'p'),
    entry('d',0,2,3000),entry('dr',2,0,3500,'d'),entry('t',0,3,4000),entry('tr',3,0,4500,'t'),
    entry('c',0,4,5000),entry('cr',4,0,5500,'c'),
    entry('redo','run:run_1',2,6000),entry('again',2,'run:run_1',6500,'redo'),entry('t2',0,3,7000)]
  const agents=TEAM.map((_,i)=>({orcaSessionId:sid(i),state:i===3?'working':'done',updatedAt:11000,paneKey:'pane'+i}))
  const state={data,calls,items,chats,agents,mail,events:[],workers:[],
    run:{id:'run_1',created_at:1000,legacy:0,consumer_generation:1,coordinator_handle:handle(0)}}
  const storage={keys:async()=>[...data.keys()],get:async k=>structuredClone(data.get(k)),set:async(k,v)=>data.set(k,structuredClone(v)),delete:async k=>data.delete(k)}
  const run=async a=>{
    calls.push(a)
    const command=a.slice(0,2).join(' ')
    const send=payload=>structuredClone(payload)
    switch(command){
      case 'worktree ps':return send({worktrees:[{worktreeId:'unit',path:'/mock',isMainWorktree:true,agents}]})
      case 'bot list':return {bots:TEAM.map((name,i)=>({id:'b'+i,name}))}
      case 'bot item':return a[2]==='list'?send({items:items.filter(i=>i.owner.name===a[4])}):
        send({item:items.find(i=>i.number===+a[3]),events:+a[3]===6?state.events:[]})
      case 'bot chats':
        if(state.listFailure===a[3])throw Error('disconnected')
        return send({chats:chats.filter(c=>c.bot===a[3])})
      case 'orchestration inbox':
        if(state.outage===a[3])throw Error('no inbox')
        return send({messages:mail.filter(m=>a[2]==='--run'?m.run_id===a[3]:m.to_handle===a[3]).reverse()})
      case 'orchestration worker-list':return send({workers:state.workers})
      case 'orchestration dispatch-show':return send({dispatch:state.dispatch})
      case 'orchestration run-list':return send({runs:state.roster||[]})
      case 'orchestration run-show':return send({run:state.run})
      case 'agent read':return {orcaSessionId:a[2].split(':')[1],entries:[{kind:'message',role:'assistant',text:'private '+a[2]}]}
      case 'status':return {runtime:{appVersion:'1.4.326'}}
      case 'agent send':
        if(state.simulateAnswer&&a[2]===handle(0))return {status:'accepted',receipt:{orcaSessionId:sid(0),requestId:'req1',delivery:'admitted_queued'}}
        break
    }
    throw Error('Unexpected operation '+command)
  }
  state.open=()=>factory({storage,host:{call:async()=>({projects:[]})}},run)
  state.read=async(api=state.open())=>{
    const board=await api['board.load']({force:true})
    const task=board.tasks.find(t=>t.number===6)
    const diag=await api['diagnostics.inspect']({id:task.id,chatId:task.chatId})
    return {board,task,diag,api}
  }
  return state
}

export function ask(state,at=8000){
  const item=state.items[0],actor={kind:'bot',botId:item.owner.botId,chatId:item.chat.id}
  const question={eventId:'e408',text:'确认范围'}
  Object.assign(item,{question,version:5,lastEventId:'e409',status:'needs_you'})
  state.events=[{id:'e408',kind:'commented',at,actor,data:{text:question.text,ask:{
    context:question.text,questions:[{prompt:'是否继续？',recommended:0,options:[{label:'继续'},{label:'暂缓'}]}]}}},
    {id:'e409',kind:'status',at:at+1,actor,data:{to:'needs_you'}}]
  return state
}
