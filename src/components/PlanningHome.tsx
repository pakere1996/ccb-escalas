import { CalendarDays, CalendarMinus2, CalendarPlus2, CalendarRange, ChevronRight, ClipboardList,
  FolderOpen, ListChecks, Network, Settings2, Users, UserRoundCog, FileInput, ArrowRight, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useMemo } from 'react'
import { previewServices } from '@/lib/autoRoster'
import { type collectiveInput } from '@/lib/collective'
import { usesMonthlyPair } from '@/lib/draft'
import { label, shortDays } from '@/lib/logic'
import { serviceLabel } from '@/lib/services'
import { teamNames, type Snapshot } from '@/types/model'

type Context=ReturnType<typeof collectiveInput>
type ShortcutProps={to:string;icon:typeof CalendarDays;title:string;detail:string}
export function Shortcut({to,icon:Icon,title,detail}:ShortcutProps){
  return <Link to={to} className="task-link">
    <span className="task-icon"><Icon aria-hidden size={21}/></span>
    <span className="grid min-w-0 gap-0.5"><strong>{title}</strong><small>{detail}</small></span>
    <ChevronRight aria-hidden size={18}/>
  </Link>
}

function MonthAgenda({context}: {context:Context}){
  const {roster,generation,setup,access}=context
  const rows=useMemo(()=>{
    try {return previewServices(generation,setup,access)}
    catch{return null}
  },[generation,setup,access])
  if(!rows)return <Link to="/montar/servicos" className="notice">Confira as regras dos serviços antes de gerar.</Link>
  if(!rows.length)return <Link className="text-button" to="/montar/servicos">Definir serviços deste mês</Link>
  return <details className="month-agenda">
    <summary><CalendarDays size={18} aria-hidden/><span>{rows.length} {rows.length===1?'serviço previsto':'serviços previstos'}</span>
      <strong>Ver datas</strong><ChevronRight aria-hidden size={16}/></summary>
    <ul>{rows.map(row=>{
      const pair=usesMonthlyPair(roster.team,row)
      const count=row.slots.length
      return <li key={row.id} className="flex items-center gap-3">
        <time dateTime={row.date}>{row.date.slice(8)} <small>{shortDays[new Date(row.date+'T12:00Z').getUTCDay()]}</small></time>
        <div className="flex-1 min-w-0"><strong>{serviceLabel(row.service)}</strong>
          <small className="block">{row.time||'Horário a confirmar'}</small></div>
        <small>{pair?'Dupla do mês':count+(count===1?' vaga':' vagas')}</small>
      </li>
    })}</ul>
  </details>
}

type HomeProps={context:Context;open:()=>void;disabled:boolean;feedback:string;previousSaved?:Snapshot}
export function PlanningHome({context,open,disabled,feedback,previousSaved}:HomeProps){
  const {generation,roster,current,previous,rules,pending,setup}=context
  const team=roster.team
  const eligible=generation.people.length
  const members=roster.people.length
  const {blocked}=context
  const missingCycle=team==='porteiros'&&!setup.gate
  const early=team==='porteiros'&&!!setup.gate&&roster.month<=rules.porteiros.month
  const ready=!!eligible&&!missingCycle&&!early
  const count=eligible+(eligible===1?' integrante':' integrantes')
  const absences=blocked===0?'Nenhuma ausência informada':blocked===1?'1 pessoa com restrição':blocked+' pessoas com restrição'
  return <div className="plan-home">
    <section className="panel plan-start" aria-label="Escala do mês">
      <div className="plan-title">
        <span className="calendar-mark" aria-hidden><CalendarRange size={26}/></span>
        <div><h2>{teamNames[team]}</h2>
          <p>{eligible===members?count:eligible+' de '+members+' com ficha pronta'} · {label(roster.month+'-01')}</p></div>
      </div>
      {feedback&&<p role="status" className="receipt">{feedback}</p>}
      {current&&<>
        <Link className="action" to="/montar/salvas"><FolderOpen size={19} aria-hidden/>Ver escala salva</Link>
        <Link to="/escala" className="text-button">Publicação e trocas <ArrowRight size={16} aria-hidden/></Link>
      </>}
      {ready?<div className="grid gap-2">
        <button type="button" className={current?'secondary':'action generate'} disabled={disabled} onClick={open}>
          <CalendarDays aria-hidden size={20}/>{current?'Gerar outra prévia':'Gerar escala automática'}
        </button>
        <p className="plan-hint">{current?'A escala salva só muda se você confirmar a substituição.':'Você pode conferir e baixar a imagem antes de salvar.'}</p>
      </div>:!members?<div className="grid gap-3">
        <p>Cadastre quem vai atender em {teamNames[team]} para começar.</p>
        <Link className="action" to="/cadastros"><Users size={18} aria-hidden/>Cadastrar integrantes</Link>
      </div>:!eligible?<Link to="/montar/integrantes" className="secondary">Definir dias e postos dos integrantes</Link>:
        missingCycle?<Link to="/montar/ciclos" className="secondary">Definir ciclos e dupla mensal</Link>:
        <p className="muted">Para continuar o rodízio, selecione um mês depois de {label(rules.porteiros.month+'-01')}.</p>}
      {eligible>0&&eligible<members&&<Link className="notice" to="/montar/integrantes">Confira as fichas dos integrantes sem posto ou turno.</Link>}
      {pending.map((message,i)=><Link key={i} className="notice" to="/extras">{message}</Link>)}
      {!early&&members>0&&<MonthAgenda context={context}/>}
      {previous.rows.length>0&&<p className="plan-source"><Clock3 size={15} aria-hidden/>Rodízio com base em {label(previous.month+'-01')}</p>}
    </section>
    <section className="panel task-list" aria-label="Ajustar a escala">
      <Shortcut to="/montar/servicos" icon={ListChecks} title="Serviços e quantidades" detail="Dias, horários e pessoas por posto"/>
      <Shortcut to="/painel" icon={CalendarMinus2} title="Indisponibilidades" detail={absences}/>
      <Shortcut to="/montar/extra" icon={CalendarPlus2} title="Incluir serviço extra" detail="Adicionar uma data nesta equipe"/>
      <Shortcut to="/montar/integrantes" icon={Users} title="Integrantes" detail="Dias, postos e serviços permitidos"/>
    </section>
    <div className="panel task-list plan-more">
      <Shortcut to="/montar/salvas" icon={FolderOpen} title="Escalas salvas" detail={previousSaved?'Mais recente em '+label(previousSaved.month):'Consultar os meses da equipe'}/>
      <details>
        <summary><Settings2 size={20} aria-hidden/>Mais opções<ChevronRight aria-hidden size={18}/></summary>
        <Shortcut to="/montar/postos" icon={Network} title="Cargos e postos" detail="Definir as funções da equipe"/>
        <Shortcut to="/montar/tipos" icon={ClipboardList} title="Tipos de serviço" detail="Cadastrar tipos e escolher quem pode atender"/>
        {team==='porteiros'&&<Shortcut to="/montar/ciclos" icon={Users} title="Ciclos e duplas" detail="Ordem dos porteiros e reforços"/>}
        <Shortcut to="/cadastros" icon={UserRoundCog} title="Cadastros e acessos" detail="Pessoas, equipes e graus"/>
        <Shortcut to="/montar/dyad" icon={FileInput} title="Recuperar do Dyad" detail="Conferir o catálogo antigo"/>
      </details>
    </div>
  </div>
}
