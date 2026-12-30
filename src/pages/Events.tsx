import { Link } from 'react-router-dom'
import { serviceLabel } from '@/lib/services'
import { useContext, useEffect, useRef, useState } from 'react'
import { AlarmClock, CalendarPlus2, MapPin, Pencil, AlertCircle, Search, CheckCircle2 } from 'lucide-react'
import { Empty } from '@/components/Shared'
import { ConnectionContext } from '@/hooks/useSupabase'
import { fmt, label, nameOf, similar, stamp } from '@/lib/logic'
import { agendaAfterSave, agendaFor, visibleServices, type Filters } from '@/lib/serviceAgenda'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { today } from '@/lib/calendar'
import { grades, services, statusText, teamNames, type Report, type ScreenProps } from '@/types/model'
import EventDetail from './EventDetail'

function dateBadge(date: string, localDay: string, tomorrow: string) {
  if (date < localDay) return <Badge variant="outline" className="text-muted-foreground">Passado</Badge>
  if (date === localDay) return <Badge>Hoje</Badge>
  return <Badge variant="outline" className="border-border bg-secondary text-primary">
    {date === tomorrow ? 'Amanhã' : 'Próximo'}
  </Badge>
}

export default function Events(props: ScreenProps & { onMonthChange?: (month: string) => void }){
  const {me,data,month,onMonthChange}=props
  const connection = useContext(ConnectionContext)
  const origins=data.grades.filter(g=>g.org_id===me.org_id&&g.person_id===me.id&&g.active)
  const [editor,setEditor]=useState<{initial?:Report}|null>(null)
  const [agenda, setAgenda] = useState(() => agendaFor(month))
  const current = agenda.month === month ? agenda : agendaFor(month)
  const { grade, period, status, search, service: filterType } = current.filters
  const receipt = useRef<HTMLDivElement>(null)
  const reports = data.reports.filter(r => r.org_id === me.org_id)
  const { result, saved } = visibleServices(reports, current)

  useEffect(() => {
    // Manual navigation resets the search, including when returning to the month just saved.
    setAgenda(previous => previous.month === month ? previous : agendaFor(month))
  }, [month])

  useEffect(() => {
    if (!current.receipt) return
    // Wait for the dialog to restore focus before moving to the confirmed service.
    const frame = requestAnimationFrame(() => {
      receipt.current?.focus({ preventScroll: true })
      receipt.current?.scrollIntoView({ block: 'start' })
    })
    return () => cancelAnimationFrame(frame)
  }, [current.receipt])

  function changeFilters(update: Partial<Filters>) {
    setAgenda({ month, filters: { ...current.filters, ...update }, receipt: null })
  }

  function showSaved(row: Report, title: string) {
    const next = agendaAfterSave(row, title, onMonthChange ? undefined : month)
    setEditor(null)
    setAgenda(next)
    if (next.month !== month) onMonthChange?.(next.month)
  }

  function canEdit(r: Report) {
    return me.admin || (me.id === r.person_id && ['pending', 'adjust', 'approved'].includes(r.status) &&
      origins.some(g => g.id === r.grade_id && g.grade === r.grade))
  }

  const editorAllowed = me.active && (editor?.initial
    ? reports.some(r => r.id === editor.initial?.id && canEdit(r))
    : origins.length > 0)
  useEffect(() => {
    if (editor && !editorAllowed) setEditor(null)
  }, [editor, editorAllowed])

  const localDay = today()
  const tomorrow = new Date(Date.parse(localDay) + 86_400_000).toISOString().slice(0, 10)
  return <div className="stack">
    <div className="split">
      <p className="muted">{origins.length?'Marque serviços extras e remarque os que você cadastrou.':me.admin?'Aqui ficam os avisos do Ministério e da Administração. Para acrescentar uma data só na escala, use a equipe selecionada.':'Serviços marcados para sua equipe.'}</p>
      {me.admin&&origins.length===0&&<Link to="/montar/extra" className="action"><CalendarPlus2 aria-hidden/>Incluir serviço em {teamNames[props.team]}</Link>}
      {origins.length>0&&<button className="action" onClick={()=>setEditor({})}><CalendarPlus2/>Marcar serviço extra</button>}
    </div>
    {current.receipt && !saved && connection?.stale && <div ref={receipt} tabIndex={-1} role="status" className="notice">
      Gravação confirmada. Aguarde a atualização da lista antes de editar o serviço.
    </div>}
    <div className="panel stack">
      <label className="field">Buscar por serviço, local ou orientação
        <span className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary"/>
          <Input type="search" value={search} onChange={e => changeFilters({ search: e.target.value })} className="!pl-10"/>
        </span>
      </label>
      <details><summary className="font-semibold text-primary">Filtrar por mês, tipo, origem ou situação</summary>
      <div className="line filters">
        <label className="field">Período<select value={period} onChange={e=>changeFilters({ period: e.target.value })}>
          <option value="all">Todos os meses</option><option value="month">{label(month)}</option>
        </select></label>
        <label className="field">Tipo de serviço<select value={filterType} onChange={e => changeFilters({ service: e.target.value })}>
          <option value="">Todos os tipos</option>
          {Array.from(new Set([...services,...Object.values(props.catalog??{}).flat(),...reports.map(r=>r.service)])).map(service => <option key={service} value={service}>{service}</option>)}
        </select></label>
        <label className="field">Origem<select value={grade} onChange={e=>changeFilters({ grade: e.target.value })}><option value="">Todos os graus</option>
          {Object.entries(grades).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">Situação<select value={status} onChange={e=>changeFilters({ status: e.target.value })}><option value="">Todas</option>
          {Object.entries(statusText).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      </div></details>
      <div className="split">
        <p role="status" className="text-sm font-semibold text-primary">{result.length} {result.length === 1 ? 'serviço' : 'serviços'}</p>
        {(search || filterType || grade || status || period !== 'month') && <button className="text-button" onClick={() => setAgenda(agendaFor(month))}>Limpar filtros</button>}
      </div>
      {!result.length&&<Empty>{reports.length?'Nenhum aviso nestes filtros.':'Ainda não há avisos de serviços extras.'}</Empty>}
      {result.map(r=>{
        const author=me.id===r.person_id
        const editable=canEdit(r)
        const highlighted = r === saved
        return <article key={r.id} className={highlighted ? 'record stack ring-2 ring-primary' : 'record stack'}>
          {highlighted && <div role="status" tabIndex={-1} ref={receipt}
            className="flex scroll-mt-28 items-start gap-2 rounded-xl bg-secondary p-3 text-primary">
            <CheckCircle2 aria-hidden className="shrink-0"/>
            <div>
              <strong>{current.receipt?.title}</strong>
              <p>{grades[r.grade]} · {fmt(r.date)} · {r.time || 'Horário a confirmar'}</p>
            </div>
          </div>}
          <div className="split"><div className="line"><h2>{serviceLabel(r.service)}</h2>
            <span className={'badge '+(r.status==='approved'?'ok':r.status==='pending'||r.status==='adjust'?'warn':'')}>{statusText[r.status]}</span></div>
            {editable&&<button className="secondary" onClick={()=>setEditor({initial:r})}><Pencil/>{me.admin?'Corrigir':r.status==='approved'?'Remarcar':'Completar'}</button>}
          </div>
          <div className="line muted">{r.status !== 'cancelled' && r.status !== 'duplicate' && dateBadge(r.date, localDay, tomorrow)}<span className="line"><AlarmClock/>{fmt(r.date)} · {r.time||'Horário a confirmar'}</span>
            <span className="line"><MapPin/>{r.location||'Local a confirmar'}</span></div>
          <div className="line">{!r.teams_known?'Equipes a definir':r.teams.length?r.teams.map(t=><span key={t} className="badge">{teamNames[t]}</span>):'Nenhuma equipe necessária'}</div>
          {r.details&&<p>{r.details}</p>}
          {me.admin&&!['duplicate','cancelled'].includes(r.status)&&similar(reports,r).length>0&&<p className="line notice"><AlertCircle/>Há outro serviço semelhante. Confira se são eventos diferentes.</p>}
          <small className="muted">{grades[r.grade]} {me.admin||author?' · '+nameOf(data,r.person_id):''} · Atualizado em {stamp(r.updated_at)}</small>
        </article>
      })}
    </div>
    {editor&&editorAllowed&&<EventDetail {...props} {...editor} close={()=>setEditor(null)} onSaved={showSaved}/>}
  </div>
}
