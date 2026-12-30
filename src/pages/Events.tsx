import { useState } from 'react'
import { AlarmClock, CalendarPlus2, MapPin, Pencil, AlertCircle } from 'lucide-react'
import { Empty } from '@/components/Shared'
import { fmt, label, monthOf, nameOf, similar, stamp } from '@/lib/logic'
import { grades, statusText, teamNames, type Report, type ScreenProps } from '@/types/model'
import EventDetail from './EventDetail'

export default function Events(props: ScreenProps){
  const {me,data,month}=props
  const origins=data.grades.filter(g=>g.person_id===me.id&&g.active)
  const [editor,setEditor]=useState<{initial?:Report}|null>(null)
  const [grade,filter]=useState('')
  const [period,setPeriod]=useState('month')
  const [status,setStatus]=useState('')
  const result=data.reports.filter(r=>(!grade||grade===r.grade)&&(!status||r.status===status)&&
    (period==='all'||monthOf(r.date)===month)).sort((a,b)=>Number(b.status==='pending')-Number(a.status==='pending')||a.date.localeCompare(b.date))
  return <div className="stack">
    <div className="split">
      <p className="muted">{me.admin?'Revise os comunicados antes de incluir serviços na agenda.':origins.length?'Acompanhe os comunicados e os pedidos de ajuste.':'Serviços confirmados para sua equipe.'}</p>
      {origins.length>0&&<button className="action" onClick={()=>setEditor({})}><CalendarPlus2/>Informar serviço extra</button>}
    </div>
    <div className="panel stack">
      <div className="line filters">
        <label className="field">Período<select value={period} onChange={e=>setPeriod(e.target.value)}>
          <option value="all">Todos os meses</option><option value="month">{label(month)}</option>
        </select></label>
        <label className="field">Origem<select value={grade} onChange={e=>filter(e.target.value)}><option value="">Todos os graus</option>
          {Object.entries(grades).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
        <label className="field">Situação<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Todas</option>
          {Object.entries(statusText).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      {!result.length&&<Empty>Nenhum serviço encontrado nestes filtros.</Empty>}
      {result.map(r=>{
        const author=me.id===r.person_id
        const editable=me.admin||(author&&['pending','adjust'].includes(r.status)&&origins.some(g=>g.id===r.grade_id))
        return <article key={r.id} className="record stack">
          <div className="split"><div className="line"><h2>{r.service}</h2>
            <span className={'badge '+(r.status==='approved'?'ok':r.status==='pending'||r.status==='adjust'?'warn':'')}>{statusText[r.status]}</span></div>
            {editable&&<button className="secondary" onClick={()=>setEditor({initial:r})}><Pencil/>{me.admin?'Revisar':'Editar comunicado'}</button>}
          </div>
          <div className="line muted"><span className="line"><AlarmClock/>{fmt(r.date)} · {r.time||'Horário a confirmar'}</span>
            <span className="line"><MapPin/>{r.location||'Local a confirmar'}</span></div>
          <div className="line">{!r.teams_known?'Equipes a definir':r.teams.length?r.teams.map(t=><span key={t} className="badge">{teamNames[t]}</span>):'Nenhuma equipe necessária'}</div>
          {r.details&&<p>{r.details}</p>}
          {me.admin&&!['duplicate','cancelled'].includes(r.status)&&similar(data.reports,r).length>0&&<p className="line notice"><AlertCircle/>Há outro relato semelhante. Confira antes de confirmar.</p>}
          <small className="muted">{grades[r.grade]} {me.admin||author?' · '+nameOf(data,r.person_id):''} · Atualizado em {stamp(r.updated_at)}</small>
        </article>
      })}
    </div>
    {editor&&<EventDetail {...props} {...editor} close={()=>setEditor(null)}/>}
  </div>
}
