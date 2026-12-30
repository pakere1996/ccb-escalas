import type { Workspace } from '@/types/model'
import { grades, teamNames } from '@/types/model'
import { fmt } from '@/lib/logic'
import { LogOut } from 'lucide-react'

export default function Profile({me,data,leave}:{leave:()=>void}&Workspace){
  return <div className="panel stack">
    <h2>{me.name}</h2>
    {me.admin&&<div>Administrador do aplicativo</div>}
    {data.grades.filter(g=>g.person_id===me.id&&g.active).map(g=><p key={g.id}>{grades[g.grade]} · Comunicação de serviços extras</p>)}
    {data.memberships.filter(m=>m.person_id===me.id).map(m=><div key={m.id}><strong>{teamNames[m.team]} · {m.manager?'Responsável':'Integrante'}</strong>
      <p className="muted">Desde {fmt(m.starts_on)} {m.ends_on?'até '+fmt(m.ends_on):''}</p></div>)}
    <p className="muted">Para corrigir seu cadastro, fale com o responsável pela congregação.</p>
    <div><button className="secondary" onClick={leave}><LogOut/> Sair deste aparelho</button></div>
  </div>
}
