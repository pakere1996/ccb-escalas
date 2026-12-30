import { useId, useRef, useState, type FormEvent } from 'react'
import { Check, Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { daysOf, isDate } from '@/lib/calendar'
import { isBlocked } from '@/lib/draft'
import { fmt, label } from '@/lib/logic'
import { posts } from '@/lib/reference'
import type { Roster, ServiceRow } from '@/types/draft'
import { services, teamNames } from '@/types/model'

type Props = {
  roster: Roster
  initial: ServiceRow
  busy: boolean
  close: () => void
  save: (row: ServiceRow | null) => Promise<void>
}

export default function ServiceEditor({ roster, initial, busy, close, save }: Props) {
  const [row, setRow] = useState(initial)
  const [removing, setRemoving] = useState(false)
  const [failure, setFailure] = useState('')
  const [pending, setPending] = useState(false)
  const sending = useRef(false)
  const suggestions = useId()
  const editing = roster.rows.some(r => r.id === initial.id)
  const locked = busy || pending
  const days = daysOf(roster.month + '-01')
  const options = posts[roster.team]
  const patch = (changes: Partial<ServiceRow>) => setRow(old => ({ ...old, ...changes }))
  const changeSlot = (index: number, changes: Partial<ServiceRow['slots'][number]>) =>
    patch({ slots: row.slots.map((slot, i) => i === index ? { ...slot, ...changes } : slot) })
  const time = row.time.trim().split(/\s*\/\s*/).map(t => t.replace(/^(\d):/, '0$1:')).join(' / ')
  const invalid = !isDate(row.date) || !days.includes(row.date) ? 'Escolha uma data de ' + label(days[0]) + '.'
    : !row.service.trim() ? 'Informe o serviço.'
    : time && !time.split(' / ').every(t => /^([01]?\d|2[0-3]):[0-5]\d$/.test(t))
      ? 'Use o formato 19:30 ou 17:00 / 19:30. Se o horário ainda não estiver definido, deixe em branco.' : ''
  const other = roster.rows.filter(r => r.id !== initial.id && r.date === row.date)
  const similar = other.some(r => r.service.trim().toLowerCase() === row.service.trim().toLowerCase() && r.time === time)
  const hasRjm = row.slots.some(s => s.post === 'R.J.M.')
  const nextPost = options.find(post => !row.slots.some(s => s.post === post)) ??
    (roster.team === 'porteiros' ? 'Pátio' : options[0])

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
    if (!invalid && !removing) void commit({ ...row, service: row.service.trim(), time })
  }

  return <Modal title={removing ? 'Excluir serviço?' : editing ? 'Editar serviço' : 'Adicionar serviço'}
    onClose={() => { if (!locked && !sending.current) close() }}>
    <p className="eyebrow text-primary">{teamNames[roster.team]} · {label(days[0])}</p>
    {removing ? <div className="stack">
      <p>Excluir <strong>{initial.service}</strong> de {fmt(initial.date)} e todos os seus postos do rascunho?</p>
      <button type="button" className="secondary" disabled={locked} onClick={() => { setRemoving(false); setFailure('') }}>Manter serviço</button>
      <button type="button" className="danger" disabled={locked} onClick={() => commit(null)}>
        <Trash2 aria-hidden/>{locked ? 'Excluindo…' : 'Confirmar exclusão'}
      </button>
    </div> : <form onSubmit={submit}>
      <fieldset className="stack" disabled={locked} aria-busy={locked}>
        <label className="field">Serviço
          <input required maxLength={100} list={suggestions} value={row.service} placeholder="Culto extra"
            onChange={e => patch({ service: e.target.value })}/>
        </label>
        <datalist id={suggestions}>{services.map(s => <option key={s} value={s}/>)}</datalist>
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
        <p className="muted text-sm">Horário de Goiânia. Para dois serviços, use 17:00 / 19:30.
          {hasRjm && ' O horário do culto não se aplica à R.J.M.'}</p>
        {similar && <p className="notice" role="status">Já há outro serviço com os mesmos dados. Confira se é uma repetição.</p>}
        <h3 className="text-primary">Postos e integrantes</h3>
        {row.slots.map((slot, index) => {
          const blocked = slot.name && !invalid && isBlocked({ ...row, time, service: row.service.trim() }, slot, roster.blocks)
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
                {slot.name && !roster.people.includes(slot.name) && <option value={slot.name}>{slot.name} · conferir cadastro</option>}
                {roster.people.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <div role="status" className="grid gap-2 empty:hidden">
              {blocked && <p className="notice"><strong>{slot.name}</strong> tem indisponibilidade neste serviço.</p>}
              {repeated && <p className="notice">Esta pessoa está em mais de um posto no mesmo serviço.</p>}
              {alsoToday && <p className="notice">Esta pessoa também atende outro serviço nesta data. Confira os horários.</p>}
            </div>
          </div>
        })}
        <button type="button" className="secondary" onClick={() => patch({ slots: [...row.slots, { post: nextPost, name: '' }] })}>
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
