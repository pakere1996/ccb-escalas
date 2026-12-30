import {useState} from 'react'
import {addSelectedStructure,addSelectedTypes,findService,readCatalog,type Catalog} from '@/lib/dyadCatalog'
import {panelNames,type Roster} from '@/types/draft'
import type {TeamSetup} from '@/lib/teamSetup'
import type {ServiceAccess} from '@/lib/serviceAccess'
import {applySuggestions,historicalDays,historicalTeam,serviceSuggestions} from '@/lib/dyadSuggestions'
import {weekdays} from '@/lib/dyad'

type Props={roster:Roster;setup:TeamSetup;access:ServiceAccess;busy:boolean;org:string;destination:string;historical?:boolean
  saveSetup:(s:TeamSetup)=>Promise<void>;saveServices:(v:ServiceAccess)=>Promise<void>}
export default function DyadRestore({roster,setup,access,busy,org,destination,historical,saveSetup,saveServices}:Props){
  const [data,setData]=useState<Catalog>()
  const [selected,select]=useState<string[]>([])
  const team=historicalTeam[roster.team]
  const showHistory=historical??(destination==='jardim-presidente'&&org==='Jardim Presidente')
  const suggestions=serviceSuggestions(access)
  const missing=suggestions.filter(s=>!s.exists&&!s.archived).length
  const remaining=Math.max(0,48-access.custom.length)
  const [checked,choose]=useState<string[]>([])
  const [pending,wait]=useState(false)
  const [feedback,say]=useState('')
  const [error,fail]=useState('')
  const key=(k:string,id:string)=>k+'-'+id
  const ids=(k:string)=>checked.filter(s=>s.startsWith(k+'-')).map(s=>s.slice(k.length+1))
  async function perform(act:()=>Promise<void>){
    if(pending||busy)return
    fail('');say('');wait(true)
    try{await act()}catch(e){fail(e instanceof Error?e.message:'Não foi possível concluir. Confira o arquivo.')}finally{wait(false)}
  }
  const pick=(k:string,id:string,title:string,disabled:boolean)=>{
    const value=key(k,id)
    return <label className="record line" key={value}><input type="checkbox" disabled={disabled||!data?.comum.ativo}
      checked={checked.includes(value)} onChange={e=>choose(e.target.checked?[...checked,value]:checked.filter(v=>v!==value))}/>{title}</label>
  }
  return <fieldset className="stack" disabled={busy||pending}>
    <legend className="font-bold">Recuperar estrutura do Dyad</legend>
    <p>{org} · {panelNames[roster.team]}</p>
    {showHistory&&!data&&<>
      <h3>Catálogo de junho de 2026</h3>
      <p className="muted">O Dyad tinha 18 tipos de serviço. Consultar o catálogo preserva as escalas e habilitações atuais.</p>
      <div className="record stack">
        <strong>{team.name}</strong>
        <span>{team.posts}</span>
        <p className="muted">{team.note}</p>
      </div>
      <details className="record">
        <summary>3 tipos com dias fixos no Dyad</summary>
        {historicalDays.map(s=><p key={s}>{s}</p>)}
        <p className="muted">A reunião de encarregados segue a regra atual do primeiro sábado às 14h. Esta consulta não altera o calendário da equipe.</p>
      </details>
      <h3>15 tipos sem dia fixo</h3>
      <p className="muted">Escolha quem pode atender em Tipos de serviço. Para marcar uma data, abra {historical?'Serviços e quantidades':'Dias fixos e recorrências'}.</p>
      {missing>remaining&&<p className="notice">A equipe pode ter até 48 tipos adicionais. Há espaço para mais {remaining}.</p>}
      {suggestions.map(({name,archived,exists,similar})=>archived||exists?
        <p key={name} className="record">{name} · {archived?'Arquivado':'Na equipe'}</p>:
        <label key={name} className="record line">
          <input type="checkbox" disabled={!selected.includes(name)&&selected.length>=remaining} checked={selected.includes(name)} onChange={e=>select(e.target.checked?[...selected,name]:selected.filter(n=>n!==name))}/>
          <span>{name}{similar&&<small className="muted block">Este serviço fica separado de “{similar}”.</small>}</span>
        </label>)}
      {missing>0&&remaining>0&&<button type="button" className="action" disabled={!selected.length} onClick={()=>void perform(async()=>{
        await saveServices(applySuggestions(access,selected))
        select([]);say('Tipos adicionados. Escolha quem pode atender em Tipos de serviço.')
      })}>Adicionar à equipe ({selected.length})</button>}
    </>}
    <details className="record" open={!showHistory||!!data}>
    <summary>{showHistory?'Usar outro catálogo':'Abrir catálogo do Dyad'}</summary>
    <p className="muted">Selecione o catálogo JSON gerado localmente para o destino <strong className="block" style={{overflowWrap:'anywhere'}}>{destination}</strong>. Não envie o backup do banco. A leitura fica neste dispositivo.</p>
    <label className="field">Abrir catálogo de estrutura<input type="file" accept=".json,application/json" onChange={e=>{
      const file=e.target.files?.[0];e.target.value=''
      if(file)void perform(async()=>{setData(undefined);choose([]);select([])
        if(file.size>1048576)throw Error('O arquivo pode ter até 1 MiB.')
        setData(readCatalog(await file.text(),destination,org))
      })
    }}/></label>
    </details>
    {data&&<>
      <p className="notice">{data.cargos.length} cargos · {data.tipos_servico.length} tipos · {data.dias_servico.length} regras. {data.comum.ativo?'Marque somente o que pertence a esta equipe. Nenhum integrante será habilitado.':'Comum inativa. Consulta disponível sem importação.'}</p>
      <h3>1. Tipos de serviço</h3>
      <p className="muted">Avulsos não têm dia fixo vinculado. Confira se pertencem à comum. Inativos ficam apenas para consulta.</p>
      {data.tipos_servico.map(t=>{
        const exists=!!findService(access,t.nome)
        return pick('t',t.id,t.nome+(t.avulso?' · Avulso':'')+(!t.ativo?' · Inativo':exists?' · Já existe':''),!t.ativo||exists)
      })}
      <button className="secondary" disabled={!ids('t').length} onClick={()=>void perform(async()=>{
        await saveServices(addSelectedTypes(data,access,ids('t')));choose(checked.filter(c=>!c.startsWith('t-')));say('Tipos adicionados. Confira os cargos e as regras.')
      })}>Adicionar tipos selecionados ({ids('t').length})</button>
      <h3>2. Cargos e dias fixos</h3>
      <p className="muted">Cada cargo traz seus postos ativos. Regras acrescentam o horário inicial ao calendário da equipe. O fim aparece só para conferência. Rascunhos salvos são preservados.</p>
      {data.cargos.map(c=>pick('c',c.id,c.nome+(!c.ativo?' · Inativo':'')+' · '+(c.postos.map(p=>p.nome+(p.ativo?'':' (inativo)')).join(', ')||'Sem postos'),!c.ativo))}
      {data.dias_servico.map(d=>{
        const t=data.tipos_servico.find(s=>s.id===d.tipo_servico_id)!
        const status=!t.ativo||!d.ativo?'Inativo':!d.hora_inicio?'Sem início':!findService(access,t.nome)?'Cadastre o tipo primeiro':''
        return pick('d',d.id,[t.nome,(d.ordinal?d.ordinal+'ª ':'')+weekdays[d.dia_semana],d.hora_inicio,d.hora_fim&&'até '+d.hora_fim,status].filter(Boolean).join(' · '),!!status)
      })}
      <button className="action" disabled={!ids('c').length&&!ids('d').length} onClick={()=>void perform(async()=>{
        await saveSetup(addSelectedStructure(data,setup,roster,access,ids('c'),ids('d')));choose([]);say('Estrutura adicionada. Confira a agenda antes de gerar.')
      })}>Adicionar cargos e regras ({ids('c').length+ids('d').length})</button>
      <button className="text-button" onClick={()=>{setData(undefined);choose([]);fail('');say('')}}>Fechar arquivo</button>
    </>}
    {feedback&&<p role="status">{feedback}</p>}
    {error&&<p role="alert">{error}</p>}
  </fieldset>
}
