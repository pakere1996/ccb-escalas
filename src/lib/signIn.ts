import type { SupabaseClient } from '@supabase/supabase-js'

export async function signInByEmail(auth: SupabaseClient['auth'], email: string, code?: string) {
  const address = email.trim().toLowerCase()
  if (code === undefined) {
    const result = await auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } })
    if (result.error) throw result.error
    return
  }
  const token = code.trim()
  if (!/^[0-9]{6,10}$/.test(token)) throw Error('Confira o código recebido.')
  const result = await auth.verifyOtp({ email: address, token, type: 'email' })
  if (result.error) throw result.error
  if (!result.data.session) throw Error('Não foi possível iniciar a sessão.')
}
