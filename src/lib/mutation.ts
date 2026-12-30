import type { Command } from '../types/model.ts'
import { upserts } from '../types/database.ts'

export type Mutation = { table:Command['table'];payload:Record<string,unknown> } & (
  {kind:'update';id:string;version?:string;expected?:Record<string, unknown>}|{kind:'insert'}|{kind:'upsert';conflict:string}
)
export function mutation(c:Command):Mutation {
  const {table,row}=c
  const payload:Record<string,unknown>={...row}
  delete payload.updated_at
  if(table==='confirmations'){
    delete payload.id
    delete payload.confirmed_at
    delete payload.needs_review
    return {table,payload,kind:'upsert',conflict:upserts[table]}
  }
  if(c.create) return {table,payload,kind:'insert'}
  const fields={
    snapshots:['version','assignments','warnings'],
    people:['name','user_id','active','admin'],
    memberships:['starts_on','ends_on','manager'],
    grades:['active'],
    blocks:['starts_on','ends_on','pattern','weekdays','excluded','shift','service','uncertain','cancelled'],
    reports:['date','time','service','location','teams','teams_known','details','status']
  }[table]
  const original: Record<string, unknown> | undefined = c.original && { ...c.original }
  const expected = original && Object.fromEntries(fields.map(field => [field, original[field]]))
  return {table,kind:'update',...(expected && {expected}),id:row.id,version:'updated_at' in row ? row.updated_at : undefined,
    payload:Object.fromEntries(fields.map(f=>[f,payload[f]]))}
}
