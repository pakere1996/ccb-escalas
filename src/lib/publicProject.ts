type Settings = {
  VITE_SUPABASE_URL?: string
  VITE_SUPABASE_PUBLISHABLE_KEY?: string
  VITE_SUPABASE_ANON_KEY?: string
  VITE_CCB_ORG_ID?: string
}

export const loopback = (host: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(host)

// This is only a configuration check for the old public key format.
// The server authenticates users and enforces permissions.
function legacyAnon(value: string) {
  const parts = value.split('.')
  if (parts.length !== 3 || parts.some(part => !part)) return false
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'anon'
  } catch {
    return false
  }
}

export function publicProject(env: Settings, mode = 'production') {
  if (mode === 'teste-celular' || mode === 'painel-privado') {
    if (Object.entries(env).some(([name,value]) =>
      (name.startsWith('VITE_SUPABASE_') || name === 'VITE_CCB_ORG_ID') && String(value ?? '').trim())) {
      throw Error('Remova a configuração do Supabase antes de gerar o teste no celular.')
    }
    return null
  }
  const raw = env.VITE_SUPABASE_URL?.trim()
  const publicKey = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
  const legacy = env.VITE_SUPABASE_ANON_KEY?.trim()
  const org = env.VITE_CCB_ORG_ID?.trim()
  if (!raw && !publicKey && !legacy && !org) return null
  if (publicKey && legacy && publicKey !== legacy) throw Error('Configure apenas uma chave pública do Supabase.')
  const key = publicKey || legacy
  if (!key || !raw) throw Error('Informe a URL e a chave pública do mesmo projeto Supabase.')
  if (!/^sb_publishable_[a-zA-Z0-9_-]+$/.test(key) && !legacyAnon(key)) {
    throw Error('Chave de cliente inválida. Use somente uma chave publicável ou anon do Supabase.')
  }
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw Error('URL do projeto Supabase inválida.')
  }
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback(url.hostname)))
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw Error('Use a URL HTTPS da raiz do projeto Supabase ou o endereço de desenvolvimento local.')
  }
  if (org && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(org)) {
    throw Error('Confira o identificador da congregação em VITE_CCB_ORG_ID.')
  }
  return { url: url.origin, key, org, storageKey: 'ccb-escalas:auth:v2:' + url.origin + ':' + (org || 'default') }
}
