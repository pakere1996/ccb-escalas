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
