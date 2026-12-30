import { serviceLabel, RJM } from '@/lib/services'
import {useEffect, useRef, useState} from 'react'
import { CalendarPlus2, CalendarX2, CalendarDays, ImageDown, LockKeyhole, Pencil, Plus, Users } from 'lucide-react'
import { Modal, Period } from '@/components/Shared'
import ServiceEditor from '@/components/ServiceEditor'
import PrivateRestriction from '@/components/PrivateRestriction'
import PrivateExport from '@/components/PrivateExport'
import { draftWarnings,newService,normalizeRoster,regularServices,serviceOrder,usesMonthlyPair } from '@/lib/draft'
import { fmt,label,shortDays } from '@/lib/logic'
import { shifts,teams,teamNames,type Team } from '@/types/model'
import type { Originals, Roster, Restriction, ServiceRow } from '@/types/draft'
import { today } from '@/lib/calendar'

const january='2027-01'
const sections=['Escala','Indisponibilidades','Equipe'] as const
type Section=typeof sections[number]
type Edit = {kind:'row';item:ServiceRow}|{kind:'block';item:Restriction}|{kind:'image';original:boolean}|{kind:'calendar'}|{kind:'reserve'}
type Loaded={roster:Roster;etag:string|null}
const endpoint=(team:Team,month:string)=>'/api/draft/'+team+'/'+month
function replace<T extends {id:string}>(values:T[],id:string,item:T|null){
  const filtered=values.filter(v=>v.id!==id)
  return item?[...filtered,item]:filtered
}

async function readRoster(team:Team,month:string,original:Roster,signal:AbortSignal):Promise<Loaded>{
  const response=await fetch(endpoint(team,month),{cache:'no-store',signal})
  if(response.status===404) return {roster:month===january ? original :
    {...original,month,rows:[],reserve:'',blocks:[]},etag:null}
  const etag=response.headers.get('etag')
  if(!response.ok||!etag)throw Error()
  const roster:Roster=await response.json()
  if(roster.team!==team||roster.month!==month)throw Error()
  return {roster:normalizeRoster(roster),etag}
}

function Board({original,month,busy,setBusy}:{original:Roster;month:string;busy:boolean;setBusy:(busy:boolean)=>void}) {
  const team=original.team
  const [loaded,setLoaded]=useState<Loaded>()
  const [failure,fail]=useState('')
  const [feedback,notice]=useState('')
  const [section,show]=useState<Section>('Escala')
  const [edit,open]=useState<Edit>()
  const [reserve,setReserve]=useState('')
  const [name,person]=useState('')
  const lock=useRef(false)
  useEffect(()=>{
    const controller=new AbortController()
    readRoster(team,month,original,controller.signal).then(r=>{
      if(!controller.signal.aborted)setLoaded(r)
    }).catch(()=>{if(!controller.signal.aborted)fail('Não foi possível consultar o rascunho.')})
    return ()=>controller.abort()
  },[month,team,original])
  if(!loaded)return failure?<Retry text={failure}/>:<p role="status">Abrindo a escala…</p>
  const {roster,etag}=loaded
  const {people,rows,blocks}=roster
  const isBase=month===january
  const firstDate=today().startsWith(month)?today():month+'-01'
  const warnings=rows.map(row=>draftWarnings(roster,row))
  const count=warnings.filter(w=>w.length).length
  const serviceCount=rows.length
  const slots=rows.flatMap(r=>r.slots).filter(s=>s.name).length
  const close=()=>{if(!lock.current)open(undefined)}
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
      const version=response.headers.get('etag')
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
      <button className="jp-export" disabled={!serviceCount||busy} onClick={()=>exportImage(false)}>
        <ImageDown size={20} aria-hidden/> Ver e baixar PNG
      </button>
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
      {count>0&&<p className="notice">{count} {count===1?'serviço precisa':'serviços precisam'} de conferência. Veja os avisos nas datas.</p>}
      {!rows.length && <div className="panel stack">
        <h3>Montar a escala de {label(month+'-01')}</h3>
        <p>Comece com a Reunião de Jovens e Menores aos domingos às 10h e os cultos de domingo, segunda e quinta às 19h30. Os postos ficarão em branco para você preencher.</p>
        <button className="action" disabled={busy} onClick={()=>open({kind:'calendar'})}><CalendarDays size={18} aria-hidden/>Montar calendário</button>
        <p className="muted">Você também pode adicionar os serviços um a um.</p>
      </div>}
      {rows.length>0&&<p className="muted">Toque em um serviço para editar o rascunho. O Excel permanece intacto.</p>}
      <div className="jp-days">
        {rows.map((row,i)=><button type="button" key={row.id} disabled={busy} className="jp-day" onClick={()=>open({kind:'row',item:row})}>
          <time dateTime={row.date}>{shortDays[new Date(row.date+'T00:00Z').getUTCDay()]}<b>{row.date.slice(-2)}</b></time>
          <span className="jp-slot">
            <strong>{serviceLabel(row.service)}</strong>
            {row.time&&<span className="muted">{row.time}</span>}
            {usesMonthlyPair(team,row)&&<span><span className="jp-post">Dupla do mês</span> {roster.reserve||'A definir'}</span>}
            {row.slots.map((s,n)=><span key={n}>{row.service!==RJM||s.post!==RJM?<span className="jp-post">{s.post}</span>:null} {s.name||'Vaga'}</span>)}
            {warnings[i].map(w=><span className="jp-issue" key={w}>{w}</span>)}
          </span>
          <Pencil size={17} aria-hidden/>
        </button>)}
      </div>
      {team!=='porta'&&<button className="jp-reserve" disabled={busy} onClick={()=>{setReserve(roster.reserve);open({kind:'reserve'})}}>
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
      <p className="muted">As listas iniciais vêm das escalas de janeiro. Um nome adicionado aqui vale para o mês e a equipe em aberto.</p>
      {people.map(n=><div className="split" key={n}><strong>{n}</strong><span className="badge">{rows.flatMap(r=>r.slots).filter(s=>s.name===n).length} postos</span></div>)}
      <form className="stack" onSubmit={e=>{e.preventDefault();save({...roster,people:[...people,name.trim()]},'Integrante adicionado ao mês.') }}>
        <label className="field">Novo integrante<input value={name} onChange={e=>person(e.target.value)} maxLength={70}/></label>
        <button className="secondary" disabled={busy||!name.trim()||people.some(n=>n.trim().toUpperCase()===name.trim().toUpperCase())}>Adicionar integrante</button>
      </form>
    </section>}
    {edit?.kind==='row'&&<ServiceEditor key={edit.item.id} roster={roster} initial={edit.item} busy={busy} close={close}
      save={async row=>{await persist({...roster,rows:replace(rows,edit.item.id,row).sort(serviceOrder)},row?'Serviço salvo em '+fmt(row.date)+'.':'Serviço retirado do rascunho.');show('Escala')}}/>}
    {edit?.kind==='block'&&<PrivateRestriction roster={roster} initial={edit.item} busy={busy} close={close}
      save={async b=>{await persist({...roster,blocks:replace(blocks,edit.item.id,b)},b?'Indisponibilidade registrada.':'Indisponibilidade cancelada.');show('Indisponibilidades')}}/>}
    {edit?.kind==='image'&&<PrivateExport roster={edit.original?original:roster} original={edit.original} close={close}/>}
    {edit?.kind==='calendar'&&<Modal title="Montar o calendário?" onClose={close}>
      <p>{label(month+'-01')} · {teamNames[team]}</p>
      <p>A R.J.M. entra aos domingos às 10h. Os cultos de domingo, segunda e quinta entram às 19h30. Confira os postos antes de definir os nomes.</p>
      <button className="action" disabled={busy} onClick={()=>save({...roster,rows:regularServices(team,month)},'Calendário criado. Toque nas datas para preencher os postos.')}>Criar cultos do mês</button>
      {failure&&<p role="alert">{failure}</p>}
    </Modal>}
    {edit?.kind==='reserve'&&<Modal title="Reserva do mês" onClose={close}>
      <label className="field">Responsável ou dupla<input maxLength={100} value={reserve} onChange={e=>setReserve(e.target.value)}/></label>
      <button className="action" disabled={busy} onClick={()=>save({...roster,reserve:reserve.trim()},'Reserva salva.')}>Salvar reserva</button>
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
  const [busy,setBusy]=useState(false)
  const [error,fail]=useState(false)
  useEffect(()=>{
    const controller=new AbortController()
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
        <nav aria-label="Escolher equipe" className="jp-teams">{teams.map(t=><button key={t} disabled={busy} aria-pressed={team===t} onClick={()=>choose(t)}>{teamNames[t]}</button>)}</nav>
        <Period month={month+'-01'} set={value=>setMonth(value.slice(0,7))} disabled={busy}/>
        <Board key={team+month} month={month} original={originals[team]} busy={busy} setBusy={setBusy}/>
      </>}
      <footer>Horário de Goiânia · Edições privadas, sem envio automático.</footer>
    </div>
  </main>
}
