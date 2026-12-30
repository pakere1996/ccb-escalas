import { useContext, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { z } from 'zod'
import { ConnectionContext } from './useSupabase'
import { demo, supabase } from '@/lib/supabase'
import type { ScreenProps } from '@/types/model'

const teamSchema = z.enum(['som','porta','porteiros','organistas'])
const shiftSchema = z.enum(['morning','afternoon','night','all'])
const agendaSchema = z.object({
  revision: z.string().nullable(), version: z.string().nullable(), published_at: z.string().nullable(),
  next: z.object({
    id: z.string(), date: z.string(), team: teamSchema, post: z.string(), shift: shiftSchema, service: z.string(),
  }).nullable(),
  inbox: z.array(z.object({
    team: teamSchema, month: z.string(), count: z.number().int().positive(),
  })),
  extras: z.array(z.object({
    date: z.string(), service: z.string(), time: z.string().nullable(), location: z.string(),
  })),
  slots: z.array(z.object({
    id: z.string(), date: z.string(), shift: shiftSchema,
    service: z.string(), post: z.string(), name: z.string(), mine: z.boolean(),
  })),
  requests: z.array(z.object({
    id: z.string(), from_slot: z.string(), to_slot: z.string(), incoming: z.boolean(),
    status: z.enum(['pending','accepted','declined','cancelled','expired']),
  })),
})
type Action = 'read' | 'publish' | 'offer' | 'accept' | 'decline' | 'cancel'
type Input = Record<string, unknown>

export function useExchange({ me, team, month }: ScreenProps) {
  const connection = useContext(ConnectionContext)
  const client = useQueryClient()
  const key = ['exchange', me.org_id, me.id, team, month]
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const lock = useRef(false)
  async function request(action: Action, input: Input) {
    if ((import.meta.env.DEV || import.meta.env.MODE==='teste-celular') && demo) {
      const { exchangeDemo } = await import('@/lib/demo')
      return agendaSchema.parse(await exchangeDemo(me.user_id!, me.org_id, team, month, action, input))
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 25000)
    try {
      const { data, error } = await supabase!.rpc('ccb_exchange', {
        p_org: me.org_id, p_team: team, p_month: month, p_action: action, p_input: input,
      }).abortSignal(controller.signal)
      if (error) throw error
      return agendaSchema.parse(data)
    } finally {
      clearTimeout(timer)
    }
  }

  const query = useQuery({
    queryKey: key, queryFn: () => request('read', {}), gcTime: 0,
    retry: false, refetchInterval: 30000, networkMode: 'always',
    enabled: !busy && !connection?.stale,
  })

  async function reload() {
    if (connection?.stale || lock.current) return
    setMessage('')
    await query.refetch()
  }

  async function act(action: Exclude<Action, 'read'>, input: Input) {
    if (lock.current || connection?.stale || query.isError || !query.data) return false
    lock.current = true
    setBusy(true)
    setMessage('')
    try {
      await client.cancelQueries({ queryKey: key })
      const state = await request(action, input)
      client.setQueryData(key, state)
      return true
    } catch (error) {
      // Do not expose server details or retry a decision automatically.
      const code = typeof error === 'object' && error && 'code' in error ? error.code : ''
      const last = await query.refetch()
      setMessage(code === '42501' ? 'Você não tem mais permissão para esta ação.' :
        code === 'P0001' || code === '23505' || code === '40001'
          ? 'A operação foi bloqueada. Confira se os dias continuam disponíveis e se a escala ou a proposta mudou.'
          : last.isSuccess ? 'A resposta não chegou. Confira a escala e os pedidos atualizados antes de tentar de novo.'
            : 'Não foi possível confirmar a operação. Confira a escala ao reconectar.')
      return false
    } finally {
      lock.current = false
      setBusy(false)
    }
  }

  const blocked = connection?.stale || query.isError
  return {
    agenda: blocked ? undefined : query.data, busy, loading: query.isLoading, reload, act,
    error: blocked ? 'Não foi possível atualizar a escala. Verifique a conexão e o acesso à equipe.' : message,
  }
}
