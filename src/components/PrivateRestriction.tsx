import { RJM, RJM_DESCRIPTION, serviceKey } from '@/lib/services'
import { isServiceInactive, serviceTitle } from '@/lib/serviceAccess'
import { useState } from 'react'
import { Modal } from './Shared'
import { daysOf } from '@/lib/calendar'
import { services, shifts, type Shift } from '@/types/model'
import type { Restriction,Roster } from '@/types/draft'

type Props = {roster:Roster;custom?:string[];inactive?:string[];initial:Restriction;busy:boolean;close:()=>void;save:(value:Restriction|null)=>Promise<void>}
export default function PrivateRestriction({roster,custom=[],inactive=[],initial,busy,close,save}:Props) {
  const [item,set]=useState(initial)
  const [remove,confirm]=useState(false)
  const [failure,error]=useState('')
  const existing=roster.blocks.some(b=>b.id===item.id)
  const days=daysOf(roster.month+'-01')
  const archived=isServiceInactive({inactive},item.service)
  const options=[...new Set([...services,...custom,...roster.rows.map(r=>r.service),item.service]
    .filter(s=>s&&!isServiceInactive({inactive},s)).map(serviceKey))]
  async function send(value:Restriction|null){
    error('')
    try { await save(value) } catch { error('Não foi possível salvar. Confira a conexão ou recarregue se editou em outro aparelho.') }
  }
  return <Modal title={remove?'Cancelar indisponibilidade?':existing?'Editar indisponibilidade':'Informar indisponibilidade'} onClose={()=>{if(!busy)close()}}>
    {remove ? <>
      <p>O registro de {item.name} será retirado deste mês.</p>
      <button className="danger" disabled={busy} onClick={()=>send(null)}>Sim, cancelar</button>
      <button className="secondary" disabled={busy} onClick={()=>confirm(false)}>Manter</button>
    </>:<form className="stack" onSubmit={e=>{e.preventDefault();void send(item)}}>
      <label className="field">Integrante<select required value={item.name} onChange={e=>set({...item,name:e.target.value})}>
        <option value="">Escolha o nome</option>{roster.people.map(n=><option key={n}>{n}</option>)}
      </select></label>
      <label className="field">De<input type="date" min={days[0]} max={days.at(-1)} value={item.start} required onChange={e=>{
        const start=e.target.value
        set({...item,start,end:item.end===item.start || item.end<start?start:item.end})
      }}/></label>
      <label className="field">Até, inclusive<input type="date" required min={item.start} max={days.at(-1)} value={item.end}
        onChange={e=>set({...item,end:e.target.value})}/></label>
      <label className="field">Turno<select value={item.shift} onChange={e=>set({...item,shift:e.target.value as Shift})}>
        {Object.entries(shifts).map(([v,n])=><option key={v} value={v}>{n}</option>)}
      </select></label>
      <label className="field">Serviço<select value={item.service} onChange={e=>{
        const service=e.target.value
        set({...item,service,shift:service===RJM?'morning':item.shift})
      }}>
        <option value="">Todos os serviços</option>
        {archived && <option value={item.service} disabled>{item.service} · Arquivado</option>}
        {options.map(n=><option key={n} value={n}>{serviceTitle(custom.find(s=>serviceKey(s)===n)??n)}</option>)}
      </select></label>
      {item.service===RJM&&<p className="muted">{RJM_DESCRIPTION}</p>}
      <p className="muted">Só você vê este registro. Ele não aparece na imagem da escala.</p>
      <button className="action" disabled={busy}>{busy?'Salvando…':'Salvar indisponibilidade'}</button>
      {existing && <button type="button" className="danger" disabled={busy} onClick={()=>confirm(true)}>Cancelar indisponibilidade</button>}
    </form>}
    {failure && <p role="alert">{failure}</p>}
  </Modal>
}
