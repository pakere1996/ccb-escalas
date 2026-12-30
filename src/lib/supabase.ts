import { createClient } from '@supabase/supabase-js'
import { loopback, publicProject } from './publicProject'

// A separate, explicit Vite build. Neither a hostname nor a query string can enable it.
export const mobileDemo = import.meta.env.MODE === 'teste-celular'
export const demoAccount = mobileDemo ? 'demo-4' : 'demo-0'
const project = mobileDemo ? null : publicProject({
  VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
  VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  VITE_SUPABASE_ANON_KEY: import.meta.env.VITE_SUPABASE_ANON_KEY,
  VITE_CCB_ORG_ID: import.meta.env.VITE_CCB_ORG_ID,
})
export const orgId = project?.org
export const demo = mobileDemo || (import.meta.env.DEV && !project && typeof window !== 'undefined' && loopback(window.location.hostname))
export const supabase = project ? createClient(project.url, project.key, {
  auth: { storageKey: project.storageKey, flowType: 'pkce' },
}) : null
