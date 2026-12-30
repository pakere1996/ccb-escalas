import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { teams } from '../src/types/model.ts'
import { collectiveInput, decodeConfig, encodeConfig, fromSnapshot, teamLinks, toSnapshot } from '../src/lib/collective.ts'
import { profileFor } from '../src/lib/teamSetup.ts'
import { fixedRule } from '../src/lib/fixedSchedule.ts'
import { propose } from '../src/lib/autoRoster.ts'
import { mutation } from '../src/lib/mutation.ts'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0')
const org = id(100), month = '2099-03-01'
const admin = 1, ministry = 2, a = 3, b = 4
const person = n => id(100+n)
const date = day => month.slice(0,8) + String(day).padStart(2,'0')

test('fluxo coletivo das quatro equipes com geração, publicação, troca e remarcação no banco local',async t=>{
  const db = new PGlite()
  t.after(()=>db.close())
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key);
    create role authenticated;
    create role anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `)
  for (const file of ['20261229000100_ccb_etapa1','20261230000100_ccb_trocas','20261230000200_ccb_integracao']) {
    await db.exec(readFileSync(new URL('../supabase/migrations/'+file+'.sql',import.meta.url),'utf8'))
  }
  await db.query("insert into ccb_orgs values ($1,'Comum fictícia')",[org])
  for (const n of [admin,ministry,a,b]) {
    await db.query('insert into auth.users values ($1)',[id(n)])
    await db.query('insert into ccb_people(id,org_id,user_id,name,admin) values ($1,$2,$3,$4,$5)',
      [person(n),org,id(n),'Exemplo '+n,n===admin])
  }
  await db.query("insert into ccb_grades(id,org_id,person_id,grade) values ($1,$2,$3,'ministerio')",
    [id(200),org,person(ministry)])

  // The same two people have separate memberships. All application operations
  // below use authenticated actors, including the administrator reading the data.
  const sql = (actor,stmt,params=[]) => db.transaction(async tx=>{
    await tx.exec('set local role authenticated')
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id(actor)])
    return (await tx.query(stmt,params)).rows[0]?.result
  })
  const data = () => sql(admin,`select jsonb_build_object(
    'people',(select jsonb_agg(p) from ccb_people p),
    'memberships',(select jsonb_agg(m) from ccb_memberships m),
    'blocks',coalesce((select jsonb_agg(b) from ccb_blocks b),'[]'),
    'reports',coalesce((select jsonb_agg(r) from ccb_reports r),'[]'),
    'snapshots',coalesce((select jsonb_agg(s) from ccb_snapshots s),'[]')
  ) result`)

  for (const [i,team] of teams.entries()) {
    const first=date(i+1), second=date(i+15)
    const service='Reunião especial '+team, post='Apoio '+team
    const membership = n => id(300+i*10+n)
    for (const n of [a,b]) await sql(admin,`insert into ccb_memberships(id,org_id,person_id,team,starts_on)
      values ($1,$2,$3,$4,'2020-01-01')`,[membership(n),org,person(n),team])
    const config = (action='read',input={}) => sql(admin,'select ccb_team_config($1,$2,$3,$4) result',
      [org,team,action,JSON.stringify(input)])
    const agenda = (actor,action='read',input={}) => sql(actor,'select ccb_exchange($1,$2,$3,$4,$5) result',
      [org,team,month,action,JSON.stringify(input)])
    const links=teamLinks(await data(),org,team)
    const doc=decodeConfig(await config(),team,links)
    doc.setup.roles.push({id:'role',name:'Apoio',active:true,posts:[{id:'custom',name:post,active:true}]})
    doc.setup.profiles=links.map(l=>({...profileFor(doc.setup,l.name),posts:['custom'],limit:1}))
    doc.access.custom=[service]
    doc.access.members=links.map(l=>({name:l.name,services:[service]}))
    doc.setup.schedule=[1,3].map(ordinal=>({
      ...fixedRule('rule'+ordinal,service,new Date(first+'T12:00Z').getUTCDay(),'14:30',ordinal),
      posts:[{postId:'custom',count:1}],
    }))
    const saved=await config('save',encodeConfig(doc,links))
    const restored=decodeConfig(await config(),team,links)
    assert.deepEqual(restored,{...doc,revision:saved.revision},team)

    const block=(actor,n,day)=>sql(actor,`insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,shift,service)
      values ($1,$2,$3,$3,'afternoon',$4) returning id result`,[org,membership(n),day,service])
    const clear=(actor,key)=>sql(actor,'update ccb_blocks set cancelled=true where id=$1 returning cancelled result',[key])
    await assert.rejects(block(b,a,first))
    const absence=await block(a,a,first)
    const report=await sql(ministry,`insert into ccb_reports(org_id,grade_id,person_id,grade,date,time,service,teams,teams_known,status)
      values ($1,$2,$3,'ministerio',$4,'15:00',$5,$6,true,'approved') returning id result`,
    [org,id(200),person(ministry),date(i+22),service,[team]])
    const move=actor=>sql(actor,"update ccb_reports set date=$1,time='14:30' where id=$2 returning grade result",[first,report])
    assert.equal(await move(a),undefined)
    assert.equal(await move(ministry),'ministerio')

    // The rescheduled report coincides with a recurring slot and must not duplicate it.
    const state=await data()
    const c=collectiveInput(state,org,month,restored)
    assert.equal(c.roster.blocks.length,1,team)
    const {roster,vacancies}=propose(c.generation,c.previous,c.rules,true,c.access,c.setup)
    assert.equal(vacancies,0,team)
    const snapshot=toSnapshot(roster,month,state,org,restored)
    const {payload:s}=mutation({table:'snapshots',row:snapshot,create:true})
    assert.deepEqual(s.assignments,[b,a].map((n,j)=>({
      membership_id:membership(n),date:[first,second][j],service,post,shift:'afternoon',
    })),team)
    const publication=await sql(admin,`insert into ccb_snapshots(id,org_id,team,month,version,assignments,warnings)
      values ($1,$2,$3,$4,$5,$6,$7) returning jsonb_build_object('snapshot_id',id,'updated_at',updated_at) result`,
    [s.id,s.org_id,s.team,s.month,s.version,JSON.stringify(s.assignments),s.warnings])
    const published=await agenda(admin,'publish',publication)
    const view=await agenda(b)
    assert.deepEqual(view.extras,[{date:first,time:'14:30',service,location:''}])
    assert.deepEqual(view.slots.map(slot=>slot.mine),[true,false])
    const {revision}=published
    const offer={revision,from_slot:view.slots[0].id,to_slot:view.slots[1].id}
    await assert.rejects(agenda(b,'offer',offer),/Troca indisponível/)
    assert.equal(await clear(a,absence),true)
    const request=(await agenda(b,'offer',offer)).requests[0]
    const accept=()=>agenda(a,'accept',{revision,id:request.id})
    const later=await block(b,b,second)
    await assert.rejects(accept(),/Troca indisponível/)
    assert.equal((await agenda(a)).revision,revision)
    assert.equal(await clear(b,later),true)
    const accepted=await accept()
    assert.equal(accepted.requests[0].status,'accepted')
    assert.notEqual(accepted.revision,revision)
    assert.deepEqual(accepted.slots.map(slot=>slot.mine),[true,false])
    assert.deepEqual((await agenda(b)).slots.map(slot=>slot.mine),[false,true])
    await assert.rejects(accept())
    const original=(await data()).snapshots.find(row=>row.id===s.id)
    assert.deepEqual(original.assignments,s.assignments)
    assert.deepEqual(fromSnapshot(team,month,links,original).rows.map(r=>r.slots),roster.rows.map(r=>r.slots))
  }
})
