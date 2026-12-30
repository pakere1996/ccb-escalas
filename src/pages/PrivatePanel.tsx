import { pendingSound, soundRjmMembers, soundRjmWarning } from '@/lib/autoSom'
import { serviceLabel, RJM } from '@/lib/services'
import {useEffect, useMemo, useRef, useState} from 'react'
import MemberServices from '@/components/MemberServices'
import { readServices, writeServices, type ServiceSettings } from '@/lib/panelServices'
import { effectiveServices, reserveEligible, reserveWarning, selectedRules, serviceWarning, type ServiceAccess } from '@/lib/serviceAccess'
import { CalendarPlus2, CalendarX2, CalendarDays, ImageDown, LockKeyhole, Pencil, Plus, Users } from 'lucide-react'
import { Modal, Period } from '@/components/Shared'
import ServiceEditor from '@/components/ServiceEditor'
import PrivateRestriction from '@/components/PrivateRestriction'
import PrivateExport from '@/components/PrivateExport'
import { draftWarnings,newService,normalizeRoster,rehearsal,serviceOrder,usesMonthlyPair } from '@/lib/draft'
import { fmt,label,shortDays } from '@/lib/logic'
import { shifts, teams } from '@/types/model'
import { panelNames as teamNames, panelTeams, organOptions, type PanelTeam as Team,
  type Originals, type Roster, type Restriction, type ServiceRow } from '@/types/draft'
import { addMonth, today } from '@/lib/calendar'
import type { RotationRules } from '@/lib/autoRoster'
import { rehearsalOwner } from '@/lib/autoPorta'
import RotationPreview from '@/components/RotationPreview'

const january='2027-01'
const organBase:Roster={team:'organistas',month:january,people:[],rows:[],reserve:'',organServices:[],blocks:[]}
const sections=['Escala','Indisponibilidades','Equipe'] as const
type Section=typeof sections[number]
type Edit = {kind:'row';item:ServiceRow}|{kind:'block';item:Restriction}|{kind:'image';original:boolean}|{kind:'days';name:string;days:number[]}|{kind:'calendar'}|{kind:'reserve'}
type Loaded={roster:Roster;etag:string|null}
const revision=(response:Response)=>response.headers.get('X-CCB-Version')??response.headers.get('etag')
const endpoint=(team:Team,month:string)=>'/api/draft/'+team+'/'+month
function replace<T extends {id:string}>(values:T[],id:string,item:T|null){
  const filtered=values.filter(v=>v.id!==id)
  return item?[...filtered,item]:filtered
}

async function readRoster(team:Team,month:string,original:Roster,signal:AbortSignal):Promise<Loaded>{
  const response=await fetch(endpoint(team,month),{cache:'no-store',signal})
  if(response.status===404) return {roster:month===january ? original :
    {...original,month,rows:[],reserve:'',blocks:[]},etag:null}
  const etag=revision(response)
  if(!response.ok||!etag)throw Error()
  const roster:Roster=await response.json()
  if(roster.team!==team||roster.month!==month)throw Error()
  return {roster:normalizeRoster(roster),etag}
}

function Board({original,month,busy,setBusy,rules:baseRules}:{rules?:RotationRules;original:Roster;month:string;busy:boolean;setBusy:(busy:boolean)=>void}) {
  const team=original.team
  const [loaded,setLoaded]=useState<Loaded>()
  const [settings,setSettings]=useState<ServiceSettings>()
  const organ=team==='organistas'
  const canGenerate=organ || month>january
  const access=useMemo(()=>canGenerate && settings && loaded
    ? effectiveServices(settings.value,loaded.roster.people,baseRules) : undefined,[canGenerate,settings,loaded,baseRules])
  const rules=useMemo(()=>baseRules && access ? selectedRules(baseRules,access) : baseRules,[baseRules,access])
  const [previous,setPrevious]=useState<Roster>()
  const [organServices,setOrganServices]=useState<string[]>([])
  const [failure,fail]=useState('')
  const [feedback,notice]=useState('')
  const [section,show]=useState<Section>('Escala')
  const [edit,open]=useState<Edit>()
  const [reserve,setReserve]=useState<string[]>([])
  const [name,person]=useState('')
  const lock=useRef(false)
  useEffect(()=>{
    const controller=new AbortController()
    const prior=addMonth(month+'-01',-1).slice(0,7)
    Promise.all([
      readRoster(team,month,original,controller.signal),
      month>january ? readRoster(team,prior,original,controller.signal) : undefined,
      readServices(team,controller.signal),
    ]).then(([r,prev,profile])=>{
      if(controller.signal.aborted)return
      setSettings(profile)
      if(prev) setPrevious(prev.roster)
      if(team==='organistas' && !r.etag && prev?.etag){
        r.roster={...r.roster,people:prev.roster.people,organServices:prev.roster.organServices??[]}
      }
      setOrganServices(r.roster.organServices??[])
      setLoaded(r)
    }).catch(()=>{if(!controller.signal.aborted)fail('Não foi possível consultar o rascunho e as habilitações da equipe.')})
    return ()=>controller.abort()
  },[month,team,original])
  if(!loaded||!settings)return failure?<Retry text={failure}/>:<p role="status">Abrindo a escala…</p>
  const {roster,etag}=loaded
  const {people,rows,blocks}=roster
  const isBase=month===january && !organ
  const needsSetup=organ && (!people.length || !roster.organServices?.length)
  const firstDate=today().startsWith(month)?today():month+'-01'
  const pending=team==='som'&&canGenerate&&rules ? pendingSound(roster,rules.som) : []
  const provisional=team==='som'&&canGenerate&&rules ? people.filter(n=>!rules.som.some(r=>r.name===n&&(r.weekdays.length||r.rjm))) : []
  const soundRjm=team==='som'&&canGenerate ? soundRjmMembers(people,rules?.som,access) : undefined
  const reserveChoices=people.filter(n=>!access||reserveEligible(access,n))
  const reserveIssue=reserveWarning(roster.reserve,access)
  const proposedReserve=reserve.join(' e ').trim()
  const incompleteReserve=reserve.some(Boolean) && (reserve.some(n=>!reserveChoices.includes(n)) || new Set(reserve).size!==reserve.length)
  const editDays=(n:string)=>open({kind:'days',name:n,days:roster.soundDays?.find(s=>s.name===n)?.weekdays??[]})
  const warnings=rows.map(row=>{
    const issues=draftWarnings(roster,row)
    const warning=(rules&&soundRjmWarning(row,soundRjm)) || serviceWarning(row,access)
    if(warning)issues.push(warning)
    if(access&&team==='porta'&&row.service===rehearsal&&roster.generated&&rules&&!rehearsalOwner(row,rules.porta,blocks,access)) {
      issues.push('Confira a habilitação de uma titular para o ensaio.')
    }
    return issues
  })
  const count=warnings.filter(w=>w.length).length
  const serviceCount=rows.length
  const slots=rows.flatMap(r=>r.slots).filter(s=>s.name).length
  const close=()=>{if(!lock.current)open(undefined)}
  async function saveServices(next:ServiceAccess){
    if(lock.current || !settings)throw Error('Aguarde a gravação atual.')
    lock.current=true
    setBusy(true);notice('');fail('')
    try {
      setSettings(await writeServices(settings,next))
    } finally {lock.current=false;setBusy(false)}
  }
  async function persist(next:Roster,message:string){
    if(lock.current)return
    lock.current=true
    setBusy(true);notice('');fail('')
    try{
      const response=await fetch(endpoint(team,month),{method:'PUT',headers:{
        'Content-Type':'application/json','X-CCB-Editor':'1',...(etag?{'If-Match':etag}:{'If-None-Match':'*'}),
      },body:JSON.stringify(next)})
      if(response.status===412){
        fail('O rascunho foi alterado. Recarregue a tela para conferir a versão atual.')
        throw Error()
      }
      const version=revision(response)
      if(!response.ok||!version||!(await response.json()).ok)throw Error()
      setLoaded({roster:next,etag:version});notice(message);open(undefined);person('')
    }catch(e){
      fail(previous=>previous||'O salvamento não foi confirmado. Confira a conexão e recarregue a tela antes de repetir.')
      throw e
    }finally{lock.current=false;setBusy(false)}
  }
  const save=(next:Roster,message:string)=>{void persist(next,message).catch(()=>undefined)}
  const add=(extra=false)=>open({kind:'row',item:newService(team,firstDate,extra)})
  const block=()=>open({kind:'block',item:{id:crypto.randomUUID(),start:firstDate,end:firstDate,name:'',service:'',shift:'all'}})
  const exportImage=(source:boolean)=>open({kind:'image',original:source})
  return <>
    <section className="jp-overview" aria-label="Resumo do mês">
      <div className="split">
        <h1>{teamNames[team]}</h1>
        <span className="jp-status">{etag?'Rascunho salvo':isBase?'Base do Excel':'Novo mês'}</span>
      </div>
      <div className="jp-numbers">
        <span><b>{serviceCount}</b>Serviços</span>
        <span><b>{people.length}</b>Integrantes</span>
        <span><b>{slots}</b>Designações</span>
      </div>
      {canGenerate&&!organ&&!rules&&<span role="status">Carregando regras de rodízio…</span>}
      {canGenerate&&<button className="jp-export" disabled={busy||(!organ&&!rules)} onClick={()=>needsSetup?show('Equipe'):open({kind:'calendar'})}>
        <CalendarDays size={20} aria-hidden/> {needsSetup?'Configurar organistas':slots?'Completar escala':'Gerar escala automática'}
      </button>}
      {serviceCount>0&&<button className={canGenerate?'jp-source':'jp-export'} disabled={busy} onClick={()=>exportImage(false)}>
        <ImageDown size={20} aria-hidden/> Ver e baixar PNG
      </button>}
      {isBase&&<button className="jp-source" onClick={()=>exportImage(true)}>Ver PNG original do Excel</button>}
    </section>
    <div className="jp-quick">
      <button disabled={busy} onClick={block}><CalendarX2 aria-hidden/>Indisponibilidade</button>
      <button disabled={busy} onClick={()=>add(true)}><CalendarPlus2 aria-hidden/>Culto extra</button>
    </div>
    {failure&&<Retry text={failure}/>}
    {feedback&&<p role="status" className="receipt">{feedback}</p>}
    <nav className="jp-sections" aria-label="Consultar equipe">
      {sections.map(s=><button key={s} aria-pressed={section===s} onClick={()=>show(s)}>{s}{s==='Indisponibilidades'&&blocks.length?' ('+blocks.length+')':''}</button>)}
    </nav>
    {section==='Escala'&&<>
      <div className="split">
        <h2>Serviços do mês</h2>
        <button className="text-button" disabled={busy} onClick={()=>add()}><Plus size={18} aria-hidden/>Adicionar</button>
      </div>
      {provisional.map(n=>{
        const confirmed=roster.soundDays?.find(p=>p.name===n)
        if(confirmed&&!pending.includes(n))return null
        return <button className="jp-reserve" key={n} disabled={busy} onClick={()=>editDays(n)}>
          <strong>{n} · Disponibilidade a confirmar</strong>
          <span>{pending.includes(n)?'Confira os cultos sugeridos. ':'Sugestões seguem os cultos do mês anterior. '}Confirmar dias</span>
          <Pencil size={16} aria-hidden/>
        </button>
      })}
      {count>0&&<p className="notice">{count} {count===1?'serviço precisa':'serviços precisam'} de conferência. Veja os avisos nas datas.</p>}
      {!rows.length && <div className="panel stack">
        <h3>{needsSetup?'Organistas':'Montar a escala de '+label(month+'-01')}</h3>
        <p>{organ?'Escolha os serviços e cadastre as organistas na ordem do rodízio. O cadastro é independente das outras equipes.':
          'O gerador monta os serviços do mês e distribui os postos. Você confere a prévia antes de salvar.'}</p>
        <p className="muted">Você também pode adicionar os serviços um a um.</p>
      </div>}
      {canGenerate&&!!rows.length&&!slots&&<p className="notice">O calendário já existe. Use “Gerar escala automática” para completar os serviços e os postos.</p>}
      {rows.length>0&&<p className="muted">Toque em um serviço para editar o rascunho. O Excel permanece intacto.</p>}
      <div className="jp-days">
        {rows.map((row,i)=><button type="button" key={row.id} disabled={busy} className="jp-day" onClick={()=>open({kind:'row',item:row})}>
          <time dateTime={row.date}>{shortDays[new Date(row.date+'T00:00Z').getUTCDay()]}<b>{row.date.slice(-2)}</b></time>
          <span className="jp-slot">
            <strong>{serviceLabel(row.service)}</strong>
            {row.time&&<span className="muted">{row.time}</span>}
            {team==='porta'&&row.service===rehearsal&&roster.generated&&<span>
              <span className="jp-post">Ensaio</span> {rehearsalOwner(row,rules?.porta??[],blocks,access)||'A confirmar'}
            </span>}
            {usesMonthlyPair(team,row)&&<span><span className="jp-post">Dupla do mês</span> {roster.reserve||'A definir'}</span>}
            {row.slots.map((s,n)=><span key={n}>{row.service!==RJM||s.post!==RJM?<span className="jp-post">{s.post}</span>:null} {s.name||'Vaga'}{pending.includes(s.name)&&<span className="jp-issue"> A confirmar</span>}</span>)}
            {warnings[i].map(w=><span className="jp-issue" key={w}>{w}</span>)}
          </span>
          <Pencil size={17} aria-hidden/>
        </button>)}
      </div>
      {reserveIssue&&<p className="notice">{reserveIssue}</p>}
      {!organ&&team!=='porta'&&<button className="jp-reserve" disabled={busy} onClick={()=>{
        const names=roster.reserve.split(/\s+e\s+/i)
        setReserve(team==='som'?[roster.reserve]:[names[0],names[1]??''])
        open({kind:'reserve'})
      }}>
        <strong>{team==='som'?'Responsável pelos extras':'Dupla da R.J.M. e cultos extras'}</strong>
        <span>{roster.reserve||'Definir para o mês'}</span><Pencil size={16} aria-hidden/>
      </button>}
      {team==='porteiros'&&isBase&&<p className="notice">O pátio segue o Excel corrigido depois da divulgação de janeiro.</p>}
    </>}
    {section==='Indisponibilidades'&&<section className="stack">
      <h2>Indisponibilidades do mês</h2>
      <p className="muted">Os avisos aparecem na escala desta equipe. Nenhuma indisponibilidade entra no PNG.</p>
      {!blocks.length&&<p>Nenhum registro neste mês.</p>}
      {blocks.map(b=><button key={b.id} className="jp-reserve" onClick={()=>open({kind:'block',item:b})}>
        <strong>{b.name}</strong><span>{fmt(b.start)}{b.end!==b.start?' a '+fmt(b.end):''}</span>
        <span>{shifts[b.shift]} · {serviceLabel(b.service)||'Todos os serviços'}</span><Pencil size={16} aria-hidden/>
      </button>)}
      <button className="secondary" onClick={block}>Adicionar indisponibilidade</button>
    </section>}
    {section==='Equipe'&&<section className="panel stack">
      <h2 className="line"><Users aria-hidden/>Integrantes do mês</h2>
      {organ ? <>
        <p>Cadastre na ordem do rodízio. Para cada serviço selecionado, o aplicativo sugere uma organista de cada vez. A ordem continua a partir do mês anterior.</p>
        <p className="muted">O cadastro antigo não foi localizado. Os nomes e os serviços daqui seguem para o próximo mês ao abri-lo pela primeira vez.</p>
        <fieldset className="stack"><legend className="font-semibold">Serviços do calendário mensal</legend>
          {organOptions.map(s=><label className="line" key={s}>
            <input type="checkbox" checked={organServices.includes(s)} onChange={e=>setOrganServices(e.target.checked?[...organServices,s]:organServices.filter(x=>x!==s))}/>
            {serviceLabel(s)}
          </label>)}
        </fieldset>
        <button type="button" className="secondary" disabled={busy||!organServices.length} onClick={()=>save({...roster,organServices},'Calendário das organistas salvo.')}>Salvar calendário</button>
      </> : <p className="muted">As listas iniciais vêm das escalas de janeiro. Um nome adicionado aqui vale para o mês e a equipe em aberto.</p>}
      {organ||baseRules?<MemberServices roster={roster} rules={baseRules} access={settings.value} busy={busy}
        editDays={editDays} save={saveServices} moveUp={i=>{
          const list=people.slice()
          list.splice(i-1,0,...list.splice(i,1))
          save({...roster,people:list},'Ordem do rodízio salva.')
        }}/>:<p role="status">Aguardando as regras para editar as habilitações…</p>}
      <form className="stack" onSubmit={e=>{e.preventDefault();save({...roster,...(organ?{organServices}:{}),people:[...people,name.trim()]},'Integrante adicionado ao mês.') }}>
        <label className="field">Novo integrante<input value={name} onChange={e=>person(e.target.value)} maxLength={70}/></label>
        <button className="secondary" disabled={busy||!name.trim()||people.some(n=>n.trim().toUpperCase()===name.trim().toUpperCase())}>Adicionar integrante</button>
      </form>
      {organ&&!needsSetup&&<button className="action" disabled={busy} onClick={()=>open({kind:'calendar'})}>Gerar escala automática</button>}
    </section>}
    {edit?.kind==='days'&&<Modal title="Confirmar dias de culto" onClose={close}>
      <strong>{edit.name} · {label(month+'-01')}</strong>
      <p>Marque os dias em que ela confirmou que pode atender aos cultos das 19h30 neste mês.</p>
      {[[0,'Domingo'],[1,'Segunda-feira'],[4,'Quinta-feira']].map(([value,title])=>{
        const d=Number(value)
        return <label key={d} className="line min-h-11">
          <input type="checkbox" checked={edit.days.includes(d)} disabled={busy}
            onChange={e=>open({...edit,days:e.target.checked?[...edit.days,d].sort():edit.days.filter(day=>day!==d)})}/>
          {title}
        </label>
      })}
      <p className="muted">As indisponibilidades registradas continuam valendo. A R.J.M., o ensaio e os extras ficam fora dessa confirmação. Os nomes já escalados serão mantidos.</p>
      <button className="action" disabled={busy||!edit.days.length} onClick={()=>{
        const others=(roster.soundDays??[]).filter(s=>s.name!==edit.name)
        save({...roster,soundDays:[...others,{name:edit.name,weekdays:edit.days}]},'Dias confirmados para '+edit.name+'.')
      }}>Confirmar dias</button>
      {roster.soundDays?.some(d=>d.name===edit.name)&&<button className="secondary" disabled={busy}
        onClick={()=>save({...roster,soundDays:roster.soundDays?.filter(s=>s.name!==edit.name)},'Disponibilidade voltou a ficar pendente.')}>Voltar para “A confirmar”</button>}
      {failure&&<p role="alert">{failure}</p>}
    </Modal>}
    {edit?.kind==='row'&&<ServiceEditor key={edit.item.id} roster={roster} initial={edit.item} soundRjm={soundRjm} access={access} busy={busy} close={close}
      save={async row=>{await persist({...roster,rows:replace(rows,edit.item.id,row).sort(serviceOrder)},row?'Serviço salvo em '+fmt(row.date)+'.':'Serviço retirado do rascunho.');show('Escala')}}/>}
    {edit?.kind==='block'&&<PrivateRestriction roster={roster} custom={access?.custom} initial={edit.item} busy={busy} close={close}
      save={async b=>{await persist({...roster,blocks:replace(blocks,edit.item.id,b)},b?'Indisponibilidade registrada.':'Indisponibilidade cancelada.');show('Indisponibilidades')}}/>}
    {edit?.kind==='image'&&<PrivateExport soundRules={rules?.som} portaRules={rules?.porta} roster={edit.original?original:roster} original={edit.original} close={close}/>}
    {edit?.kind==='calendar'&&<RotationPreview roster={roster} rules={rules} access={access} previous={previous} close={close} busy={busy} failure={failure}
      save={result=>{void persist(result,'Escala salva em rascunho. Confira os avisos antes de compartilhar.').then(()=>show('Escala')).catch(()=>undefined)}}/>}
    {edit?.kind==='reserve'&&<Modal title="Reserva do mês" onClose={close}>
      <p>{team==='som'?'Responsável pelos cultos extras':'Dupla para R.J.M. e cultos extras'}</p>
      {reserve.map((n,i)=><label className="field" key={i}>{team==='som'?'Responsável':'Integrante '+(i+1)}
        <select value={n} onChange={e=>setReserve(reserve.map((v,j)=>i===j?e.target.value:v))}>
          <option value="">A definir</option>
          {n&&!reserveChoices.includes(n)&&<option disabled value={n}>{n} · conferir</option>}
          {reserveChoices.map(v=><option key={v} disabled={n!==v&&reserve.includes(v)}>{v}</option>)}
        </select>
      </label>)}
      {incompleteReserve&&<p role="alert">Confira a seleção ou deixe a reserva em aberto.</p>}
      <button className="action" disabled={busy||incompleteReserve} onClick={()=>save({...roster,reserve:reserve.some(Boolean)?proposedReserve:''},'Reserva salva.')}>Salvar reserva</button>
      {failure&&<p role="alert">{failure}</p>}
    </Modal>}
  </>
}

function Retry({text}:{text:string}) {
  return <div className="panel stack"><p role="alert">{text}</p><button className="secondary" onClick={()=>window.location.reload()}>Recarregar</button></div>
}

export default function PrivatePanel(){
  const [team,choose]=useState<Team>('som')
  const [month,setMonth]=useState(january)
  const [originals,set]=useState<Originals>()
  const [rules,setRules]=useState<RotationRules>()
  const [rulesFailed,setRulesFailed]=useState(false)
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
    fetch('/api/rotations',{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error()
      const config=await r.json()
      if(!controller.signal.aborted)setRules(config)
    }).catch(()=>{if(!controller.signal.aborted)setRulesFailed(true)})
    fetch('/api/base',{signal:controller.signal,cache:'no-store'}).then(async r=>{
      if(!r.ok)throw Error()
      const result:Originals=await r.json()
      if(!teams.every(t=>result[t]?.team===t && result[t].month===january))throw Error()
      set({som:normalizeRoster(result.som,true),porta:normalizeRoster(result.porta,true),porteiros:normalizeRoster(result.porteiros,true)})
    }).catch(()=>{if(!controller.signal.aborted)fail(true)})
    return ()=>controller.abort()
  },[])
  return <main className="jp">
    <header className="jp-head"><strong>CCB Escalas</strong><span><LockKeyhole size={16} aria-hidden/>Área privada</span></header>
    <div className="jp-inner">
      <div><small className="eyebrow">Jardim Presidente</small><h2>Minhas escalas</h2></div>
      {error?<Retry text="Não foi possível abrir as escalas. Confira se você entrou com a conta proprietária."/> : !originals?<p role="status">Abrindo janeiro…</p>:<>
        <nav aria-label="Escolher equipe" className="jp-teams">{panelTeams.map(t=><button key={t} disabled={busy} aria-pressed={team===t} onClick={()=>choose(t)}>{teamNames[t]}</button>)}</nav>
        <Period month={month+'-01'} set={value=>setMonth(value.slice(0,7))} disabled={busy}/>
        {rulesFailed&&team!=='organistas'&&<Retry text="Não foi possível carregar as regras. Recarregue para conferir as habilitações."/>}
        <Board key={team+month} month={month} rules={rules} original={team==='organistas'?organBase:originals[team]} busy={busy} setBusy={setBusy}/>
      </>}
      <footer>Horário de Goiânia · Edições privadas, sem envio automático.</footer>
    </div>
  </main>
}
