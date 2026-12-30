import { useEffect, useState } from 'react'
import { AlarmClock, CalendarPlus2, MapPin, Pencil, AlertCircle, Search } from 'lucide-react'
import { Empty } from '@/components/Shared'
import { fmt, label, monthOf, nameOf, similar, stamp } from '@/lib/logic'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { today } from '@/lib/calendar'
import { grades, services, statusText, teamNames, type Report, type ScreenProps } from '@/types/model'
import EventDetail from './EventDetail'

const searchKey = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()

function dateBadge(date: string, localDay: string, tomorrow: string) {
  if (date < localDay) return <Badge variant="outline" className="text-muted-foreground">Passado</Badge>
  if (date === localDay) return <Badge>Hoje</Badge>
  return <Badge variant="outline" className="border-border bg-secondary text-primary">
    {date === tomorrow ? 'Amanhã' : 'Próximo'}
  </Badge>
}

export default function Events(props: ScreenProps){
  const {me,data,month}=props
  const origins=data.grades.filter(g=>g.org_id===me.org_id&&g.person_id===me.id&&g.active)
  const [editor,setEditor]=useState<{initial?:Report}|null>(null)
  const [grade,filter]=useState('')
  const [period,setPeriod]=useState('month')
  const [status,setStatus]=useState('')
  const [search, setSearch] = useState('')
  const [filterType, setFilterType] = useState('')
  const reports = data.reports.filter(r => r.org_id === me.org_id)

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
  const query = searchKey(search)
  const result = reports.filter(r => {
    const matchesType = !filterType || r.service === filterType
    const matchesSearch = !query || [r.service, r.location, r.details].some(value => searchKey(value).includes(query))
    return matchesType && matchesSearch && (!grade || grade === r.grade) && (!status || r.status === status) &&
      (period === 'all' || monthOf(r.date) === month)
  }).sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending') || a.date.localeCompare(b.date))
  return <div className="stack">
    <div className="split">
      <p className="muted">{origins.length?'Marque serviços extras e remarque os que você cadastrou.':me.admin?'Acompanhe a agenda e corrija serviços quando necessário.':'Serviços marcados para sua equipe.'}</p>
      {origins.length>0&&<button className="action" onClick={()=>setEditor({})}><CalendarPlus2/>Marcar serviço extra</button>}
    </div>
    <div className="panel stack">
      <label className="field">Buscar por serviço, local ou orientação
        <span className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary"/>
          <Input type="search" value={search} onChange={e => setSearch(e.target.value)} className="!pl-10"/>
        </span>
      </label>
      <div className="line filters">
        <label className="field">Período<select value={period} onChange={e=>setPeriod(e.target.value)}>
          <option value="all">Todos os meses</option><option value="month">{label(month)}</option>
        </select></label>
        <label className="field">Tipo de serviço<select value={filterType} onChange={e => setFilterType(e.target.value)}>
          <option value="">Todos os tipos</option>
          {services.map(service => <option key={service}>{service}</option>)}
        </select></label>
        <label className="field">Origem<select value={grade} onChange={e=>filter(e.target.value)}><option value="">Todos os graus</option>
          {Object.entries(grades).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">Situação<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todas</option>
          {Object.entries(statusText).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <div className="split">
        <p role="status" className="text-sm font-semibold text-primary">{result.length} {result.length === 1 ? 'serviço' : 'serviços'}</p>
        {(search || filterType || grade || status || period !== 'month') && <button className="text-button" onClick={() => {
          setSearch('')
          setFilterType('')
          filter('')
          setStatus('')
          setPeriod('month')
        }}>Limpar filtros</button>}
      </div>
      {!result.length&&<Empty>Nenhum serviço encontrado nestes filtros.</Empty>}
      {result.map(r=>{
        const author=me.id===r.person_id
        const editable=canEdit(r)
        return <article key={r.id} className="record stack">
          <div className="split"><div className="line"><h2>{r.service}</h2>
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
    {editor&&editorAllowed&&<EventDetail {...props} {...editor} close={()=>setEditor(null)}/>}
  </div>
}
