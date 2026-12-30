import { useState, type FormEvent } from 'react'
import { useExchange } from '@/hooks/useExchange'
import { Link } from 'react-router-dom'
import { ArrowLeftRight, Ban, CalendarClock, Check, CheckCircle2, CirclePlus, PencilLine, RotateCcw, Trash2 } from 'lucide-react'
import { CalendarArt, CalendarGrid, Empty, Modal } from '@/components/Shared'
import { activeInMonth, applies, daysOf, today, validateBlock } from '@/lib/calendar'
import { current, describe, fmt, label, monthOf, nameOf, patterns, responseLabels, scope, shortDays, stamp, statusFor } from '@/lib/logic'
import { services, shifts, teamNames, type Block, type Membership, type ScreenProps, type Team } from '@/types/model'

type Props = ScreenProps & { member?: Membership; openExchange?: (team: Team, month: string) => void }
type Editor = { block:Block; create:boolean }
function TeamActivity(props: Props) {
  const { agenda, error } = useExchange(props)
  const pending = agenda?.requests.filter(r => r.incoming && r.status === 'pending').length ?? 0
  const now = today()
  const next = agenda?.slots.find(slot => slot.mine && slot.date >= now)
  return <section className="panel stack">
    <div className="split">
      <h2>Minha escala</h2>
      {pending > 0 && <span className="badge warn" role="status">
        {pending === 1 ? '1 proposta de troca recebida' : pending + ' propostas de troca recebidas'}
      </span>}
    </div>
    {error && <p role="alert">{error}</p>}
    {agenda?.inbox.map(item => <button className="action" key={item.team + item.month}
      onClick={() => props.openExchange?.(item.team, item.month)}>
      <ArrowLeftRight/>Responder {item.count === 1 ? 'à proposta' : 'às ' + item.count + ' propostas'} de {teamNames[item.team]} · {label(item.month)}
    </button>)}
    {next && <div>
      <strong>{next.date === now ? 'Hoje' : 'Próxima data'} · {fmt(next.date)}</strong>
      <p>{next.service} · {next.post} · {next.shift === 'all' ? 'Turno a conferir' : shifts[next.shift]}</p>
    </div>}
    {agenda && !agenda.published_at && <p className="muted">A escala deste mês ainda não foi publicada.</p>}
    <Link className={pending ? 'action' : 'secondary'} to="/escala">
      <ArrowLeftRight/>{pending ? 'Responder proposta' : 'Ver escala e combinar trocas'}
    </Link>
    {!!agenda?.extras.length && <div>
      <h3>Serviços extras da equipe</h3>
      <ul className="divide-y">{agenda.extras.map((event, i) => <li className="py-2" key={i}>
        <strong>{fmt(event.date)} · {event.time || 'Horário a confirmar'}</strong>
        <p>{event.service}{event.location && ' · ' + event.location}</p>
      </li>)}</ul>
      <p className="muted">Um serviço marcado não é uma designação. Confira suas datas na escala publicada.</p>
    </div>}
  </section>
}

export default function Dashboard(props:Props) {
  const {data,me,team,month,busy,save}=props
  const member=props.member??data.memberships.find(m=>m.person_id===me.id&&m.team===team)
  const [editor,edit]=useState<Editor|null>(null)
  const [cancel,setCancel]=useState<Block|null>(null)
  const [confirm,setConfirm]=useState(false)
  const [selected,pick]=useState('')
  if(!member || (me.id!==member.person_id&&!me.admin)) return <Empty>Sem vínculo disponível.</Empty>
  if(!activeInMonth(member,month))return <div className="stack">
    <Empty>Seu vínculo com esta equipe não inclui este mês.</Empty>
    {!props.member && <TeamActivity {...props}/>}
  </div>
  const all=data.blocks.filter(b=>b.membership_id===member.id&&!b.cancelled).sort((a,b)=>a.starts_on.localeCompare(b.starts_on))
  const days=daysOf(month).filter(d=>current(member,d))
  const visible=all.filter(b=>activeInMonth(b,month))
  const active=visible.filter(b=>days.some(d=>applies(b,d)))
  const marked=days.filter(d=>active.some(b=>applies(b,d)))
  const status=statusFor(data,member,month)
  const confirmed=data.confirmations.find(c=>c.membership_id===member.id&&c.month===month)
  const reviewed=!!confirmed&&!confirmed.needs_review
  function newBlock(date:string){
    edit({create:true,block:{org_id:me.org_id,id:crypto.randomUUID(),membership_id:member!.id,
      starts_on:date,ends_on:date,pattern:'period',weekdays:[],excluded:[],shift:'all',
      service:null,uncertain:false,cancelled:false,updated_at:''}})
  }
  async function finish(){
    if(await save({table:'confirmations',row:{id:confirmed?.id||crypto.randomUUID(),org_id:me.org_id,
      month,membership_id:member!.id,confirmed_at:'',needs_review:false}},'Resposta do mês registrada.')) setConfirm(false)
  }
  const who=nameOf(data,member.person_id)
  return <div className="stack">
    {props.member&&<p className="notice">Resposta assistida para <strong>{who}</strong> · Sua autoria ficará no histórico.</p>}
    <div className="hero">
      <div>
        <div className="line"><span className="eyebrow">{teamNames[team]} · {label(month)}</span></div>
        <h2>{reviewed?'Resposta registrada':status==='review'?'Revise as alterações':'Como está seu mês?'}</h2>
        <p>{reviewed?'Confirmado em '+stamp(confirmed.confirmed_at)+' · '+responseLabels[status]:
          active.length?'Confira suas restrições e confirme o mês.':'Se não houver restrições, basta confirmar.'}</p>
        <div className="line">
          {!reviewed&&<button className="action" onClick={()=>setConfirm(true)}><CheckCircle2/>Confirmar meu mês</button>}
          <button className={reviewed?'action':'secondary'} onClick={()=>newBlock(days[0])}><CirclePlus/>Informar indisponibilidade</button>
        </div>
      </div><CalendarArt/>
    </div>
    {!props.member && <TeamActivity {...props}/>}
    <div className="grid2">
      <section className="panel stack">
        <div className="split"><h2>Meu calendário</h2><span className="badge">{marked.length} {marked.length===1?'dia marcado':'dias marcados'}</span></div>
        <CalendarGrid month={month} selected={selected} cell={d=>{
          const blocks=active.filter(b=>applies(b,d)&&current(member,d))
          if(!current(member,d))return ['off','Fora do vínculo']
          return !blocks.length?[]:blocks.some(b=>!b.uncertain)?['blocked','Com restrição']:['maybe','A confirmar']
        }} select={d=>{if(current(member,d)) pick(d===selected?'':d)}}/>
        <div className="line muted"><span><i className="dot red"/> Restrição</span><span><i className="dot yellow"/> A confirmar</span></div>
        {selected?<div className="stack"><h3>{fmt(selected)}</h3>
          {active.filter(b=>applies(b,selected)).map(b=><div key={b.id} className="line">{scope(b)}
            {(b.pattern!=='period'||b.starts_on!==b.ends_on)&&<button className="text-button" disabled={busy} onClick={async()=>{
              if(await save({table:'blocks',row:{...b,excluded:[...b.excluded,selected]}},'Exceção registrada. A série foi preservada.'))pick('')
            }}>Liberar só este dia</button>}</div>)}
          <button className="secondary" onClick={()=>newBlock(selected)}>Adicionar em {fmt(selected)}</button>
        </div>:<p className="muted">Toque em um dia para adicionar uma restrição ou abrir uma exceção.</p>}
      </section>
      <section className="panel stack">
        <div className="split"><h2>Minhas restrições</h2><span className="badge">{active.length}</span></div>
        {!visible.length&&<Empty>Nenhuma restrição informada para {label(month)}.</Empty>}
        {visible.map(b=><article key={b.id} className="record stack">
          <div className="line"><CalendarClock size={19}/><strong>{describe(b)}</strong></div>
          <span>{scope(b)}</span>
          <p className="muted">{days.filter(d=>applies(b,d)).length} dia(s) neste mês {b.ends_on===null?'· Sem data final':''}</p>
          {b.excluded.map(d=><button key={d} className="text-button" disabled={busy} onClick={()=>save({table:'blocks',row:{...b,excluded:b.excluded.filter(v=>v!==d)}},'Dia incluído novamente.')}><RotateCcw/>Desfazer exceção de {fmt(d)}</button>)}
          <div className="line">
            <button className="secondary" onClick={()=>edit({block:b,create:false})}><PencilLine/>{b.starts_on===b.ends_on?'Editar':'Editar série'}</button>
            <button className="danger" onClick={()=>setCancel(b)}><Trash2/>Cancelar</button>
          </div>
        </article>)}
        <button className="text-button" onClick={()=>newBlock(days[0])}><CirclePlus/>Adicionar restrição</button>
      </section>
    </div>
    {editor&&<BlockEditor {...props} member={member} editor={editor} close={()=>edit(null)}/>}
    {cancel&&<Modal title="Cancelar esta restrição?" onClose={()=>setCancel(null)}>
      <p>{describe(cancel)} · {scope(cancel)}</p>
      {cancel.starts_on!==cancel.ends_on&&<p className="notice">Isso cancela todo o período ou série. Para liberar um dia, selecione a data no calendário.</p>}
      <div className="line"><button className="secondary" onClick={()=>setCancel(null)}>Manter</button>
        <button className="danger" disabled={busy} onClick={async()=>{if(await save({table:'blocks',row:{...cancel,cancelled:true}},'Restrição cancelada.'))setCancel(null)}}>Confirmar cancelamento</button></div>
    </Modal>}
    {confirm&&<Modal title="Revisar minha resposta" onClose={()=>setConfirm(false)}>
      <p><strong>{who}</strong> · {teamNames[team]} · {label(month)}</p>
      {active.length?active.map(b=><div className="record" key={b.id}><strong>{describe(b)}</strong><p>{scope(b)}</p>
        <p className="muted">Dias de {label(month)} · {days.filter(d=>applies(b,d)).map(d=>d.slice(-2)).join(', ')}</p></div>):<p>Sem restrições neste mês.</p>}
      <p className="muted">Suas regras permanentes continuam valendo. Você pode revisar a resposta se algo mudar.</p>
      <button className="action" disabled={busy} onClick={finish}><Check/>Confirmar resposta</button>
    </Modal>}
  </div>
}

function BlockEditor({editor,close,member,month,save,busy}:Props & {editor:Editor;close:()=>void;member:Membership}){
  const [b,set]=useState(editor.block)
  const [single,setSingle]=useState(b.starts_on===b.ends_on&&b.pattern==='period')
  const update=(v:Partial<Block>)=>set(old=>({...old,...v}))
  const first=b.starts_on>month?monthOf(b.starts_on):month
  const preview=daysOf(first).filter(d=>applies(b,d))
  const error=validateBlock(b)||(!current(member,b.starts_on)||member.ends_on&&b.ends_on&&b.ends_on>member.ends_on?'Confira as datas de vigência do vínculo.':null)
  async function submit(event:FormEvent){
    event.preventDefault()
    if(!error&&await save({table:'blocks',row:b,create:editor.create},'Restrição salva. Confira o mês afetado.'))close()
  }
  return <Modal title={editor.create?'Informar indisponibilidade':'Editar restrição'} onClose={close}>
    <form onSubmit={submit} className="stack">
      <label className="field">Quando?
        <select value={single?'one':b.pattern} onChange={e=>{
          const one=e.target.value==='one'
          setSingle(one)
          update({pattern:one?'period':e.target.value as Block['pattern'],ends_on:one?b.starts_on:single?null:b.ends_on,
            excluded:one?[]:b.excluded,weekdays:e.target.value==='weekly'?b.weekdays:[]})
        }}>
          <option value="one">Um dia</option>
          {Object.entries(patterns).map(([k,v])=><option key={k} value={k}>{k==='period'?'Período contínuo':v}</option>)}
        </select>
      </label>
      <div className={single?'':'grid2'}>
        <label className="field">{single?'Data':'A partir de'}<input type="date" value={b.starts_on} required min={member.starts_on} max={member.ends_on||'2200-12-31'}
          onChange={e=>update({starts_on:e.target.value,...(single?{ends_on:e.target.value}:{})})}/></label>
        {!single&&<label className="field">Até (inclusive)<input type="date" min={b.starts_on} max={member.ends_on||'2200-12-31'} value={b.ends_on||''} onChange={e=>update({ends_on:e.target.value||null})}/></label>}
      </div>
      {!single&&<p className="muted">Deixe a data final vazia se a restrição for permanente.</p>}
      {b.pattern==='weekly'&&<div className="line">{shortDays.map((d,i)=><button type="button" className="chip" aria-pressed={b.weekdays.includes(i)} key={d}
        onClick={()=>update({weekdays:b.weekdays.includes(i)?b.weekdays.filter(v=>v!==i):[...b.weekdays,i].sort()})}>{d}</button>)}</div>}
      <div className="grid2"><label className="field">Turno<select value={b.shift} onChange={e=>update({shift:e.target.value as Block['shift']})}>
        {Object.entries(shifts).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
        <label className="field">Serviço<select value={b.service||''} onChange={e=>update({service:e.target.value||null})}>
          <option value="">Todos os serviços</option>{services.map(s=><option key={s}>{s}</option>)}
        </select></label></div>
      <label className="line"><input type="checkbox" checked={b.uncertain} onChange={e=>update({uncertain:e.target.checked})}/>Ainda preciso confirmar</label>
      {error?<p role="alert">{error}</p>:<p className="notice"><strong>{describe(b)}</strong><br/>Dias afetados em {label(first)} · {preview.map(d=>d.slice(-2)).join(', ')||'Nenhum'}</p>}
      <button className="action" type="submit" disabled={!!error||busy}><Ban/>Salvar restrição</button>
    </form>
  </Modal>
}
