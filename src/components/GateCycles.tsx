import { useRef, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronDown, Plus, Trash2 } from 'lucide-react'
import type { Roster } from '@/types/draft'
import type { TeamSetup } from '@/lib/teamSetup'
import type { PorteirosRules } from '@/lib/autoPorteiros'
import { addMonth } from '@/lib/calendar'
import { label } from '@/lib/logic'
import { changeOrder, gateDays, gateDraft, gateIssues, gateLabels, type GateDay, type GateSection } from '@/lib/gateCycles'

type Props = {
  roster:Roster
  setup:TeamSetup
  base?:PorteirosRules
  busy:boolean
  save:(value:TeamSetup)=>Promise<void>
}

function Moves({name,index,size,min,change}:{
  name:string; index:number; size:number; min:number; change:(by:-1|0|1)=>void
}) {
  return <div className="line justify-end">
    <button type="button" className="text-button min-w-11" aria-label={'Subir '+name} disabled={!index}
      onClick={()=>change(-1)}><ArrowUp aria-hidden/></button>
    <button type="button" className="text-button min-w-11" aria-label={'Descer '+name} disabled={index===size-1}
      onClick={()=>change(1)}><ArrowDown aria-hidden/></button>
    <button type="button" className="text-button min-w-11" aria-label={'Remover '+name} disabled={size<=min}
      onClick={()=>change(0)}><Trash2 aria-hidden/></button>
  </div>
}

function LastEntry({entries,value,caption,onChange}:{
  entries:string[]; value:number; caption:string; onChange:(number:number)=>void
}) {
  return <label className="field">{caption}
    <select value={value} onChange={e=>onChange(Number(e.target.value))}>
      <option value={0}>Escolha a posição</option>
      {entries.map((name,i)=><option key={i} value={i+1} disabled={!name}>{i+1} · {name||'A definir'}</option>)}
    </select>
  </label>
}

export default function GateCycles({roster,setup,base,busy,save}:Props) {
  const { people } = roster
  const initial = () => gateDraft(roster.month,people,setup.gate ?? base)
  const [rules,setRules] = useState(initial)
  const [section,setSection] = useState<GateSection>()
  const [status,setStatus] = useState('')
  const [error,setError] = useState('')
  const [saving,setSaving] = useState(false)
  const lock = useRef(false)
  const issues = gateIssues(rules,people)
  const valid = !Object.keys(issues).length && roster.team==='porteiros' && setup.team==='porteiros'
  const next = issues.month ? '' : label(addMonth(rules.month+'-01',1))
  const change = (patch:Partial<PorteirosRules>) => {
    setRules({...rules,...patch})
    setStatus('')
    setError('')
  }
  const options = (value:string,excluded:string[],choose:(name:string)=>void) =>
    <select value={value} onChange={e=>choose(e.target.value)}>
      <option value="">Escolha um integrante</option>
      {people.map((name,i)=><option key={i} value={name} disabled={name!==value && excluded.includes(name)}>{name}</option>)}
    </select>

  function editDay(day:GateDay) {
    const cycle = rules.cycles[day]
    const {order,last} = cycle
    const update = (patch:Partial<typeof cycle>) => change({cycles:{...rules.cycles,[day]:{...cycle,...patch}}})
    const blocked = [...order,cycle.fixed??'',rules.cycles[0].fixed??'']
    const noRotation = day === 0 ? gateDays.flatMap(d=>rules.cycles[d].order) : order
    return <div className="stack">
      {day!==1 && <label className="field">Reforço fixo do pátio
        {options(cycle.fixed??'',noRotation,fixed=>update({fixed}))}
      </label>}
      {day===0 && <p className="muted">O reforço de domingo atende apenas no pátio. Ele fica fora das três ordens.</p>}
      <p className="muted">Escolha os integrantes na sequência do rodízio. Use as setas para mudar a ordem.</p>
      {order.map((name,i)=><div key={i} className="grid gap-1">
        <label className="field">{i+1}ª posição
          {options(name,blocked,value=>update({
            order:order.map((n,j)=>j===i ? value : n),last:last===i+1 ? 0 : last,
          }))}
        </label>
        <Moves name={'posição '+(i+1)} index={i} size={order.length} min={4}
          change={by=>update(changeOrder(order,last,i,by))}/>
      </div>)}
      <button type="button" className="secondary" disabled={order.length>=128 || order.length>=people.length}
        onClick={()=>update({order:[...order,'']})}><Plus aria-hidden/>Adicionar posição</button>
      {order.length!==4&&<p className="notice">O calendário padrão tem quatro vagas de rodízio. Confira os postos em Dias fixos e recorrências.</p>}
      <LastEntry entries={order} value={last} caption="Central no último culto deste dia da semana" onChange={last=>update({last})}/>
      {last>0 && order[last%order.length] && <p className="muted">Próximo na Central · {order[last%order.length]}</p>}
    </div>
  }

  function editPairs() {
    const {pairs,lastPair} = rules
    return <div className="stack">
      <p className="muted">A dupla de cada mês cobre a R.J.M. e os cultos extras. Mantenha a sequência do rodízio.</p>
      {pairs.map((pair,i)=><fieldset className="grid gap-2" key={i}>
        <legend className="font-semibold">Dupla {i+1}</legend>
        {pair.map((name,j)=><label key={j} className="field">{j+1}º integrante
          {options(name,pair,value=>change({
            pairs:pairs.map((p,k)=>k===i ? p.map((n,l)=>l===j ? value : n) : p),
            lastPair:lastPair===i+1 ? 0 : lastPair,
          }))}
        </label>)}
        <Moves name={'dupla '+(i+1)} index={i} size={pairs.length} min={1} change={by=>{
          const moved=changeOrder(pairs,lastPair,i,by)
          change({pairs:moved.order,lastPair:moved.last})
        }}/>
      </fieldset>)}
      <button type="button" className="secondary" disabled={pairs.length>=128}
        onClick={()=>change({pairs:[...pairs,['','']]})}><Plus aria-hidden/>Adicionar dupla</button>
      <LastEntry entries={pairs.map(p=>p.every(Boolean)?p.join(' e '):'')} value={lastPair}
        caption="Dupla do mês de referência" onChange={lastPair=>change({lastPair})}/>
      {lastPair>0 && pairs[lastPair%pairs.length].every(Boolean) &&
        <p className="muted">Próxima dupla · {pairs[lastPair%pairs.length].join(' e ')}</p>}
      <label className="line"><input type="checkbox" checked={!!rules.pairForMeeting}
        onChange={e=>change({pairForMeeting:e.target.checked})}/>Usar também na reunião de encarregados</label>
    </div>
  }

  async function submit(event:FormEvent) {
    event.preventDefault()
    if (busy || lock.current || !valid) return
    lock.current = true
    setSaving(true)
    setError('')
    setStatus('')
    try {
      await save({...setup,gate:rules})
      setStatus('Rodízio salvo. As novas regras começam em '+next+'.')
      setSection(undefined)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar o rodízio.')
    } finally {
      setSaving(false)
      lock.current = false
    }
  }

  return <form onSubmit={submit} aria-label="Rodízio dos porteiros" className="stack">
    <h3>Rodízio dos porteiros</h3>
    <p className="muted">Informe a sequência e quem encerrou o último mês conferido. As escalas já salvas serão mantidas.</p>
    {people.length<5 && <p className="notice">Cadastre ao menos cinco porteiros em Integrantes e disponibilidade para completar as ordens e o reforço.</p>}
    <fieldset className="stack" disabled={busy||saving}>
      <label className="field">Mês de referência
        <input type="month" value={rules.month} onChange={e=>change({month:e.target.value})}/>
      </label>
      {issues.month ? <p className="notice">{issues.month}</p> :
        <p role="status">Aplicar nas novas prévias a partir de <strong>{next}</strong>.</p>}
      {([...gateDays,'pairs'] as const).map(key=>{
        const expanded=section===key
        const count=key==='pairs' ? rules.pairs.length : rules.cycles[key].order.length
        return <section className="record grid gap-3" key={key}>
          <button type="button" className="split min-h-11 text-left text-primary" aria-expanded={expanded}
            aria-controls={'gate-'+key} onClick={()=>setSection(expanded?undefined:key)}>
            <span><strong>{gateLabels[key]}</strong>
              <span className="muted block">{count} {key==='pairs' ? count===1?'dupla':'duplas' : 'posições'}</span>
            </span>
            <ChevronDown className={expanded?'rotate-180':''} aria-hidden size={20}/>
          </button>
          <div id={'gate-'+key} hidden={!expanded}>{expanded&&(key==='pairs'?editPairs():editDay(key))}</div>
          {issues[key]&&<p className="notice">{issues[key]}</p>}
        </section>
      })}
      {error && <p role="alert">{error}</p>}
      {status && <p className="receipt" role="status">{status}</p>}
      <button type="submit" className="action" disabled={!valid}><Check aria-hidden/>{saving?'Salvando…':'Salvar rodízio'}</button>
      <button type="button" className="text-button" onClick={()=>change(initial())}>Descartar alterações</button>
    </fieldset>
  </form>
}
