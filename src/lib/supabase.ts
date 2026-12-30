import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_ANON_KEY
export const demo = import.meta.env.DEV && !url && !key && typeof window !== 'undefined' &&
  ['localhost','127.0.0.1','[::1]'].includes(window.location.hostname)
export const supabase = url && key ? createClient(url, key, {
  auth: { storageKey:'ccb-escalas:auth:v1', flowType:'pkce' }
}) : null
