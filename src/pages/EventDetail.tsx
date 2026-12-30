import { useState, type FormEvent } from 'react'
import { CalendarPlus2, Info } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { fmt, monthOf, nameOf, similar } from '@/lib/logic'
import { today } from '@/lib/calendar'
import { grades, services, statusText, teamNames, teams, type Report, type ScreenProps } from '@/types/model'

export default function EventDetail({data,me,org,month,initial,close,save,busy}:ScreenProps & { initial?:Report;close:()=>void }){
  const origins=data.grades.filter(g=>g.person_id===me.id&&g.active)
  const [draft,setDraft]=useState<Report>(()=>initial?{...initial,status:me.admin?initial.status:'pending'}:{
    id:crypto.randomUUID(),org_id:me.org_id,grade_id:origins[0].id,grade:origins[0].grade,person_id:me.id,
    date:month===monthOf(today())?today():month,time:null,service:'Culto extra',location:org,teams:[],
    teams_known:false,details:'',status:'pending',updated_at:''
  })
  const patch=(p:Partial<Report>)=>setDraft(old=>({...old,...p}))
  const [chooseTeams,showTeams]=useState(draft.teams.length>0)
  const [accepted,ack]=useState(false)
  const duplicates=similar(data.reports,draft)
  const review=!!initial&&me.admin
  const approve=draft.status==='approved'
  async function submit(e:FormEvent){
    e.preventDefault()
    if(chooseTeams&&!draft.teams.length)return
    if(approve&&(!draft.teams_known||(duplicates.length&&!accepted))) return
    const row={...draft,location:draft.location.trim(),details:draft.details.trim()}
    if(await save({table:'reports',row,create:!initial},review?'Revisão registrada.':'Comunicado enviado para revisão.'))close()
  }
  return <Modal title={review?'Revisar serviço extra':initial?'Corrigir comunicado':'Informar serviço extra'} onClose={close}>
    <form className="stack" onSubmit={submit} onChange={e=>{if((e.target as HTMLInputElement).name!=='ack')ack(false)}}>
      {!initial&&origins.length>1?<label className="field">Grau de origem<select value={draft.grade_id} onChange={e=>{
        const g=origins.find(g=>g.id===e.target.value)!
        patch({grade:g.grade,grade_id:g.id})
      }}>{origins.map(g=><option key={g.id} value={g.id}>{grades[g.grade]}</option>)}</select></label>:
        <p className="muted">{grades[draft.grade]} · {nameOf(data,draft.person_id)}</p>}
      <div className="grid2">
        <label className="field">Data<input type="date" value={draft.date} required onChange={e=>patch({date:e.target.value})}/></label>
        <label className="field">Horário, se definido<input type="time" value={draft.time||''} onChange={e=>patch({time:e.target.value||null})}/></label>
      </div>
      <label className="field">Serviço<select value={draft.service} onChange={e=>patch({service:e.target.value})}>
        {services.map(s=><option key={s}>{s}</option>)}</select></label>
      <label className="field">Local<input value={draft.location} maxLength={160} onChange={e=>patch({location:e.target.value})}/></label>
      <fieldset className="stack">
        <label className="field">Equipes necessárias<select value={!draft.teams_known?'unknown':chooseTeams?'some':'none'}
          onChange={e=>{showTeams(e.target.value==='some');patch({teams_known:e.target.value!=='unknown',teams:[]})}}>
          <option value="unknown">Ainda a definir</option><option value="some">Selecionar equipes</option><option value="none">Nenhuma equipe</option>
        </select></label>
        {chooseTeams&&<div className="line">{teams.map(t=><label key={t} className="line">
          <input type="checkbox" checked={draft.teams.includes(t)} onChange={e=>patch({teams:e.target.checked?[...draft.teams,t]:draft.teams.filter(v=>v!==t)})}/>{teamNames[t]}</label>)}</div>}
      </fieldset>
      <label className="field">Orientações sobre o serviço<textarea rows={2} value={draft.details} maxLength={500}
        placeholder="Sem contatos ou motivos pessoais" onChange={e=>patch({details:e.target.value})}/></label>
      {review&&<label className="field">Decisão<select value={draft.status} onChange={e=>patch({status:e.target.value as Report['status']})}>
        {Object.entries(statusText).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
      {duplicates.length>0&&<div className="notice stack"><strong>Confira possíveis duplicidades</strong>
        {duplicates.map(r=><div key={r.id}>{fmt(r.date)} · {r.time||'A confirmar'} · {r.service} · {grades[r.grade]} · {r.teams.map(t=>teamNames[t]).join(', ')||'Sem equipe indicada'} · {statusText[r.status]}</div>)}
        {approve&&<label className="line"><input type="checkbox" required name="ack" checked={accepted} onChange={e=>ack(e.target.checked)}/>Conferi que são serviços diferentes.</label>}
      </div>}
      {approve&&!draft.teams_known?<p role="alert">Defina as equipes antes de confirmar.</p>:
        <p className="muted flex items-start gap-2"><Info size={17} className="shrink-0"/>{review?'Apenas serviços confirmados entram na agenda. Nenhuma escala será alterada.':'O responsável vai revisar o comunicado antes de incluir o serviço na agenda.'}</p>}
      <button className="action" disabled={busy||(chooseTeams&&!draft.teams.length)||(approve&&!draft.teams_known)}><CalendarPlus2/>{review?'Salvar revisão':'Enviar para revisão'}</button>
    </form>
  </Modal>
}
