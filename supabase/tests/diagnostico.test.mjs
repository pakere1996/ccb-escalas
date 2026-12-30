import { PGlite } from '@electric-sql/pglite'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8')
const sql = source('diagnostico.sql')
const migration = source('migrations/20261229000100_ccb_etapa1.sql')
const legacy = source('schema.sql')
  .replace('CREATE EXTENSION IF NOT EXISTS "uuid-ossp";','')
  .replaceAll('uuid_generate_v4()', 'gen_random_uuid()')

async function inspect(db) {
  await db.exec('begin read only')
  try {
    const { rows } = await db.query(sql)
    assert.equal(rows.length,1)
    return rows[0]
  } finally {
    await db.exec('rollback')
  }
}

test('Diagnóstico em leitura distingue ambiente novo, parcial, legado e primeira etapa', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const empty = await inspect(db)
  assert.equal(empty.cenario,'sem_tabelas_ccb')
  assert.equal(empty.auth_users,false)
  assert.equal(empty.papeis_supabase,false)
  assert.equal(empty.tabelas_dyad,0)
  assert.equal(empty.nomes_dyad,null)
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
    create table public.profiles(id uuid);
  `)
  const partial = await inspect(db)
  assert.equal(partial.cenario,'legado_parcial_ou_divergente')
  assert.deepEqual(partial.sem_rls,['profiles'])
  assert.equal(partial.gatilho_auth_legado,'ausente')
  await db.exec('alter table public.profiles rename to teste_anterior')
  await db.exec(legacy)
  await db.exec(`
    grant select on public.profiles to anon;
    grant update on public.events to authenticated;
    insert into auth.users values(gen_random_uuid(),'teste@example.invalid','{"full_name":"Teste Privado"}');
    alter policy "Users can view all profiles" on profiles rename to "Outra assinatura";
  `)
  const mismatched = await inspect(db)
  assert.equal(mismatched.tabelas_legado,7)
  assert.equal(mismatched.cenario,'legado_parcial_ou_divergente')
  assert.equal(mismatched.politica_perfis,false)
  assert.equal(mismatched.politica_disponibilidades,true)
  await db.exec('alter policy "Outra assinatura" on profiles rename to "Users can view all profiles"')
  const old = await inspect(db)
  assert.equal(old.cenario,'legado_reconhecido')
  assert.equal(old.gatilho_auth_legado,'ativo')
  assert.deepEqual(old.privilegios_anon,['profiles'])
  assert.deepEqual(old.privilegios_autenticado,['events'])
  assert.equal(old.politicas_divergentes,null)
  assert.equal(old.gatilhos_divergentes,null)
  assert.doesNotMatch(JSON.stringify(old), /Teste Privado|example.invalid|handle_new_user|Users can view/i)
  await db.exec(migration)
  const current = await inspect(db)
  assert.equal(current.cenario,'etapa_1_detectada')
  assert.equal(current.tabelas_etapa1,9)
  assert.equal(current.tabelas_legado,7)
  assert.equal(current.privilegios_anon,null)
  assert.equal(current.privilegios_autenticado.length,9)
  assert.equal(current.gatilho_auth_legado,'ativo')
  assert.deepEqual(await inspect(db),current)
  await db.exec(`
    alter table auth.users disable trigger on_auth_user_created;
    alter table public.ccb_blocks disable row level security;
    alter table public.ccb_snapshots rename column warnings to ressalvas;
    create policy extra on public.ccb_reports for select using (false);
    alter table public.ccb_confirmations disable trigger ccb_log;
  `)
  const changed = await inspect(db)
  assert.equal(changed.cenario,'etapa_1_parcial_ou_divergente')
  assert.equal(changed.gatilho_auth_legado,'desativado')
  assert.deepEqual(changed.sem_rls,['ccb_blocks'])
  assert.deepEqual(changed.colunas_faltando_etapa1,['ccb_snapshots'])
  assert.deepEqual(changed.politicas_divergentes,['ccb_reports'])
  assert.deepEqual(changed.gatilhos_divergentes,['ccb_confirmations'])
})

const dyad = [
  'voluntarios','funcoes','postos','comum_congregacao','comum_cargo','tipos_servico',
  'dias_servico','eventos','necessidades_evento','escalas','indisponibilidades','trocas',
  'regras_rodizio','notificacoes','avisos','datas_bloqueadas'
]

async function checkBlocked(db, before) {
  await assert.rejects(db.exec(migration), /Possível legado Dyad/)
  await db.exec('rollback')
  assert.deepEqual(await inspect(db), before)
}

test('Cada tabela pública do modelo Dyad interrompe a migração mesmo isolada', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create schema outro;
    create table outro.voluntarios (id integer);
    create table public.amostra (id integer);
  `)
  assert.equal((await inspect(db)).cenario, 'sem_tabelas_ccb')
  for (const name of dyad) {
    await db.exec(`alter table public.amostra rename to ${name}`)
    const partial = await inspect(db)
    assert.equal(partial.cenario, 'possivel_legado_dyad')
    assert.equal(partial.tabelas_dyad, 1)
    assert.deepEqual(partial.nomes_dyad, [name])
    assert.deepEqual(partial.sem_rls, [name])
    await checkBlocked(db, partial)
    await db.exec(`alter table public.${name} rename to amostra`)
  }
})

test('Em bases mistas o alerta Dyad prevalece e o bloqueio preserva os acessos', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
  `)
  await db.exec(legacy)
  await db.exec(dyad.map(name => `create table public.${name} (id integer);`).join('\n'))
  await db.exec(`
    alter table public.voluntarios enable row level security;
    grant select on public.profiles, public.escalas to anon;
    grant update(id) on public.eventos to authenticated;
    set role authenticated;
  `)
  const mixed = await inspect(db)
  await db.exec('reset role')
  assert.equal(mixed.cenario, 'possivel_legado_dyad')
  assert.equal(mixed.tabelas_legado, 7)
  assert.equal(mixed.tabelas_dyad, 16)
  assert.deepEqual(mixed.nomes_dyad, [...dyad].sort())
  assert.deepEqual(mixed.sem_rls, dyad.filter(name => name !== 'voluntarios').sort())
  assert.deepEqual(mixed.privilegios_anon, ['escalas','profiles'])
  assert.deepEqual(mixed.privilegios_autenticado, ['eventos'])
  assert.equal(mixed.politicas_divergentes, null)
  assert.equal(mixed.gatilhos_divergentes, null)
  assert.equal(mixed.colunas_faltando_etapa1, null)
  await checkBlocked(db, mixed)
  await db.exec('create schema outro')
  await db.exec(dyad.map(name => `alter table public.${name} set schema outro;`).join('\n'))
  await db.exec(migration)
  await db.exec('alter table outro.avisos set schema public')
  const current = await inspect(db)
  assert.equal(current.cenario, 'possivel_legado_dyad')
  assert.equal(current.tabelas_legado, 7)
  assert.equal(current.tabelas_etapa1, 9)
  assert.deepEqual(current.nomes_dyad, ['avisos'])
  await checkBlocked(db, current)
})
