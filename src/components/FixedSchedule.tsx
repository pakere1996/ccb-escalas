import { useRef, useState, type FormEvent } from 'react'
import { CalendarDays, Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { Modal } from './Shared'
import { weekdays } from '@/lib/dyad'
import { fmt, label } from '@/lib/logic'
import { configuredCalendar, defaultFixedRules, fixedDates, fixedRule, organistPostPlan, ruleIssue } from '@/lib/fixedSchedule'
import { activeSchedule, isServiceInactive, serviceCatalog, serviceTitle, type ServiceAccess } from '@/lib/serviceAccess'
import { activePosts, postKey, type FixedRule, type TeamSetup } from '@/lib/teamSetup'
import { RJM, serviceKey } from '@/lib/services'
import { panelNames, type Roster, type ServiceRow } from '@/types/draft'

type Props = {
  roster: Roster
  setup: TeamSetup
  access: ServiceAccess
  save: (next:TeamSetup)=>Promise<void>
  busy: boolean
}

const ordinalNames = ['Toda semana','Primeira','Segunda','Terceira','Quarta','Quinta']
function describe(r: FixedRule) {
  const day = weekdays[r.weekday].toLowerCase()
  if (r.interval > 1) return weekdays[r.weekday] + ' a cada ' + r.interval + ' semanas'
  const masculine = [0,6].includes(r.weekday)
  const order = r.ordinal < 0 ? 'Última' : r.ordinal === 0 ? 'Toda' : ordinalNames[r.ordinal]
  return (masculine ? order.replace(/a$/,'o') : order) + ' ' + day + (r.ordinal ? ' do mês' : '')
}
function preview(rows: ServiceRow[]) {
  return rows.map(r=><li className="border-b py-2" key={r.id}>
    <strong>{fmt(r.date).slice(0,5)}</strong> · {serviceTitle(r.service)} · {r.time}
    <span className="muted block">{r.slots.length ? r.slots.length + (r.slots.length === 1 ? ' posto' : ' postos') : 'Dupla do mês'}</span>
  </li>)
}

export default function FixedSchedule(props: Props) {
  const {roster,setup,busy}=props
  const rules = setup.schedule ?? defaultFixedRules(roster)
  const [edit,setEdit] = useState<FixedRule>()
  const [receipt,setReceipt] = useState('')
  const [reset,setReset] = useState(false)
  const [organPosts,setOrganPosts] = useState(false)
  const [error,setError] = useState('')
  const enter = (r:FixedRule) => {setEdit(r);setReceipt('')}
  let rows:ServiceRow[] = []
  let issue=''
  try {rows=configuredCalendar(roster,activeSchedule(setup,props.access))} catch(e) {issue=(e as Error).message}
  const title=label(roster.month+'-01')
  return <section className="stack" aria-label="Dias fixos e recorrências">
    <div className="split">
      <h3 className="line"><CalendarDays size={19} aria-hidden/>Dias fixos</h3>
      <button type="button" className="text-button" disabled={busy||rules.length>=100}
        onClick={()=>enter(fixedRule(crypto.randomUUID(),'Culto',0,'19:30'))}><Plus aria-hidden/>Nova regra</button>
    </div>
    <p className="muted">As regras de {panelNames[roster.team]} valem nos próximos calendários. As escalas salvas são mantidas.</p>
    {roster.team==='organistas'&&<button type="button" className="secondary" disabled={busy}
      onClick={()=>{setOrganPosts(true);setReceipt('')}}>Configurar Meia Hora e Culto</button>}
    {receipt&&<p className="receipt" role="status">{receipt}</p>}
    {issue?<p className="notice" role="alert">{issue}</p>:<details className="rounded-xl bg-[#eef4f7] px-3 py-1">
      <summary className="font-semibold text-primary">Prévia de {title} · {rows.length}</summary>
      {rows.length?<ul>{preview(rows)}</ul>:<p className="muted pb-2">Sem serviços previstos no mês.</p>}
    </details>}
    {!rules.length&&<p>Use “Nova regra” para definir o primeiro serviço recorrente.</p>}
    <ul>{rules.map(r=><li key={r.id} className="border-b">
      <button type="button" className="flex w-full items-center gap-3 py-3 text-left text-primary" disabled={busy} onClick={()=>enter(r)}>
        <span className="min-w-0 flex-1">
          <strong>{serviceTitle(r.service)} · {r.time}</strong>
          <span className="muted block">{describe(r)}</span>
          {isServiceInactive(props.access,r.service)?<span className="badge">Tipo arquivado · regra suspensa</span>:
          !r.active?<span className="badge">Inativa</span>:
          <span className="muted block">{fixedDates(roster.month,r).map(d=>fmt(d).slice(0,5)).join(' · ')||'Sem ocorrência neste mês'}</span>}
        </span>
        <Pencil size={17} aria-hidden className="shrink-0"/><span className="sr-only">Editar regra</span>
      </button>
    </li>)}</ul>
    {setup.schedule!==null&&<button type="button" className="text-button" disabled={busy}
      onClick={()=>{setError('');setReset(true)}}>Restaurar calendário padrão</button>}
    {reset&&<Modal title="Restaurar os dias fixos?" onClose={()=>{if(!busy)setReset(false)}}>
      <p>Isso substitui todas as regras e exceções desta equipe pelo calendário padrão. As escalas salvas serão mantidas.</p>
      {error&&<p role="alert">{error}</p>}
      <button type="button" className="danger" disabled={busy} onClick={async()=>{
        try {await props.save({...setup,schedule:null});setReset(false);setReceipt('Calendário padrão restaurado.')}
        catch(e){setError((e as Error).message)}
      }}>Restaurar padrão</button>
      <button type="button" className="secondary" disabled={busy} onClick={()=>setReset(false)}>Cancelar</button>
    </Modal>}
    {edit&&<FixedEditor {...props} initial={edit} rules={rules} close={msg=>{setEdit(undefined);setReceipt(msg)}}/>}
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

function FixedEditor({roster,setup,access,save,busy,initial,rules,close}:Props & {
  initial:FixedRule;rules:FixedRule[];close:(message:string)=>void
}){
  const [rule,setRule]=useState(initial)
  const [remove,setRemove]=useState(false)
  const [except,setExcept]=useState('')
  const [error,setError]=useState('')
  const sending=useRef(false)
  const exists=rules.some(r=>r.id===rule.id)
  const posts=activePosts(setup)
  const change=(patch:Partial<FixedRule>)=>{setError('');setRule({...rule,...patch})}
  const archived=isServiceInactive(access,rule.service)
  const dates=fixedDates(roster.month,rule)
  const issue=ruleIssue(rule,setup)
  const missing=rule.posts.filter(p=>!posts.some(v=>v.id===p.postId))
  function quantity(postId:string,count:number) {
    if (!count) change({posts:rule.posts.filter(p=>p.postId!==postId)})
    else if (rule.posts.some(p=>p.postId===postId)) {
      change({posts:rule.posts.map(p=>p.postId===postId?{postId,count}:p)})
    } else change({posts:[...rule.posts,{postId,count}]})
  }
  function exclude(date:string) {
    if (!date || rule.excluded.includes(date)) return
    change({excluded:[...rule.excluded,date].sort()})
    setExcept('')
  }
  async function submit(event:FormEvent) {
    event.preventDefault()
    if (busy||sending.current) return
    if (!remove && except) {setError('Toque em “Excluir esta data” ou limpe a data antes de salvar.');return}
    if (!remove && issue) {setError(issue);return}
    const others=rules.filter(r=>r.id!==rule.id)
    if (!remove && rule.active && others.some(r=>r.active&&r.service===rule.service&&r.weekday===rule.weekday&&
      r.ordinal===rule.ordinal&&r.interval===rule.interval&&r.time===rule.time&&r.start===rule.start&&r.end===rule.end)){
      setError('Já existe uma regra nesse dia e horário. Edite a regra existente.');return
    }
    const schedule=remove?others:exists?rules.map(r=>r.id===rule.id?rule:r):[...rules,rule]
    const next={...setup,schedule}
    sending.current=true
    try {
      if (!remove&&rule.active) configuredCalendar(roster,activeSchedule(next,access))
      await save(next)
      close(remove?'Regra removida.':'Dias fixos salvos para a equipe.')
    } catch (e) {setError((e as Error).message)}
    finally {sending.current=false}
  }
  return <Modal title={remove?'Remover regra?':exists?'Editar dia fixo':'Nova recorrência'} onClose={()=>{if(!sending.current&&!busy)close('')}}>
    <form onSubmit={submit}>
      <fieldset className="stack" disabled={busy}>
        {remove?<p>A regra de {serviceTitle(rule.service)} às {rule.time} será removida. As escalas salvas serão mantidas.</p>:<>
          <label className="field">Serviço
            <select value={rule.service} onChange={e=>change({service:e.target.value})}>
              {archived&&<option value={rule.service} disabled>{rule.service} · Arquivado</option>}
              {serviceCatalog(access).map(s=><option key={s} value={s}>{serviceTitle(s)}</option>)}
            </select>
          </label>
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
          <label className="field">Horário de Goiânia<input type="time" required value={rule.time} onChange={e=>change({time:e.target.value})}/></label>
          <label className="line"><input type="checkbox" checked={rule.active} onChange={e=>change({active:e.target.checked})}/>Regra ativa</label>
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
          <details open={initial.posts.length>0}>
            <summary className="font-semibold text-primary">Postos e quantidades</summary>
            <p className="muted">Deixe todos em zero para usar os postos habituais da equipe. Para personalizar, defina o total de cada posto.</p>
            {posts.map(p=>{
              const count=rule.posts.find(q=>q.postId===p.id)?.count??0
              if (!count&&rule.service!==RJM&&serviceKey(postKey(p))===RJM) return null
              return <label className="flex items-center justify-between gap-3 py-2" key={p.id}>
                <span className="min-w-0"><strong>{p.name}</strong><span className="muted block">{p.role}</span></span>
                <select value={count} onChange={e=>quantity(p.id,Number(e.target.value))}>
                  {Array.from({length:13},(_,n)=><option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            })}
            {missing.map(p=><button type="button" className="text-button" key={p.postId} onClick={()=>quantity(p.postId,0)}>
              <X aria-hidden/>Retirar posto inativo ({p.count})</button>)}
          </details>
        </>}
        {error&&<p role="alert">{error}</p>}
        <button type="submit" className={remove?'danger':'action'}>{remove?<Trash2 aria-hidden/>:<Check aria-hidden/>}
          {busy?'Salvando…':remove?'Confirmar remoção':'Salvar regra'}</button>
        {exists&&<button type="button" className="text-button" onClick={()=>{setError('');setRemove(!remove)}}>
          {remove?'Voltar sem remover':'Remover regra'}</button>}
      </fieldset>
    </form>
  </Modal>
}
