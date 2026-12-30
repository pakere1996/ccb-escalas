import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { tableKeys, type Table } from '@/types/database'
import type { Command, Data, Person, Workspace } from '@/types/model'
import { demo, supabase, orgId } from '@/lib/supabase'
import { mutation } from '@/lib/mutation'

async function rows(table:Table,org:string) {
  const all:unknown[]=[]
  // Count the actual rows, even when PostgREST caps the response below the requested size.
  for(;;) {
    let query=supabase!.from('ccb_'+table).select('*',{count:'exact'}).eq('org_id',org)
    if(table==='audit') query=query.order('created_at',{ascending:false})
    const {data,error,count}=await query.order('id').range(all.length,all.length+199)
    if(error) throw error
    all.push(...data)
    if(table==='audit'||!data.length||count===null||all.length>=count) return all
  }
}

async function load(user:string):Promise<Workspace> {
  if(import.meta.env.DEV&&demo) return (await import('@/lib/demo')).readDemo(user)
  let peopleQuery=supabase!.from('ccb_people').select('*').eq('user_id',user).eq('active',true)
  if(orgId) peopleQuery=peopleQuery.eq('org_id',orgId)
  const {data:me,error}=await peopleQuery.single<Person>()
  if(error && error.code !== 'PGRST116') throw error
  if(!me) throw Error('Conta sem vínculo ativo ou congregação não definida. Procure o responsável.')
  const {data:org,error:orgError}=await supabase!.from('ccb_orgs').select('name').eq('id',me.org_id).single()
  if(orgError) throw orgError
  const entries=await Promise.all(tableKeys.map(async t=>[t, t==='audit'&&!me.admin ? [] : await rows(t,me.org_id)]))
  return {me,org:org.name,data:Object.fromEntries(entries) as Data}
}
async function write(user:string,c:Command) {
  const op=mutation(c)
  if(import.meta.env.DEV&&demo) return (await import('@/lib/demo')).writeDemo(user,op)
  const table=supabase!.from('ccb_'+op.table)
  const query=op.kind==='insert'?table.insert(op.payload):op.kind==='upsert'?
    table.upsert(op.payload,{onConflict:op.conflict}):
    table.update(op.payload).eq('org_id',c.row.org_id).eq('id',op.id)
  if(op.kind==='update'&&op.version) query.eq('updated_at',op.version)
  const {error}=await query.select('id').single()
  if(error) throw error
}
export function useWorkspace(user:string){
  const client=useQueryClient()
  const [busy,setBusy]=useState(false)
  const lock=useRef(false)
  const query=useQuery({queryKey:['workspace',user],queryFn:()=>load(user),refetchInterval:60000})
  async function save(command:Command,message='Alteração salva'){
    if(lock.current) return false
    setBusy(true);lock.current=true
    try {
      await write(user,command)
      await client.invalidateQueries({queryKey:['workspace',user]})
      toast.success(message)
      return true
    } catch(err) {
      const code=typeof err==='object'&&err&&'code'in err ? err.code : ''
      toast.error(code==='23505'?'Já existe um registro com estes dados. Confira antes de reenviar.':
        'Não foi possível confirmar a gravação. Verifique a conexão, os dados e as permissões. Atualize antes de tentar de novo.')
      await query.refetch()
      return false
    } finally {lock.current=false;setBusy(false)}
  }
  return {query,busy,save}
}
