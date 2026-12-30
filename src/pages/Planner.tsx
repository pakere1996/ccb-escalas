import {useMemo,useRef,useState} from 'react'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import {PlanningHome} from '@/components/PlanningHome'
import SavedMonths from '@/components/SavedMonths'
import {Link,Navigate,useNavigate,useParams} from 'react-router-dom'
import {collectiveInput,encodeConfig,decodeConfig,teamLinks,toSnapshot,type Configuration,type ConfigWire} from '@/lib/collective'
import {requestConfig,loadWire} from '@/lib/teamRpc'
import {withHistoricalServices,serviceSuggestions} from '@/lib/dyadSuggestions'
import {demo,orgId} from '@/lib/supabase'
import {type ScreenProps} from '@/types/model'
import type {Roster} from '@/types/draft'
import type {TeamSetup} from '@/lib/teamSetup'
import type {ServiceAccess} from '@/lib/serviceAccess'
import TeamSetupEditor from '@/components/TeamSetupEditor'
import MemberServices from '@/components/MemberServices'
import FixedSchedule from '@/components/FixedSchedule'
import DyadRestore from '@/components/DyadRestore'
import GateCycles from '@/components/GateCycles'
import RotationPreview from '@/components/RotationPreview'
import './Planner.css'

type PlannerProps=ScreenProps&{onMonthChange:(month:string)=>void}

export default function Planner(props:PlannerProps){
  const {data,me,team}=props
  const historical=props.org==='Jardim Presidente'&&(demo||me.org_id===orgId)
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
  if(historical)document={...document,access:withHistoricalServices(document.access)}
  return <Editor {...props} historical={historical} doc={document} refresh={wire=>{
    client.setQueryData(key,wire)
    void client.invalidateQueries({queryKey:['service-catalog']})
    void client.invalidateQueries({queryKey:['workspace']})
  }}/>
}

function Editor({doc,refresh,team,month,data,me,org,busy,save,onMonthChange,historical}:PlannerProps&{doc:Configuration;historical:boolean;refresh:(wire:ConfigWire)=>void}){
  const context=useMemo(()=>collectiveInput(data,me.org_id,month,doc),[data,me.org_id,month,doc])
  const {roster,generation,previous,current,pending,rules,access,links}=context
  const {area}=useParams()
  const navigate=useNavigate()
  const [preview,open]=useState<{version:string|null}>()
  const saved=data.snapshots.filter(s=>s.org_id===me.org_id&&s.team===team).sort((a,b)=>b.month.localeCompare(a.month))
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
      if(!preview||preview.version!==(current?.updated_at??null))throw Error('A escala mudou. Feche esta tela e gere a prévia novamente.')
      const latest=await loadWire(me,team)
      if(latest.revision!==doc.revision)throw Error('A configuração mudou. Recarregue a equipe.')
      const snapshot=toSnapshot(result,month,data,me.org_id,doc)
      if(!await save({table:'snapshots',row:snapshot,create:!current},'Escala salva sem publicar.'))throw Error('Gravação não confirmada. Confira a vigência, os limites e as habilitações.')
      notice('Escala salva. A publicação é feita em Escala e trocas.');open(undefined)
    }catch(e){fail(e instanceof Error?e.message:'Confira os postos antes de salvar.')}
    finally{lock.current=false;setSending(false)}
  }
  const protectedTypes=[...data.snapshots.filter(s=>s.team===team).flatMap(s=>s.assignments.map(a=>a.service)),
    ...data.reports.filter(r=>r.teams.includes(team)).map(r=>r.service),...data.blocks.map(b=>b.service??'')]
  if(historical)protectedTypes.push(...serviceSuggestions(doc.access).map(t=>t.name))
  const componentProps={roster,setup:doc.setup,busy:disabled}
  const combined={rotations:rules,save:(setup:TeamSetup,value:ServiceAccess)=>update({...doc,setup,access:value})}
  const steps:Record<string,React.ReactNode>={
    servicos:<FixedSchedule {...componentProps} combined={combined} access={doc.access} save={saveSetup}/>,
    extra:<FixedSchedule {...componentProps} combined={combined} access={doc.access} save={saveSetup} initialSingle/>,
    integrantes:<>
      <div className="line">
        <Link to="/montar/servicos" className="secondary">Quantidades e quem pode atender</Link>
        <Link to="/cadastros" className="text-button">Adicionar pessoa</Link>
      </div>
      <TeamSetupEditor {...componentProps} linkedOnly rules={rules} save={saveSetup} view="people"/>
    </>,
    tipos:<MemberServices access={doc.access} protectedTypes={protectedTypes} setup={doc.setup} rules={rules} roster={roster}
      editDays={()=>navigate('/montar/integrantes')} save={saveServices} busy={disabled}/>,
    postos:<TeamSetupEditor {...componentProps} linkedOnly rules={rules} save={saveSetup} view="roles"/>,
    ciclos:team==='porteiros'?<GateCycles {...componentProps} save={saveSetup}/>:<Navigate replace to="/montar"/>,
    dyad:<DyadRestore {...componentProps} historical={historical} org={org} destination={me.org_id} access={doc.access} saveSetup={saveSetup} saveServices={saveServices}/>,
  }
  if(area==='salvas')return <SavedMonths saved={saved} current={current} onMonthChange={onMonthChange}
    nameFor={id=>links.find(l=>l.id===id)?.name??'Integrante não encontrado'}/>
  if(area)return Object.prototype.hasOwnProperty.call(steps,area)?
    <div className="planner panel stack">{steps[area]}
      <Link to="/montar" className="secondary">Voltar a montar escala</Link>
    </div>:<Navigate replace to="/montar"/>
  return <div className="planner">
    <PlanningHome context={context} feedback={feedback} previousSaved={saved[0]} disabled={disabled}
      open={()=>{fail('');open({version:current?.updated_at??null})}}/>
    {preview&&<RotationPreview key={current?.updated_at??'new'} collective replacing={!!current} congregation={org}
      roster={generation} previous={previous} setup={context.setup} access={access} rules={rules}
      busy={disabled} failure={failure} save={result=>void commit(result)} close={()=>{if(!disabled)open(undefined)}}/>}
  </div>
}
