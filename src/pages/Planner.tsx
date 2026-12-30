import {useMemo,useRef,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {CalendarDays,ChevronLeft,ChevronRight,FileInput,ListChecks,Network,Users,UserRoundCog} from 'lucide-react'
import {Link} from 'react-router-dom'
import {collectiveInput,encodeConfig,decodeConfig,teamLinks,toSnapshot,type Configuration,type ConfigWire} from '@/lib/collective'
import {requestConfig,loadWire} from '@/lib/teamRpc'
import {type ScreenProps,teamNames} from '@/types/model'
import type {Roster} from '@/types/draft'
import type {TeamSetup} from '@/lib/teamSetup'
import type {ServiceAccess} from '@/lib/serviceAccess'
import {label} from '@/lib/logic'
import TeamSetupEditor from '@/components/TeamSetupEditor'
import MemberServices from '@/components/MemberServices'
import FixedSchedule from '@/components/FixedSchedule'
import DyadRestore from '@/components/DyadRestore'
import GateCycles from '@/components/GateCycles'
import RotationPreview from '@/components/RotationPreview'
import './Planner.css'

const choices=[
  ['roles','Cargos e postos','Estrutura da equipe',Network],
  ['people','Integrantes e disponibilidade','Cargo principal, ingresso, dias e turnos',UserRoundCog],
  ['types','Tipos de serviço','Habilitações e manutenção do catálogo',ListChecks],
  ['days','Dias fixos e recorrências','Datas, exceções e vagas por posto',CalendarDays],
  ['gate','Ciclos e duplas','Ordem, reforços e dupla mensal',Users],
  ['restore','Recuperar do Dyad','Conferir um catálogo antes de importar',FileInput]
] as const
type Section=typeof choices[number][0]

export default function Planner(props:ScreenProps){
  const {data,me,team}=props
  const client=useQueryClient()
  const key=['team-config',me.org_id,me.id,team]
  const config=useQuery({queryKey:key,queryFn:()=>loadWire(me,team),enabled:me.active&&me.admin,
    refetchOnWindowFocus:false,refetchOnReconnect:false,gcTime:0,retry:false})
  if(!me.active||!me.admin)return null
  if(!config.data)return config.isPending?<p role="status">Abrindo a equipe…</p>:<div className="panel stack"><p role="alert">Não foi possível carregar as configurações da equipe. Confira a versão do banco.</p>
    <button className="secondary" onClick={()=>void config.refetch()}>Tentar de novo</button></div>
  let document:Configuration
  try { document=decodeConfig(config.data,team,teamLinks(data,me.org_id,team)) }
  catch{return <p role="alert" className="notice">Confira os vínculos desta equipe. Há um cadastro que precisa de revisão.</p>}
  return <Editor {...props} doc={document} refresh={wire=>{
    client.setQueryData(key,wire)
    void client.invalidateQueries({queryKey:['service-catalog']})
    void client.invalidateQueries({queryKey:['workspace']})
  }}/>
}

function Editor({doc,refresh,team,month,data,me,org,busy,save}:ScreenProps&{doc:Configuration;refresh:(wire:ConfigWire)=>void}){
  const context=useMemo(()=>collectiveInput(data,me.org_id,month,doc),[data,me.org_id,month,doc])
  const {roster,generation,previous,current,pending,rules,access,links}=context
  const [section,go]=useState<Section>()
  const [preview,open]=useState(false)
  const [replace,consent]=useState('')
  const [sending,setSending]=useState(false)
  const [feedback,notice]=useState('')
  const [failure,fail]=useState('')
  const lock=useRef(false)
  const disabled=busy||sending
  const update=async(next:Configuration)=>{
    if(lock.current||busy)throw Error('Aguarde o salvamento.')
    lock.current=true;setSending(true);notice('');fail('')
    try{
      const response=await requestConfig(me,team,'save',encodeConfig(next,links)) as ConfigWire
      if(!response?.revision||response.revision===doc.revision)throw Error('Alteração não confirmada. Recarregue a equipe.')
      decodeConfig(response,team,links)
      refresh(response)
    }finally{lock.current=false;setSending(false)}
  }
  const saveSetup=(setup:TeamSetup)=>update({...doc,setup})
  const saveServices=(value:ServiceAccess)=>update({...doc,access:value})
  const commit=async(result:Roster)=>{
    if(disabled||lock.current)return
    fail('');lock.current=true;setSending(true)
    try{
      if(current&&replace!==current.updated_at)throw Error('A referência mudou. Volte e confira antes de substituir.')
      const latest=await loadWire(me,team)
      if(latest.revision!==doc.revision)throw Error('A configuração mudou. Recarregue a equipe.')
      const snapshot=toSnapshot(result,month,data,me.org_id,doc)
      if(!await save({table:'snapshots',row:snapshot,create:!current},'Referência salva para revisão.'))throw Error('Gravação não confirmada. Confira a vigência, os limites e as habilitações.')
      notice('Referência salva. Confira antes de publicar em Escala e trocas.');open(false);consent('')
    }catch(e){fail(e instanceof Error?e.message:'Confira os postos antes de salvar.')}
    finally{lock.current=false;setSending(false)}
  }
  const protectedTypes=[...data.snapshots.filter(s=>s.team===team).flatMap(s=>s.assignments.map(a=>a.service)),
    ...data.reports.filter(r=>r.teams.includes(team)).map(r=>r.service),...data.blocks.map(b=>b.service??'')]
  const cannot=(!generation.people.length || (team==='porteiros'&&!doc.setup.gate) ||
    (team==='porteiros'&&roster.month<=rules.porteiros.month))
  return <div className="stack planner">
    <section className="panel stack">
      {section&&<button className="text-button" disabled={disabled} onClick={()=>go(undefined)}><ChevronLeft size={18}/>Voltar às configurações</button>}
      <p className="eyebrow">{teamNames[team]} · {label(month)}</p>
      {!section?<><h2>Configurar equipe</h2>
        <p className="muted">{roster.people.length} {roster.people.length===1?'integrante':'integrantes'} com vínculo no mês · {generation.people.length} com ficha ativa, posto e turno.</p>
        {choices.filter(([k])=>k!=='gate'||team==='porteiros').map(([k,title,detail,Icon])=>
          <button key={k} onClick={()=>go(k)} className="planner-link" disabled={disabled}>
            <Icon aria-hidden/><span><strong>{title}</strong><small>{detail}</small></span><ChevronRight aria-hidden/></button>)}
        <Link to="/cadastros" className="secondary">Gerenciar vínculos</Link></>:
        section==='restore'?<DyadRestore org={org} destination={me.org_id} roster={roster} setup={doc.setup} access={doc.access} busy={disabled} saveSetup={saveSetup} saveServices={saveServices}/>:
        section==='gate'?<GateCycles roster={roster} setup={doc.setup} save={saveSetup} busy={disabled}/>:
        section==='types'?<MemberServices access={doc.access} protectedTypes={protectedTypes} setup={doc.setup} rules={rules} roster={roster} editDays={()=>go('people')} save={saveServices} busy={disabled}/>:
        section==='days'?<FixedSchedule access={doc.access} roster={roster} setup={doc.setup} save={saveSetup} busy={disabled}/>:
        <TeamSetupEditor linkedOnly roster={roster} setup={doc.setup} rules={rules} save={saveSetup} view={section} busy={disabled}/>}
    </section>
    {!section&&<section className="panel stack">
      <h2>Gerar para conferência</h2>
      <p className="muted">Usa as fichas desta equipe, as indisponibilidades do mês, os extras confirmados com horário e a referência do mês anterior, quando houver. A publicação é separada.</p>
      {!generation.people.length&&<p className="notice">Escolha os postos e os turnos em Integrantes e disponibilidade.</p>}
      {team==='porteiros'&&!doc.setup.gate&&<p className="notice">Defina os ciclos e a dupla mensal antes de gerar.</p>}
      {team==='porteiros'&&roster.month<=rules.porteiros.month&&<p className="notice">Escolha um mês após a referência de {label(rules.porteiros.month+'-01')}.</p>}
      {pending.map((s,i)=><p key={i} className="notice">{s}</p>)}
      {current&&<label className="line"><input type="checkbox" checked={replace===current.updated_at}
        onChange={e=>consent(e.target.checked?current.updated_at:'')}/>
        Substituir a referência {current.version} ao salvar a nova prévia. A escala publicada continuará como está.</label>}
      <button className="action" disabled={disabled||cannot||!!current&&replace!==current.updated_at} onClick={()=>{fail('');open(true)}}>Gerar escala automática</button>
      {feedback&&<p role="status" className="receipt">{feedback}</p>}
      <Link className="secondary" to="/painel">Conferir a referência</Link>
      <Link className="secondary" to="/escala">Escala e trocas</Link>
    </section>}
    {preview&&<RotationPreview collective congregation={org} roster={generation} previous={previous} setup={context.setup} access={access} rules={rules}
      busy={disabled} failure={failure} save={result=>void commit(result)} close={()=>{if(!disabled)open(false)}}/>}
  </div>
}
