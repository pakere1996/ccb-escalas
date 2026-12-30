import { addMonth, today } from './calendar.ts'
import { monthOf } from './logic.ts'
import { originalTeams, type Snapshot, type Team } from '../types/model.ts'

export const plannerTitles:Record<string,string>={
  '/montar':'Montar escala',
  '/montar/servicos':'Serviços e quantidades',
  '/montar/extra':'Serviços e quantidades',
  '/montar/integrantes':'Integrantes',
  '/montar/tipos':'Quem pode atender',
  '/montar/postos':'Cargos e postos',
  '/montar/ciclos':'Ciclos e duplas',
  '/montar/dyad':'Recuperar do Dyad',
  '/montar/salvas':'Escalas salvas',
}

type History = Pick<Snapshot,'org_id'|'month'|'team'|'assignments'>[]

// Suggest the next open month once when the administrator opens the workspace.
// Receiving new data during a review must never move the user to another month.
export function initialMonth(snapshots:History,org:string,planning:boolean,day=today()){
  const next=addMonth(monthOf(day),1)
  if(!planning)return next
  const covered=new Set<Team>(snapshots.filter(s=>s.org_id===org&&s.month===next&&s.assignments.length).map(s=>s.team))
  return originalTeams.every(t=>covered.has(t))?addMonth(next,1):next
}
