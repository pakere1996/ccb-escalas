import { useRef, useState, type FormEvent } from 'react'
import { Check, ChevronDown, Pencil, Plus, Trash2, UserPlus } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { isDate } from '@/lib/calendar'
import { fmt, shortDays } from '@/lib/logic'
import { RJM, serviceKey } from '@/lib/services'
import { profileFor, type Profile, type Role, type TeamSetup } from '@/lib/teamSetup'
import type { RotationRules } from '@/lib/autoRoster'
import { panelNames, type Roster } from '@/types/draft'
import './TeamSetupEditor.css'

type Props = {
  roster: Roster
  setup: TeamSetup
  rules?: RotationRules
  save: (next: TeamSetup) => Promise<void>
  busy: boolean
  view: 'roles' | 'people'
  linkedOnly?:boolean
}

type Post = Role['posts'][number]
type Edit =
  | { kind: 'person'; name?: string }
  | { kind: 'role'; role?: Role }
  | { kind: 'post'; role: Role; post?: Post }
type Sheet = {
  setup: TeamSetup
  locked: boolean
  commit: (next: TeamSetup, message: string) => Promise<void>
  error: string
  close: () => void
}

const normalized = (s: string) => s.trim().replace(/\s+/g, ' ').normalize()
const key = (s: string) => normalized(s).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const weekdays = ['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado']
const shifts = ['Manhã','Tarde','Noite']
const weekOf = (list: number[]) => weekdays.map(() => list.slice())
const native = (id: string) => id.startsWith('base-')
const status = (active: boolean) => active ? 'Ativo' : 'Inativo'
const howMany = (n: number, unit: string) => n + ' ' + unit + (n === 1 ? '' : 's')
const availablePosts = (setup: TeamSetup, profile: Profile) => setup.roles.flatMap(r =>
  r.active ? r.posts.filter(p => p.active && profile.posts.includes(p.id)) : [])

function weekSummary(profile: Profile) {
  const days = shortDays.filter((_, i) => profile.week[i].length > 0)
  if (!days.length) return 'Sem turnos disponíveis'
  const shifts = profile.week.flat()
  const same = profile.week.every(a => !a.length || a.length === profile.week.find(b => b.length)?.length)
  const when = days.length === 7 ? 'Todos os dias' : days.join(' · ')
  const periods = same && shifts.every(v => v === 2) ? ' · Noite'
    : same && shifts.every(v => v < 2) && shifts.length === days.length * 2 ? ' · Diurno' : ''
  return when + periods
}

export default function TeamSetupEditor({ roster, setup, rules, save, busy, view, linkedOnly }: Props) {
  const [edit, setEdit] = useState<Edit>()
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [saving, setSaving] = useState(false)
  const [query, setQuery] = useState('')
  const sending = useRef(false)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const locked = busy || saving
  const names = Array.from(new Set([...roster.people, ...setup.profiles.map(p => p.name)]))
  const filtered = names.filter(n => key(n).includes(key(query)))
  const open = (button: HTMLButtonElement, next: Edit) => {
    trigger.current = button
    setSuccess('')
    setError('')
    setEdit(next)
  }
  function finish() {
    setEdit(undefined)
    setError('')
    const previous = trigger.current
    requestAnimationFrame(() => previous?.focus({ preventScroll: true }))
  }
  async function commit(next: TeamSetup, message: string) {
    if (locked || sending.current) return
    sending.current = true
    setSaving(true)
    setError('')
    try {
      await save(next)
      if (edit?.kind === 'person' && !edit.name) setQuery('')
      finish()
      setSuccess(message)
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Não foi possível salvar. Confira a conexão.')
    } finally {
      sending.current = false
      setSaving(false)
    }
  }
  const sheet = { setup, locked, error, commit, close: () => { if (!locked && !sending.current) finish() } }
  const people = view === 'people'
  const atLimit = setup.roles.length >= 32
  return <section className="ts-editor" aria-label={people ? 'Cadastro de integrantes' : 'Cargos e postos'}>
    <div className="split">
      <h3>{people ? 'Disponibilidade habitual' : 'Cargos e postos'}</h3>
      {people ? linkedOnly ? <span className="muted">Inclua vínculos em Cadastros</span> : <button type="button" className="text-button" disabled={locked} aria-haspopup="dialog"
        onClick={e => open(e.currentTarget, {kind:'person'})}><UserPlus aria-hidden/>Novo integrante</button> :
        <button type="button" className="text-button" disabled={locked || atLimit} aria-haspopup="dialog"
          onClick={e => open(e.currentTarget, {kind:'role'})}><Plus aria-hidden/>Novo cargo</button>}
    </div>
    {success && <p className="receipt" role="status"><Check aria-hidden/>{success}</p>}
    {people ? <>
      <p className="muted">Toque no nome para ajustar os dias, turnos e postos. Em Tipos de serviço, escolha os serviços que cada pessoa pode atender.</p>
      {names.length >= 7 && <input type="search" aria-label="Buscar por nome" placeholder="Buscar por nome"
        value={query} onChange={e => setQuery(e.target.value)}/>}
      {!filtered.length && <p className="muted" role="status">{names.length ? 'Nenhum nome encontrado.' : 'Cadastre o primeiro integrante desta equipe.'}</p>}
      <ul>{filtered.map(name => {
        const profile = profileFor(setup,name,rules)
        const posts = availablePosts(setup,profile)
        const label = !profile.active ? 'Inativo' : !posts.length ? 'Sem posto ativo' :
          setup.profiles.some(p => p.name === name) ? 'Personalizado' : linkedOnly ? 'Aguardando confirmação' : 'Padrão da equipe'
        return <li key={name}>
          <button type="button" className="ts-row" aria-haspopup="dialog" disabled={locked}
            onClick={e => open(e.currentTarget,{kind:'person', name})}>
            <span>
              <strong>{name}</strong>
              {profile.mainRole&&<span>{setup.roles.find(r=>r.id===profile.mainRole)?.name}</span>}
              {profile.joined&&<span>Ingresso em {fmt(profile.joined)}</span>}
              {(!linkedOnly || setup.profiles.some(p=>p.name===name)) && <span>{weekSummary(profile)}</span>}
              <span>{label} · {howMany(posts.length,'posto')}</span>
              {(profile.start || profile.end) && <span>{[profile.start && 'Desde ' + fmt(profile.start),
                profile.end && 'Até ' + fmt(profile.end)].filter(Boolean).join(' · ')}</span>}
            </span>
            <Pencil aria-hidden size={17}/><span className="sr-only">Editar disponibilidade</span>
          </button>
        </li>
      })}</ul>
    </> : <>
      <p className="muted">Cada cargo reúne os postos da equipe {panelNames[setup.team]}. A seleção de um posto não concede acesso administrativo.</p>
      {atLimit && <p className="notice">Esta equipe atingiu o limite de 32 cargos.</p>}
      {setup.roles.map(role => <section key={role.id} className="ts-role">
        <button type="button" className="ts-row" aria-haspopup="dialog" disabled={locked}
          onClick={e => open(e.currentTarget,{kind:'role',role})}>
          <span>
            <strong>{role.name}</strong>
            <span>{status(role.active)} · {howMany(role.posts.length, 'posto')}</span>
          </span>
          <Pencil aria-hidden size={17}/><span className="sr-only">Editar cargo</span>
        </button>
        <ul>{role.posts.map(post => <li key={post.id}>
          <button type="button" className="ts-row" disabled={locked} aria-haspopup="dialog"
            onClick={e => open(e.currentTarget,{kind:'post',role,post})}>
            <span>{post.name}<span>{!role.active ? 'Cargo inativo' : status(post.active)}</span></span>
            <Pencil aria-hidden size={16}/><span className="sr-only">Editar posto</span>
          </button>
        </li>)}</ul>
        {role.posts.length < 32 ?
          <button type="button" className="text-button" disabled={locked} aria-haspopup="dialog"
            aria-label={'Novo posto em ' + role.name}
            onClick={e => open(e.currentTarget,{kind:'post',role})}><Plus aria-hidden/>Novo posto</button>
          : <p className="muted">Limite de 32 postos atingido.</p>}
      </section>)}
    </>}
    {edit && (edit.kind === 'person' ?
      <ProfileSheet {...sheet} names={names} month={roster.month} name={edit.name} rules={rules}/> :
      <StructureSheet {...sheet} edit={edit} roster={roster}/>)}
  </section>
}

function FormActions({ error, locked, label, disabled = false }: Pick<Sheet,'error'|'locked'> & { label: string; disabled?: boolean }) {
  const alert = useRef<HTMLParagraphElement>(null)
  return <div className="ts-actions">
    {error && <p role="alert" ref={el => {
      if (el && !alert.current) el.scrollIntoView({block:'nearest'})
      alert.current = el
    }}>{error}</p>}
    <button type="submit" className="action" disabled={locked || disabled}>
      <Check size={18} aria-hidden/>{locked ? 'Salvando…' : label}
    </button>
  </div>
}

function StructureSheet({ setup, edit, locked, error, commit, close, roster }: Sheet & {
  edit: Exclude<Edit, {kind:'person'}>; roster: Roster
}) {
  const role = edit.role
  const isPost = edit.kind === 'post'
  const current = isPost ? edit.post : role
  const [name,setName] = useState(current?.name ?? '')
  const [active,setActive] = useState(current?.active ?? true)
  const [remove,setRemove] = useState(false)
  const item = isPost ? 'posto' : 'cargo'
  const title = (current ? 'Editar ' : 'Novo ') + item
  const label = normalized(name)
  const other = isPost ? setup.roles.flatMap(r => r.posts) : setup.roles
  const standard = current && native(current.id)
  const duplicate = other.some(p => p.id !== current?.id && key(p.name) === key(label))
  const reserved = isPost && !standard && (serviceKey(label) === RJM ||
    ['rjm','reuniaodejovensemenores','reuniaodejovensemenoresrjm','rjmreuniaodejovensemenores']
      .includes(key(label).replace(/[^a-z0-9]/g,'')))
  const linked = current && isPost && (
    setup.profiles.some(p => p.posts.includes(current.id)) ||
    setup.schedule?.some(r => r.posts.some(p => p.postId === current.id)) ||
    roster.rows.some(r => r.slots.some(s => key(s.post) === key(current.name)))
  )
  const reason = standard ? 'Este ' + item + ' faz parte do modelo da equipe. Você pode desativá-lo.'
    : !isPost && role && setup.profiles.some(p=>p.mainRole===role.id) ? 'Este cargo é o principal de um integrante.'
    : !isPost && role?.posts.length ? 'Para excluir este cargo, remova primeiro os postos vinculados.'
    : linked ? 'Posto em uso. Para excluí-lo, retire os vínculos com integrantes, recorrências e postos da escala.' : ''

  function submit(e: FormEvent) {
    e.preventDefault()
    if (locked || (!remove && (!label || duplicate || reserved))) return
    if (remove && (!current || reason)) return
    const id = current?.id ?? crypto.randomUUID()
    const next = {id,name:label,active}
    let roles: Role[]
    if (isPost) {
      const posts = edit.role.posts
      roles = setup.roles.map(r => r.id !== edit.role.id ? r : {...r, posts: remove ?
        posts.filter(p => p.id !== id) : current ? posts.map(p => p.id === id ? next : p) : [...posts,next]})
    } else {
      const changed = {...next, posts:role?.posts ?? []}
      roles = remove ? setup.roles.filter(r => r.id !== id)
        : current ? setup.roles.map(r => r.id === id ? changed : r) : [...setup.roles,changed]
    }
    const message = remove ? 'Exclusão concluída.' : (isPost ? 'Posto salvo' : 'Cargo salvo') + ' · ' + label
    void commit({...setup,roles},message)
  }

  return <Modal title={remove ? 'Excluir ' + item + '?' : title} onClose={close}>
    <form onSubmit={submit} className="ts-form" aria-busy={locked}>
      {remove ? <>
        <p>Excluir <strong>{current?.name}</strong> do cadastro desta equipe?</p>
        {error && <p role="alert">{error}</p>}
        <button type="button" className="secondary" disabled={locked} onClick={() => setRemove(false)}>Cancelar</button>
        <button type="submit" className="danger" disabled={locked}>Confirmar exclusão</button>
      </> : <>
        <strong>{isPost ? role?.name : panelNames[setup.team]}</strong>
        <label className="field">Nome do {item}
          <input required value={name} maxLength={64} disabled={locked} readOnly={standard && isPost}
            onChange={e => setName(e.target.value)} aria-invalid={duplicate || reserved}/>
        </label>
        {reserved ? <p role="alert">R.J.M. é um nome reservado. Escolha outro nome para o posto.</p> :
          duplicate && <p role="alert">Este nome já está em uso na equipe. Escolha outro.</p>}
        <label className="line"><input type="checkbox" checked={active} disabled={locked}
          onChange={e => setActive(e.target.checked)}/>{isPost ? 'Posto ativo' : 'Cargo ativo'}</label>
        {!active && <p className="notice">{isPost ? 'Este posto ficará fora das novas sugestões.' : 'Os postos deste cargo ficarão fora das novas sugestões.'}</p>}
        {reason && <p className="muted">{reason}</p>}
        <FormActions error={error} label={'Salvar ' + item} locked={locked} disabled={!label || duplicate || reserved}/>
        {current && !reason && <button type="button" className="danger" disabled={locked}
          onClick={() => setRemove(true)}><Trash2 aria-hidden size={17}/>Excluir {item}</button>}
      </>}
    </form>
  </Modal>
}

function WeekPicker({ week, change }: { week: number[][]; change: (week: number[][]) => void }) {
  const presets = [
    { label: 'Todos', shifts: [0,1,2] }, { label: 'Diurno', shifts: [0,1] },
    { label: 'Noturno', shifts: [2] }, { label: 'Limpar', shifts: [] },
  ]
  return <fieldset className="ts-choice">
    <legend>Disponibilidade semanal</legend>
    <p className="muted">Escolha um padrão para a semana inteira ou marque cada turno. Diurno inclui manhã e tarde.</p>
    <div className="ts-presets">
      {presets.map(p => <button type="button" className="chip" key={p.label}
        aria-pressed={week.every(day => day.length === p.shifts.length && p.shifts.every(s => day.includes(s)))}
        onClick={() => change(weekOf(p.shifts))}>{p.label}</button>)}
    </div>
    <div className="ts-week">
      <span>Dia</span>{shifts.map(shift => <span key={shift}>{shift}</span>)}
      {week.map((day,i) => <div className="ts-day" key={i}>
        <button type="button" aria-label={'Todos os turnos de ' + weekdays[i]} aria-pressed={day.length === 3}
          onClick={() => change(week.map((slots,d) => d !== i ? slots : day.length === 3 ? [] : [0,1,2]))}>{shortDays[i]}</button>
        {shifts.map((shift,j) => <label key={j} data-marked={day.includes(j)}>
          <input type="checkbox" aria-label={weekdays[i] + ' · ' + shift} checked={day.includes(j)}
            onChange={e => change(week.map((slots,d) => d !== i ? slots :
              e.target.checked ? [...slots,j].sort() : slots.filter(t => t !== j)))}/>
        </label>)}
      </div>)}
    </div>
    <p className="muted">Toque no dia para marcar os três turnos. A tarde começa às 12h e a noite às 18h.</p>
  </fieldset>
}

function ProfileSheet({ setup, name, names, rules, month, locked, error, commit, close }: Sheet & {
  name?: string; names: string[]; rules?: RotationRules; month: string
}) {
  const [profile,set] = useState<Profile>(() => name ? profileFor(setup,name,rules) : {
    name:'',active:true,posts:[],week:weekOf([]),solo:true,limit:0,
    start:(month < '2027-02' && setup.team !== 'organistas' ? '2027-02' : month) + '-01',
    end:'',skipFirst:false,skipLast:false,
  })
  const [limit,setLimit] = useState(profile.limit ? String(profile.limit) : '')
  const patch = (data: Partial<Profile>) => set(p => ({...p,...data}))
  const label = name ?? normalized(profile.name)
  const duplicate = !name && names.some(n => key(n) === key(label))
  const invalidDates = !!((profile.joined && !isDate(profile.joined)) || (profile.joined && profile.end && profile.joined>profile.end) || (profile.start && !isDate(profile.start)) || (profile.end && !isDate(profile.end)) ||
    (profile.start && profile.end && profile.start > profile.end))
  const max = setup.team === 'porta' ? 4 : 62
  const invalidLimit = limit !== '' && (!Number.isInteger(Number(limit)) || Number(limit) < 0 || Number(limit) > max)
  const invalid = !label || duplicate || invalidDates || invalidLimit
  const available = availablePosts(setup,profile)
  const inactive = !profile.active || !profile.week.some(day => day.length) || !available.length
  const saved = setup.profiles.some(p => p.name === label)
  function submit(e: FormEvent) {
    e.preventDefault()
    if (locked || invalid) return
    const next = {...profile,id:profile.id??crypto.randomUUID(),name:label,limit:Number(limit)}
    const profiles = saved ? setup.profiles.map(p => p.name === label ? next : p) : [...setup.profiles,next]
    void commit({...setup,profiles},name ? 'Disponibilidade salva · ' + label : 'Integrante cadastrado · ' + label)
  }
  return <Modal title={name ?? 'Novo integrante'} onClose={close}>
    <form className="ts-form" onSubmit={submit} aria-busy={locked}>
      <fieldset className="ts-form" disabled={locked}>
        <p className="eyebrow">{panelNames[setup.team]}</p>
        {!name && <label className="field">Nome na escala<input required value={profile.name} maxLength={70}
          aria-invalid={duplicate} onChange={e => patch({name:e.target.value})}/></label>}
        {duplicate && <p role="alert">Esse nome já está na equipe. Abra o cadastro existente ou informe um nome distinto.</p>}
        <label className="line"><input type="checkbox" checked={profile.active}
          onChange={e => patch({active:e.target.checked})}/>Participa do rodízio</label>
        <label className="field">Ingresso na comum<input type="date" max={profile.end||undefined} value={profile.joined??''}
          onChange={e=>patch({joined:e.target.value})}/></label>
        <label className="field">Cargo principal<select value={profile.mainRole??''} onChange={e=>patch({mainRole:e.target.value})}>
          <option value="">Não informado</option>
          {setup.roles.filter(r=>r.active||r.id===profile.mainRole).map(r=><option key={r.id} value={r.id}>{r.name}{!r.active&&' · Inativo'}</option>)}
        </select></label>
        <p className="muted">O cargo identifica a função principal. Os postos e os serviços permitidos são escolhidos separadamente.</p>
        <fieldset className="ts-choice">
          <legend>Cargos e postos</legend>
          <p className="muted">Marque os postos em que pode atender. Para participar da R.J.M., habilite também o serviço em Tipos de serviço.</p>
          {setup.roles.filter(role => role.posts.length).map(role => <fieldset className="ts-posts" key={role.id}>
            <legend>{role.name}{!role.active && ' · Inativo'}</legend>
            {role.posts.map(post => {
              const checked = profile.posts.includes(post.id)
              const off = !role.active || !post.active
              return <label key={post.id} className="line" data-marked={checked}>
                <input type="checkbox" disabled={off && !checked} checked={checked} onChange={e =>
                  patch({posts:e.target.checked ? [...profile.posts,post.id] : profile.posts.filter(id => id !== post.id)})}/>
                {post.name}{!post.active && ' · Inativo'}
              </label>
            })}
          </fieldset>)}
          {!setup.roles.some(r => r.active && r.posts.some(p => p.active)) &&
            <p className="notice">Ative pelo menos um posto em Cargos e postos.</p>}
          <label className="line"><input type="checkbox" checked={profile.solo}
            onChange={e => patch({solo:e.target.checked})}/>Pode atender sem acompanhante</label>
          {setup.team==='porta' && !profile.solo &&
            <p className={available.some(p => p.name==='Lateral (apoio)') ? 'muted' : 'notice'}>
              Quem precisa de acompanhante deve ter o posto Lateral (apoio) marcado e atender com uma titular.
            </p>}
        </fieldset>
        <WeekPicker week={profile.week} change={week => patch({week})}/>
        <fieldset className="ts-choice">
          <legend>Restrições fixas</legend>
          <label className="line"><input type="checkbox" checked={profile.skipFirst}
            onChange={e => patch({skipFirst:e.target.checked})}/>Excluir o primeiro fim de semana do mês</label>
          <label className="line"><input type="checkbox" checked={profile.skipLast}
            onChange={e => patch({skipLast:e.target.checked})}/>Excluir o último fim de semana do mês</label>
          <label className="field">Limite mensal de designações
            <input inputMode="numeric" type="number" min={0} max={max} step={1}
              value={limit} placeholder="Sem limite adicional" onChange={e => setLimit(e.target.value)}/>
          </label>
          {invalidLimit && <p role="alert">Use um número inteiro entre 0 e {max}.</p>}
          <p className="muted">{setup.team==='porta'?'Até quatro por mês. Vazio ou zero aplica o limite de quatro.':setup.team==='porteiros'?'A reserva mensal não consome o limite. Só contam serviços com posto preenchido.':'Vazio ou zero mantém os limites da equipe.'}</p>
        </fieldset>
        <fieldset className="ts-choice">
          <legend>Período de participação</legend>
          <div className="ts-dates">
            <label className="field">Início<input type="date" max={profile.end || undefined}
              value={profile.start} onChange={e => patch({start:e.target.value})}/></label>
            <label className="field">Fim<input type="date" min={profile.start || undefined}
              value={profile.end} onChange={e => patch({end:e.target.value})}/></label>
          </div>
          {invalidDates && <p role="alert">Confira as datas. O fim deve ser igual ou posterior ao início.</p>}
          <p className="muted">Deixe o fim em branco para continuar nos próximos meses. Para uma ausência pontual, use Indisponibilidades.</p>
        </fieldset>
        {inactive && <p className="notice" role="status">Esta pessoa ficará fora das novas sugestões enquanto estiver inativa, sem postos ativos ou sem turnos marcados.</p>}
        <p className="muted">As escalas já salvas serão mantidas.</p>
      </fieldset>
      <FormActions label={name ? 'Salvar disponibilidade' : 'Cadastrar integrante'} locked={locked} error={error} disabled={invalid}/>
    </form>
  </Modal>
}
