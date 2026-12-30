import { useId } from 'react'
import type { Roster } from '@/types/draft'
import type { RotationRules } from '@/lib/autoRoster'
import { serviceCatalog, serviceTitle, type ServiceAccess } from '@/lib/serviceAccess'
import { servicePeople, specialGrants } from '@/lib/servicePeople'
import './MemberServices.css'

type Props = {
  access: ServiceAccess
  rules: RotationRules
  roster: Roster
  service: string
  selected: string[]
  onChange: (names: string[]) => void
  confirm: boolean
  onConfirm: (ok: boolean) => void
}

export function ServicePeople({ access, rules, roster, service, selected, onChange, confirm, onConfirm }: Props) {
  const id = useId()
  const people = servicePeople(access, rules, roster, service)
  const available = serviceCatalog(access).includes(service)
  const names = people.filter(p => !p.locked && selected.includes(p.name)).map(p => p.name)
  const grants = specialGrants(access, rules, service, names)

  return <section aria-labelledby={id} className="ms-sheet">
    <div className="split">
      <h3 id={id}>Quem pode atender</h3>
      {!!people.length && <span role="status" className="badge">{names.length} de {people.length}</span>}
    </div>
    {!available ? <p className="muted">Escolha um serviço ativo para marcar integrantes.</p>
      : !people.length ? <p className="muted">Nenhum integrante nesta equipe no mês selecionado.</p>
      : <>
        <p className="muted">A seleção vale para todas as datas de <strong>{serviceTitle(service)}</strong>. Os dias e postos de cada pessoa continuam valendo.</p>
        <details key={service}>
          <summary className="cursor-pointer py-3 font-semibold text-primary">
            {names.length ? 'Ver e alterar integrantes' : 'Escolher integrantes'}
          </summary>
          <fieldset className="ms-choices">
            <legend className="sr-only">Integrantes para {serviceTitle(service)}</legend>
            {people.map(({ name, locked }) => {
              const checked = names.includes(name)
              return <label key={name} data-selected={checked} data-locked={!!locked}>
                <input type="checkbox" checked={checked} disabled={!!locked} onChange={event => {
                  onConfirm(false)
                  onChange(event.target.checked ? [...names, name] : names.filter(n => n !== name))
                }}/>
                <span>{name}{locked && <small>{locked}</small>}</span>
              </label>
            })}
          </fieldset>
        </details>
        {!names.length && <p className="notice">Sem integrantes marcados, as vagas ficam em aberto.</p>}
        {!!grants.length && <div className="notice">
          <p>Novas habilitações para o rodízio especial</p>
          <ul>{grants.map(grant => <li key={grant}>{grant}</li>)}</ul>
          <label className="line">
            <input type="checkbox" checked={confirm} required onChange={e => onConfirm(e.target.checked)}/>
            Confirmo as novas habilitações
          </label>
        </div>}
      </>}
  </section>
}
