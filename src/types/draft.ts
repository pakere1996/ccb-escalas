import { teamNames } from './model.ts'
import type { Shift, originalTeams } from './model.ts'
export const panelNames = { ...teamNames, organistas: 'Organistas' }
export type PanelTeam = keyof typeof panelNames
export const panelTeams = Object.keys(panelNames) as PanelTeam[]
export const organOptions = ['Culto', 'R.J.M.', 'Ensaio local', 'Reunião de encarregados']
export type Slot = {post:string;name:string}
export type ServiceRow = {id:string;date:string;service:string;time:string;slots:Slot[]}
export type Restriction = {id:string;name:string;start:string;end:string;shift:Shift;service:string}
export type Roster = {team:PanelTeam;soundDays?:{name:string;weekdays:number[]}[];generated?:boolean;organServices?:string[];month:string;people:string[];reserve:string;rows:ServiceRow[];blocks:Restriction[]}
export type Originals = Record<typeof originalTeams[number],Roster>
