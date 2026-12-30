import { RJM, RJM_DESCRIPTION, RJM_TIME, serviceLabel } from '@/lib/services'
import { useRef, useState, type FormEvent } from 'react'
import { CalendarPlus2, Info } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { fmt, monthOf, nameOf, similar } from '@/lib/logic'
import { today } from '@/lib/calendar'
import { grades, services, statusText, teamNames, teams, type Report, type ScreenProps } from '@/types/model'

type Props = ScreenProps & {
  initial?: Report
  close: () => void
  onSaved: (row: Report, title: string) => void
}

export default function EventDetail({data,me,org,month,initial,close,save,busy,onSaved,catalog}:Props){
  const submitting = useRef(false)
  const origins=data.grades.filter(g=>g.org_id===me.org_id&&g.person_id===me.id&&g.active)
  const [draft,setDraft]=useState<Report>(()=>initial??{
    id:crypto.randomUUID(),org_id:me.org_id,grade_id:origins[0].id,grade:origins[0].grade,person_id:me.id,
    date:month===monthOf(today())?today():month,time:null,service:'Culto extra',location:org,teams:[],
    teams_known:false,details:'',status:'pending',updated_at:''
  })
  const patch=(p:Partial<Report>)=>setDraft(old=>({...old,...p}))
  const [chooseTeams,showTeams]=useState(draft.teams.length>0)
  const [accepted,ack]=useState(false)
  const duplicates=similar(data.reports,draft)
  const correcting = !!initial && me.admin
  const rescheduling = initial?.status === 'approved' && !correcting
  const status = correcting ? draft.status : draft.teams_known ? 'approved' : 'pending'
  const scheduled = status === 'approved'
  const exactMatch = scheduled && duplicates.some(r => r.status === 'approved' && r.date === draft.date &&
    r.time === draft.time && r.location.trim().toLowerCase() === draft.location.trim().toLowerCase())
  const incomplete = (chooseTeams && !draft.teams.length) || (scheduled && !draft.teams_known)
  const title = correcting ? 'Corrigir serviço extra' : rescheduling ? 'Remarcar serviço extra'
    : initial ? 'Completar serviço extra' : 'Marcar serviço extra'
  async function submit(e:FormEvent){
    e.preventDefault()
    if (submitting.current || busy || incomplete || exactMatch || (scheduled && duplicates.length && !accepted)) return
    const row = {...draft, status, location:draft.location.trim(), details:draft.details.trim()}
    const result = correcting ? 'Alterações salvas' : scheduled
      ? (rescheduling ? 'Serviço remarcado' : 'Serviço marcado')
      : 'Serviço salvo como pendente'
    const message = correcting ? result + '.' : scheduled ? result + ' para ' + fmt(row.date) + '.'
      : result + '. Defina as equipes para colocá-lo na agenda.'
    submitting.current = true
    try {
      if (await save({ table:'reports', row, create:!initial }, message)) onSaved(row, result)
    } finally {
      submitting.current = false
    }
  }
  return <Modal title={title} onClose={close}>
    <form className="stack" onSubmit={submit} onChange={e=>{if((e.target as HTMLInputElement).name!=='ack')ack(false)}}>
      {!initial&&origins.length>1?<label className="field">Grau de origem<select value={draft.grade_id} onChange={e=>{
        const g=origins.find(g=>g.id===e.target.value)!
        patch({grade:g.grade,grade_id:g.id})
      }}>{origins.map(g=><option key={g.id} value={g.id}>{grades[g.grade]}</option>)}</select></label>:
        <p className="muted">{grades[draft.grade]} · {nameOf(data,draft.person_id)}</p>}
      <div className="grid2">
        <label className="field">Data<input type="date" min="1900-01-01" max="2200-12-31" value={draft.date} required onChange={e=>patch({date:e.target.value})}/></label>
        <label className="field">Horário, se definido<input type="time" value={draft.time||''} onChange={e=>patch({time:e.target.value||null})}/></label>
      </div>
      <label className="field">Serviço<select value={draft.service} onChange={e=>{
        const service=e.target.value
        patch({service,time:!draft.time&&service===RJM?RJM_TIME:draft.time})
      }}>
        {Array.from(new Set([...services,...Object.values(catalog??{}).flat(),draft.service])).map(s=><option key={s} value={s}>{s}</option>)}</select></label>
      {draft.service===RJM&&<p className="muted">{RJM_DESCRIPTION}</p>}
      <label className="field">Local<input value={draft.location} maxLength={160} onChange={e=>patch({location:e.target.value})}/></label>
      <fieldset className="stack">
        <label className="field">Equipes necessárias<select value={!draft.teams_known?'unknown':chooseTeams?'some':'none'}
          onChange={e=>{showTeams(e.target.value==='some');patch({teams_known:e.target.value!=='unknown',teams:[]})}}>
          {!rescheduling&&<option value="unknown">Ainda a definir</option>}<option value="some">Selecionar equipes</option><option value="none">Nenhuma equipe</option>
        </select></label>
        {chooseTeams&&<div className="line">{teams.map(t=><label key={t} className="line">
          <input type="checkbox" checked={draft.teams.includes(t)} onChange={e=>patch({teams:e.target.checked?[...draft.teams,t]:draft.teams.filter(v=>v!==t)})}/>{teamNames[t]}</label>)}</div>}
      </fieldset>
      <label className="field">Orientações sobre o serviço<textarea rows={2} value={draft.details} maxLength={500}
        placeholder="Sem contatos ou motivos pessoais" onChange={e=>patch({details:e.target.value})}/></label>
      {correcting&&<label className="field">Situação<select value={draft.status} onChange={e=>patch({status:e.target.value as Report['status']})}>
        {Object.entries(statusText).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      {duplicates.length>0&&<div className="notice stack"><strong>Confira possíveis duplicidades</strong>
        {duplicates.map(r=><div key={r.id}>{fmt(r.date)} · {r.time||'A confirmar'} · {serviceLabel(r.service)} · {grades[r.grade]} · {r.teams.map(t=>teamNames[t]).join(', ')||'Sem equipe indicada'} · {statusText[r.status]}</div>)}
        {exactMatch?<p role="alert">Já existe um serviço com estes dados na agenda.</p>:scheduled&&<label className="line"><input type="checkbox" required name="ack" checked={accepted} onChange={e=>ack(e.target.checked)}/>Conferi que são serviços diferentes.</label>}
      </div>}
      {incomplete ? <p role="alert">{chooseTeams?'Selecione pelo menos uma equipe.':'Defina as equipes antes de marcar o serviço.'}</p> :
        <p className="muted flex items-start gap-2"><Info size={17} className="shrink-0"/>
          {scheduled ? 'Ao salvar, a agenda será atualizada. As escalas continuam como estão.'
            : correcting ? 'Somente serviços marcados aparecem na agenda.'
            : 'O serviço fica pendente até você selecionar as equipes ou indicar que nenhuma é necessária.'}
        </p>}
      <button className="action" disabled={busy || incomplete || exactMatch} aria-busy={busy}><CalendarPlus2 aria-hidden/>
        {busy ? 'Salvando…' : correcting ? 'Salvar alterações' : !scheduled ? 'Salvar como pendente' : rescheduling ? 'Remarcar serviço' : 'Marcar serviço'}
      </button>
    </form>
  </Modal>
}
