import { assignmentLabel, serviceLabel } from '@/lib/services'
import { ArrowLeftRight, CalendarDays, ChevronRight, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useExchange } from '@/hooks/useExchange'
import { today } from '@/lib/calendar'
import { fmt, label, monthOf } from '@/lib/logic'
import { teamNames, type ScreenProps, type Team } from '@/types/model'

type Props = ScreenProps & { openExchange?: (team:Team, month:string, slotId?:string)=>void }

function dateTitle(iso: string) {
  if (iso===today()) return 'Hoje'
  const d = new Date(iso+'T00:00:00Z')
  if (d.getTime()-new Date(today()+'T00:00:00Z').getTime()===86400000) return 'Amanhã'
  return d.toLocaleDateString('pt-BR',{weekday:'long', timeZone:'UTC'})
}

export default function TeamActivity(props: Props) {
  const { agenda, error, reload, loading } = useExchange(props)
  const next=agenda?.next
  const pending=agenda?.requests.filter(r=>r.incoming && r.status==='pending').length ?? 0
  const offers=[
    ...(pending?[{team:props.team,month:props.month,count:pending}]:[]),
    ...(agenda?.inbox??[]),
  ].sort((a,b)=>a.month.localeCompare(b.month))
  return <section className="stack activity" aria-label="Minha escala">
    {loading && <p className="muted" role="status">Consultando sua próxima data…</p>}
    {error && <div className="notice split"><p role="alert">{error}</p>
      <button className="secondary" onClick={reload}><RefreshCw aria-hidden/>Tentar novamente</button>
    </div>}
    {next && <button type="button" className="next-service" onClick={()=>props.openExchange?.(next.team,monthOf(next.date),next.id)}>
      <svg className="curves" aria-hidden viewBox="0 0 360 165" preserveAspectRatio="xMaxYMax slice" fill="none" stroke="currentColor">
        {Array.from({length:13},(_,i)=><path key={i} d={'M'+(95+i*10)+' 182 C '+(265+i*6)+' '+(165-i*3)+' '+(296+i*3)+' '+(65+i*5)+' 375 '+(21+i*6)}/>)}
      </svg>
      <span className="eyebrow">Meu próximo serviço</span>
      <span className="next-details">
        <time dateTime={next.date}>
          <b>{Number(next.date.slice(-2))}</b>
          <span>{label(monthOf(next.date)).slice(0,3)}</span>
          <span className="sr-only">{next.date.slice(0,4)}</span>
        </time>
        <span className="grid min-w-0 gap-1">
          <strong className="first-letter:uppercase">{dateTitle(next.date)}</strong>
          <span>{assignmentLabel(next)}</span>
          <span>{teamNames[next.team]}</span>
        </span>
        <ChevronRight className="ml-auto shrink-0" aria-hidden/>
      </span>
    </button>}
    {offers.map(item=><button type="button" key={item.team+item.month} className="incoming"
      onClick={()=>props.openExchange?.(item.team,item.month)}>
      <span className="swap-icon"><ArrowLeftRight aria-hidden/></span>
      <span className="grid min-w-0 flex-1 gap-1">
        <strong>{item.count===1?'1 proposta de troca recebida':item.count+' propostas de troca recebidas'}</strong>
        <span className="muted">{teamNames[item.team]} · {label(item.month)}</span>
        <span className="text-sm font-semibold">Responder {item.count===1?'proposta':'propostas'}</span>
      </span>
      <ChevronRight className="shrink-0" aria-hidden/>
    </button>)}
    {!next && agenda && <p className="muted">{agenda.published_at
      ? 'Você não tem próximas datas publicadas.'
      : 'A escala de '+teamNames[props.team]+' de '+label(props.month)+' ainda não foi publicada.'}</p>}
    {!pending && <Link className="text-button self-start" to="/escala"><CalendarDays aria-hidden/>Ver escala e combinar trocas</Link>}
    {!!agenda?.extras.length && <div className="extra-list">
      <h3>Serviços extras · {teamNames[props.team]}</h3>
      <ul className="divide-y">{agenda.extras.map((event,i)=><li className="py-2" key={i}>
        <strong>{fmt(event.date)} · {event.time || 'Horário a confirmar'}</strong>
        <p>{serviceLabel(event.service)}{event.location && ' · ' + event.location}</p>
      </li>)}</ul>
      <p className="muted">A equipe foi chamada. Confira suas datas na escala publicada.</p>
    </div>}
  </section>
}
