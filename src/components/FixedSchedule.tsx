import { useRef, useState, type FormEvent } from 'react'
import { CalendarPlus2, Check, Minus, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react'
import { Modal } from './Shared'
import { ServicePeople } from './ServicePeople'
import ServiceDirectory from './ServiceDirectory'
import { allowedCount, applyPeople, selectedPeople } from '@/lib/servicePeople'
import { isTemplate, saveTemplate, templatePosts } from '@/lib/serviceTemplates'
import type { RotationRules } from '@/lib/autoRoster'
import { weekdays } from '@/lib/dyad'
import { fmt, label } from '@/lib/logic'
import { configuredCalendar, conflictsWithRule, defaultFixedRules, fixedCoverage, fixedDates, fixedRule,
  onSingleDate, organistPostPlan, ruleIssue, setQuantity, singleDate } from '@/lib/fixedSchedule'
import { activeSchedule, isServiceInactive, serviceCatalog, serviceTitle, type ServiceAccess } from '@/lib/serviceAccess'
import { activePosts, postKey, type FixedRule, type TeamSetup } from '@/lib/teamSetup'
import { RJM, RJM_TIME, serviceKey } from '@/lib/services'
import { meeting } from '@/lib/draft'
import { panelNames, type Roster, type ServiceRow } from '@/types/draft'

type Props = {
  initialSingle?: boolean
  combined?: {
    rotations: RotationRules
    save: (setup:TeamSetup,access:ServiceAccess)=>Promise<void>
  }
  roster: Roster
  setup: TeamSetup
  access: ServiceAccess
  save: (next:TeamSetup)=>Promise<void>
  busy: boolean
}

const ordinalNames = ['Toda semana','Primeira','Segunda','Terceira','Quarta','Quinta']
function describe(r: FixedRule) {
  if(singleDate(r))return fmt(r.start)+' · '+weekdays[r.weekday]
  const day = weekdays[r.weekday].toLowerCase()
  if (r.interval > 1) return weekdays[r.weekday] + ' a cada ' + r.interval + ' semanas'
  const masculine = [0,6].includes(r.weekday)
  const order = r.ordinal < 0 ? 'Última' : r.ordinal === 0 ? 'Toda' : ordinalNames[r.ordinal]
  return (masculine ? order.replace(/a$/,'o') : order) + ' ' + day + (r.ordinal ? ' do mês' : '')
}
const people=(n:number)=>n+(n===1?' pessoa':' pessoas')
const newDate=(rules:FixedRule[])=>({
  initial:{...fixedRule(crypto.randomUUID(),'Culto extra',0,'19:30'),posts:templatePosts(rules,'Culto extra')},single:true
})

function preview(rows: ServiceRow[]) {
  return rows.map(r=><li className="border-b py-2" key={r.id}>
    <strong>{fmt(r.date).slice(0,5)}</strong> · {serviceTitle(r.service)} · {r.time}
    <span className="muted block">{r.slots.length ? people(r.slots.length) : '2 pessoas · Dupla do mês'}</span>
  </li>)
}

export default function FixedSchedule(props: Props) {
  const {roster,setup,busy,combined,access}=props
  const rules = setup.schedule ?? defaultFixedRules(roster)
  const full=rules.length>=100
  const visible=rules.filter(r=>!isTemplate(r))
  const presets=rules.filter(isTemplate)
  const [edit,setEdit] = useState<{initial:FixedRule;single:boolean;template?:boolean}|undefined>(()=>props.initialSingle&&!full?newDate(rules):undefined)
  const [receipt,setReceipt] = useState('')
  const [reset,setReset] = useState(false)
  const [organPosts,setOrganPosts] = useState(false)
  const [error,setError] = useState('')
  const enter = (r:FixedRule) => {setEdit({initial:r,single:singleDate(r)});setReceipt('')}
  let rows:ServiceRow[] = []
  let issue=''
  try {rows=configuredCalendar(roster,activeSchedule(setup,props.access))} catch(e) {issue=(e as Error).message}
  const title=label(roster.month+'-01')
  const names=new Map(setup.roles.flatMap(role=>role.posts.map(p=>[p.id,p.name] as const)))
  const otherMonth=(r:FixedRule)=>singleDate(r)&&!r.start.startsWith(roster.month+'-')
  const otherDates=visible.filter(otherMonth).sort((a,b)=>a.start.localeCompare(b.start))
  function entry(r:FixedRule){
    const {posts,total,pair}=fixedCoverage(roster.month,setup,r)
    const suspended=isServiceInactive(access,r.service)
    const qualified=combined?selectedPeople(access,combined.rotations,roster,r.service).length:0
    const caption=pair?'Dupla do mês':posts.map(p=>p.count+' '+(names.get(p.postId)??'posto inativo')).join(' · ')
    return <li key={r.id} className="border-b">
      <button type="button" className="grid w-full gap-1 rounded-md px-1 py-3 text-left hover:bg-[#eef4f7]" disabled={busy} onClick={()=>enter(r)}>
        <span className="flex min-w-0 items-center justify-between gap-2 text-primary">
          <strong>{serviceTitle(r.service)} · {r.time}</strong>
          <Pencil size={17} aria-hidden className="shrink-0"/><span className="sr-only">Editar serviço</span>
        </span>
        <span className="muted">{describe(r)}</span>
        <span className="line">
          {suspended||!r.active?<span className="badge">{suspended?'Tipo arquivado':'Inativo'}</span>:
            !singleDate(r)&&!fixedDates(roster.month,r).length?<span className="badge">Sem data neste mês</span>:null}
          <span className="badge">{people(total)}</span>
          {combined&&<span className="text-sm">{allowedCount(qualified)}</span>}
          {!combined&&<span className="text-sm">{caption}</span>}
        </span>
        {combined&&<span className="text-sm text-slate-600">{caption}</span>}
      </button>
    </li>
  }
  return <section className="stack" aria-label="Serviços e quantidades">
    <p className="muted">{combined?'Toque no serviço para definir quantas pessoas são necessárias e quem pode atender.':'Toque no serviço para ajustar a quantidade de pessoas por posto.'}</p>
    <div className="line">
      <button type="button" className="secondary grow" disabled={busy||full} onClick={()=>{setEdit(newDate(rules));setReceipt('')}}>
        <CalendarPlus2 aria-hidden/>Adicionar uma data
      </button>
      <button type="button" className="text-button grow" disabled={busy||full}
        onClick={()=>enter({...fixedRule(crypto.randomUUID(),'Culto',0,'19:30'),posts:templatePosts(rules,'Culto')})}><Plus aria-hidden/>Novo dia fixo</button>
    </div>
    {full&&<p className="notice">Limite de 100 configurações de serviços. Confira o calendário antes de acrescentar outro serviço.</p>}
    {roster.team==='organistas'&&<button type="button" className="secondary" disabled={busy}
      onClick={()=>{setOrganPosts(true);setReceipt('')}}>Configurar Meia Hora e Culto</button>}
    {receipt&&<p className="receipt" role="status">{receipt}</p>}
    {combined?<ServiceDirectory roster={roster} setup={setup} access={access} rotations={combined.rotations}
      busy={busy} rules={visible.filter(r=>!otherMonth(r))} entry={entry}
      configure={initial=>{setEdit({initial,single:false,template:true});setReceipt('')}}/>:<>
      {!visible.length&&<p>Esta equipe ainda não tem serviços. Adicione uma data ou um dia fixo.</p>}
      <ul>{visible.filter(r=>!otherMonth(r)).map(entry)}</ul>
    </>}
    {!!otherDates.length&&<details><summary className="font-semibold text-primary">Datas avulsas de outros meses ({otherDates.length})</summary>
      <ul>{otherDates.map(entry)}</ul>
    </details>}
    {issue?<p className="notice" role="alert">{issue}</p>:<details className="rounded-xl bg-[#eef4f7] px-3 py-1">
      <summary className="font-semibold text-primary">Prévia de {title} · {rows.length}</summary>
      {rows.length?<ul>{preview(rows)}</ul>:<p className="muted pb-2">Sem serviços previstos no mês.</p>}
    </details>}
    {setup.schedule!==null&&<button type="button" className="text-button" disabled={busy}
      onClick={()=>{setError('');setReset(true)}}>Restaurar calendário padrão</button>}
    {reset&&<Modal title="Restaurar os dias fixos?" onClose={()=>{if(!busy)setReset(false)}}>
      <p>O calendário padrão substituirá dias fixos, datas avulsas e exceções. Os serviços sem dia fixo mantêm suas quantidades padrão. As escalas salvas serão preservadas.</p>
      {error&&<p role="alert">{error}</p>}
      <button type="button" className="danger" disabled={busy} onClick={async()=>{
        try {await props.save({...setup,schedule:presets.length?[...defaultFixedRules(roster),...presets]:null});setReset(false);setReceipt('Calendário padrão restaurado.')}
        catch(e){setError((e as Error).message)}
      }}>Restaurar padrão</button>
      <button type="button" className="secondary" disabled={busy} onClick={()=>setReset(false)}>Cancelar</button>
    </Modal>}
    {edit&&<FixedEditor {...props} {...edit} rules={rules} close={msg=>{setEdit(undefined);setReceipt(msg)}}/>}
    {organPosts&&<OrganistPostEditor {...props} close={msg=>{setOrganPosts(false);setReceipt(msg)}}/>}
  </section>
}

function OrganistPostEditor({roster,setup,access,busy,save,close}:Props & {close:(message:string)=>void}) {
  const [apply,setApply]=useState(false)
  const [replace,setReplace]=useState(false)
  const [error,setError]=useState('')
  const sending=useRef(false)
  const cancel=()=>{if(!busy&&!sending.current)close('')}
  let plan:ReturnType<typeof organistPostPlan>
  try {plan=organistPostPlan(roster,setup,apply,replace)}
  catch(e){return <Modal title="Meia Hora e Culto" onClose={cancel}>
    <p role="alert">{(e as Error).message}</p>
    <button type="button" className="secondary" onClick={cancel}>Voltar</button>
  </Modal>}
  const {next,added,changed,pending,customized,role}=plan
  const posts=setup.roles.flatMap(r=>r.posts)
  const dates=[...new Set(changed.flatMap(r=>fixedDates(roster.month,r).map(date=>fmt(date).slice(0,5)+' · '+r.time)))].sort()
  async function confirm(){
    if(busy||sending.current||(!added.length&&!changed.length))return
    sending.current=true
    try {
      if(changed.length)configuredCalendar(roster,activeSchedule(next,access))
      await save(next)
      close('Postos salvos. Confira as habilitações na ficha de cada organista.')
    } catch(e){setError((e as Error).message)}
    finally {sending.current=false}
  }
  return <Modal title="Meia Hora e Culto" onClose={cancel}>
    <p>Os dois postos ficam no cargo <strong>{role}</strong>. Cada organista precisa ter os postos que atende marcados na ficha.</p>
    <p className="muted">Nenhuma ficha, habilitação ou escala salva será alterada.</p>
    {!pending.length&&<p className="muted">{(setup.schedule??defaultFixedRules(roster)).some(r=>r.active&&serviceKey(r.service)==='Culto')?
      'Os cultos oficiais recorrentes ativos já usam os dois postos.':'Para usar os postos na escala, crie ou ative uma regra de Culto oficial.'}</p>}
    {!!pending.length&&<label className="line">
      <input type="checkbox" disabled={busy} checked={apply} onChange={e=>{setApply(e.target.checked);setReplace(false);setError('')}}/>
      Usar uma organista para Meia Hora e outra para Culto nos cultos oficiais recorrentes ativos
    </label>}
    {apply&&!!customized.length&&<details open>
      <summary className="font-semibold text-primary">Regras com postos personalizados ({customized.length})</summary>
      <ul>{customized.map(r=><li key={r.id} className="py-2">{describe(r)} · {r.time}
        <span className="muted block">{r.posts.map(p=>p.count+' × '+(posts.find(s=>s.id===p.postId)?.name??'Posto inativo')).join(' · ')}</span>
      </li>)}</ul>
      <label className="line"><input type="checkbox" disabled={busy} checked={replace} onChange={e=>{setReplace(e.target.checked);setError('')}}/>
        Substituir também os postos dessas regras por Meia Hora e Culto
      </label>
    </details>}
    <div className="rounded-xl bg-[#eef4f7] p-3" role="status">
      <strong>Prévia das alterações</strong>
      <p>{added.length?'Adicionar ao cargo · '+added.join(' e '):'Os dois postos já estão cadastrados.'}</p>
      {changed.length?<><p>Regras de culto a atualizar · {changed.length}</p>
        <details><summary>{label(roster.month+'-01')} · {dates.length?dates.length+' horário'+(dates.length===1?'':'s'):'Sem ocorrências no mês'}</summary>
          <ul className="grid grid-cols-2 gap-1 py-2">{dates.map(date=><li key={date}>{date}</li>)}</ul>
        </details></>:
        <p>Os dias fixos serão mantidos como estão.</p>}
    </div>
    {error&&<p role="alert">{error}</p>}
    <button type="button" className="action" disabled={busy||(!added.length&&!changed.length)} onClick={confirm}>
      <Check aria-hidden/>{busy?'Salvando…':'Confirmar alterações'}
    </button>
    <button type="button" className="secondary" disabled={busy} onClick={cancel}>Cancelar</button>
  </Modal>
}

function FixedEditor({roster,setup,access,save,busy,initial,rules,close,single,combined,template}:Props & {
  initial:FixedRule;rules:FixedRule[];close:(message:string)=>void;single:boolean;template?:boolean
}){
  const [rule,setRule]=useState(initial)
  const [selectedNames,selectNames]=useState(()=>combined?selectedPeople(access,combined.rotations,roster,initial.service):[])
  const [confirmed,confirm]=useState(false)
  const [addDate,chooseDate]=useState(false)
  const [date,setDate]=useState('')
  const [startTime,setStartTime]=useState(initial.service===RJM?RJM_TIME:initial.service==='Ensaio local'?'17:00':initial.service===meeting?'14:00':'19:30')
  const [custom,setCustom]=useState(initial.posts.length>0)
  const [timeEdited,setTimeEdited]=useState(false)
  const [remove,setRemove]=useState(false)
  const [except,setExcept]=useState('')
  const [error,setError]=useState('')
  const sending=useRef(false)
  const exists=rules.some(r=>r.id===rule.id)
  const posts=activePosts(setup)
  const change=(patch:Partial<FixedRule>)=>{setError('');setRule({...rule,...patch})}
  const archived=isServiceInactive(access,rule.service)
  const dates=template?[]:fixedDates(roster.month,rule)
  // New unscheduled custom services use the same default posts as an external notice.
  // Dates saved in older versions retain their existing day-specific defaults.
  const asExtra=!!combined&&!exists&&access.custom.includes(rule.service)
  const standard=fixedCoverage(roster.month,setup,{...rule,service:asExtra?'Culto extra':rule.service,posts:[]})
  const selected=custom?rule.posts:standard.posts
  const total=custom?selected.reduce((sum,p)=>sum+p.count,0):standard.total
  const issue=custom&&!selected.length?'Escolha pelo menos uma pessoa ou volte ao padrão da equipe.':ruleIssue(rule,setup)
  const missing=selected.filter(p=>!posts.some(v=>v.id===p.postId))
  function quantity(postId:string,count:number) {
    setCustom(true)
    change({posts:setQuantity(selected,postId,count,standard.posts)})
  }
  function exclude(date:string) {
    if (!date || rule.excluded.includes(date)) return
    change({excluded:[...rule.excluded,date].sort()})
    setExcept('')
  }
  async function submit(event:FormEvent) {
    event.preventDefault()
    if (busy||sending.current) return
    if (!remove && single && !singleDate(rule)) {setError('Escolha uma data válida.');return}
    if (!remove && except) {setError('Toque em “Excluir esta data” ou limpe a data antes de salvar.');return}
    if (!remove && issue) {setError(issue);return}
    if(!remove&&!template&&!exists&&rules.length>=100){setError('A equipe chegou ao limite de 100 configurações. Confira as datas antigas.');return}
    const others=rules.filter(r=>r.id!==rule.id)
    if(template&&combined){
      sending.current=true
      try{
        const updated=applyPeople(access,combined.rotations,roster,rule.service,selectedNames,confirmed)
        const schedule=saveTemplate(rules,rule.service,rule.posts)
        if(addDate){
          const event=onSingleDate({...rule,time:startTime,posts:asExtra?selected:rule.posts},date)
          if(!singleDate(event))throw Error('Escolha uma data válida.')
          if(conflictsWithRule(event,schedule))throw Error('Esse serviço já está previsto no mesmo horário.')
          schedule.push(event)
        }
        if(schedule.length>100)throw Error('A equipe chegou ao limite de 100 configurações. Confira as datas antigas.')
        const next=addDate||custom||initial.posts.length?{...setup,schedule}:setup
        if(addDate)configuredCalendar({...roster,month:date.slice(0,7)},activeSchedule(next,updated))
        await combined.save(next,updated)
        close(serviceTitle(rule.service)+' · '+(addDate?'Configuração e data de '+fmt(date)+' salvas.':'Configuração salva.'))
      }catch(e){setError((e as Error).message)}
      finally{sending.current=false}
      return
    }
    if (!remove && conflictsWithRule(rule,others)){
      setError('Esse serviço já está previsto no mesmo horário. Confira os dias fixos e as datas avulsas.');return
    }
    const schedule=remove?others:exists?rules.map(r=>r.id===rule.id?rule:r):[...rules,asExtra?{...rule,posts:selected}:rule]
    const next={...setup,schedule}
    sending.current=true
    try {
      if (!remove&&rule.active) configuredCalendar(single?{...roster,month:rule.start.slice(0,7)}:roster,activeSchedule(next,access))
      if(combined&&!remove){
        const updated=applyPeople(access,combined.rotations,roster,rule.service,selectedNames,confirmed)
        await combined.save(exists&&rule===initial?setup:next,updated)
      }else await save(next)
      close(remove?'Serviço removido do calendário.':single?
        serviceTitle(rule.service)+' de '+fmt(rule.start)+' às '+rule.time+' salvo em '+panelNames[roster.team]+'.':
        'Dia fixo salvo. As escalas já salvas foram mantidas.')
    } catch (e) {setError((e as Error).message)}
    finally {sending.current=false}
  }
  const serviceField=<label className="field">Serviço
    <select value={rule.service} onChange={e=>{
      const service=e.target.value
      const usual=service===RJM?RJM_TIME:service==='Ensaio local'?'17:00':service===meeting?'14:00':'19:30'
      if(combined){
        const preferred=templatePosts(rules,service)
        setCustom(preferred.length>0)
        selectNames(selectedPeople(access,combined.rotations,roster,service))
        confirm(false)
        change({service,posts:preferred,time:exists||timeEdited?rule.time:usual})
      }else change({service,time:exists||timeEdited?rule.time:usual})
    }}>
      {archived&&<option value={rule.service} disabled>{rule.service} · Arquivado</option>}
      {serviceCatalog(access).map(s=><option key={s} value={s}>{serviceTitle(s)}</option>)}
    </select>
  </label>
  const timeField=<label className="field">Horário de Goiânia<input type="time" required value={rule.time}
    onChange={e=>{setTimeEdited(true);change({time:e.target.value})}}/></label>
  const toggle=<label className="line"><input type="checkbox" checked={rule.active}
    onChange={e=>change({active:e.target.checked})}/>Serviço ativo</label>
  const quantities=<section aria-label="Postos e quantidades">
    <div className="split">
      <h3>Postos e quantidades</h3>
      <span role="status" className="badge">{people(total)}</span>
    </div>
    {standard.pair&&!custom?<div className="mt-2 grid gap-2">
      <p>A dupla do mês cobre a R.J.M. Escolha postos individuais só se quiser substituir a dupla neste serviço.</p>
      <button type="button" className="secondary" onClick={()=>setCustom(true)}>Escolher postos individuais</button>
    </div>:<>
      {posts.map(p=>{
        const count=selected.find(q=>q.postId===p.id)?.count??0
        if(!count&&serviceKey(rule.service)!==RJM&&serviceKey(postKey(p))===RJM)return null
        return <div className="split border-b py-2" key={p.id} role="group" aria-label={p.name}>
          <strong className="flex-1 basis-24">{p.name}</strong>
          <div className="ml-auto flex items-center justify-end">
            <button type="button" aria-label={'Diminuir '+p.name} className="secondary w-11" disabled={!count}
              onClick={()=>quantity(p.id,count-1)}><Minus aria-hidden/></button>
            <output className="min-w-10 text-center font-semibold tabular-nums" aria-label={'Quantidade em '+p.name}>{count}</output>
            <button type="button" aria-label={'Aumentar '+p.name} className="secondary w-11" disabled={count>=12||total>=32}
              onClick={()=>quantity(p.id,count+1)}><Plus aria-hidden/></button>
          </div>
        </div>
      })}
      {missing.map(p=><button type="button" className="text-button" key={p.postId} onClick={()=>quantity(p.postId,0)}>
        <X aria-hidden/>Retirar posto inativo ({p.count})</button>)}
    </>}
    {custom&&<button type="button" className="text-button" onClick={()=>{setCustom(false);change({posts:[]})}}>
      <RotateCcw aria-hidden/>{standard.pair?'Voltar à dupla do mês':'Usar padrão da equipe'}
    </button>}
    {custom&&rule.weekday===0&&roster.team!=='organistas'&&['Culto','Ensaio local'].includes(rule.service)&&
      <p className="muted">No mesmo domingo, o ensaio e o culto usam a mesma equipe quando os postos e as quantidades coincidem.</p>}
  </section>
  const recurring=<div className="stack">
    {serviceField}
    <label className="field">Dia da semana<select value={rule.weekday} onChange={e=>change({weekday:Number(e.target.value)})}>
      {weekdays.map((name,i)=><option key={name} value={i}>{name}</option>)}
    </select></label>
    <label className="field">Repetição<select value={rule.interval>1?'interval':rule.ordinal} onChange={e=>{
      const repeat=e.target.value
      change(repeat==='interval'?{ordinal:0,interval:2}:{ordinal:Number(repeat),interval:1})
    }}>
      <option value={0}>Toda semana</option>
      {[1,2,3,4,5,-1].map(n=><option value={n} key={n}>{describe({...rule,ordinal:n,interval:1})}</option>)}
      <option value="interval">A cada 2 ou mais semanas</option>
    </select></label>
    {rule.interval>1&&<label className="field">Intervalo em semanas<select value={rule.interval}
      onChange={e=>change({interval:Number(e.target.value)})}>
      {Array.from({length:11},(_,i)=><option key={i} value={i+2}>{i+2} semanas</option>)}
    </select></label>}
    {timeField}
    {toggle}
    <div className="rounded-xl bg-[#eef4f7] p-3" role="status">
      <strong>{label(roster.month+'-01')}</strong>
      <p>{archived?'Regra suspensa. Reative o tipo ou escolha outro serviço.':!rule.active?'Regra inativa':rule.interval>1&&!rule.start?'Informe a data inicial.':
        dates.map(d=>fmt(d).slice(0,5)).join(' · ')||'Sem ocorrência neste mês.'}</p>
    </div>
    <details open={rule.interval>1||!!initial.start||!!initial.end||initial.excluded.length>0}>
      <summary className="font-semibold text-primary">Período e exceções</summary>
      <div className="stack">
        <label className="field">Início{rule.interval===1?' opcional':''}<input type="date" required={rule.interval>1} value={rule.start}
          onChange={e=>change({start:e.target.value})}/></label>
        <label className="field">Término opcional<input type="date" min={rule.start||undefined} value={rule.end}
          onChange={e=>change({end:e.target.value})}/></label>
        <p className="muted">Excluir um dia mantém as outras datas no mesmo intervalo.</p>
        <label className="field">Data a excluir<input type="date" value={except} onChange={e=>{setError('');setExcept(e.target.value)}}/></label>
        <button type="button" className="secondary" disabled={!except||rule.excluded.includes(except)||rule.excluded.length>=100}
          onClick={()=>exclude(except)}>Excluir esta data</button>
        {rule.excluded.map(date=><button key={date} type="button" className="text-button" onClick={()=>change({excluded:rule.excluded.filter(d=>d!==date)})}>
          <X aria-hidden/>Reincluir {fmt(date)}
        </button>)}
      </div>
    </details>
  </div>
  const name=single?'data':'dia fixo'
  const title=remove?'Retirar do calendário?':template?serviceTitle(rule.service):exists?'Editar '+name:single?'Adicionar uma data':'Novo dia fixo'
  return <Modal title={title} onClose={()=>{if(!sending.current&&!busy)close('')}}>
    <form onSubmit={submit}>
      <fieldset className="stack" disabled={busy}>
        {remove?<p>{serviceTitle(rule.service)} · {describe(rule)} · {rule.time}. As escalas salvas serão mantidas.</p>:template?<>
          <p className="muted">{panelNames[roster.team]} · Vale para as próximas datas deste serviço. Datas já cadastradas mantêm suas quantidades.</p>
          {quantities}
        </>:single?<>
          <p className="muted">Esta data vale só para <strong>{panelNames[roster.team]}</strong>. Os avisos do Ministério e da Administração permanecem como estão.</p>
          {serviceField}
          <label className="field">Data<input type="date" required value={rule.start}
            onChange={e=>change(onSingleDate(rule,e.target.value))}/></label>
          {timeField}
          {exists&&toggle}
          {quantities}
        </>:exists?<>
          <div><strong>{serviceTitle(rule.service)} · {rule.time}</strong>
            <p className="muted">{describe(rule)}{!rule.active?' · Inativo':''}</p>
          </div>
          {quantities}
          <details><summary className="font-semibold text-primary">Serviço, horário e repetição</summary>{recurring}</details>
        </>:<>{recurring}{quantities}</>}
        {combined&&!remove&&!archived&&<ServicePeople access={access} rules={combined.rotations}
          roster={roster} service={rule.service} selected={selectedNames}
          onChange={names=>{selectNames(names);confirm(false);setError('')}} confirm={confirmed} onConfirm={v=>{confirm(v);setError('')}}/>}
        {template&&<>
          <label className="line"><input type="checkbox" checked={addDate} onChange={e=>{chooseDate(e.target.checked);setError('')}}/>Agendar uma data agora</label>
          {addDate&&<>
            <label className="field">Data<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
            <label className="field">Horário de Goiânia<input type="time" required value={startTime} onChange={e=>setStartTime(e.target.value)}/></label>
          </>}
        </>}
        {!remove&&!single&&!template&&<p className="muted">Vale para todos os meses do período. As escalas salvas são mantidas.</p>}
        {error&&<p role="alert">{error}</p>}
        <button type="submit" className={remove?'danger':'action'}>{remove?<Trash2 aria-hidden/>:<Check aria-hidden/>}
          {busy?'Salvando…':remove?'Confirmar remoção':combined?'Salvar alterações':'Salvar '+name}</button>
        {exists&&<button type="button" className="text-button" onClick={()=>{setError('');setRemove(!remove)}}>
          {remove?'Voltar sem remover':'Retirar do calendário'}</button>}
      </fieldset>
    </form>
  </Modal>
}
