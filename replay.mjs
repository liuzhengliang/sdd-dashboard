// Run locally with node replay.mjs /path/to/SDD-diagnostics-....json
// No network or Orca calls. JSON is data only.
import {readFile,stat} from 'node:fs/promises'
import {replay} from './diagnostics.mjs'
import {TEAM} from './model.mjs'

async function main(file){
  if(!file)throw Error('请用 node replay.mjs 日志文件.json 指定一份报告')
  const meta=await stat(file)
  if(!meta.isFile()||meta.size>64*1024*1024)throw Error('请选择 64 MB 以内的诊断文件')
  const d=JSON.parse(await readFile(file,'utf8'))
  if(d.format!=='sdd-diagnostics/1')throw Error('不支持这个报告格式')
  console.log('SDD Dashboard',d.environment.dashboard,'Orca',d.environment.orca,d.environment.platform,d.createdAt)
  const tasks=d.requirements||(d.task?[d.task]:[])
  if(tasks.length)console.table(tasks.map(t=>({
    编号:t.number?'#'+String(t.number).padStart(3,'0'):'待建项',需求:t.title,项目:t.repo||'',节点:t.node||'',
    轮次:t.round,状态:t.state,首条消息:(t.launch||(d.task&&d.launch))?.source||'无记录',需求标识:t.requirementId||t.chatId
  })))
  console.log(d.conclusion)
  console.log(d.task?'首条消息':'最近一次新建需求',d.launch?.source||'无记录',d.launch?.status||'',d.launch?.id||'')
  for(const q of [d.snapshot,d.previousProblem]){
    if(!q)continue
    if(q.omitted){console.log(q.omitted);continue}
    const result=replay(q)
    console.log(q===d.snapshot?'当前快照':'最近一次异常',result.matches?'复算一致':'复算出现差异')
    if(!result.matches)process.exitCode=2
    for(const x of q.issues)console.log('•',x.bot,x.code,x.why,x.message||'')
    console.table(result.actual.nodes.map(n=>({bot:TEAM[n.i+1],round:n.r,state:n.state,reason:n.reason,reply:!!n.replyAt})))
    for(const e of result.trace)if(!['dispatch','receipt','duplicate','followup'].includes(e.code))
      console.log('·',e.id,e.why)
  }
  for(const s of d.ui.steps)if(s.mismatch)console.log('页面状态不同',s.bot,s.visible,'→',s.state)
  for(const s of d.syncs)if(s.error)console.log('同步失败',s.at,s.error.message)
  const slowest=d.performance?.records?.reduce((a,b)=>!a||b.total>a.total?b:a,null)
  if(slowest){
    console.log('最慢一次后台查询',new Date(slowest.at).toISOString(),slowest.total,'ms')
    console.table(slowest.phases.map(({label,ms,calls,failed,cliBusyMs})=>({label,ms,calls,failed,cliBusyMs})))
    console.table(slowest.slowest.map(({command,target,ms,processMs,error})=>({command,target,ms,processMs,error:error?.code||''})))
  }
}
main(process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1})
