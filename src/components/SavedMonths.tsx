import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays } from 'lucide-react'
import { fmt, label, shortDays } from '@/lib/logic'
import { assignmentShift, serviceLabel } from '@/lib/services'
import { shifts, type Snapshot } from '@/types/model'

type Props={
  saved:Snapshot[]
  current?:Snapshot
  nameFor:(membership:string)=>string
  onMonthChange:(month:string)=>void
}

// Historical records contain a shift, not the original time or undated reserves.
// Show the values actually saved without recalculating from today's schedule.
export default function SavedMonths({saved,current,nameFor,onMonthChange}:Props){
  const rows=new Map<string,Snapshot['assignments']>()
  const rank={morning:0,afternoon:1,night:2,all:3}
  const items=[...current?.assignments??[]].sort((a,b)=>a.date.localeCompare(b.date)||
    rank[assignmentShift(a)]-rank[assignmentShift(b)]||a.service.localeCompare(b.service,'pt-BR'))
  for(const a of items){
    const key=[a.date,a.service,a.shift].join('|')
    const group=rows.get(key)??[]
    group.push(a)
    rows.set(key,group)
  }
  return <div className="stack">
    {saved.length>0&&<div className="line" aria-label="Meses com escala">
      {saved.map(item=><button key={item.id} className={item.id===current?.id?'action':'secondary'}
        aria-pressed={item.id===current?.id} onClick={()=>onMonthChange(item.month)}>{label(item.month)}</button>)}
    </div>}
    <section className="panel stack">
      {!current?<><p>Ainda não há escala salva para esta equipe no mês selecionado.</p>
        <Link to="/montar" className="secondary"><CalendarDays size={18} aria-hidden/>Montar escala</Link></>:<>
        <div className="split">
          <h2>{label(current.month)} · {items.length} {items.length===1?'posto':'postos'}</h2>
          <Link className="secondary" to="/escala">Publicação e trocas <ArrowRight size={16} aria-hidden/></Link>
        </div>
        <p className="muted">Esta é a versão salva. Consulte as mudanças combinadas depois da publicação em Escala e trocas.</p>
        <ul className="saved-days">
          {[...rows].map(([id,group])=>{
            const first=group[0]
            return <li key={id}>
              <time dateTime={first.date}>{fmt(first.date).slice(0,5)}<small>{shortDays[new Date(first.date+'T12:00Z').getUTCDay()]}</small></time>
              <div><strong>{serviceLabel(first.service)} · {shifts[assignmentShift(first)]}</strong>
                {group.map((a,i)=><p key={i}>{a.post===a.service?'':a.post+' · '}{nameFor(a.membership_id)}</p>)}
              </div>
            </li>
          })}
        </ul>
      </>}
    </section>
  </div>
}
