import {useState} from 'react'
import {ChevronRight, Search, X} from 'lucide-react'
import { Link } from 'react-router-dom'
import {fixedCoverage, fixedRule, singleDate} from '@/lib/fixedSchedule'
import {serviceCatalog, serviceTitle, type ServiceAccess} from '@/lib/serviceAccess'
import {allowedCount,selectedPeople} from '@/lib/servicePeople'
import {templateFor,templatePosts} from '@/lib/serviceTemplates'
import {serviceKey} from '@/lib/services'
import type {FixedRule, TeamSetup} from '@/lib/teamSetup'
import type {RotationRules} from '@/lib/autoRoster'
import type {Roster} from '@/types/draft'

type Props={
  roster:Roster; setup:TeamSetup; access:ServiceAccess; rotations:RotationRules
  rules:FixedRule[]; busy:boolean; entry:(rule:FixedRule)=>React.ReactNode
  configure:(rule:FixedRule)=>void
}

const normalize=(v:string)=>v.toLocaleLowerCase('pt-BR').normalize('NFD').replace(/[^a-z0-9]/g,'')
const peopleCount=(n:number)=>n===1?'1 pessoa':n+' pessoas'

// The catalog is independent from calendar occurrences. A service with only a
// one-off date still needs a default for the next time it is scheduled.
export default function ServiceDirectory({roster,setup,access,rotations,rules,busy,entry,configure}:Props){
  const [search,setSearch]=useState('')
  const term=normalize(search)
  const matches=(name:string)=>normalize(serviceTitle(name)).includes(term)
  const all=serviceCatalog(access)
  const dated=rules.filter(r=>matches(r.service))
  const fixed=new Set(rules.filter(r=>r.active&&!singleDate(r)).map(r=>serviceKey(r.service)))
  const flexible=all.filter(s=>(!fixed.has(serviceKey(s))||templateFor(setup.schedule??[],s))&&matches(s)).sort((a,b)=>a.localeCompare(b,'pt-BR'))
  const directory=flexible.map(service=>{
    const posts=templatePosts(setup.schedule??[],service)
    const example={...fixedRule('preview',service,0,'19:30'),posts}
    const count=selectedPeople(access,rotations,roster,service).length
    const amount=fixedCoverage(roster.month,setup,access.custom.includes(service)?{...example,service:'Culto extra'}:example)
    return <li key={service}>
      <button type="button" aria-haspopup="dialog" disabled={busy} className="service-option"
        onClick={()=>configure({...example,id:crypto.randomUUID()})}>
        <span className="grid min-w-0 gap-1.5">
          <strong>{serviceTitle(service)}</strong>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="badge">{amount.pair?'Dupla do mês':peopleCount(amount.total)}</span>
            <span className="text-sm">{allowedCount(count)}</span>
          </span>
        </span>
        <ChevronRight aria-hidden size={18}/>
      </button>
    </li>
  })
  return <div className="service-directory">
    <label className="service-search">
      <Search aria-hidden size={19}/>
      <input aria-label="Buscar serviço" type="search" placeholder="Buscar serviço" value={search}
        onChange={e=>setSearch(e.target.value)}/>
      {!!search&&<button type="button" aria-label="Limpar busca" onClick={()=>setSearch('')}><X size={18} aria-hidden/></button>}
    </label>
    <p className="muted" role="status">{term?
      (!dated.length&&!flexible.length?'Nenhum serviço encontrado.':all.filter(matches).length+' de '+all.length+' tipos'):
      all.length+' tipos de serviço'}</p>
    {!!dated.length&&<section>
      <h3>Dias fixos e datas avulsas</h3>
      <ul className="service-grid">{dated.map(entry)}</ul>
    </section>}
    {!!flexible.length&&<section>
      <h3>Serviços avulsos</h3>
      <p className="muted">Defina a quantidade e quem pode atender. A data pode ficar para depois.</p>
      <ul className="service-grid">{directory}</ul>
    </section>}
    <Link to="/montar/tipos" className="text-button">Gerenciar tipos e serviços por pessoa</Link>
  </div>
}
