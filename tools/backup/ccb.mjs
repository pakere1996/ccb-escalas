// A origem só é consultada. A única restauração aceita pelo utilitário é
// uma instância transitória e independente de PostgreSQL em memória.
import { spawnSync } from 'node:child_process'
import { createCipheriv,createDecipheriv,randomBytes,scrypt } from 'node:crypto'
import { open,readFile,unlink } from 'node:fs/promises'
import { isDeepStrictEqual,promisify } from 'node:util'
import { pathToFileURL } from 'node:url'
import { PGlite } from '@electric-sql/pglite'

const layout = {
  'public.ccb_orgs':'id name',
  'public.ccb_people':'id org_id user_id name admin active',
  'public.ccb_memberships':'id org_id person_id team manager starts_on ends_on',
  'public.ccb_grades':'id org_id person_id grade active',
  'public.ccb_blocks':'id org_id membership_id starts_on ends_on pattern weekdays excluded shift service uncertain cancelled updated_at',
  'public.ccb_confirmations':'id org_id membership_id month confirmed_at needs_review',
  'public.ccb_reports':'id org_id grade_id grade person_id date time service location teams teams_known details status updated_at',
  'public.ccb_snapshots':'id org_id team month version assignments warnings updated_at',
  'public.ccb_audit':'id org_id actor_id entity record_id action created_at changes',
  'ccb_private.team_configs':'id org_id team revision setup access',
  'ccb_private.publications':'id org_id team month snapshot_id snapshot_updated_at version published_at published_by revision',
  'ccb_private.published_slots':'id org_id publication_id membership_id date shift service post',
  'ccb_private.exchange_requests':'id org_id publication_id from_slot to_slot sender recipient requested_at status resolved_at resolved_by',
}
const tables=Object.keys(layout)
const version='ccb-coletivo/v1'
const limit=32*1024*1024
const header=Buffer.from('CCBDB001')
const saltLength=16, nonceLength=12, tagLength=16
const prefixLength=header.length+saltLength+nonceLength
const derive=promisify(scrypt)
const keyFor=(pass,salt)=>{
  if(!Buffer.isBuffer(pass)||pass.length<20||pass.length>1024||pass.includes(10)||pass.includes(13))
    throw Error('Use uma frase secreta de uma linha, entre 20 e 1.024 bytes.')
  return derive(pass,salt,32,{N:131072,r:8,p:1,maxmem:256*1024*1024})
}

// Os identificadores vêm exclusivamente do esquema fixo acima. Recusar
// leituras parciais por RLS e alterações de estrutura ainda não suportadas.
const checks=tables.map(name=>{
  const fields=layout[name].split(' ').map(f=>"'"+f+"'").join(',')
  return `if row_security_active('${name}') or not has_table_privilege('${name}','select')
      or (select count(*)<>count(*) filter(where attname=any(array[${fields}]))
        or count(*)<>${layout[name].split(' ').length} from pg_attribute
        where attrelid='${name}'::regclass and attnum>0 and not attisdropped) then
      raise exception 'Escopo ou estrutura incompatível.';
    end if;`
})
const projections=tables.map(name=>{
  const fields=layout[name].split(' ').map(f=>f==='user_id'?'null::uuid as user_id':'"'+f+'"').join(',')
  return `'${name}',(select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]'::jsonb)
    from (select ${fields} from ${name}) r)`
})
export const snapshotSql=`begin isolation level repeatable read read only;
set local search_path=pg_catalog;
set local time zone 'UTC';
set local datestyle='ISO, YMD';
set local statement_timeout='90s';
do $check$
begin
  if current_setting('transaction_read_only')<>'on' then raise exception 'Transação inválida.'; end if;
  ${checks.join('\n  ')}
end;
$check$;
select jsonb_build_object('format','${version}','tables',jsonb_build_object(
  ${projections.join(',\n  ')}
))::text as payload;
rollback;`

function exact(value,keys){
  return value && typeof value==='object' && !Array.isArray(value)
    && Object.keys(value).length===keys.length && keys.every(k=>Object.hasOwn(value,k))
}

function validate(payload){
  if(!Buffer.isBuffer(payload)||payload.length>limit)throw Error('Tamanho incompatível.')
  let doc
  try{doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(payload))}catch{throw Error('Conteúdo inválido.')}
  if(!exact(doc,['format','tables'])||doc.format!==version||!exact(doc.tables,tables))
    throw Error('Formato de cópia incompatível.')
  for(const name of tables){
    const rows=doc.tables[name]
    const fields=layout[name].split(' ')
    if(!Array.isArray(rows)||rows.some(row=>!exact(row,fields)||('user_id' in row && row.user_id!==null)))
      throw Error('Formato de registro incompatível.')
  }
  return doc.tables
}

export async function seal(payload,pass){
  validate(payload)
  const salt=randomBytes(saltLength),nonce=randomBytes(nonceLength)
  const prefix=Buffer.concat([header,salt,nonce])
  const key=await keyFor(pass,salt)
  try{
    const cipher=createCipheriv('aes-256-gcm',key,nonce,{authTagLength:tagLength})
    cipher.setAAD(prefix)
    return Buffer.concat([prefix,cipher.update(payload),cipher.final(),cipher.getAuthTag()])
  }finally{key.fill(0)}
}

async function unseal(file,pass){
  if(!Buffer.isBuffer(file)||file.length<=prefixLength+tagLength||file.length>limit+prefixLength+tagLength
    ||!file.subarray(0,header.length).equals(header))throw Error('Arquivo incompleto ou formato desconhecido.')
  const prefix=file.subarray(0,prefixLength)
  const key=await keyFor(pass,file.subarray(header.length,header.length+saltLength))
  let partial
  try{
    const cipher=createDecipheriv('aes-256-gcm',key,prefix.subarray(-nonceLength),{authTagLength:tagLength})
    cipher.setAAD(prefix)
    cipher.setAuthTag(file.subarray(-tagLength))
    partial=cipher.update(file.subarray(prefixLength,-tagLength))
    return Buffer.concat([partial,cipher.final()])
  }catch{throw Error('Autenticação da cópia falhou. Confira o arquivo e a frase secreta.')}
  finally{partial?.fill(0);key.fill(0)}
}

export async function isolatedDatabase(){
  const db=new PGlite()
  try{
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
      grant usage on schema auth to authenticated;
    `)
    for(const file of ['20261229000100_ccb_etapa1','20261230000100_ccb_trocas','20261230000200_ccb_integracao']){
      const path=new URL('../../supabase/migrations/'+file+'.sql',import.meta.url)
      await db.exec(await readFile(path,'utf8'))
    }
    return db
  }catch{await db.close();throw Error('Não foi possível preparar o banco em memória.')}
}

export async function captureLocal(db){
  const result=await db.exec(snapshotSql)
  return Buffer.from(result.find(r=>r.rows[0]?.payload)?.rows[0].payload??'')
}

export async function rehearse(file,pass){
  const payload=await unseal(file,pass)
  let db,restored
  try{
    const rows=validate(payload)
    db=await isolatedDatabase()
    await db.transaction(async tx=>{
      for(const name of tables){
        // Somente no banco recém-criado em memória. Manter chaves estrangeiras,
        // unicidade e checks. Evitar gerar novas datas e duplicar a auditoria.
        await tx.exec(`alter table ${name} disable trigger user`)
        // Preservar também números JSONB além da precisão do JavaScript.
        await tx.query(`insert into ${name} select * from jsonb_populate_recordset(
          null::${name},$1::jsonb->'tables'->$2::text)`,[payload.toString('utf8'),name])
        await tx.exec(`alter table ${name} enable trigger user`)
      }
    })
    restored=await captureLocal(db)
    if(!isDeepStrictEqual(validate(restored),rows)
      ||restored.toString('utf8')!==payload.toString('utf8').trim())throw Error()
    return {tables:tables.length,records:tables.reduce((n,name)=>n+rows[name].length,0)}
  }catch{throw Error('Falha na restauração em memória ou na comparação das 13 tabelas.')}
  finally{payload.fill(0);restored?.fill(0);await db?.close()}
}

// Usar um serviço libpq autorizado com senha fora do comando. Não encaminhar
// stderr do cliente, valores das linhas, credenciais, PGOPTIONS ou SQL de entrada.
function capturePostgres(){
  const service=process.env.PGSERVICE
  if(!service||!/^[a-zA-Z0-9_-]{1,80}$/.test(service))throw Error('Configure o serviço PostgreSQL.')
  const env={PGCLIENTENCODING:'UTF8',PGCONNECT_TIMEOUT:'12'}
  for(const name of ['PATH','SystemRoot','HOME','USERPROFILE','APPDATA','PGSERVICEFILE','PGPASSFILE','PGSSLROOTCERT'])
    if(process.env[name])env[name]=process.env[name]
  const r=spawnSync('psql',['-X','-qAtw','-v','ON_ERROR_STOP=1','-d','service='+service+' sslmode=verify-full'],{
    env,input:snapshotSql,timeout:120000,maxBuffer:limit+4096,windowsHide:true,
  })
  r.stderr?.fill(0)
  if(r.status!==0||r.error||!r.stdout?.length){
    r.stdout?.fill(0)
    throw Error('Falha de conexão, permissão, estrutura ou tamanho no PostgreSQL.')
  }
  return r.stdout
}

export async function saveNew(path,bytes){
  const file=await open(path,'wx',0o600)
  try{
    await file.writeFile(bytes)
    await file.sync()
  }catch{
    await file.close()
    await unlink(path).catch(()=>{})
    throw Error('Falha de gravação.')
  }
  await file.close()
}

async function readSecret(){
  if(process.stdin.isTTY)throw Error('Use entrada padrão protegida.')
  const chunks=[]
  let size=0
  for await(const chunk of process.stdin){
    size+=chunk.length
    if(size>1026)throw Error('Segredo muito longo.')
    chunks.push(chunk)
  }
  const pass=Buffer.concat(chunks)
  for(const chunk of chunks)chunk.fill(0)
  let end=pass.length
  if(pass[end-1]===10)end--
  if(pass[end-1]===13)end--
  return pass.subarray(0,end)
}

async function main(){
  const [mode,path,...extra]=process.argv.slice(2)
  if(!['criar','ensaiar'].includes(mode)||!path?.endsWith('.ccb')||extra.length){
    console.error('Uso: node tools/backup/ccb.mjs criar|ensaiar arquivo.ccb')
    process.exitCode=1
    return
  }
  const pass=await readSecret()
  let plain
  try{
    let bytes
    if(mode==='criar'){
      plain=capturePostgres()
      bytes=await seal(plain,pass)
      plain.fill(0)
    }else{
      const input=await open(path,'r')
      try{
        const stat=await input.stat()
        if(!stat.isFile()||stat.size>limit+prefixLength+tagLength)throw Error('Tamanho inválido.')
        bytes=await input.readFile()
      }finally{await input.close()}
    }
    const result=await rehearse(bytes,pass)
    if(mode==='criar')await saveNew(path,bytes)
    console.log((mode==='criar'?'Cópia cifrada criada e verificada.':'Restauração em memória conferida.'),
      result.tables+' tabelas e '+result.records+' registros.')
  }finally{pass.fill(0);plain?.fill(0)}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  main().catch(()=>{
    console.error('Operação não concluída. Confira a entrada protegida, o arquivo e os pré-requisitos em docs/backup.md.')
    process.exitCode=1
  })
}
