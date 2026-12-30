import { assignmentLabel, serviceLabel } from '@/lib/services'
import { ConnectionContext } from '@/hooks/useSupabase'
import { useContext, useState } from 'react'
import { ArrowLeft, CalendarPlus2, Download, UserRoundPen } from 'lucide-react'
import { Link } from 'react-router-dom'
import { CalendarGrid, DayMark, Empty, Modal } from '@/components/Shared'
import ReferencePanel from '@/components/ReferencePanel'
import { applies, daysOf, today } from '@/lib/calendar'
import { coverage } from '@/lib/reference'
import { canManage, conflicts, current, fmt, label, monthOf, nameOf, responseLabels, roster, scope, stamp, statusFor } from '@/lib/logic'
import { grades, teamNames, type ScreenProps } from '@/types/model'
import Dashboard from './Dashboard'

const filters = {
  all: 'Todos os integrantes',
  pending: 'Sem resposta',
  review: 'Precisam revisar',
  maybe: 'A confirmar',
  invite: 'Convite pendente',
  confirmed: 'Confirmações válidas',
}

const responseStyles = {
  pending: 'state-wait',
  review: 'state-alert',
  maybe: 'state-maybe',
  limited: 'state-ok',
  free: 'state-ok',
}

export default function Admin(props: ScreenProps) {
  const { me, data, team, month, busy } = props
  const stale = useContext(ConnectionContext)?.stale ?? false
  const [filter, setFilter] = useState<keyof typeof filters>('all')
  const [selected, select] = useState('')
  const [assisted, assist] = useState('')
  const [exporting, setExporting] = useState(false)

  if (!canManage(data, me, team)) return <Empty>Acesso restrito à gestão da equipe.</Empty>
  const members = roster(data, team, month)
  const assistedMember = members.find(m => m.id === assisted)
  if (me.admin && assistedMember) return <div className="stack">
    <div className="line">
      <button autoFocus className="secondary" disabled={busy} onClick={() => assist('')}>
        <ArrowLeft size={17}/> Voltar à equipe
      </button>
    </div>
    <Dashboard key={assistedMember.id} {...props} member={assistedMember}/>
  </div>

  const people = members.map(m => {
    const person = data.people.find(p => p.id === m.person_id)
    const confirmation = data.confirmations.find(c => c.membership_id === m.id && c.month === month)
    return {
      m, name: nameOf(data, m.person_id), status: statusFor(data, m, month),
      linked: !!person?.user_id, confirmation,
      blocks: data.blocks.filter(b => b.membership_id === m.id && !b.cancelled),
    }
  }).sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const confirmed = people.filter(p => p.status === 'free' || p.status === 'limited').length
  const pending = people.filter(p => p.status === 'pending').length
  const revisit = people.length - pending - confirmed
  const shown = people.filter(p => {
    if (filter === 'invite') return !p.linked
    if (filter === 'confirmed') return p.status === 'free' || p.status === 'limited'
    return filter === 'all' || p.status === filter
  })
  const snapshot = data.snapshots.find(s => s.team === team && s.month === month && s.org_id === me.org_id)
  const flags = conflicts(data, team, month)
  const reports = data.reports.filter(r => r.org_id === me.org_id && r.teams.includes(team) && monthOf(r.date) === month)
  const extras = reports.filter(r => r.status === 'approved')
    .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))
  const gaps = extras.map(r => ({ r, message: coverage(r, team, snapshot) })).filter(g => g.message)
  const waiting = reports.filter(r => r.status === 'pending' || r.status === 'adjust').length
  const calendar = daysOf(month).map(date => {
    const entries = people.filter(p => current(p.m, date)).flatMap(p =>
      p.blocks.filter(b => applies(b, date)).map(b => ({ name: p.name, block: b }))
    )
    const services = extras.filter(r => r.date === date)
    const assignments = snapshot?.assignments.filter(a => a.date === date) ?? []
    const mark = entries.some(e => !e.block.uncertain) ? 'blocked' : entries.length ? 'maybe' : services.length ? 'extra' : assignments.length ? 'assigned' : ''
    return { date, entries, services, mark, assignments }
  })
  const day = calendar.find(d => d.date === selected) ?? calendar.find(d => flags.some(f => f.date === d.date))
    ?? calendar.find(d => d.mark) ?? calendar.find(d => d.date === today()) ?? calendar[0]

  function download() {
    if (!me.admin || stale) return
    const output = {
      format: 'ccb-disponibilidade/v1', team, month, timezone: 'America/Sao_Paulo',
      members: people.map(p => ({ membership_id: p.m.id, name: p.name, status: p.status })),
      blocks: calendar.flatMap(d => d.entries.map(({ block: b }) => ({
        membership_id: b.membership_id, date: d.date, shift: b.shift, service: b.service, uncertain: b.uncertain,
      }))),
      extras: extras.map(r => ({ date: r.date, time: r.time, service: r.service })),
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'disponibilidade-' + team + '-' + month.slice(0, 7) + '.json'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    setExporting(false)
  }

  return <div className="stack">
    <section className="panel stack">
      <div className="split">
        <h2>Respostas de {label(month)}</h2>
        <span className="badge">{teamNames[team]}</span>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[[confirmed, 'Confirmaram'], [pending, 'Sem resposta'], [revisit, 'Revisar ou confirmar']].map(([count, text]) =>
          <div key={text} className="min-w-0 border-l-2 border-border pl-2 sm:pl-4">
            <strong className="block text-2xl tabular-nums text-primary sm:text-3xl">{count}</strong>
            <span className="block break-words text-sm text-muted-foreground">{text}</span>
          </div>)}
      </div>
      <div>
        <progress className="block h-2 w-full overflow-hidden rounded-full accent-primary"
          aria-label="Confirmações válidas" value={confirmed} max={people.length || 1}/>
        <div className="split mt-2 text-sm">
          <span className="muted">{confirmed} de {people.length} com confirmação válida</span>
          <Link to="#conflitos" className="font-semibold text-primary underline underline-offset-4">
            {snapshot ? 'Alertas da escala (' + (flags.length + gaps.length) + ')' : 'Escala não verificada'}
          </Link>
        </div>
      </div>
    </section>

    <div className="grid2">
      <section className="panel stack min-w-0">
        <h2>Calendário da equipe</h2>
        <CalendarGrid month={month} selected={day?.date} select={select} cell={date => {
          const d = calendar.find(item => item.date === date)
          if (!d?.mark) return ['', 'Sem registros']
          return [d.mark, d.entries.length + ' restrições, ' + d.services.length + ' serviços extras, ' + d.assignments.length + ' designações']
        }}/>
        <div className="line text-sm">
          <span className="inline-flex items-center gap-1.5"><DayMark kind="blocked"/>Restrição</span>
          <span className="inline-flex items-center gap-1.5"><DayMark kind="maybe"/>A confirmar</span>
          <span className="inline-flex items-center gap-1.5"><DayMark kind="extra"/>Extra</span>
          {snapshot && <span className="inline-flex items-center gap-1.5"><DayMark kind="assigned"/>Escala</span>}
        </div>
        {extras.length > 0 && <div className="line text-sm">
          <span className="muted">Dias com extras</span>
          {[...new Set(extras.map(r => r.date))].map(date =>
            <button key={date} className="rounded-lg state-ok p-2 font-semibold"
              onClick={() => select(date)}>{fmt(date).slice(0, 5)}</button>)}
        </div>}
        {waiting > 0 && <Link to="/extras" className="text-sm font-semibold text-primary underline underline-offset-4">
          Serviços a completar ({waiting})
        </Link>}
      </section>
      {day && <section className="panel stack min-w-0" aria-live="polite">
        <div className="split"><h2>{fmt(day.date)}</h2><span className="muted text-sm">Detalhes do dia</span></div>
        {!day.mark && <Empty>Sem restrições ou extras confirmados neste dia.</Empty>}
        {!!day.assignments.length && <div className="stack">
          <h3>Postos da escala de referência</h3>
          <p className="muted">Esta é a leitura do Excel. As trocas aceitas aparecem na escala publicada do aplicativo.</p>
          {day.assignments.map((a, i) => {
            const link = data.memberships.find(m => m.id === a.membership_id && m.org_id === me.org_id && m.team === team)
            return <div key={i} className="border-l-2 border-primary pl-3">
              <p className="muted">{assignmentLabel(a)}</p>
              <strong>{a.post}</strong> · {link ? nameOf(data, link.person_id) : 'Vínculo a conferir'}
            </div>
          })}
        </div>}
        {day.services.map(r => <div key={r.id} className="rounded-xl state-ok p-3">
          <strong className="line"><CalendarPlus2 size={17}/>{serviceLabel(r.service)}</strong>
          <p className="mt-1 text-sm">{r.time || 'Horário a confirmar'} · {grades[r.grade]}</p>
        </div>)}
        {!!day.entries.length && <ul className="divide-y">
          {day.entries.map(({ name, block }) => <li key={block.id} className="py-2">
            <strong className="inline-flex items-center gap-2"><DayMark kind={block.uncertain ? 'maybe' : 'blocked'}/>{name}</strong>
            <p className="muted text-sm">{scope(block)}</p>
          </li>)}
        </ul>}
      </section>}
    </div>

    <section className="panel stack">
      <div className="split">
        <h2>Integrantes ({shown.length})</h2>
        <select aria-label="Filtrar integrantes" value={filter} className="max-w-full"
          onChange={e => setFilter(e.target.value as keyof typeof filters)}>
          {Object.entries(filters).map(([value, text]) => <option value={value} key={value}>{text}</option>)}
        </select>
      </div>
      {filter === 'invite' && <p className="muted text-sm">Pessoas sem conta vinculada. O envio do convite deve ser conferido à parte.</p>}
      {!shown.length ? <Empty>Nenhum integrante encontrado para este filtro.</Empty> : <ul className="divide-y">
        {shown.map(p => <li className="split py-3" key={p.m.id}>
          <div className="min-w-0">
            <strong className="break-words">{p.name}</strong>
            <div className="line mt-1 text-xs">
              <span className={'rounded-md px-2 py-1 font-semibold ' + responseStyles[p.status]}>{responseLabels[p.status]}</span>
              {!p.linked && <span className="muted">Sem conta vinculada</span>}
              {p.confirmation && <span className="muted">{stamp(p.confirmation.confirmed_at)}</span>}
            </div>
          </div>
          {me.admin && <button className="secondary" disabled={busy} aria-label={'Registrar resposta de ' + p.name}
            onClick={() => assist(p.m.id)}><UserRoundPen size={16}/> Resposta assistida</button>}
        </li>)}
      </ul>}
    </section>

    <ReferencePanel {...props} flags={flags} gaps={gaps} snapshot={snapshot}/>
    {me.admin && <section className="panel split">
      <div><h2>Integração com o Codex</h2>
        <p className="muted text-sm">Disponibilidades e extras desta equipe em JSON.</p></div>
      <button className="secondary" onClick={() => setExporting(true)} disabled={busy || stale}><Download size={17}/>Exportar JSON</button>
      {exporting && <Modal title="Exportar para uso interno" onClose={() => setExporting(false)}>
        <p><strong>{teamNames[team]} · {label(month)}</strong></p>
        <p>O arquivo local contém nomes, vínculos, respostas, restrições por dia e extras confirmados. Guarde-o em local privado. Nenhuma mensagem será enviada.</p>
        <div className="line">
          <button className="action" onClick={download} disabled={stale}>Baixar JSON</button>
          <button className="secondary" onClick={() => setExporting(false)}>Cancelar</button>
        </div>
      </Modal>}
    </section>}
  </div>
}
