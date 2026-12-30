import { createContext, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { tableKeys, type Table } from '@/types/database'
import type { Command, Data, Person, Workspace } from '@/types/model'
import { demo, supabase, orgId } from '@/lib/supabase'
import { mutation } from '@/lib/mutation'
import { ConnectionFailure, deliver, responseError } from '@/lib/delivery'

class MissingAccount extends Error {}

async function withTimeout<T>(request: (signal: AbortSignal) => Promise<T>) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 25000)
  try {
    return await request(controller.signal)
  } catch (err) {
    if (controller.signal.aborted || (err instanceof TypeError && /fetch|network|load failed/i.test(err.message))) {
      throw new ConnectionFailure()
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

async function rows(table:Table,org:string,signal:AbortSignal) {
  const all:unknown[]=[]
  // Count the actual rows, even when PostgREST caps the response below the requested size.
  for(;;) {
    let query=supabase!.from('ccb_'+table).select('*',{count:'exact'}).eq('org_id',org)
    if(table==='audit') query=query.order('created_at',{ascending:false})
    const {data,error,count,status}=await query.order('id').range(all.length,all.length+199).abortSignal(signal)
    if(error) throw responseError(error,status)
    all.push(...data)
    if(table==='audit'||!data.length||count===null||all.length>=count) return all
  }
}

async function load(user:string,signal:AbortSignal, previous?:Person):Promise<Workspace> {
  if((import.meta.env.DEV || import.meta.env.MODE==='teste-celular') && demo) return (await import('@/lib/demo')).readDemo(user)
  let peopleQuery=supabase!.from('ccb_people').select('*').eq('user_id',user).eq('active',true)
  if(orgId) peopleQuery=peopleQuery.eq('org_id',orgId)
  const {data:me,error,status}=await peopleQuery.abortSignal(signal).single<Person>()
  if(error && error.code !== 'PGRST116') throw responseError(error,status)
  if(!me) throw new MissingAccount('Conta sem vínculo ativo ou congregação não definida. Procure o responsável.')
  // Do not retain the previous dashboard if identity changed during a partial refresh.
  if (previous && (previous.id !== me.id || previous.org_id !== me.org_id || (previous.admin && !me.admin))) {
    throw new MissingAccount('Seu acesso mudou. Toque em tentar novamente para abrir o painel atualizado.')
  }
  const {data:org,error:orgError,status:orgStatus}=await supabase!.from('ccb_orgs').select('name').eq('id',me.org_id).abortSignal(signal).single()
  if(orgError) throw responseError(orgError,orgStatus)
  const entries=await Promise.all(tableKeys.map(async t=>[t, t==='audit'&&!me.admin ? [] : await rows(t,me.org_id,signal)]))
  return {me,org:org.name,data:Object.fromEntries(entries) as Data}
}
async function write(user:string,c:Command,signal:AbortSignal) {
  const op=mutation(c)
  if((import.meta.env.DEV || import.meta.env.MODE==='teste-celular') && demo) return (await import('@/lib/demo')).writeDemo(user,op)
  const table=supabase!.from('ccb_'+op.table)
  const query=op.kind==='insert'?table.insert(op.payload):op.kind==='upsert'?
    table.upsert(op.payload,{onConflict:op.conflict}):
    table.update(op.payload).eq('org_id',c.row.org_id).eq('id',op.id)
  if(op.kind==='update'&&op.version) query.eq('updated_at',op.version)
  if (op.kind === 'update' && op.expected) {
    for (const [field, value] of Object.entries(op.expected)) {
      if (value === null) query.is(field, null)
      else query.eq(field, value)
    }
  }
  const {error,status}=await query.abortSignal(signal).select('id').single()
  if(error) throw responseError(error,status)
}

function trackConnection(change: () => void) {
  window.addEventListener('online', change)
  window.addEventListener('offline', change)
  return () => {
    window.removeEventListener('online', change)
    window.removeEventListener('offline', change)
  }
}

type Simulation = 'normal' | 'slow' | 'offline' | 'before' | 'after'
const laboratory = import.meta.env.DEV && demo && new URLSearchParams(window.location.search).get('teste') === 'rede'

export function useWorkspace(user: string) {
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const [simulation, simulate] = useState<Simulation>('normal')
  const lock = useRef(false)
  const online = useSyncExternalStore(trackConnection, () => navigator.onLine !== false, () => true)
  const offline = demo ? simulation === 'offline' : !online
  const query = useQuery({
    queryKey: ['workspace', user],
    retry: false, networkMode: 'always', refetchInterval: 60000, refetchOnReconnect: true,
    queryFn: async ({ client, queryKey }) => {
      if (offline) throw new ConnectionFailure()
      try {
        const previous = client.getQueryData<Workspace | { problem: string }>(queryKey)
        return await withTimeout(signal => load(user, signal, previous && 'me' in previous ? previous.me : undefined))
      } catch (error) {
        if (error instanceof ConnectionFailure) throw error
        // Replace private cached data on denied access, including on later network failures.
        return { problem: error instanceof MissingAccount ? error.message :
          'Não foi possível abrir a agenda. Confira seu acesso ou procure o responsável.' }
      }
    },
  })
  const { refetch } = query
  const wasOffline = useRef(offline)
  useEffect(() => {
    if (wasOffline.current !== offline) {
      setFailure('')
      wasOffline.current = offline
      void refetch()
    }
  }, [offline, refetch])

  const workspace = query.data && 'me' in query.data ? query.data : undefined
  const problem = query.data && 'problem' in query.data ? query.data.problem :
    query.isError ? 'Não foi possível carregar a agenda. Verifique sua conexão.' : ''
  const stale = offline || query.isError
  const connection = {
    busy, stale, offline, failure, setFailure, refreshing: query.isFetching, refetch,
    laboratory, simulation, simulate,
  }

  async function save(command: Command, message = 'Alteração salva.') {
    if (lock.current || !workspace || command.row.org_id !== workspace.me.org_id) return false
    lock.current = true
    setBusy(true)
    setFailure('')
    try {
      const result = await deliver({
        current: workspace.data, command, ready: !stale,
        send: async () => {
          if (import.meta.env.DEV && laboratory && simulation === 'slow') {
            await new Promise(resolve => setTimeout(resolve, 3000))
          }
          if (import.meta.env.DEV && laboratory && simulation === 'before') {
            simulate('normal')
            throw new ConnectionFailure()
          }
          await withTimeout(signal => write(user, command, signal))
          if (import.meta.env.DEV && laboratory && simulation === 'after') {
            simulate('normal')
            throw new ConnectionFailure()
          }
        },
        refresh: async () => {
          const next = await refetch()
          if (next.isSuccess && 'me' in next.data && next.data.me.id === workspace.me.id &&
            next.data.me.org_id === workspace.me.org_id) return next.data.data
        },
      })
      if (result.saved) toast.success(result.message ?? message)
      else setFailure(result.message ?? 'Confira os dados e tente novamente.')
      return result.saved
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return { workspace, problem, busy, save, connection }
}

export const ConnectionContext = createContext<ReturnType<typeof useWorkspace>['connection'] | null>(null)
