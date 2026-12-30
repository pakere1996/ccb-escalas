import type { Command, Data } from '../types/model.ts'
import { mutation } from './mutation.ts'

export class ConnectionFailure extends Error {}

export function responseError(error: { code?: string }, status: number) {
  // PostgREST represents network errors with HTTP status zero.
  if (status === 0 || status === 408 || status === 429 || status >= 500) {
    return new ConnectionFailure('Não foi possível consultar o servidor.')
  }
  return error
}

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((item, i) => sameValue(item, b[i]))
  }
  // A leitura de uma coluna jsonb pode devolver as chaves em outra ordem.
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => Object.prototype.hasOwnProperty.call(b, key) && sameValue(value, (b as Record<string, unknown>)[key]))
}

function clock(value: unknown) {
  return typeof value === 'string' && /^\d\d:\d\d$/.test(value) ? value + ':00' : value
}

// Compare the intended state only with a fresh, authorized read of the same record.
export function matchesChange(command: Command, data: Data) {
  const { table, row } = command
  if (command.table === 'confirmations') {
    const target = command.row
    return data.confirmations.some(c => c.org_id === target.org_id && c.membership_id === target.membership_id &&
      c.month === target.month && !c.needs_review && !!c.confirmed_at)
  }
  const record = data[table].find(r => r.id === row.id && r.org_id === row.org_id)
  if (!record) return false
  const fields: Record<string, unknown> = { ...record }
  return Object.entries(mutation(command).payload).every(([key, value]) =>
    key === 'time' ? clock(fields[key]) === clock(value) : sameValue(fields[key], value))
}

function failureCode(error: unknown) {
  return error && typeof error === 'object' && 'code' in error ? error.code : ''
}

type Delivery = {
  command: Command
  current: Data
  ready: boolean
  send: () => Promise<void>
  refresh: () => Promise<Data | undefined>
}
type Result = { saved: boolean; message?: string }
const conflict = 'O registro mudou. Feche esta janela e confira a versão atual antes de editar.'
const verified = 'Alteração já registrada. Os dados foram conferidos.'

export async function deliver({ command, current, ready, send, refresh }: Delivery): Promise<Result> {
  if (!ready) return { saved: false, message: 'Aguarde a atualização dos dados antes de salvar.' }
  // A lost response may have been resolved by a background refresh before a manual retry.
  if (matchesChange(command, current)) return { saved: true, message: verified }
  if (command.original) {
    const record = current[command.table].find(r => r.id === command.row.id && r.org_id === command.row.org_id)
    if (!sameValue(record, command.original)) return { saved: false, message: conflict }
  }
  if ('updated_at' in command.row) {
    const row = command.row
    const existing = current[command.table].find(item => item.id === row.id && item.org_id === row.org_id)
    if (command.create ? existing : !existing || !('updated_at' in existing) || existing.updated_at !== row.updated_at) {
      return { saved: false, message: conflict }
    }
  }

  let failed = false
  let cause: unknown
  try {
    await send()
  } catch (error) {
    failed = true
    cause = error
  }

  // A failed read must never turn a successful write into a request to submit again.
  const latest = await refresh().catch(() => undefined)
  if (!failed) {
    return latest ? { saved: true } : { saved: true, message: 'Gravação confirmada. A lista ainda precisa ser atualizada.' }
  }
  const code = failureCode(cause)
  if (cause instanceof ConnectionFailure || code === '23505' || code === 'PGRST116') {
    if (latest && matchesChange(command, latest)) return { saved: true, message: verified }
    if (code === '23505') return { saved: false, message: 'Já existe um registro com estes dados. Confira a lista.' }
    if (code === 'PGRST116') return { saved: false, message: conflict }
    return { saved: false, message: latest
      ? 'A alteração não foi localizada. Confira os dados e tente salvar novamente.'
      : 'Não foi possível confirmar a gravação. Atualize a lista e confira antes de tentar de novo.' }
  }
  return { saved: false, message: code === '42501'
    ? 'Você não tem permissão para fazer esta alteração.'
    : 'Não foi possível salvar. Confira os dados e suas permissões.' }
}
