export const originalTeams = ['som','porta','porteiros'] as const
export type Team = typeof originalTeams[number] | 'organistas'
export type Grade = 'ministerio' | 'administracao'
export type Shift = 'all' | 'morning' | 'afternoon' | 'night'
type Entry = { id: string; org_id: string }
export type Person = Entry & { user_id: string | null; name: string; admin: boolean; active: boolean }
export type Membership = Entry & {
  person_id: string; team: Team; manager: boolean; starts_on: string; ends_on: string | null
}
export type Degree = Entry & { person_id: string; grade: Grade; active: boolean }
export type Block = Entry & {
  membership_id: string; starts_on: string; ends_on: string | null
  pattern: 'period'|'weekly'|'firstWeekend'|'lastWeekend'
  weekdays: number[]; excluded: string[]; shift: Shift; service: string | null
  uncertain: boolean; cancelled: boolean; updated_at: string
}
export type Confirmation = Entry & {
  membership_id: string; month: string; confirmed_at: string; needs_review: boolean
}
export type Report = Entry & {
  grade_id: string; grade: Grade; person_id: string; date: string; time: string | null
  service: string; location: string; teams: Team[]; teams_known: boolean; details: string
  status: 'pending'|'adjust'|'approved'|'cancelled'|'duplicate'; updated_at: string
}
export type Assignment = { membership_id: string; date: string; shift: Shift; service: string; post: string }
export type Snapshot = Entry & {
  team: Team; month: string; version: string; assignments: Assignment[]; warnings: string[]; updated_at: string
}
export type Audit = Entry & {
  actor_id: string | null; entity: string; record_id: string; action: string
  created_at: string; changes: {before?: Record<string,unknown>; after?: Record<string,unknown>}
}
export type Tables = {
  people: Person; memberships: Membership; grades: Degree; blocks: Block
  confirmations: Confirmation; reports: Report; snapshots: Snapshot; audit: Audit
}
export type Data = { [K in keyof Tables]: Tables[K][] }
export type Workspace = { data: Data; me: Person; org: string }
export type Command = {
  [K in Exclude<keyof Tables, 'audit'>]: { table: K; row: Tables[K]; create?: boolean; original?: Tables[K] }
}[Exclude<keyof Tables, 'audit'>]
export type Save = (action: Command, message?: string) => Promise<boolean>
export type ScreenProps = Workspace & {
  team: Team; month: string; save: Save; busy: boolean; catalog?:Partial<Record<Team,string[]>>
}
export const teamNames: Record<Team,string> = { som:'Som', porta:'Irmãs da Porta', porteiros:'Porteiros', organistas:'Organistas' }
export const teams = Object.keys(teamNames) as Team[]
export const grades: Record<Grade,string> = { ministerio:'Ministério', administracao:'Administração' }
export const shifts: Record<Shift,string> = { all:'Dia inteiro', morning:'Manhã', afternoon:'Tarde', night:'Noite' }
export const services = ['Culto','R.J.M.','Ensaio local','Ensaio local + culto','Reunião de encarregados','Mocidade','Culto extra','Outro']
export const statusText: Record<Report['status'],string> = {
  pending:'Pendente', adjust:'Ajuste solicitado', approved:'Confirmado', cancelled:'Cancelado', duplicate:'Duplicado'
}
