// Used by the local demo and the isolated phone preview, without Supabase credentials.
// This database is destroyed on refresh. All accounts and assignments are fictitious.
import { PGlite, type Transaction } from '@electric-sql/pglite'
import integration from '../../supabase/migrations/20261230000200_ccb_integracao.sql?raw'
import exchangeMigration from '../../supabase/migrations/20261230000100_ccb_trocas.sql?raw'
import migration from '../../supabase/migrations/20261229000100_ccb_etapa1.sql?raw'
import { tableKeys } from '@/types/database'
import { type Assignment, type Data, type Workspace, originalTeams as teams } from '@/types/model'
import { addMonth } from './calendar'
import { monthOf } from './logic'
import { today } from './calendar'
import type { Mutation } from './mutation'

const names=['Ana Modelo','Caio Exemplo','Bia Teste','Luís Piloto','Rita Exemplo','Daniel Modelo','Eva Teste','Pedro Exemplo','Lia Exemplo']
const roles=['Administrador do aplicativo','Ministério','Administração','Gestor de Som','Integrante de Som','Porteiros','Irmãs da Porta','Integrante de Som','Organistas']
const key=(i:number)=>'00000000-0000-4000-8000-'+String(i+1).padStart(12,'0')
const org=key(500)
const person=(i:number)=>key(i+100)
const member=(i:number)=>key(i+200)
const grade=(i:number)=>key(i+300)
export const accounts=names.map((name,i)=>({
  id:'demo-'+i, name:name+' · '+roles[i],
  shortName:name.split(' ')[0]+' · '+(i===0?'Gestão do app':roles[i]),
}))

// Exercise the same publication and offer rules used by the application.
async function prepareMobileDemo(pg: PGlite, month: string) {
  const slot = (i: number, day: string, post: string): Assignment => ({
    membership_id: member(i), date: month.slice(0, 8) + day, post, shift: 'night', service: 'Culto extra',
  })
  const examples: Record<typeof teams[number], Assignment[]> = {
    som: [slot(4, '19', 'Oficial'), slot(7, '26', 'Oficial')],
    porta: [slot(6, '19', 'Principal')],
    porteiros: [slot(5, '19', 'Central')],
  }
  await pg.transaction(async tx => {
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [key(0)])
    for (const team of teams) {
      const source = await tx.query<{input: object}>(`
        insert into ccb_snapshots(org_id, team, month, version, assignments)
        values ($1, $2, $3, 'Exemplo parcial', $4)
        returning jsonb_build_object('snapshot_id', id, 'updated_at', updated_at) as input
      `, [org, team, month, JSON.stringify(examples[team])])
      await tx.query("select public.ccb_exchange($1,$2,$3,'publish',$4)", [
        org, team, month, JSON.stringify(source.rows[0].input),
      ])
    }
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [key(7)])
    const { rows } = await tx.query<{agenda: {revision: string; slots: {id: string; mine: boolean}[]}}>(
      "select public.ccb_exchange($1,'som',$2,'read','{}') as agenda", [org, month],
    )
    const { revision, slots } = rows[0].agenda
    await tx.query("select public.ccb_exchange($1,'som',$2,'offer',$3)", [org, month, JSON.stringify({
      revision, from_slot: slots.find(s => s.mine)?.id, to_slot: slots.find(s => !s.mine)?.id,
    })])
  })
}

async function start(){
  const pg=new PGlite()
  await pg.exec("create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; grant usage on schema auth to authenticated;")
  await pg.exec(migration)
  await pg.exec(exchangeMigration)
  await pg.exec(integration)
  await pg.query('insert into ccb_orgs values ($1,$2)',[org,'Jardim Presidente'])
  for(let i=0;i<names.length;i++){
    await pg.query('insert into auth.users values ($1)',[key(i)])
    await pg.query('insert into ccb_people (id,org_id,user_id,name,admin) values ($1,$2,$3,$4,$5)',[person(i),org,key(i),names[i],i===0])
    if (i===1||i===2) {
      await pg.query('insert into ccb_grades(id,org_id,person_id,grade) values ($1,$2,$3,$4)',[grade(i),org,person(i),i===1?'ministerio':'administracao'])
    } else {
      await pg.query("insert into ccb_memberships(id,org_id,person_id,team,manager,starts_on) values ($1,$2,$3,$4,$5,'2020-01-01')",[member(i),org,person(i),i===5?'porteiros':i===6?'porta':i===8?'organistas':'som',i===3])
    }
  }
  const month=addMonth(monthOf(today()),1)
  const date=(day:string)=>month.slice(0,8)+day
  await pg.query("insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,shift) values ($1,$2,$3,$4,'night')",[org,member(4),date('12'),date('14')])
  await pg.query("insert into ccb_confirmations(org_id,membership_id,month) values ($1,$2,$3)",[org,member(4),month])
  if (import.meta.env?.MODE === 'teste-celular') await prepareMobileDemo(pg, month)
  else await pg.query("insert into ccb_snapshots(org_id,team,month,version,assignments) values ($1,'som',$2,'Exemplo local',$3)",[org,month,JSON.stringify([
    {membership_id:member(4),service:'Culto',date:date('12'),post:'Oficial',shift:'night'},
    {membership_id:member(4),service:'Culto',date:date('19'),post:'Oficial',shift:'night'},
    {membership_id:member(7),service:'Culto',date:date('26'),post:'Oficial',shift:'night'},
  ])])
  for(const i of [1,2]){
    await pg.query("select set_config('request.jwt.claim.sub',$1,false)",[key(i)])
    await pg.query("insert into ccb_reports(org_id,grade_id,grade,person_id,date,time,service,location,teams,teams_known) values ($1,$2,$3,$4,$5,$6,$7,'Jardim Presidente',array['som'],true)",[org,grade(i),i===1?'ministerio':'administracao',person(i),date(i===1?'09':'22'),i===1?'14:00':null,i===1?'Reunião de encarregados':'Culto extra'])
  }
  return pg
}
let database: Promise<PGlite> | undefined
async function asUser<T>(account:string,work:(tx:Transaction)=>Promise<T>) {
  const i=accounts.findIndex(a=>a.id===account)
  if(i<0) throw new Error('Conta de teste inválida')
  const pg=await (database??=start())
  return pg.transaction(async tx=>{
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[key(i)])
    return work(tx)
  })
}
export const readDemo=(account:string):Promise<Workspace>=>asUser(account,async tx=>{
  const data={} as Data
  for(const t of tableKeys){
    const {rows}=await tx.query<{item:unknown}>('select to_jsonb(t) as item from ccb_'+t+' t order by '+(t==='audit'?'created_at desc limit 200':'id'))
    Object.assign(data,{[t]:rows.map(r=>r.item)})
  }
  const me=data.people.find(p=>p.user_id===key(accounts.findIndex(a=>a.id===account))&&p.active)
  if(!me) throw Error('Acesso inativo')
  return {data,me,org:(await tx.query<{name:string}>('select name from ccb_orgs where id=$1',[org])).rows[0].name}
})
export async function writeDemo(account:string,op:Mutation) {
  return asUser(account,async tx=>{
    const name='ccb_'+op.table
    const cols=Object.keys(op.payload)
    if(!tableKeys.includes(op.table)||cols.some(k=>!/^[a-z_]+$/.test(k))) throw Error('Operação inválida')
    const from='jsonb_populate_record(null::'+name+', $1::jsonb) as incoming'
    const values=cols.map(c=>'incoming.'+c).join(',')
    const args=[JSON.stringify(op.payload)]
    let sql:string
    if(op.kind==='update'){
      args.push(op.id)
      sql='update '+name+' as dest set ('+cols+') = row('+values+') from '+from+' where dest.id=$2'
      if (op.expected) {
        args.push(JSON.stringify(op.expected))
        sql += ' and to_jsonb(dest) @> $3::jsonb'
      }
      if(op.version){ args.push(op.version);sql+=' and dest.updated_at=$'+args.length }
    }else{
      sql='insert into '+name+' ('+cols+') select '+values+' from '+from
      if(op.kind==='upsert') sql+=' on conflict ('+op.conflict+') do update set '+cols.map(c=>c+'=excluded.'+c).join(',')
    }
    const result=await tx.query(sql+' returning 1 as saved',args)
    if(result.rows.length!==1) throw Object.assign(Error('Registro indisponível'), { code: 'PGRST116' })
  })
}

export async function configDemo(user:string, orgId:string, team:string, action:string, input:unknown){
  const account=accounts.find((_,i)=>key(i)===user)
  if(!account)throw Error('Conta de teste inválida')
  return asUser(account.id,async tx=>{
    const query=action==='catalog'? 'select public.ccb_service_catalog($1) as result'
      :action==='rename'?'select public.ccb_common($1,$2,$3) as result'
      :'select public.ccb_team_config($1,$2,$3,$4) as result'
    const params=action==='catalog'?[orgId]:action==='rename'?[orgId,action,JSON.stringify(input)]:[orgId,team,action,JSON.stringify(input)]
    return (await tx.query<{result:unknown}>(query,params)).rows[0].result
  })
}

export async function exchangeDemo(user: string, orgId: string, team: string, month: string,
  action: string, input: Record<string, unknown>) {
  const account = accounts.find((_, i) => key(i) === user)
  if (!account) throw new Error('Conta de teste inválida')
  return asUser(account.id, async tx => {
    const result = await tx.query<{ agenda: unknown }>(
      'select public.ccb_exchange($1::uuid,$2::text,$3::date,$4::text,$5::jsonb) as agenda',
      [orgId, team, month, action, JSON.stringify(input)],
    )
    return result.rows[0].agenda
  })
}
