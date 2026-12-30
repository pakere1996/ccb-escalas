import { serviceLabel } from '@/lib/services'
import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { Empty } from '@/components/Shared'
import { isDate } from '@/lib/calendar'
import { fmt, label, patterns, shortDays, stamp } from '@/lib/logic'
import { grades, services, shifts, statusText, teamNames, type Audit, type ScreenProps } from '@/types/model'

const entities: Record<string, string> = {
  ccb_orgs:'Comum', ccb_team_configs:'Configuração da equipe',
  ccb_exchange: 'Escala e trocas', ccb_people: 'Cadastros', ccb_memberships: 'Vínculos de equipe', ccb_grades: 'Graus',
  ccb_blocks: 'Indisponibilidades', ccb_confirmations: 'Confirmações mensais',
  ccb_reports: 'Serviços extras', ccb_snapshots: 'Referências do Excel',
}

// Seleção explícita de campos. Nunca mostrar o JSON do banco ou campos novos por padrão.
const fields: Record<string, string> = {
  active: 'Ativo', admin: 'Administrador do aplicativo', linked: 'Conta vinculada',
  manager: 'Responsável pela equipe', team: 'Equipe', grade: 'Grau',
  starts_on: 'Início', ends_on: 'Fim', pattern: 'Repetição', weekdays: 'Dias da semana',
  excluded: 'Datas retiradas', shift: 'Turno', service: 'Serviço', uncertain: 'A confirmar',
  cancelled: 'Cancelada', month: 'Mês', confirmed_at: 'Confirmação', needs_review: 'Precisa de revisão',
  date: 'Data', time: 'Horário', teams: 'Equipes solicitadas', status: 'Situação',
  teams_known: 'Equipes definidas', version: 'Versão da planilha',
}

const lookup = (map: Record<string, string>, value: unknown) =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(map, value) ? map[value] : ''
const searchKey = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
const contactOrId = /@|\d{8}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}/i
const safeText = (value: unknown) => typeof value === 'string' && !contactOrId.test(value) ? value : ''

function display(field: string, value: unknown): string {
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (field === 'ends_on' && value === null) return 'Sem prazo'
  if (field === 'time' && value === null) return 'A confirmar'
  if (field === 'service' && value === null) return 'Todos os serviços'
  if (field === 'teams' && Array.isArray(value)) {
    return value.map(t => lookup(teamNames, t)).filter(Boolean).join(', ') || 'Nenhuma selecionada'
  }
  if (field === 'weekdays' && Array.isArray(value)) {
    return value.map(i => shortDays[i]).filter(Boolean).join(', ') || 'Nenhum'
  }
  if (field === 'excluded' && Array.isArray(value)) {
    return value.filter(d => typeof d === 'string' && isDate(d)).map(fmt).join(', ') || 'Nenhuma'
  }
  if (typeof value !== 'string') return '—'
  if (field === 'month' && isDate(value)) return label(value)
  if (field === 'confirmed_at' && Number.isFinite(Date.parse(value))) return stamp(value)
  if (field === 'time' && /^\d\d:\d\d$/.test(value)) return value
  if (field === 'service') return services.includes(value) ? serviceLabel(value) : 'Outro serviço'
  if (field === 'version') return safeText(value) || 'Versão registrada'
  if (isDate(value)) return fmt(value)
  const translations: Record<string, Record<string, string>> = {
    grade: grades, shift: shifts, team: teamNames, status: statusText, pattern: patterns,
  }
  return lookup(translations[field] ?? {}, value) || '—'
}

function changesOf(item: Audit) {
  const before = item.changes.before ?? {}
  const after = item.changes.after ?? {}
  return Object.keys(fields).filter(key => key in after &&
    JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map(key => ({
      key,
      previous: display(key, before[key]),
      next: display(key, after[key]),
    }))
}

function actionOf(item: Audit) {
  const a = item.changes.after ?? {}
  const b = item.changes.before ?? {}
  if (item.entity === 'ccb_exchange') return lookup({
    publish: 'Publicação', offer: 'Proposta de troca', accept: 'Troca aceita',
    decline: 'Troca recusada', cancel: 'Proposta retirada',
  }, item.action) || 'Escala e trocas'
  if (item.entity === 'ccb_snapshots') return 'Importação'
  if (item.entity === 'ccb_confirmations') return a.needs_review ? 'Revisão necessária' : 'Confirmação'
  if (item.entity === 'ccb_reports' && a.status !== b.status) return lookup(statusText, a.status) || 'Atualização'
  if (item.entity === 'ccb_blocks' && a.cancelled) return 'Cancelamento'
  if (item.action === 'insert') return 'Inclusão'
  if (a.active !== b.active) return a.active ? 'Ativação' : 'Desativação'
  return 'Atualização'
}

export default function HistoryPage({ data, me }: ScreenProps) {
  const [query, setQuery] = useState('')
  const [grade, setGrade] = useState('')
  const [type, setType] = useState('')

  if (!me.active || !me.admin) return <p className="panel">Histórico restrito à administração do aplicativo.</p>

  const names = new Map(data.people.filter(p => p.org_id === me.org_id).map(p => [p.id, safeText(p.name)]))
  const members = new Map(data.memberships.filter(m => m.org_id === me.org_id).map(m => [m.id, m]))
  const rows = data.audit.filter(a => a.org_id === me.org_id)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 200)
    .filter(a => (!type || a.entity === type) && (!grade || a.changes.after?.grade === grade))
    .map(item => {
      const a = item.changes.after ?? {}
      const member = typeof a.membership_id === 'string' ? members.get(a.membership_id) : undefined
      const personId = item.entity === 'ccb_people' ? item.record_id : member?.person_id ?? a.person_id
      const subject = typeof personId === 'string' ? names.get(personId) : undefined
      const actor = item.actor_id === me.id ? 'Você' :
        item.actor_id ? names.get(item.actor_id) || 'Cadastro indisponível' : 'Sem autor identificado'
      const context = [
        lookup(grades, a.grade), lookup(teamNames, member?.team ?? a.team),
        a.service && display('service', a.service),
        a.date && display('date', a.date), a.month && display('month', a.month),
        !member && a.manager ? 'Responsável' : '',
      ].filter(Boolean).join(' · ')
      const entity = lookup(entities, item.entity) || 'Outras operações'
      return { item, subject, actor, context, entity, when: stamp(item.created_at), action: actionOf(item) }
    })
    .filter(row => searchKey([row.entity, row.action, row.context, row.when, row.actor, row.subject].join(' '))
      .includes(searchKey(query)))

  return <div className="stack">
    <div>
      <h2>Histórico</h2>
      <p className="muted">Até 200 operações recentes da congregação, no horário de Goiânia.</p>
    </div>
    <section className="panel grid gap-3 md:grid-cols-3">
      <label className="field">Buscar no histórico
        <input type="search" placeholder="Pessoa, serviço ou data" value={query}
          onChange={e => setQuery(e.target.value)} autoComplete="off" />
      </label>
      <label className="field">Tipo de registro
        <select value={type} onChange={e => setType(e.target.value)}>
          <option value="">Todos os tipos</option>
          {Object.entries(entities).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
      <label className="field">Grau de origem
        <select value={grade} onChange={e => setGrade(e.target.value)}>
          <option value="">Todos os registros</option>
          {Object.entries(grades).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
        </select>
      </label>
    </section>
    <p className="muted" aria-live="polite">{rows.length === 1 ? '1 registro' : rows.length + ' registros'}</p>
    {!rows.length ? <Empty>Nenhum registro neste recorte. Confira os filtros.</Empty> :
      <div className="panel divide-y">
        {rows.map(({ item, action, context, entity, when, actor, subject }) => {
          const changes = changesOf(item)
          return <details key={item.id} className="group py-3">
            <summary className="flex cursor-pointer list-none items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="split">
                  <div className="line"><strong>{entity}</strong><span className="badge">{action}</span></div>
                  <time className="muted text-sm" dateTime={item.created_at}>{when}</time>
                </div>
                {context && <p className="muted mt-1">{context}</p>}
              </div>
              <ChevronDown className="shrink-0 group-open:rotate-180" size={18} aria-hidden />
            </summary>
            <div className="mt-3 rounded-xl bg-muted p-3 text-sm">
              <p>Registrado por <strong>{actor}</strong></p>
              {subject && <p>{item.entity === 'ccb_reports' ? 'Comunicado de ' : 'Cadastro de '}<strong>{subject}</strong></p>}
              <dl className="mt-2">
                {changes.map(c => <div key={c.key} className="grid gap-1 border-t py-2 sm:grid-cols-[40%_1fr]">
                  <dt className="muted">{fields[c.key]}</dt>
                  <dd className="break-words">{item.action === 'update' &&
                    <span className="muted">Antes, {c.previous}. Agora, </span>}{c.next}</dd>
                </div>)}
              </dl>
              {!changes.length && <p className="muted">Atualização sem detalhes adicionais disponíveis.</p>}
            </div>
          </details>
        })}
      </div>}
  </div>
}
