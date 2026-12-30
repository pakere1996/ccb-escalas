import { useState, type FormEvent } from 'react'
import { ChevronRight, Eye, Pencil, UserPlus, Users } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { activeInMonth, today } from '@/lib/calendar'
import { fmt, label, statusFor, responseLabels } from '@/lib/logic'
import {
  grades, teamNames, teams, type Grade, type Membership, type Person, type ScreenProps, type Team,
} from '@/types/model'

const gradeKeys = Object.keys(grades) as Grade[]
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const searchKey = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

type PersonFormProps = Pick<ScreenProps, 'me' | 'data' | 'busy' | 'save'> & {
  person?: Person
  onSaved: (person: Person) => void
}

function PersonForm({ person, me, data, busy, save, onSaved }: PersonFormProps) {
  const self = person?.id === me.id
  const [draft, setDraft] = useState<Person>(() => person ?? {
    id: crypto.randomUUID(), org_id: me.org_id, name: '', active: true, admin: false, user_id: null,
  })
  const name = draft.name.trim()
  const userId = draft.user_id?.trim().toLowerCase() || null
  const others = data.people.filter(p => p.org_id === me.org_id && p.id !== draft.id)
  const duplicate = name && others.some(p => searchKey(p.name) === searchKey(name))
  const badId = userId && (!uuid.test(userId) ? 'Confira o identificador da conta no Supabase Auth.'
    : others.some(p => p.user_id === userId) ? 'Esta conta já pertence a outro cadastro.' : null)
  const confirmAccess = !self && ((person?.user_id ?? null) !== userId ||
    !!person && person.active !== draft.active || !!person?.admin !== draft.admin)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || badId || !name) return
    const row = self ? { ...me, name } : { ...draft, name, user_id: userId }
    if (await save({ table: 'people', row, create: !person, original: person }, 'Cadastro salvo.')) onSaved(row)
  }

  return <form className="stack" onSubmit={submit}>
    <label className="field">Nome na escala
      <input required maxLength={120} value={draft.name} autoComplete="off"
        onChange={e => setDraft({ ...draft, name: e.target.value })} />
    </label>
    {duplicate && <p className="state-maybe p-2" role="status">Já há um nome semelhante. Confira se são pessoas diferentes.</p>}
    {self ? <p className="muted">Você pode corrigir seu nome. Seu acesso de administrador está protegido.</p>
      : <>
        <label className="line">
          <input type="checkbox" checked={draft.active}
            onChange={e => setDraft({ ...draft, active: e.target.checked })} />
          Cadastro ativo
        </label>
        {!draft.active && <p className="muted">A pessoa perde o acesso a esta congregação. Os vínculos e o histórico ficam preservados.</p>}
        <label className="line">
          <input type="checkbox" checked={draft.admin}
            onChange={e => setDraft({ ...draft, admin: e.target.checked })} />
          Administrador do aplicativo
        </label>
        {draft.admin && <p className="muted">Permite gerenciar todas as equipes desta congregação. O grau de Administração é configurado separadamente.</p>}
        <details className="rounded-xl border p-3">
          <summary className="cursor-pointer font-semibold">{userId ? 'Conta vinculada' : 'Vincular conta de acesso'}</summary>
          <p className="muted my-3">No Supabase Auth, confira a pessoa já convidada em Authentication / Users. Copie o identificador da conta e cole abaixo. Esta tela não envia convites.</p>
          <label className="field">Identificador da conta (UUID)
            <input autoComplete="off" spellCheck={false} maxLength={36} value={draft.user_id ?? ''}
              onChange={e => setDraft({ ...draft, user_id: e.target.value || null })} />
          </label>
        </details>
        {badId ? <p className="text-foreground" role="alert">{badId}</p> :
          !userId && <p className="muted">Sem conta vinculada, o convite fica pendente e a pessoa não pode entrar.</p>}
        {confirmAccess && <label className="flex items-start gap-2" key={[userId, draft.active, draft.admin].join('/')}>
          <input type="checkbox" required />
          Conferi a pessoa e confirmo a alteração de acesso.
        </label>}
      </>}
    <button type="submit" className="action" disabled={busy || !name || !!badId}>
      {person ? 'Salvar cadastro' : 'Salvar e escolher equipe'}
    </button>
  </form>
}

type LinksProps = Pick<ScreenProps, 'data' | 'busy' | 'save'> & { person: Person }
function Links({ person, data, busy, save }: LinksProps) {
  const [member, setMember] = useState<Membership | null>(null)
  const [original, setOriginal] = useState<Membership>()
  const members = data.memberships.filter(m => m.person_id === person.id && m.org_id === person.org_id)
  const degrees = data.grades.filter(g => g.person_id === person.id && g.org_id === person.org_id)
  const invalid = member?.ends_on && member.ends_on < member.starts_on

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!member || busy || invalid) return
    const create = !original
    if (await save({ table: 'memberships', row: member, create, original }, 'Vínculo da equipe salvo.')) setMember(null)
  }

  if (member) return <form className="stack" onSubmit={submit}>
    <h3 className="font-semibold">{teamNames[member.team]}</h3>
    <div className="grid2">
      <label className="field">Data de entrada
        <input type="date" required value={member.starts_on}
          onChange={e => setMember({ ...member, starts_on: e.target.value })} />
      </label>
      <label className="field">Último dia (opcional)
        <input type="date" min={member.starts_on} value={member.ends_on ?? ''}
          onChange={e => setMember({ ...member, ends_on: e.target.value || null })} />
      </label>
    </div>
    {invalid && <p role="alert" className="text-foreground">O último dia deve ser igual ou posterior à entrada.</p>}
    <label className="line">
      <input type="checkbox" checked={member.manager}
        onChange={e => setMember({ ...member, manager: e.target.checked })} />
      Responsável pela equipe
    </label>
    <p className="muted">{member.manager ? 'Poderá consultar as indisponibilidades da equipe enquanto for responsável.' :
      'A pessoa participa do rodízio e pode informar quando não puder atender.'}</p>
    <div className="line">
      <button type="submit" className="action" disabled={busy || !!invalid}>Salvar vínculo</button>
      <button type="button" className="secondary" onClick={() => setMember(null)} disabled={busy}>Voltar</button>
    </div>
  </form>

  return <div className="stack">
    {!person.active && <p className="muted">Cadastro inativo. Os vínculos só dão acesso após a reativação.</p>}
    <section>
      <h3 className="font-semibold">Equipes</h3>
      {teams.map(team => {
        const m = members.find(record => record.team === team)
        return <button type="button" className="flex w-full items-center justify-between gap-2 border-b py-3 text-left"
          key={team} disabled={busy} onClick={() => { setOriginal(m); setMember(m ?? {
            id: crypto.randomUUID(), person_id: person.id, org_id: person.org_id, team,
            starts_on: today(), ends_on: null, manager: false,
          }) }}>
          <span>{teamNames[team]}
            <small className="muted block">{m ? [m.manager ? 'Responsável' : 'Integrante', fmt(m.starts_on),
              m.ends_on ? 'até ' + fmt(m.ends_on) : 'sem prazo'].join(' · ') : 'Vincular à equipe'}</small>
          </span>
          <ChevronRight size={18} aria-hidden />
        </button>
      })}
    </section>
    <section>
      <h3 className="font-semibold">Graus na congregação</h3>
      <p className="muted my-2">Cada grau permite informar serviços extras. A gestão do aplicativo e a participação nas equipes são independentes.</p>
      {gradeKeys.map(grade => {
        const previous = degrees.find(g => g.grade === grade)
        const action = previous?.active ? 'Desativar' : 'Ativar'
        const toggle = () => {
          const row = {
            id: previous?.id ?? crypto.randomUUID(), org_id: person.org_id, person_id: person.id,
            grade, active: !previous?.active,
          }
          return save({ table: 'grades', row, create: !previous, original: previous }, 'Grau atualizado.')
        }
        return <div className="split border-b py-2" key={grade}>
          <span>{grades[grade]} <small className="muted">{previous?.active ? 'Ativo' : 'Inativo'}</small></span>
          <button className="secondary" type="button" disabled={busy} aria-label={action + ' ' + grades[grade]}
            onClick={toggle}>{action}</button>
        </div>
      })}
    </section>
  </div>
}

type Editor = { view: 'details'; person: Person } | { view: 'profile'; person?: Person } | { view: 'links'; person: Person }

export default function Register({ data, me, month, save, busy, org }: ScreenProps) {
  const [editor, setEditor] = useState<Editor | null>(null)
  const [query, setQuery] = useState('')
  const [team, setTeam] = useState<Team | ''>('')
  const [grade, setGrade] = useState<Grade | ''>('')
  const [state, setState] = useState('')

  if (!me.active || !me.admin) return <p className="panel">Cadastro restrito à administração do aplicativo.</p>

  const selected = editor?.view === 'details' ? data.people.find(p => p.org_id === me.org_id && p.id === editor.person.id) : undefined
  const rows = data.people
    .filter(p => p.org_id === me.org_id && searchKey(p.name).includes(searchKey(query)))
    .filter(p => !state || (state === 'inactive' ? !p.active : p.active && (state !== 'pending' || !p.user_id)))
    .map(person => ({
      person,
      members: data.memberships.filter(m => m.person_id === person.id && m.org_id === me.org_id && activeInMonth(m, month)),
      degrees: data.grades.filter(g => g.person_id === person.id && g.org_id === me.org_id && g.active),
    }))
    .filter(r => (!team || r.members.some(m => m.team === team)) && (!grade || r.degrees.some(g => g.grade === grade)))
    .sort((a, b) => {
      const role = (entry: typeof a) => entry.members.map(m => teamNames[m.team]).sort().join(', ') || '￿'
      return Number(b.person.admin) - Number(a.person.admin) || role(a).localeCompare(role(b), 'pt-BR') ||
        a.person.name.localeCompare(b.person.name, 'pt-BR')
    })

  return <div className="stack">
    <div className="split">
      <div><h2>Cadastros</h2><p className="muted">Equipes e acessos em {label(month)}. Para participar do rodízio, basta ter o cadastro e a ficha da equipe.</p></div>
      <button type="button" className="action" disabled={busy} onClick={() => setEditor({ view: 'profile' })}>
        <UserPlus size={18} aria-hidden /> Nova pessoa
      </button>
    </div>
    <section className="panel">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="field">Buscar por nome
          <input type="search" autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
        <label className="field">Equipe no mês
          <select value={team} onChange={e => setTeam(e.target.value as Team | '')}>
            <option value="">Todas as equipes</option>
            {teams.map(t => <option key={t} value={t}>{teamNames[t]}</option>)}
          </select>
        </label>
        <label className="field">Grau ativo
          <select value={grade} onChange={e => setGrade(e.target.value as Grade | '')}>
            <option value="">Todos os graus</option>
            {gradeKeys.map(g => <option key={g} value={g}>{grades[g]}</option>)}
          </select>
        </label>
        <label className="field">Situação
          <select value={state} onChange={e => setState(e.target.value)}>
            <option value="">Todas as pessoas</option>
            <option value="active">Ativas</option>
            <option value="inactive">Inativas</option>
            <option value="pending">Sem acesso individual</option>
          </select>
        </label>
      </div>
    </section>
    <p className="muted" aria-live="polite">{rows.length === 1 ? '1 pessoa' : rows.length + ' pessoas'}</p>
    {rows.length === 0 && <p className="panel">Nenhuma pessoa encontrada. Confira os filtros ou cadastre uma pessoa.</p>}
    {rows.map(({ person: p, degrees, members }) =>
      <article key={p.id} className="panel split">
        <div className="min-w-0">
          <h3 className="font-semibold break-words">{p.name}{p.id === me.id && ' (você)'}
            {p.admin && <span className="badge ml-2">Admin</span>}</h3>
          <p className="muted">{!p.active ? 'Cadastro inativo' : p.user_id ? 'Conta vinculada' : 'Sem acesso individual'}</p>
          {(members.length > 0 || degrees.length > 0) && <div className="line mt-2">
            {degrees.map(g => <span key={g.id} className="badge">{grades[g.grade]}</span>)}
            {members.map(m => <span key={m.id} className="badge">{teamNames[m.team]}{m.manager && ' · Responsável'}</span>)}
          </div>}
        </div>
        <div className="line">
          <button type="button" className="secondary" aria-label={'Ver ficha de ' + p.name} disabled={busy}
            onClick={() => setEditor({ view: 'details', person: p })}><Eye size={16} aria-hidden /> Ver ficha</button>
          <button type="button" className="secondary" aria-label={'Editar ' + p.name} disabled={busy}
            onClick={() => setEditor({ view: 'profile', person: p })}><Pencil size={16} aria-hidden /> Editar</button>
          <button type="button" className="secondary" aria-label={'Equipes e graus de ' + p.name} disabled={busy}
            onClick={() => setEditor({ view: 'links', person: p })}><Users size={16} aria-hidden /> Equipes e graus</button>
        </div>
      </article>)}
    {selected && <Modal title={selected.name} onClose={() => setEditor(null)}>
      <div className="stack">
        <div><small className="eyebrow">Comum</small><h3>{org}</h3></div>
        <div><h3>Acesso ao aplicativo</h3>
          <p>{!selected.active ? 'Cadastro inativo' : !selected.user_id ? 'Sem acesso individual' : 'Conta vinculada'}</p>
          <p>{selected.admin ? 'Administrador do aplicativo' : 'Acesso conforme vínculos'}</p>
        </div>
        <div><h3>Graus na congregação</h3>
          <p>{data.grades.filter(g => g.org_id === me.org_id && g.person_id === selected.id && g.active)
            .map(g => grades[g.grade]).join(' e ') || 'Nenhum grau ativo informado'}</p>
        </div>
        <div className="stack"><h3>Equipes em {label(month)}</h3>
          {data.memberships.filter(m => m.org_id === me.org_id && m.person_id === selected.id && activeInMonth(m, month))
            .map(m => <div className="record" key={m.id}>
              <strong>{teamNames[m.team]} · {m.manager ? 'Responsável' : 'Integrante'}</strong>
              <p className="muted">Desde {fmt(m.starts_on)}{m.ends_on ? ' até ' + fmt(m.ends_on) : ''}</p>
              {selected.active && <p className="badge mt-2">{responseLabels[statusFor(data, m, month)]}</p>}
            </div>)}
          {!data.memberships.some(m => m.org_id === me.org_id && m.person_id === selected.id && activeInMonth(m, month)) &&
            <p className="muted">Nenhum vínculo neste mês.</p>}
        </div>
        <div className="line">
          <button className="secondary" onClick={() => setEditor({ view: 'profile', person: selected })}>Editar cadastro</button>
          <button className="action" onClick={() => setEditor({ view: 'links', person: selected })}>Equipes e graus</button>
        </div>
      </div>
    </Modal>}
    {editor && editor.view !== 'details' && <Modal title={editor.view === 'links' ? editor.person.name : editor.person ? 'Editar cadastro' : 'Nova pessoa'}
      onClose={() => { if (!busy) setEditor(null) }}>
      {editor.view === 'profile' ?
        <PersonForm person={editor.person} me={me} data={data} save={save} busy={busy}
          onSaved={person => setEditor(editor.person ? null : { view: 'links', person })} /> :
        <Links person={editor.person} data={data} save={save} busy={busy} />}
    </Modal>}
  </div>
}
