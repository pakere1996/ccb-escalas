import type { PanelTeam } from '../types/draft.ts'
import type { ServiceAccess } from './serviceAccess.ts'

export type ServiceSettings = { value: ServiceAccess; etag: string | null }
const revision = (response: Response) => response.headers.get('X-CCB-Version') ?? response.headers.get('etag')
const url = (team: PanelTeam) => '/api/services/' + team

export async function readServices(team: PanelTeam, signal: AbortSignal): Promise<ServiceSettings> {
  const response = await fetch(url(team), { signal, cache: 'no-store' })
  if (response.status === 404) {
    const message = await response.json()
    if (message.error !== 'Arquivo não encontrado.') throw Error('Não foi possível localizar o cadastro.')
    return { value: { team, custom: [], members: [] }, etag: null }
  }
  const etag = revision(response)
  if (!response.ok || !etag) throw Error('Não foi possível consultar as habilitações.')
  const value = await response.json()
  if (value.team !== team || !Array.isArray(value.members) || !Array.isArray(value.custom)) {
    throw Error('O cadastro não corresponde à equipe.')
  }
  return { value, etag }
}

export async function writeServices(before: ServiceSettings, next: ServiceAccess): Promise<ServiceSettings> {
  if (next.team !== before.value.team) throw Error('Confira a equipe selecionada.')
  const retry = 'Não foi possível confirmar o salvamento. Confira a conexão e recarregue a equipe.'
  const response = await fetch(url(next.team), {
    method: 'PUT', headers: {
      'Content-Type': 'application/json', 'X-CCB-Editor': '1',
      ...(before.etag ? { 'If-Match': before.etag } : { 'If-None-Match': '*' }),
    }, body: JSON.stringify(next),
  }).catch(() => { throw Error(retry) })
  if (response.status === 412) throw Error('O cadastro mudou em outra tela. Recarregue a equipe antes de editar.')
  if (response.status === 400) throw Error('Confira se há nomes ou tipos de serviço repetidos.')
  const etag = revision(response)
  if (!response.ok || !etag || !(await response.json()).ok) throw Error(retry)
  return { value: next, etag }
}
