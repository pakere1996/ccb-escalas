import { useRef, useState, type FormEvent } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { daysOf, isDate } from '@/lib/calendar'
import { isBlocked, newService, sundayMeeting } from '@/lib/draft'
import { soundRjmWarning } from '@/lib/autoSom'
import { activeCustom, allowsService, isServiceInactive, serviceTitle, serviceWarning, type ServiceAccess } from '@/lib/serviceAccess'
import { isSunday, RJM, RJM_DESCRIPTION, RJM_TIME, serviceKey, serviceLabel } from '@/lib/services'
import { fmt, label } from '@/lib/logic'
import { posts } from '@/lib/reference'
import { activePosts, eligiblePost, atLimit, setupWarnings, type TeamSetup } from '@/lib/teamSetup'
import type { Roster, ServiceRow } from '@/types/draft'
import { services } from '@/types/model'
import { panelNames as teamNames } from '@/types/draft'

type Props = {
  roster: Roster
  soundRjm?: string[]
  access?: ServiceAccess
  setup?: TeamSetup
  initial: ServiceRow
  busy: boolean
  close: () => void
  save: (row: ServiceRow | null) => Promise<void>
}

export default function ServiceEditor({ roster, initial, soundRjm, access, setup, busy, close, save }: Props) {
  const [row, setRow] = useState(initial)
  const [removing, setRemoving] = useState(false)
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const types = [...services.filter(s=>s!=='Outro'), ...(access ? activeCustom(access) : []), 'Outro']
  const [custom, setCustom] = useState(!isServiceInactive(access,initial.service) &&
    (!types.some(s=>serviceKey(s)===serviceKey(initial.service)) || initial.service === 'Outro'))
  const service = serviceKey(row.service)
  const archived = isServiceInactive(access,service)
  const meeting = service === RJM
  const available = (meeting && soundRjm ? soundRjm : roster.people).filter(name=>allowsService(access,name,service))
  const eligibilityIssue = soundRjmWarning(row,soundRjm) || serviceWarning(row,access) || setupWarnings(setup,roster,row)[0]
  const editing = roster.rows.some(r => r.id === initial.id)
  const locked = busy || pending
  const days = daysOf(roster.month + '-01')
  const options = (setup?activePosts(setup).map(p=>p.name):roster.team === 'organistas' ? ['Organista'] : posts[roster.team])
    .filter(post => meeting || post !== RJM)
  const patch = (changes: Partial<ServiceRow>) => setRow(old => ({ ...old, ...changes }))
  function changeService(next: string) {
    const nextKey = serviceKey(next)
    const isMeeting = nextKey === RJM
    if (meeting === isMeeting) { patch({ service: next }); return }
    const template = isMeeting ? sundayMeeting(roster.team, row.date) : newService(roster.team, row.date)
    const slots = row.slots.some(s => s.name)
      ? row.slots.map(slot => !isMeeting && slot.post === RJM ? { ...slot, post: template.slots[0].post } : slot)
      : template.slots
    patch({ service: next, time: isMeeting ? RJM_TIME : nextKey === 'Culto' ? '19:30' : '', slots })
  }
  const changeSlot = (index: number, changes: Partial<ServiceRow['slots'][number]>) =>
    patch({ slots: row.slots.map((slot, i) => i === index ? { ...slot, ...changes } : slot) })
  const time = row.time.trim().split(/\s*\/\s*/).map(t => t.replace(/^(\d):/, '0$1:')).join(' / ')
  const invalid = !isDate(row.date) || !days.includes(row.date) ? 'Escolha uma data de ' + label(days[0]) + '.'
    : !row.service.trim() ? 'Informe o serviço.'
    : archived ? 'Tipo arquivado. Escolha outro serviço ou reative o tipo em Configurar equipe.'
    : eligibilityIssue ? eligibilityIssue + ' Escolha outro nome ou deixe a vaga em aberto.'
    : time && !time.split(' / ').every(t => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t))
      ? 'Use o formato 19:30 ou 17:00 / 19:30. Se o horário ainda não estiver definido, deixe em branco.' : ''
  const other = roster.rows.filter(r => r.id !== initial.id && r.date === row.date)
  const similar = other.some(r => serviceKey(r.service) === service && r.time === time)
  const nextPost = meeting && options.includes(RJM) ? RJM : options.find(post => !row.slots.some(s => s.post === post)) ??
    (roster.team === 'porteiros' && options.includes('Pátio') ? 'Pátio' : options[0])

  async function commit(value: ServiceRow | null) {
    if (locked || sending.current) return
    sending.current = true
    setPending(true)
    setFailure('')
    try {
      await save(value)
    } catch {
      setFailure('Não foi possível salvar a alteração. Confira a conexão e tente novamente.')
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!invalid && !removing) void commit({ ...row, service, time: time || (meeting && isSunday(row.date) ? RJM_TIME : '') })
  }

  return <Modal title={removing ? 'Excluir serviço?' : editing ? 'Editar serviço' : 'Adicionar serviço'}
    onClose={() => { if (!locked && !sending.current) close() }}>
    <p className="eyebrow text-primary">{teamNames[roster.team]} · {label(days[0])}</p>
    {removing ? <div className="stack">
      <p>Excluir <strong>{serviceLabel(initial.service)}</strong> de {fmt(initial.date)} e todos os seus postos do rascunho?</p>
      <button type="button" className="secondary" disabled={locked} onClick={() => { setRemoving(false); setFailure('') }}>Manter serviço</button>
      <button type="button" className="danger" disabled={locked} onClick={() => commit(null)}>
        <Trash2 aria-hidden/>{locked ? 'Excluindo…' : 'Confirmar exclusão'}
      </button>
    </div> : <form onSubmit={submit}>
      <fieldset className="stack" disabled={locked} aria-busy={locked}>
        <label className="field">Serviço
          <select value={custom ? 'Outro' : service} onChange={e => {
            const value = e.target.value
            setCustom(value === 'Outro')
            changeService(value === 'Outro' ? '' : value)
          }}>
            {archived && !custom && <option value={service} disabled>{initial.service} · Arquivado</option>}
            {types.map(s => <option key={s} value={serviceKey(s)}>{serviceTitle(s)}</option>)}
          </select>
        </label>
        {custom && <label className="field">Nome do serviço
          <input required maxLength={100} value={row.service} placeholder="Informe o nome"
            onChange={e => changeService(e.target.value)} onBlur={() => patch({ service })}/>
        </label>}
        {meeting && <p className="muted text-sm">{RJM_DESCRIPTION}</p>}
        {access && service && !archived && !available.length && <p className="notice" role="status">
          {types.some(s=>serviceKey(s)===service) ? 'Nenhum integrante habilitado. Confira a seleção em Equipe → Por serviço.'
            : 'Para escolher integrantes, cadastre este serviço em Equipe → Novo tipo.'}
        </p>}
        <div className="grid2">
          <label className="field">Data
            <input type="date" required min={days[0]} max={days[days.length - 1]} value={row.date}
              onChange={e => patch({ date: e.target.value })}/>
          </label>
          <label className="field">Horário, se definido
            <input value={row.time} placeholder="19:30" maxLength={29}
              onChange={e => patch({ time: e.target.value })}/>
          </label>
        </div>
        {!meeting && <p className="muted text-sm">Horário de Goiânia. Para dois serviços, use 17:00 / 19:30.</p>}
        {meeting && roster.team === 'porteiros' && !row.slots.length &&
          <p>Dupla do mês · {roster.reserve || 'A definir na reserva do mês'}</p>}
        {similar && <p className="notice" role="status">Já há outro serviço com os mesmos dados. Confira se é uma repetição.</p>}
        <h3 className="text-primary">Postos e integrantes</h3>
        {row.slots.map((slot, index) => {
          const choices=available.filter(n=>eligiblePost(setup,n,row,slot.post) && !atLimit(setup,n,roster,row.id))
          const blocked = slot.name && !invalid && isBlocked({ ...row, time, service }, slot, roster.blocks)
          const repeated = slot.name && row.slots.some((s, i) => i !== index && s.name === slot.name)
          const alsoToday = slot.name && other.some(r => r.slots.some(s => s.name === slot.name))
          return <div className="record grid gap-2" key={index}>
            <div className="flex items-end gap-2">
              <label className="field flex-1">Posto {index + 1}
                <select value={slot.post} onChange={e => changeSlot(index, { post: e.target.value })}>
                  {!options.includes(slot.post) && <option value={slot.post}>{slot.post}</option>}
                  {options.map(post => <option key={post}>{post}</option>)}
                </select>
              </label>
              <button type="button" className="text-button min-w-11" aria-label={'Remover posto ' + (index + 1) + ' · ' + slot.post}
                onClick={() => patch({ slots: row.slots.filter((_, i) => i !== index) })}><Trash2 aria-hidden/></button>
            </div>
            <label className="field">Integrante do posto {index + 1}
              <select value={slot.name} onChange={e => changeSlot(index, { name: e.target.value })}>
                <option value="">Vaga em aberto</option>
                {slot.name && !choices.includes(slot.name) && <option value={slot.name} disabled={!!eligibilityIssue}>{slot.name} · conferir cadastro</option>}
                {choices.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <div role="status" className="grid gap-2 empty:hidden">
              {!!available.length&&!choices.length&&<p className="notice">Sem opção para este posto. Confira os turnos, as habilitações e o limite mensal.</p>}
              {blocked && <p className="notice"><strong>{slot.name}</strong> tem indisponibilidade neste serviço.</p>}
              {repeated && <p className="notice">Esta pessoa está em mais de um posto no mesmo serviço.</p>}
              {alsoToday && <p className="notice">Esta pessoa também atende outro serviço nesta data. Confira os horários.</p>}
            </div>
          </div>
        })}
        <button type="button" className="secondary" disabled={!nextPost||row.slots.length>=64} onClick={() => patch({ slots: [...row.slots, { post: nextPost, name: '' }] })}>
          <Plus aria-hidden/>Adicionar posto
        </button>
        <p className="muted text-sm">Você pode preencher as vagas depois. Salvar o rascunho não envia a escala ao grupo.</p>
        {invalid && <p role="alert">{invalid}</p>}
        <button className="action" disabled={!!invalid || locked} type="submit">
          <Check aria-hidden/>{locked ? 'Salvando…' : 'Salvar no rascunho'}
        </button>
        {editing && <button type="button" className="danger" onClick={() => { setRemoving(true); setFailure('') }}>
          <Trash2 aria-hidden/>Excluir serviço
        </button>}
      </fieldset>
    </form>}
    {failure && <p role="alert">{failure}</p>}
  </Modal>
}
