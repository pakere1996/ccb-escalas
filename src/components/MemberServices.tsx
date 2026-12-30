import { useRef, useState, type FormEvent } from 'react'
import { Archive, ArchiveRestore, ArrowUp, Check, Pencil, Plus, Trash2 } from 'lucide-react'
import { Modal } from '@/components/Shared'
import { shortDays } from '@/lib/logic'
import type { RotationRules } from '@/lib/autoRoster'
import type { TeamSetup } from '@/lib/teamSetup'
import { addServiceType, changeServiceType, isServiceInactive, newQualifications, serviceCatalog, serviceChoices,
  serviceTitle, serviceTypeUses, setMemberServices, type ServiceAccess, type ServiceChange } from '@/lib/serviceAccess'
import { panelNames, type Roster } from '@/types/draft'
import './MemberServices.css'

type Props = {
  setup?: TeamSetup
  protectedTypes?: string[]
  roster: Roster
  rules?: RotationRules
  access: ServiceAccess
  busy: boolean
  save: (next: ServiceAccess) => Promise<void>
  editDays: (name: string) => void
  moveUp?: (index: number) => void
}
type Editor = { kind: 'person' | 'type' | 'new' | 'manage'; key: string }
type Member = { name: string; index: number; choices: ReturnType<typeof serviceChoices> }
type Entry = { key: string; label: string; selected: boolean; locked?: string }

const count = (n: number, noun: string) => n + ' ' + noun + (n === 1 ? '' : 's')
const searchKey = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const active = (member: Member) => member.choices.filter(c => c.selected).map(c => c.service)

export default function MemberServices({ roster, rules, setup, protectedTypes, access, busy, save, editDays, moveUp }: Props) {
  const [view, setView] = useState<'person' | 'type'>('person')
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<Editor>()
  const [receipt, setReceipt] = useState('')
  const trigger = useRef<HTMLButtonElement | null>(null)
  const { team } = roster
  const people = roster.people.map((name, index) => ({
    name, index, choices: serviceChoices(team, name, rules, access),
  }))
  const catalog = serviceCatalog(access)
  const byPerson = view === 'person'
  const organ = team === 'organistas'
  const term = searchKey(query)
  const list = byPerson ? people.filter(m => searchKey(m.name).includes(term)) : []
  const types = byPerson ? [] : catalog.filter(s => searchKey(serviceTitle(s)).includes(term))
  const archived = byPerson ? [] : (access.inactive ?? []).filter(s=>searchKey(s).includes(term))

  function show(next: typeof view) {
    setView(next)
    setQuery('')
    setReceipt('')
  }
  function open(button: HTMLButtonElement, kind: Editor['kind'], key = '') {
    trigger.current = button
    setReceipt('')
    setEditor({kind, key})
  }
  function close(message = '') {
    if (message && (editor?.kind === 'new' || editor?.kind === 'manage')) show('type')
    setEditor(undefined)
    setReceipt(message)
    const button = trigger.current
    requestAnimationFrame(() => button?.focus({ preventScroll: true }))
  }

  return <section className="ms-list" aria-label="Habilitações da equipe">
    <div className="split">
      <h3>Quem pode atender</h3>
      <button type="button" className="text-button" aria-haspopup="dialog" disabled={busy} onClick={e => open(e.currentTarget, 'new')}>
        <Plus aria-hidden/> Novo tipo
      </button>
    </div>
    <p className="muted">Escolha uma pessoa para marcar seus serviços ou um serviço para marcar a equipe.</p>
    <div className="ms-switch" role="group" aria-label="Organizar habilitações">
      <button type="button" aria-pressed={byPerson} onClick={() => show('person')}>Por pessoa</button>
      <button type="button" aria-pressed={!byPerson} onClick={() => show('type')}>Por serviço</button>
    </div>
    {(byPerson ? people.length : catalog.length+(access.inactive?.length ?? 0)) >= 8 && <input type="search" value={query}
      aria-label={byPerson ? 'Buscar integrante' : 'Buscar serviço'} placeholder={byPerson ? 'Buscar integrante' : 'Buscar serviço'}
      onChange={e => setQuery(e.target.value)}/>}
    {receipt && <p role="status" className="receipt"><Check aria-hidden/>{receipt}</p>}
    {byPerson && !people.length ? <p className="muted">Adicione o primeiro integrante abaixo.</p>
      : !list.length && !types.length && !archived.length && <p className="muted" role="status">Nenhum resultado. Tente outro nome.</p>}
    <ul>
      {list.map(member => {
        const { name, index } = member
        const sound = team === 'som' ? rules?.som.find(p => p.name === name) : undefined
        const profile=setup?.profiles.find(m=>m.name===name)
        const allDays = profile ? profile.active && !profile.skipFirst && !profile.skipLast && profile.week.every(d=>d.length===3)
          : sound && !sound.skipEdges && new Set(sound.weekdays).size === 7
        const pending = !profile && team === 'som' && roster.month > '2027-01' && rules && !sound?.weekdays.length && !sound?.rjm
        const days = roster.soundDays?.find(p => p.name === name)?.weekdays
        const allowed = active(member)
        const jobs = roster.rows.flatMap(r => r.slots).filter(s => s.name === name).length
        return <li key={name}>
          <button type="button" className="ms-row" disabled={busy} aria-haspopup="dialog" onClick={e => open(e.currentTarget, 'person', name)}>
            <span>
              <strong>{organ && (index + 1) + '. '}{name}</strong>
              {profile&&!profile.active&&<span>Inativo no rodízio</span>}
              <span>{access.members.some(p=>p.name===name) ? 'Seleção personalizada' : 'Padrão da equipe'}</span>
              <span>{count(allowed.length,'serviço')} · {count(jobs,'posto')} no mês</span>
              {allDays && <span>Todos os dias · {allowed.includes('R.J.M.') ? 'Inclui R.J.M.' : 'Sem R.J.M.'}</span>}
            </span>
            <Pencil size={17} aria-hidden/><span className="sr-only">Editar serviços</span>
          </button>
          {pending && <button type="button" className="text-button" disabled={busy} onClick={() => editDays(name)}
            aria-label={'Confirmar dias de ' + name}>{days?.map(d => shortDays[d]).join(' · ') || 'Confirmar dias'}</button>}
          {organ && index > 0 && moveUp && !term && <button type="button" className="text-button" disabled={busy}
            aria-label={'Subir ' + name + ' na ordem'} onClick={() => moveUp(index)}><ArrowUp aria-hidden/> Subir</button>}
        </li>
      })}
      {types.map(type => {
        const total = people.filter(p => active(p).includes(type)).length
        return <li key={type}>
          <button type="button" className="ms-row" disabled={busy} aria-haspopup="dialog" onClick={e => open(e.currentTarget, 'type', type)}>
            <span>
              <strong>{serviceTitle(type)}</strong>
              <span>{count(total,'integrante')}{access.custom.includes(type) && ' · Criado na equipe'}</span>
            </span>
            <Pencil size={17} aria-hidden/><span className="sr-only">Editar integrantes</span>
          </button>
          {access.custom.includes(type) && <button type="button" className="text-button" disabled={busy}
            aria-label={'Gerenciar tipo '+type} aria-haspopup="dialog" onClick={e=>open(e.currentTarget,'manage',type)}>
            Gerenciar tipo
          </button>}
        </li>
      })}
    </ul>
    {!!archived.length && <details open={!!term}>
      <summary className="py-3 font-semibold text-primary">Tipos arquivados ({archived.length})</summary>
      <p className="muted">As regras ficam suspensas até a reativação do tipo.</p>
      <ul>{archived.map(type=><li key={type}>
        <button type="button" className="ms-row" disabled={busy} aria-haspopup="dialog"
          onClick={e=>open(e.currentTarget,'manage',type)}>
          <span><strong>{type}</strong><span>Gerenciar ou reativar</span></span>
          <ArchiveRestore size={17} aria-hidden/>
        </button>
      </li>)}</ul>
    </details>}
    {editor && (editor.kind==='manage' ?
      <TypeSheet type={editor.key} {...{roster,setup,protectedTypes,access,busy,save,close}}/> :
      <ServiceSheet {...{editor, people, rules, access, busy, save, close}}/>)}
  </section>
}

type TypeSheetProps = Pick<Props,'access'|'busy'|'save'|'roster'|'setup'|'protectedTypes'> & {
  type:string
  close:(message?:string)=>void
}

function TypeSheet({type,roster,setup,protectedTypes,access,busy,save,close}:TypeSheetProps) {
  const [input,setInput]=useState(type)
  const [removing,setRemoving]=useState(false)
  const [failure,setFailure]=useState('')
  const [saving,setSaving]=useState(false)
  const sending=useRef(false)
  const locked=busy||saving
  const links={roster,setup,protectedTypes}
  const uses=serviceTypeUses(access,type,links)
  const archived=isServiceInactive(access,type)
  async function apply(change:ServiceChange) {
    if (locked || sending.current) return
    sending.current=true
    setSaving(true)
    setFailure('')
    try {
      const next=changeServiceType(access,type,change,links)
      await save(next)
      const title={rename:'Nome salvo',archive:'Tipo arquivado',restore:'Tipo reativado',delete:'Tipo excluído'}
      close(title[change.action]+' · '+(change.action==='rename'?change.name.trim():type))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : 'Não foi possível salvar o tipo de serviço.')
    } finally {
      sending.current=false
      setSaving(false)
    }
  }
  return <Modal title={removing?'Excluir tipo de serviço?':'Gerenciar tipo'} onClose={()=>{if(!locked&&!sending.current)close()}}>
    <div className="ms-sheet" aria-busy={saving}>
      <strong>{type} · {panelNames[access.team]}</strong>
      {removing ? <>
        <p>Esta ação remove o tipo deste cadastro. Para pausar o uso e manter o nome, escolha arquivar.</p>
        <button type="button" className="secondary" disabled={locked} onClick={()=>{setFailure('');setRemoving(false)}}>Voltar</button>
        <button type="button" className="danger" disabled={locked} onClick={()=>apply({action:'delete'})}>Confirmar exclusão</button>
      </> : <>
        {!!uses.length && <p className="notice">Este tipo tem vínculos com {uses.join(', ')}. Para renomear ou excluir, retire os vínculos primeiro.</p>}
        {!uses.length && <form className="ms-sheet" onSubmit={e=>{e.preventDefault();void apply({action:'rename',name:input})}}>
          <label className="field">Nome do tipo<input value={input} disabled={locked} maxLength={80} required
            onChange={e=>{setInput(e.target.value);setFailure('')}}/></label>
          <button type="submit" className="action" disabled={locked||!input.trim()||input.trim()===type}>Salvar nome</button>
        </form>}
        <p className="muted">{archived?'Ao reativar, as habilitações e as recorrências ativas voltarão a valer nas próximas escalas.':
          'Arquivar suspende as novas sugestões e as recorrências. As habilitações, as indisponibilidades e as escalas salvas serão mantidas.'}</p>
        {archived?<button type="button" className="secondary" disabled={locked} onClick={()=>apply({action:'restore'})}>
          <ArchiveRestore aria-hidden size={18}/>Reativar tipo</button>:
          <button type="button" className="secondary" disabled={locked} onClick={()=>apply({action:'archive'})}>
            <Archive aria-hidden size={18}/>Arquivar tipo</button>}
        {!uses.length && <button type="button" className="danger" disabled={locked} onClick={()=>{setFailure('');setRemoving(true)}}>
          <Trash2 aria-hidden size={18}/>Excluir tipo</button>}
      </>}
      {failure && <p role="alert">{failure}</p>}
    </div>
  </Modal>
}

type SheetProps = Pick<Props,'access'|'busy'|'save'|'rules'> & {
  editor: Editor
  people: Member[]
  close: (message?: string) => void
}

function ServiceSheet({editor, people, rules, access, busy, save, close}: SheetProps) {
  const byPerson = editor.kind === 'person'
  const creating = editor.kind === 'new'
  const person = people.find(p => p.name === editor.key)
  const entries: Entry[] = byPerson ? (person?.choices ?? []).map(c => ({
    key: c.service, label: serviceTitle(c.service), selected: c.selected, locked: c.locked,
  })) : people.map(m => {
    const choice = m.choices.find(c => c.service === editor.key)
    return { key: m.name, label: m.name, selected: !!choice?.selected, locked: choice?.locked }
  })
  const [input, setInput] = useState('')
  const [selected, setSelected] = useState(() => entries.filter(c => c.selected).map(c => c.key))
  const [failure, setFailure] = useState('')
  const [confirm, setConfirm] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const sending = useRef(false)
  const errorText = useRef<HTMLParagraphElement>(null)
  const locked = busy || saving
  const changed = entries.filter(c => !c.locked && c.selected !== selected.includes(c.key))
  const title = creating ? 'Novo tipo de serviço' : byPerson ? 'Serviços de ' + editor.key : serviceTitle(editor.key)
  const disabled = creating ? !input.trim() : !changed.length
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (locked || sending.current || disabled) return
    sending.current = true
    setSaving(true)
    setFailure('')
    try {
      let next = access
      let key = editor.key
      if (creating) {
        next = addServiceType(access, input)
        key = next.custom.find(s => !access.custom.includes(s)) ?? ''
        if (!key) throw Error('Confira o nome do serviço.')
      }
      if (byPerson) next = setMemberServices(next, editor.key, selected)
      else {
        // Only changed members get a personal selection. All others keep their current rules.
        for (const member of people) {
          if (!changed.some(c => c.key === member.name)) continue
          const rest = active(member).filter(s => s !== key)
          next = setMemberServices(next, member.name, selected.includes(member.name) ? [...rest, key] : rest)
        }
      }
      const grants = newQualifications(access,next,rules)
      if (grants.length && !confirm.length) {
        setConfirm(grants)
        return
      }
      await save(next)
      close(byPerson ? 'Serviços de ' + key + ' salvos.' :
        (creating ? 'Serviço cadastrado' : 'Seleção salva') + ' · ' + serviceTitle(key) + ' · ' + count(selected.length, 'integrante'))
    } catch (error) {
      setFailure(error instanceof Error && error.message ? error.message : 'Não foi possível salvar. Confira a conexão e tente novamente.')
      requestAnimationFrame(() => errorText.current?.scrollIntoView({block: 'nearest'}))
    } finally {
      sending.current = false
      setSaving(false)
    }
  }
  if (confirm.length) return <Modal title="Confirmar novas habilitações?" onClose={() => { if (!locked) setConfirm([]) }}>
    <p>Confira quem poderá participar do rodízio especial da equipe {panelNames[access.team]}.</p>
    <ul>{confirm.map(item=><li key={item}>{item}</li>)}</ul>
    <p className="muted">A seleção ficará salva para os próximos meses. As designações existentes serão mantidas.</p>
    {failure && <p role="alert">{failure}</p>}
    <button type="button" className="action" disabled={locked} onClick={submit}>Confirmar e salvar</button>
    <button type="button" className="secondary" disabled={locked} onClick={()=>setConfirm([])}>Rever seleção</button>
  </Modal>
  const suggestions=['Santa Ceia','Batismo','Reunião de examinadoras','Reunião administrativa',
    'Ensaio de cordas','Ensaio de madeiras','Ensaio de metais','Ensaio regional','Reunião de oração']
    .filter(s=>!access.custom.some(item=>searchKey(item)===searchKey(s)))
  return <Modal title={title} onClose={() => { if (!locked && !sending.current) close() }}>
    <form onSubmit={submit} className="ms-sheet" aria-busy={saving}>
      <strong>{panelNames[access.team]}</strong>
      {creating && <label className="field">Nome do serviço
        <input required maxLength={80} value={input} disabled={locked}
          onChange={e => {setInput(e.target.value); setFailure('')}}/>
      </label>}
      {creating && suggestions.length>0 && <details>
        <summary className="text-primary font-semibold">Escolher um nome sugerido</summary>
        <div className="line mt-2">{suggestions.map(s=><button type="button" key={s}
          className="secondary" disabled={locked} onClick={()=>{setInput(s);setFailure('')}}>{s}</button>)}</div>
      </details>}
      <p className="muted">{creating ? 'Somente quem você marcar poderá atender a este serviço. Você também pode escolher depois.'
        : 'Marque os serviços ou integrantes habilitados. As regras de dias e postos continuam valendo.'}</p>
      {entries.length > 0 ? <fieldset className="ms-choices" disabled={locked}>
        <legend>{byPerson ? 'Em quais serviços pode atender?' : 'Quem pode atender?'}</legend>
        {entries.map(item => {
          const checked = selected.includes(item.key)
          return <label key={item.key} data-selected={checked} data-locked={!!item.locked}>
            <input type="checkbox" checked={checked} disabled={!!item.locked} onChange={e => {
              const add = e.target.checked
              setSelected(old => add ? [...old, item.key] : old.filter(k => k !== item.key))
              setFailure('')
            }}/>
            <span>{item.label}{item.locked && <small>{item.locked}</small>}</span>
          </label>
        })}
      </fieldset> : <p className="muted">Adicione integrantes à equipe para poder selecioná-los.</p>}
      {!selected.length && !creating && !!entries.length && <p className="notice">{byPerson ?
        'Sem serviços marcados, esta pessoa fica fora das novas sugestões.' :
        'Sem integrantes marcados, o serviço fica sem cobertura nas novas sugestões.'}</p>}
      <p className="muted">{access.team==='organistas'?'Vale para os rodízios desta equipe.':'Vale a partir de fevereiro de 2027.'} As escalas salvas serão mantidas.</p>
      <div className="ms-save">
        {failure && <p ref={errorText} role="alert">{failure}</p>}
        <span role="status">{count(selected.length,byPerson ? 'serviço' : 'integrante')} {selected.length === 1 ? 'marcado' : 'marcados'}</span>
        <button type="submit" className="action" disabled={disabled || locked}>
          <Check aria-hidden/>{saving ? 'Salvando…' : creating ? 'Cadastrar serviço' : byPerson ? 'Salvar serviços' : 'Salvar integrantes'}
        </button>
      </div>
    </form>
  </Modal>
}
