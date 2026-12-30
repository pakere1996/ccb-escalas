import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const org = id(100), other = id(200), team = 'organistas'
const member = n => id(1000+n)
const month = '2099-03-01'
const first = '2099-03-08', last = '2099-03-10'
const dow = d => new Date(d+'T12:00:00Z').getUTCDay()
const service = 'Ensaio de cordas'
const post = 'Meia hora'
const profile = n => ({
  membership_id:member(n),id:id(600+n),mainRole:'role1',joined:'2020-01-01',
  active:true,posts:['custom1'],week:Array.from({length:7},()=>[0,1,2]),
  start:'',end:'',limit:1,solo:true,skipFirst:false,skipLast:false,
})
function settings() {
  return {
    setup:{
      team,profiles:[profile(2),profile(3)],
      roles:[{name:'Música',active:true,id:'role1',posts:[
        {name:'Organista',active:true,id:'base-organistas-0'},
        {name:post,active:true,id:'custom1'},
      ]}],
      schedule:[{id:'a',service,weekday:0,ordinal:-1,time:'17:00',active:true,
        start:'',end:'',interval:1,excluded:[],posts:[{postId:'custom1',count:1}]}],
    },
    access:{
      team,custom:[service,'Reunião administrativa'],inactive:['Reunião administrativa'],
      members:[2,3].map(n=>({membership_id:member(n),services:[service]})),
    },
  }
}
const assignment = (n, date, shift='night') => ({membership_id:member(n),date,shift,service,post})
async function prepare(db) {
  await db.exec(`
    create schema auth;
    create table auth.users(id uuid primary key);
    create role authenticated;
    create role anon;
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid
    $$;
    grant usage on schema auth to authenticated;
  `)
  for (const file of ['20261229000100_ccb_etapa1','20261230000100_ccb_trocas','20261230000200_ccb_integracao']) {
    await db.exec(readFileSync(new URL('../migrations/'+file+'.sql',import.meta.url),'utf8'))
  }
  await db.query("insert into ccb_orgs values ($1,'Local A'), ($2,'Local B')",[org,other])
  for(let n=1;n<=12;n++){
    const common=n===5?other:org
    await db.query('insert into auth.users values ($1)',[id(n)])
    await db.query('insert into ccb_people(id,org_id,user_id,name,admin,active) values ($1,$2,$3,$4,$5,$6)',
      [id(500+n),common,id(n),'Integrante '+n,[1,5,6].includes(n),n!==6])
    if(n===7) {
      await db.query("insert into ccb_grades(id,org_id,person_id,grade) values ($1,$2,$3,'ministerio')",[id(700),common,id(500+n)])
    } else if(n!==1&&n!==6) {
      await db.query("insert into ccb_memberships(id,org_id,person_id,team,manager,starts_on) values ($1,$2,$3,$4,$5,'2020-01-01')",
        [member(n),common,id(500+n),n===4?'som':n>=8?'porteiros':team,n===2])
    }
  }
}

// Banco transitório, com a mesma separação de funções e políticas da aplicação.
test('integração da configuração coletiva, catálogo, publicação e trocas',async t=>{
  const db=new PGlite()
  t.after(()=>db.close())
  await prepare(db)
  const sql=(user,stmt,params=[])=>db.transaction(async tx=>{
    await tx.exec('set local role '+(user?'authenticated':'anon'))
    if(user)await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id(user)])
    return (await tx.query(stmt,params)).rows[0]?.result
  })
  const config=(user=1,action='read',input={},scope=team,place=org)=>
    sql(user,'select ccb_team_config($1,$2,$3,$4) result',[place,scope,action,JSON.stringify(input)])
  const catalog=(user,place=org)=>sql(user,'select ccb_service_catalog($1) result',[place])
  const snapshot=(slots,scope=team)=>sql(1,`
    insert into ccb_snapshots(org_id,team,month,version,assignments) values ($1,$2,$3,'r1',$4)
    on conflict(org_id,team,month) do update set assignments=excluded.assignments
    returning jsonb_build_object('snapshot_id',id,'updated_at',updated_at) result
  `,[org,scope,month,JSON.stringify(slots)])
  const exchange=(user,action='read',input={})=>sql(user,'select ccb_exchange($1,$2,$3,$4,$5) result',
    [org,team,month,action,JSON.stringify(input)])
  let revision=null
  const save=async data=>{
    const result=await config(1,'save',{...data,revision})
    assert.ok(result.revision)
    assert.notEqual(result.revision,revision)
    revision=result.revision
    return result
  }

  await t.test('corrigir a comum compara o nome anterior e preserva todos os acessos',async()=>{
    const rename=(user,input={},place=org)=>sql(user,"select ccb_common($1,'rename',$2) result",[
      place,JSON.stringify({before:'Local A',name:'Local corrigido',...input}),
    ])
    for(const user of [0,2,5,6,7])await assert.rejects(rename(user))
    await assert.rejects(rename(1,{before:'Local B'},other))
    await assert.rejects(rename(1,{name:'   '}))
    await assert.rejects(rename(1,{admin:true}))
    await assert.rejects(sql(1,"update ccb_orgs set name='Local B'"))
    assert.deepEqual(await rename(1),{id:org,name:'Local corrigido'})
    await assert.rejects(rename(1),/mudou/)
    assert.equal(await sql(5,'select name result from ccb_orgs where id=$1',[other]),'Local B')
  })

  await t.test('a configuração é privada e a revisão é obrigatória',async()=>{
    assert.deepEqual(await config(),{revision:null,setup:null,access:null})
    for(const user of [0,2,3,4,5,6,7]){
      await assert.rejects(config(user))
      await assert.rejects(config(user,'save',{...settings(),revision:null}))
    }
    await assert.rejects(config(1,'read',{},team,other))
    await assert.rejects(config(1,'save',settings()))
    await assert.rejects(sql(1,'select * from ccb_private.team_configs'))
    await assert.rejects(sql(2,`select ccb_private.check_roster($1,$2,'[]')`,[org,team]))
    await assert.rejects(catalog(0))
    await assert.rejects(catalog(1,other))
    await assert.rejects(snapshot([assignment(2,first)]))
    const result=await save(settings())
    assert.deepEqual(await config(),result)
    await assert.rejects(config(1,'save',{...settings(),revision:null}),/Revisão/)
    assert.deepEqual(await catalog(2),{som:[],porta:[],porteiros:[],organistas:[service]})
    assert.deepEqual((await catalog(4)).organistas,[])
    assert.deepEqual((await catalog(7)).organistas,[service])
    const audit=await sql(1,"select changes result from ccb_audit where entity='ccb_team_configs'")
    assert.deepEqual(audit,{after:{revision,team}})
  })

  await t.test('sem privilégios embutidos, cadastros cruzados ou referências inválidas',async()=>{
    for(const change of [
      ({setup:s})=>s.team='som',
      ({setup:s})=>s.profiles[0].admin=true,
      ({setup:s})=>s.profiles[0].name='Cadastro',
      ({setup:s})=>s.profiles[0].membership_id=member(4),
      ({setup:s})=>s.profiles[0].membership_id=member(5),
      ({setup:s})=>s.profiles[0].mainRole='fora',
      ({setup:s})=>s.profiles[0].week[1]=[3],
      ({setup:s})=>s.profiles[0].limit=-1,
      ({setup:s})=>s.profiles[0].joined='2099-02-31',
      ({setup:s})=>s.schedule[0].posts[0].postId='desconhecido',
      ({setup:s})=>s.schedule[0].service='Não existe',
      ({setup:s})=>s.roles[0].posts[0].id='custom1',
      ({access:a})=>a.members[0].membership_id=member(4),
      ({access:a})=>a.members[0].membership_id=member(5),
      ({access:a})=>a.members[0].services=['Inexistente'],
      ({access:a})=>a.custom.push('RJM'),
      ({access:a})=>a.inactive.push('Culto'),
    ]){
      const data=settings()
      change(data)
      await assert.rejects(config(1,'save',{...data,revision}))
    }
    assert.equal((await config()).revision,revision)
  })

  await t.test('ordem dos porteiros contém apenas vínculos da própria equipe',async()=>{
    const order=[8,9,10,11].map(member)
    const cycle={order,last:2,fixed:member(12)}
    const gate={month:'2098-12',cycles:{0:cycle,1:{order,last:3},4:cycle},pairs:[order.slice(0,2)],lastPair:1,pairForMeeting:false}
    const scope='porteiros'
    const data={revision:null,setup:{team:scope,profiles:[],roles:[],schedule:null,gate},access:{team:scope,custom:[],members:[]}}
    const result=await config(1,'save',data,scope)
    assert.deepEqual(result.setup.gate,gate)
    gate.pairs[0][1]=member(3)
    await assert.rejects(config(1,'save',{...data,revision:result.revision},scope))
    await assert.rejects(config(1,'save',{...settings(),setup:{...settings().setup,gate},revision}))
  })

  await t.test('o catálogo é validado em extras, restrições e referências',async()=>{
    const report=teams=>sql(7,`
      insert into ccb_reports(org_id,person_id,grade_id,grade,date,service,teams,teams_known,status)
      values ($1,$2,$3,'ministerio',$4,$5,$6,true,'approved')
    `,[org,id(507),id(700),first,service,teams])
    const block=(n,type)=>sql(n,`
      insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,service,shift) values ($1,$2,$3,$3,$4,'morning')
    `,[org,member(n),last,type])
    await assert.rejects(report([team,'som']))
    await report([team])
    await assert.rejects(block(4,service))
    await assert.rejects(block(2,'Reunião administrativa'))
    await block(2,service)
    await assert.rejects(snapshot([{...assignment(4,first),post:'Oficial'}],'som'))
    await assert.rejects(snapshot([{...assignment(2,first),post:'Organista'}]))
    await assert.rejects(snapshot([{...assignment(2,first),service:'Culto'}]))
    await assert.rejects(snapshot([assignment(2,first),assignment(2,last)]))
    await snapshot([{...assignment(4,first),post:'Oficial',service:'Culto'}],'som')
  })

  await t.test('o histórico impede excluir serviço em uso sem impedir o arquivamento',async()=>{
    const data=settings()
    data.access.members=[]
    data.access.custom=[]
    data.access.inactive=[]
    data.setup.schedule=[]
    await assert.rejects(save(data),/Tipo em uso/)
  })

  await t.test('turno indefinido exige disponibilidade integral e reavalia bloqueios na troca',async()=>{
    const slot=(n,d)=>assignment(n,'2099-04-'+d,'all')
    const rows=[slot(2,'17'),slot(3,'21')]
    const saveSlots=()=>sql(1,`
      insert into ccb_snapshots(org_id,team,month,version,assignments) values ($1,$2,'2099-04-01','r1',$3)
      returning jsonb_build_object('snapshot_id',id,'updated_at',updated_at) result
    `,[org,team,JSON.stringify(rows)])
    const data=settings()
    data.setup.profiles[0].week[dow(rows[0].date)]=[1,2]
    await save(data)
    await assert.rejects(saveSlots(),/habilitações/)
    await save(settings())
    const input=await saveSlots()
    const action=(n,op,payload)=>sql(n,"select ccb_exchange($1,$2,'2099-04-01',$3,$4) result",
      [org,team,op,JSON.stringify(payload)])
    const pub=await action(1,'publish',input)
    const offer={revision:pub.revision,from_slot:pub.slots[0].id,to_slot:pub.slots[1].id}
    const restricted=settings()
    restricted.setup.profiles[0].week[dow(rows[1].date)]=[0,1]
    await save(restricted)
    await assert.rejects(action(2,'offer',offer),/habilitações/)
    await save(settings())
    const pending=(await action(2,'offer',offer)).requests[0]
    await sql(3,`
      insert into ccb_blocks(org_id,membership_id,starts_on,ends_on,shift) values ($1,$2,$3,$3,'night')
    `,[org,member(3),rows[0].date])
    await assert.rejects(action(3,'accept',{revision:pub.revision,id:pending.id}),/Troca indisponível/)
  })

  await t.test('a Porta mantém o máximo de quatro quando o limite adicional é zero',async()=>{
    await sql(1,`
      insert into ccb_memberships(id,org_id,person_id,team,starts_on) values ($1,$2,$3,'porta','2020-01-01')
    `,[member(14),org,id(504)])
    const data=settings()
    data.setup.team=data.access.team='porta'
    data.setup.profiles=[{...profile(14),limit:0}]
    data.access.members=[{membership_id:member(14),services:[service]}]
    await config(1,'save',{...data,revision:null},'porta')
    const slots=[10,11,12,13,14].map(day=>assignment(14,'2099-03-'+day))
    await snapshot(slots.slice(0,4),'porta')
    await assert.rejects(snapshot(slots,'porta'),/habilitações/)
  })

  await t.test('revalidação ao publicar, ao propor e ao aceitar a troca nos dois sentidos',async()=>{
    const rows=[assignment(2,first),assignment(3,last)]
    const source=await snapshot(rows)
    const changed=settings()
    changed.setup.profiles[0].week[dow(first)]=[0,1]
    await save(changed)
    await assert.rejects(exchange(1,'publish',source),/habilitações/)
    assert.deepEqual((await exchange(2)).slots,[])
    await save(settings())
    const agenda=await exchange(1,'publish',source)
    const offer={revision:agenda.revision,from_slot:agenda.slots[0].id,to_slot:agenda.slots[1].id}
    const send=()=>exchange(2,'offer',offer)
    const blocked=settings()
    blocked.setup.profiles[0].week[dow(last)]=[0]
    await save(blocked)
    await assert.rejects(send(),/habilitações/)
    await save(settings())
    const pending=(await send()).requests[0]
    const accept=()=>exchange(3,'accept',{id:pending.id,revision:agenda.revision})
    for(const change of [
      ({setup:s})=>s.profiles[1].week[dow(first)]=[],
      ({setup:s})=>s.profiles[0].week[dow(last)]=[1],
      ({setup:s})=>s.profiles[1].posts=[],
      ({setup:s})=>s.profiles[0].solo=false,
      ({setup:s})=>s.profiles[1].joined=last,
      ({setup:s})=>s.roles[0].active=false,
      ({access:a})=>a.members[0].services=[],
      ({access:a})=>a.members[1].services=[],
      ({access:a})=>a.inactive.push(service),
    ]){
      const data=settings()
      change(data)
      await save(data)
      await assert.rejects(accept(),/habilitações/)
      assert.equal((await exchange(2)).slots[0].mine,true)
    }
    await save(settings())
    const accepted=await accept()
    assert.equal(accepted.requests[0].status,'accepted')
    assert.equal(accepted.slots[0].mine,true)
  })

  await t.test('os acessos são revistos após mudança de vínculo e conta',async()=>{
    await sql(1,"update ccb_memberships set starts_on='2000-01-01',ends_on='2001-01-01' where id=$1",[member(2)])
    assert.deepEqual((await catalog(2)).organistas,[])
    await assert.rejects(exchange(2))
    await sql(1,'update ccb_people set active=false where id=$1',[id(503)])
    await assert.rejects(catalog(3))
    await assert.rejects(exchange(3))
    assert.deepEqual((await catalog(7)).organistas,[service])
    await sql(1,'update ccb_grades set active=false where id=$1',[id(700)])
    assert.deepEqual((await catalog(7)).organistas,[])
    assert.equal((await config()).revision,revision)
  })
})
