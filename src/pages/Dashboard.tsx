import { RJM, RJM_DESCRIPTION } from '@/lib/services'
import { useState, type FormEvent, type ReactNode } from 'react'
import { Ban, CalendarClock, Check, CheckCircle2, CirclePlus, PencilLine, RotateCcw, Trash2 } from 'lucide-react'
import { CalendarGrid, DayMark, Empty, Modal } from '@/components/Shared'
import TeamActivity from '@/components/TeamActivity'
import { activeInMonth, applies, daysOf, validateBlock } from '@/lib/calendar'
import { selectedPeriod, periodDays, hasOccurrence } from '@/lib/multipleDays'
import { current, describe, fmt, label, monthOf, nameOf, patterns, responseLabels, scope, shortDays, stamp, statusFor } from '@/lib/logic'
import { services, shifts, teamNames, type Block, type Membership, type ScreenProps, type Team } from '@/types/model'

type Props = ScreenProps & { member?: Membership; initialDate?:string; controls?:ReactNode; openExchange?: (team: Team, month: string, slotId?: string) => void }
type Editor = { block:Block; create:boolean; initialDates?:string[] }
function toggleDay(dates:string[],date:string) {
  return dates.includes(date)?dates.filter(d=>d!==date):[...dates,date].sort()
}
function dayList(dates:string[]) {
  return dates.length ? dates.map(d=>Number(d.slice(-2))).join(', ') : 'Nenhum'
}

export default function Dashboard(props:Props) {
  const {data,me,team,month,busy,save}=props
  const member=props.member??data.memberships.find(m=>m.org_id===me.org_id&&m.person_id===me.id&&m.team===team)
  const [editor,edit]=useState<Editor|null>(null)
  const [cancel,setCancel]=useState<Block|null>(null)
  const [confirm,setConfirm]=useState(false)
  const [selection,pick]=useState<string[]>(()=>{
    const date=props.initialDate
    return date && member && current(member,date) && daysOf(month).includes(date)?[date]:[]
  })
  const [receipt,setReceipt]=useState('')
  const selected=selection.length===1?selection[0]:''
  if(!member || member.org_id!==me.org_id || member.team!==team || (me.id!==member.person_id&&!me.admin)) return <Empty>Sem vínculo disponível.</Empty>
  if(!activeInMonth(member,month))return <div className="stack">
    {props.controls}<Empty>Seu vínculo com esta equipe não inclui este mês.</Empty>
    {!props.member && <TeamActivity {...props}/>}
  </div>
  const all=data.blocks.filter(b=>b.org_id===me.org_id&&b.membership_id===member.id&&!b.cancelled).sort((a,b)=>a.starts_on.localeCompare(b.starts_on))
  const days=daysOf(month).filter(d=>current(member,d))
  const visible=all.filter(b=>activeInMonth(b,month))
  const active=visible.filter(b=>days.some(d=>applies(b,d)))
  const marked=days.filter(d=>active.some(b=>applies(b,d)))
  const status=statusFor(data,member,month)
  const confirmed=data.confirmations.find(c=>c.membership_id===member.id&&c.month===month)
  const reviewed=!!confirmed&&!confirmed.needs_review
  function newBlock(){
    const dates=selection.filter(d=>days.includes(d))
    const first=dates[0]??days[0]
    edit({create:true,initialDates:dates.length===1?undefined:dates,block:{
      org_id:me.org_id,id:crypto.randomUUID(),membership_id:member!.id,
      ...selectedPeriod(dates.length?dates:[first]),shift:'all',
      service:null,uncertain:false,cancelled:false,updated_at:''}})
  }
  async function finish(){
    if(await save({table:'confirmations',row:{id:confirmed?.id||crypto.randomUUID(),org_id:me.org_id,
      month,membership_id:member!.id,confirmed_at:'',needs_review:false}},'Disponibilidade confirmada.')){
      setConfirm(false)
      setReceipt('Disponibilidade de '+label(month)+' confirmada.')
    }
  }
  const who=nameOf(data,member.person_id)
  const actionHint=selected?' em '+fmt(selected):selection.length?' · '+selection.length+' dias':''
  const summary=<section className="availability panel stack">
    {props.controls}
    <h2>{props.member ? who : 'Minha disponibilidade'}</h2>
    <p className="muted">{props.member
      ? 'Marque apenas os dias em que a pessoa não pode atender. Seu nome ficará no histórico.'
      : 'Só avise quando não puder atender. Suas regras habituais continuam valendo.'}</p>
    <button className="action" disabled={busy} onClick={newBlock}><CirclePlus aria-hidden/>Informar indisponibilidade{actionHint}</button>
    {!!selection.length && <p className="muted">Seleção ainda não salva. Confira os dias no calendário.</p>}
    {receipt && <p className="receipt" role="status"><CheckCircle2 aria-hidden/>{receipt}</p>}
  </section>
  return <div className="stack">
    {props.member ? summary :
      <div className="grid2 overview"><TeamActivity {...props}/>{summary}</div>}
    <div className="grid2">
      <section id="datas" tabIndex={-1} className="panel stack">
        <div className="split"><h2>{props.member?'Calendário':'Meu calendário'}</h2><span className="badge">{marked.length} {marked.length===1?'dia com restrição':'dias com restrição'}</span></div>
        <strong className="eyebrow">{teamNames[team]} · {label(month)}</strong>
        <p className="muted">Escolha um ou mais dias. Toque de novo para desmarcar.</p>
        <CalendarGrid month={month} selected={selection} disabled={busy} cell={d=>{
          const blocks=active.filter(b=>applies(b,d)&&current(member,d))
          if(!current(member,d))return ['off','Fora do vínculo']
          return !blocks.length?[]:blocks.some(b=>!b.uncertain)?['blocked','Com restrição']:['maybe','A confirmar']
        }} select={d=>{if(current(member,d)){setReceipt('');pick(dates=>toggleDay(dates,d))}}}/>
        <div className="line muted day-legend">
          <span><DayMark kind="blocked"/> Restrição</span>
          <span><DayMark kind="maybe"/> A confirmar</span>
          {days.length!==daysOf(month).length&&<span><DayMark kind="off"/> Fora do vínculo</span>}
        </div>
        {selection.length>0 && <div className="stack">
          <div className="split">
            <h3 role="status">{selected?fmt(selected):'Dias selecionados · '+dayList(selection)}</h3>
            <button className="text-button" disabled={busy} onClick={()=>pick([])}>Limpar seleção</button>
          </div>
          {selected&&active.filter(b=>applies(b,selected)).map(b=><div key={b.id} className="line">{scope(b)}
            {(b.pattern!=='period'||b.starts_on!==b.ends_on)&&<button className="text-button" disabled={busy} onClick={async()=>{
              if(await save({table:'blocks',row:{...b,excluded:[...b.excluded,selected]}},'Exceção registrada. A série foi preservada.')){
                pick([])
                setReceipt('Dia '+fmt(selected)+' liberado para esta restrição.')
              }
            }}>{busy?'Salvando…':'Liberar só este dia'}</button>}</div>)}
          <button className="action" onClick={newBlock} disabled={busy}>
            {selected?'Informar em '+fmt(selected):'Informar para '+selection.length+' dias'}
          </button>
        </div>}
      </section>
      <section className="panel stack">
        <div className="split"><h2>{props.member?'Restrições de '+who:'Minhas restrições'}</h2><span className="badge">{visible.length}</span></div>
        {!visible.length&&<Empty>Nenhuma restrição informada para {label(month)}.</Empty>}
        {visible.map(b=>{
          const count=days.filter(d=>applies(b,d)).length
          return <article key={b.id} className="record stack">
            <div className="line"><CalendarClock size={19}/><strong>{describe(b)}</strong></div>
            <span>{scope(b)}</span>
            <p className="muted">{count} {count===1?'dia':'dias'} neste mês {b.ends_on===null?'· Sem data final':''}</p>
            {!periodDays(b)&&b.excluded.map(d=><button key={d} className="text-button" disabled={busy} onClick={()=>save({table:'blocks',row:{...b,excluded:b.excluded.filter(v=>v!==d)}},'Dia incluído novamente.')}><RotateCcw/>Desfazer exceção de {fmt(d)}</button>)}
            <div className="line">
              <button className="secondary" onClick={()=>edit({block:b,create:false})}><PencilLine/>{b.starts_on===b.ends_on?'Editar':'Editar série'}</button>
              <button className="danger" onClick={()=>setCancel(b)}><Trash2/>Cancelar</button>
            </div>
          </article>
        })}
        <details className="border-t pt-1">
          <summary className="font-semibold text-primary">Confirmação mensal (opcional)</summary>
          <p className="muted mb-2">{reviewed ? 'Confirmado em '+stamp(confirmed.confirmed_at)+' · '+responseLabels[status] :
            status==='review' ? 'As restrições mudaram desde a última confirmação.' : 'A equipe pode montar a escala sem esta confirmação.'}</p>
          {!reviewed && <button className="secondary" disabled={busy || !!selection.length} onClick={()=>setConfirm(true)}>
            <CheckCircle2 aria-hidden/>{props.member ? 'Conferir disponibilidade' : active.length?'Confirmar meu mês':'Posso atender o mês todo'}
          </button>}
        </details>
      </section>
    </div>
    {editor&&<BlockEditor {...props} member={member} editor={editor} close={()=>edit(null)} saved={message=>{setReceipt(message);if(editor.create)pick([]);edit(null)}}/>}
    {cancel&&<Modal title="Cancelar esta restrição?" onClose={()=>setCancel(null)}>
      <p>{describe(cancel)} · {scope(cancel)}</p>
      {cancel.starts_on!==cancel.ends_on&&<p className="notice">Isso cancela todo o período ou série. Para liberar um dia, selecione a data no calendário.</p>}
      <div className="line"><button className="secondary" onClick={()=>setCancel(null)}>Manter</button>
        <button className="danger" disabled={busy} onClick={async()=>{if(await save({table:'blocks',row:{...cancel,cancelled:true}},'Restrição cancelada.')){setCancel(null);setReceipt('Restrição cancelada.')}}}>{busy?'Salvando…':'Confirmar cancelamento'}</button></div>
    </Modal>}
    {confirm&&<Modal title="Conferir disponibilidade" onClose={()=>setConfirm(false)}>
      <p><strong>{who}</strong> · {teamNames[team]} · {label(month)}</p>
      {active.length?active.map(b=><div className="record" key={b.id}><strong>{describe(b)}</strong><p>{scope(b)}</p>
        <p className="muted">Dias de {label(month)} · {days.filter(d=>applies(b,d)).map(d=>d.slice(-2)).join(', ')}</p></div>):<p>Sem restrições neste mês.</p>}
      <p className="muted">As regras permanentes continuam valendo. Esta confirmação é opcional.</p>
      <button className="action" disabled={busy} onClick={finish}><Check/>{busy?'Salvando…':'Confirmar disponibilidade'}</button>
    </Modal>}
  </div>
}

function BlockEditor({editor,close,saved,member,month,save,busy,catalog,data}:Props & {
  editor:Editor; close:()=>void; saved:(message:string)=>void; member:Membership
}){
  const [draft,set]=useState(editor.block)
  const [mode,setMode]=useState<'one'|'dates'|Block['pattern']>(()=>{
    if(editor.initialDates || (draft.excluded.length && periodDays(draft)))return 'dates'
    return draft.starts_on===draft.ends_on&&draft.pattern==='period'?'one':draft.pattern
  })
  const [dates,selectDates]=useState(()=>editor.initialDates??periodDays(draft)??[])
  const single=mode==='one'
  const multiple=mode==='dates'
  const b=multiple && dates.length?{...draft,...selectedPeriod(dates)}:draft
  const first=b.starts_on>month?monthOf(b.starts_on):month
  const preview=daysOf(first).filter(d=>applies(b,d))
  const update=(v:Partial<Block>)=>set(old=>({...old,...v}))
  const empty=multiple&&!dates.length
  const error=validateBlock(b)||
    (!current(member,b.starts_on)||member.ends_on&&b.ends_on&&b.ends_on>member.ends_on?'Confira as datas de vigência do vínculo.':null)||
    (!hasOccurrence({...b,ends_on:b.ends_on??member.ends_on})?'Nenhum dia corresponde a essa regra. Confira o período e a repetição.':null)
  async function submit(event:FormEvent){
    event.preventDefault()
    if(error||empty||busy)return
    const message='Indisponibilidade salva. '+describe(b)+' · '+scope(b)
    if(await save({table:'blocks',row:b,create:editor.create},message))saved(message)
  }
  return <Modal title={editor.create?'Informar indisponibilidade':'Editar restrição'} onClose={close}>
    <form onSubmit={submit} className="stack">
      <p className="text-primary"><strong>{nameOf(data,member.person_id)}</strong> · {teamNames[member.team]}</p>
      <label className="field">Quando?
        <select value={mode} onChange={e=>{
          const next=e.target.value as typeof mode
          if(next==='dates'){
            const days=periodDays(b)?.filter(d=>d.startsWith(month.slice(0,7))&&current(member,d))
            selectDates(days?.length?days:daysOf(month).filter(d=>current(member,d)&&applies(b,d)))
          } else {
            const one=next==='one'
            update({pattern:one?'period':next,starts_on:b.starts_on,
              ends_on:one?b.starts_on:single||(multiple && dates.length<2)?null:b.ends_on,
              excluded:one||multiple?[]:b.excluded,weekdays:next==='weekly'?b.weekdays:[]})
          }
          setMode(next)
        }}>
          <option value="one">Um dia</option>
          {(editor.create||periodDays(editor.block))&&<option value="dates">Escolher dias do mês</option>}
          {Object.entries(patterns).map(([k,v])=><option key={k} value={k}>{k==='period'?'Período contínuo':v}</option>)}
        </select>
      </label>
      {multiple ? <>
        <details open={!editor.initialDates?.length}>
          <summary className="font-semibold text-primary">{dates.length?'Alterar dias':'Escolher dias'}</summary>
          <div className="split">
            <strong className="first-letter:uppercase">{label(month)}</strong>
            <button type="button" className="text-button" disabled={!dates.length} onClick={()=>selectDates([])}>Limpar seleção</button>
          </div>
          <p className="muted">Toque nos dias de indisponibilidade. Toque de novo para desmarcar.</p>
          <CalendarGrid month={month} selected={dates}
            cell={date=>current(member,date)?[]:['off','Fora do vínculo']}
            select={date=>selectDates(prev=>toggleDay(prev,date))}/>
        </details>
        <p className="font-semibold text-primary" role="status">{dates.length?'Dias selecionados · '+dayList(dates):'Selecione pelo menos um dia.'}</p>
      </> : <>
      <div className={single?'':'grid2'}>
        <label className="field">{single?'Data':'A partir de'}<input type="date" value={b.starts_on} required min={member.starts_on} max={member.ends_on||'2200-12-31'}
          onChange={e=>update({starts_on:e.target.value,...(single?{ends_on:e.target.value}:{})})}/></label>
        {!single&&<label className="field">Até (inclusive)<input type="date" min={b.starts_on} max={member.ends_on||'2200-12-31'} value={b.ends_on||''} onChange={e=>update({ends_on:e.target.value||null})}/></label>}
      </div>
      {!single&&<p className="muted">Deixe a data final vazia se a restrição for permanente.</p>}
      </>}
      {mode==='weekly'&&<div className="line">{shortDays.map((d,i)=><button type="button" className="chip" aria-pressed={b.weekdays.includes(i)} key={d}
        onClick={()=>update({weekdays:b.weekdays.includes(i)?b.weekdays.filter(v=>v!==i):[...b.weekdays,i].sort()})}>{d}</button>)}</div>}
      <div className="grid2"><label className="field">Turno<select value={b.shift} onChange={e=>update({shift:e.target.value as Block['shift']})}>
        {Object.entries(shifts).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
        <label className="field">Serviço<select value={b.service||''} onChange={e=>{
          const service=e.target.value||null
          update({service,shift:service===RJM?'morning':b.shift})
        }}>
          <option value="">Todos os serviços</option>{Array.from(new Set([...services,...(catalog?.[member.team]??[]),...(draft.service?[draft.service]:[])])).map(s=><option key={s} value={s}>{s}</option>)}
        </select></label></div>
      {b.service===RJM&&<p className="muted">{RJM_DESCRIPTION}</p>}
      <label className="line"><input type="checkbox" checked={b.uncertain} onChange={e=>update({uncertain:e.target.checked})}/>A confirmar</label>
      {empty?null:error?<p role="alert">{error}</p>:<p className="notice"><strong>{describe(b)}</strong><br/>Dias afetados em {label(first)} · {preview.map(d=>d.slice(-2)).join(', ')||'Nenhum'}</p>}
      <button className="action" type="submit" disabled={empty||!!error||busy}><Ban/>{busy?'Salvando…':'Salvar indisponibilidade'}</button>
    </form>
  </Modal>
}
