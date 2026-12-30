import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { loopback, publicProject } from '../src/lib/publicProject.ts'
import { signInByEmail } from '../src/lib/signIn.ts'

const config = {
  VITE_SUPABASE_URL: 'https://teste.example.invalid/',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_apenas_simulacao',
}
const org = '00000000-0000-4000-8000-000000000010'

test('a demonstração de desenvolvimento reconhece somente os endereços locais', () => {
  assert.equal(publicProject({}), null)
  assert.ok(loopback('127.0.0.1') && loopback('localhost') && loopback('[::1]'))
  assert.equal(loopback('teste.example.invalid'), false)
  assert.throws(() => publicProject({ VITE_CCB_ORG_ID: org }), /URL/)
  assert.throws(() => publicProject({ VITE_SUPABASE_URL: config.VITE_SUPABASE_URL }), /chave/)
})

test('teste de celular rejeita toda configuração do projeto remoto sem exibir valores', () => {
  assert.equal(publicProject({}, 'teste-celular'), null)
  for (const env of [config, { VITE_CCB_ORG_ID: org }, { VITE_SUPABASE_ANON_KEY: 'exemplo' },
    { VITE_SUPABASE_OUTRA_CHAVE: 'exemplo' }]) {
    assert.throws(() => publicProject(env, 'teste-celular'),
      error => error.message.includes('teste no celular') && !error.message.includes('exemplo'))
  }
})

test('identifica a sessão por projeto e congregação mesmo no mesmo navegador', () => {
  const one = publicProject(config)
  assert.equal(one.url, 'https://teste.example.invalid')
  assert.equal(one.key, config.VITE_SUPABASE_PUBLISHABLE_KEY)
  assert.notEqual(one.storageKey, publicProject({ ...config, VITE_CCB_ORG_ID: org }).storageKey)
  assert.notEqual(one.storageKey, publicProject({ ...config, VITE_SUPABASE_URL: 'http://localhost:54321' }).storageKey)
  assert.ok(!one.storageKey.includes(one.key))
})

test('a configuração recusa credenciais de servidor e endereços impróprios sem imprimir o valor', () => {
  for (const value of ['sb_secret_nao_publicar', 'texto_invalido', 'x.' + btoa('{"role":"service_role"}') + '.exemplo']) {
    assert.throws(() => publicProject({ ...config, VITE_SUPABASE_PUBLISHABLE_KEY: value }),
      err => err.message.includes('Chave de cliente') && !err.message.includes(value))
  }
  for (const url of ['http://teste.example.invalid', 'https://a:b@teste.example.invalid', 'https://teste.example.invalid/auth', '??']) {
    assert.throws(() => publicProject({ ...config, VITE_SUPABASE_URL: url }), /URL/)
  }
  assert.throws(() => publicProject({ ...config, VITE_CCB_ORG_ID: 'nome' }), /congregação/)
})

test('aceita a variável anon anterior sem permitir duas chaves divergentes', () => {
  const legacy = 'exemplo.' + btoa('{"role":"anon"}') + '.exemplo'
  const settings = { VITE_SUPABASE_URL: config.VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY: legacy }
  assert.equal(publicProject(settings).key, legacy)
  assert.throws(() => publicProject({ ...config, ...settings }), /apenas uma/)
})

test('o SDK solicita código sem criar usuário, não envia código vazio e comunica rejeição', async () => {
  const { url, key, storageKey } = publicProject(config)
  const calls = []
  const api = createClient(url, key, {
    auth: { flowType: 'pkce', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey },
    global: { fetch: async (input, init) => {
      const path = new URL(input).pathname
      calls.push({ path, body: JSON.parse(init.body) })
      return path === '/auth/v1/otp' ? Response.json({}) : Response.json({message: 'Código de teste rejeitado'}, {status: 400})
    } },
  })
  const email = 'pessoa@example.invalid'
  await signInByEmail(api.auth, '  PESSOA@example.invalid  ')
  assert.equal(calls[0].path, '/auth/v1/otp')
  assert.equal(calls[0].body.email, email)
  assert.equal(calls[0].body.create_user, false)
  await assert.rejects(signInByEmail(api.auth, email, '  '), /Confira o código/)
  assert.equal(calls.length, 1)
  await assert.rejects(signInByEmail(api.auth, email, ' 123456 '), /Código de teste rejeitado/)
  assert.equal(calls[1].path, '/auth/v1/verify')
  assert.equal(calls[1].body.type, 'email')
  assert.equal(calls[1].body.token, '123456')
  assert.equal((await api.auth.getSession()).data.session, null)
})

test('o aplicativo só aceita a verificação concluída com uma sessão', async () => {
  const auth = { verifyOtp: async () => ({ data: { session: null }, error: null }) }
  await assert.rejects(signInByEmail(auth, 'pessoa@example.invalid', '123456'), /sessão/)
  auth.verifyOtp = async () => ({ data: { session: { user: { id: 'ficticio' } } }, error: null })
  await signInByEmail(auth, 'pessoa@example.invalid', '123456')
})
