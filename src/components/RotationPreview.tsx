import { useMemo, useState } from 'react'
import { Check, ImageDown } from 'lucide-react'
import RosterImage from './RosterImage'
import { Modal } from './Shared'
import { emptyStandardRows, propose, type Proposal, type RotationRules } from '@/lib/autoRoster'
import { draftWarnings, firstSaturday, rehearsal, serviceOrder, usesMonthlyPair } from '@/lib/draft'
import { rehearsalOwner } from '@/lib/autoPorta'
import { serviceLabel } from '@/lib/services'
import { activeSchedule, type ServiceAccess } from '@/lib/serviceAccess'
import type { TeamSetup } from '@/lib/teamSetup'
import { fmt, label, shortDays } from '@/lib/logic'
import { panelNames, type Roster, type ServiceRow } from '@/types/draft'

type Props = {
  roster: Roster
  previous?: Roster
  rules?: RotationRules
  access?: ServiceAccess
  setup?: TeamSetup
  collective?:boolean
  replacing?:boolean
  congregation?:string
  busy: boolean
  failure: string
  save: (value: Roster) => void
  close: () => void
}

function CollectiveReview({plan, rules, access, busy, failure, save, close, replacing, congregation}:
  Omit<Props, 'roster'> & {plan:Proposal}) {
  const [showImage,setShowImage]=useState(false)
  const [confirmed,setConfirmed]=useState(false)
  const result=plan.roster
  const {team,rows,reserve}=result
  const needsPair=rows.some(row=>usesMonthlyPair(team,row)) && !reserve.trim()
  const complete=rows.length>0 && !plan.vacancies && !needsPair
  const canExport=complete && !!congregation?.trim()
  if(showImage && canExport) {
    return <RosterImage roster={result} congregation={congregation} soundRules={rules?.som}
      portaRules={rules?.porta} close={()=>setShowImage(false)}/>
  }
  const days=new Map<string,ServiceRow[]>()
  for(const row of [...rows].sort(serviceOrder)) {
    const day=days.get(row.date)??[]
    day.push(row)
    days.set(row.date,day)
  }
  return <Modal title="Conferir escala" onClose={close}>
    <div role="status">
      <strong>{panelNames[team]} · {label(result.month+'-01')}</strong>
      <p className="muted">{days.size} {days.size===1?'dia':'dias'} · {rows.length} {rows.length===1?'serviço':'serviços'}</p>
    </div>
    {!rows.length ? <p className="notice">Confira os serviços e as datas deste mês. A prévia está vazia.</p> :
      !complete && <p className="notice">
        {plan.vacancies>0 && (plan.vacancies===1?'Falta preencher uma vaga. ':'Faltam preencher '+plan.vacancies+' vagas. ')}
        {needsPair && 'Falta definir a dupla do mês. '}
        Confira os postos e os integrantes antes de salvar ou baixar o PNG.
      </p>}
    {plan.warnings.length===1 && <p className="notice">{plan.warnings[0]}</p>}
    {plan.warnings.length>1 && <details className="notice">
      <summary className="font-semibold">Conferir {plan.warnings.length} avisos</summary>
      <ul className="grid gap-2">{plan.warnings.map(w=><li key={w}>{w}</li>)}</ul>
    </details>}
    {complete ? <div className="grid gap-2">
      {canExport && <button className="action" disabled={busy} onClick={()=>setShowImage(true)}>
        <ImageDown aria-hidden/>Ver e baixar PNG
      </button>}
      {replacing && <label className="line notice">
        <input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>
        Substituir a prévia que já está salva neste mês.
      </label>}
      <button className="secondary" disabled={busy || (replacing && !confirmed)} onClick={()=>save(result)}>
        <Check aria-hidden/>{busy?'Salvando…':'Salvar sem publicar'}
      </button>
      <p className="muted">Depois de salvar, você pode publicar em Escala e trocas.</p>
    </div> : <button className="secondary" disabled={busy} onClick={close}>Voltar para ajustar</button>}
    {failure && <p role="alert">{failure}</p>}
    {reserve && <p className="receipt"><strong>{team==='som'?'Extras':'Dupla do mês'} · {reserve}</strong></p>}
    <ol className="divide-y">
      {[...days].map(([date,events])=><li key={date} className="flex items-start gap-3 py-3">
        <time dateTime={date} className="shrink-0 rounded-lg bg-[#eef4f7] px-2 py-1 text-center text-primary">
          <strong className="block text-lg leading-tight">{date.slice(-2)}</strong>
          <span className="text-sm">{shortDays[new Date(date+'T00:00Z').getUTCDay()]}</span>
        </time>
        <div className="min-w-0 flex-1 space-y-3">
          {events.map(row=>{
            const owner=team==='porta' && row.service===rehearsal ? rehearsalOwner(row,rules?.porta??[],result.blocks,access) : ''
            const posts=new Map<string,string[]>()
            for(const {post,name} of row.slots) posts.set(post,[...(posts.get(post)??[]),name||'Vaga em aberto'])
            return <div key={row.id}>
              <h3 className="text-primary">{serviceLabel(row.service)} · {row.time||'Horário a confirmar'}</h3>
              {owner && <p>Ensaio · {owner}</p>}
              {usesMonthlyPair(team,row) && <p>Dupla do mês · {reserve||'A definir'}</p>}
              {[...posts].map(([post,names])=><p key={post}>
                {post!==row.service && <span className="muted">{post} · </span>}{names.join(', ')}
              </p>)}
              {draftWarnings(result,row).map(w=><p className="jp-issue" key={w}>{w}</p>)}
            </div>
          })}
        </div>
      </li>)}
    </ol>
    {complete && <button className="secondary" disabled={busy} onClick={close}>Voltar sem salvar</button>}
  </Modal>
}

export default function RotationPreview({roster, previous, rules, access, setup, busy, failure, save, close, collective, congregation, replacing}: Props) {
  const [includeCalendar, setCalendar] = useState(!roster.generated)
  const [replaceEmpty, setReplaceEmpty] = useState(false)
  const empty=useMemo(()=>setup?.schedule?.some(r=>r.active)?emptyStandardRows(roster):[],[roster,setup])
  const { plan, error } = useMemo(() => {
    try {
      const input=includeCalendar && replaceEmpty ? {...roster,rows:roster.rows.filter(r=>!empty.includes(r))}:roster
      return { plan: propose(input,previous,rules,includeCalendar,access,setup) }
    } catch (err) {
      return { error: err instanceof Error ? err.message : 'Confira as regras e o cadastro da equipe.' }
    }
  }, [roster,previous,rules,includeCalendar,access,setup,replaceEmpty,empty])

  const team = roster.team
  const heading = panelNames[team] + ' · ' + label(roster.month + '-01')
  const result = plan?.roster
  if (collective && plan) return <CollectiveReview plan={plan} congregation={congregation} rules={rules}
    access={access} busy={busy} failure={failure} save={save} close={close} replacing={replacing}/>
  return <Modal title={plan ? 'Conferir escala' : 'Gerar escala'} onClose={close}>
    <strong>{heading}</strong>
    {error && <p role="alert">{error}</p>}
    {plan && result && <>
      <p className="receipt" role="status">{plan.assigned} {plan.assigned===1?'posto preenchido':'postos preenchidos'} · {plan.added} {plan.added===1?'novo serviço':'novos serviços'}</p>
      {team === 'porta' && !setup?.schedule && <p className="muted">Reunião de encarregados em {fmt(firstSaturday(roster.month))} às 14h, sem postos da Porta.</p>}
      {setup?.schedule && <p className="muted">Calendário personalizado · {activeSchedule(setup,access).schedule?.filter(r=>r.active).length} regras ativas. Os nomes salvos serão mantidos.</p>}
      {!collective && roster.rows.length>0 && <label className="line"><input type="checkbox" checked={includeCalendar} disabled={busy} onChange={e=>{setCalendar(e.target.checked);setReplaceEmpty(false)}}/>
        Incluir serviços regulares que estiverem faltando</label>}
      {!collective && includeCalendar && empty.length>0 && <><label className="line"><input type="checkbox" checked={replaceEmpty} disabled={busy} onChange={e=>setReplaceEmpty(e.target.checked)}/>
        Refazer serviços padrão sem nomes ({empty.length})</label>
        {replaceEmpty && <p className="notice">Ao salvar, as novas regras substituirão estas linhas vazias do calendário padrão. Confira as datas antes de salvar.</p>}</>}
      {!collective && includeCalendar && roster.rows.length>0 && <p className="muted">Os nomes existentes foram mantidos. Se já cancelou ou remarcou serviços, desmarque a opção para preservar o calendário.</p>}
      {plan.vacancies>0 && <p className="notice">{plan.vacancies} vaga(s) ainda em aberto. Confira antes de compartilhar.</p>}
      {plan.warnings.map(w=><p className="notice" key={w}>{w}</p>)}
      <p className="muted">Confira os nomes e os avisos. Salvar mantém esta escala em rascunho na sua área privada.</p>
      {result.reserve && <strong>{team==='som'?'Extras':'Dupla do mês'} · {result.reserve}</strong>}
      <div className="jp-plan">
        {result.rows.map(row=>{
          const owner=team==='porta' && row.service===rehearsal ? rehearsalOwner(row,rules?.porta??[],result.blocks,access) : ''
          return <div key={row.id}>
            <strong>{fmt(row.date).slice(0,5)} · {serviceLabel(row.service)}</strong>
            <span className="muted">{row.time||'Horário a confirmar'}</span>
            {owner && <span>Ensaio · {owner}</span>}
            {usesMonthlyPair(team,row) && <span>Dupla do mês · {result.reserve||'A definir'}</span>}
            {row.slots.map((slot,i)=><span key={i}>{slot.post!==row.service&&slot.post+' · '}{slot.name||'Vaga'}</span>)}
            {draftWarnings(result,row).map(w=><span className="jp-issue" key={w}>{w}</span>)}
          </div>
        })}
      </div>
      {failure && <p role="alert">{failure}</p>}
      <button className="action" disabled={busy||!result.rows.length} onClick={()=>save(result)}>
        <Check size={18} aria-hidden/>{busy?'Salvando…':'Salvar escala em rascunho'}
      </button>
      <button className="secondary" disabled={busy} onClick={close}>Voltar sem salvar</button>
    </>}
  </Modal>
}
