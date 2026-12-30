import { useState } from 'react'
import { demo, supabase } from '@/lib/supabase'
import type { Workspace } from '@/types/model'
import { grades, teamNames } from '@/types/model'
import { fmt } from '@/lib/logic'
import { LogOut } from 'lucide-react'

export default function Profile({me,data,leave}:{leave:()=>void}&Workspace){
  const [feedback, setFeedback] = useState('')
  const entry = typeof window === 'undefined' ? '' : window.location.origin + '/'
  async function copy() {
    try {
      await navigator.clipboard.writeText(entry)
      setFeedback('Link copiado. Cada pessoa entra com a própria conta.')
    } catch {
      setFeedback('Selecione o endereço acima para copiá-lo.')
    }
  }
  return <div className="panel stack">
    <h2>{me.name}</h2>
    {me.admin&&<div>Administrador do aplicativo</div>}
    {data.grades.filter(g=>g.person_id===me.id&&g.active).map(g=><p key={g.id}>{grades[g.grade]} · Comunicação de serviços extras</p>)}
    {data.memberships.filter(m=>m.person_id===me.id).map(m=><div key={m.id}><strong>{teamNames[m.team]} · {m.manager?'Responsável':'Integrante'}</strong>
      <p className="muted">Desde {fmt(m.starts_on)} {m.ends_on?'até '+fmt(m.ends_on):''}</p></div>)}
    <p className="muted">Para corrigir seu cadastro, fale com o responsável pela congregação.</p>
    {me.admin && <div className="record stack">
      <h3>Link de acesso da congregação</h3>
      {demo || !supabase || !entry.startsWith('https://') ?
        <p>O link compartilhável estará disponível depois que o aplicativo estiver publicado.</p> :
        <><p>O endereço é o mesmo para todos. Cada integrante precisa de uma conta vinculada.</p>
          <input aria-label="Link de acesso" readOnly value={entry} onFocus={e=>e.target.select()}/>
          <button className="secondary" onClick={copy}>Copiar link de acesso</button>
          {feedback && <p role="status">{feedback}</p>}</>}
    </div>}
    <div><button className="secondary" onClick={leave}><LogOut/> Sair deste aparelho</button></div>
  </div>
}
