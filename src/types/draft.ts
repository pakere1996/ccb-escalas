import type { Shift, Team } from './model'
export type Slot = {post:string;name:string}
export type ServiceRow = {id:string;date:string;service:string;time:string;slots:Slot[]}
export type Restriction = {id:string;name:string;start:string;end:string;shift:Shift;service:string}
export type Roster = {team:Team;month:string;people:string[];reserve:string;rows:ServiceRow[];blocks:Restriction[]}
export type Originals = Record<Team,Roster>
