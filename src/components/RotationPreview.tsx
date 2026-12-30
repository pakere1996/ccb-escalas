import { useMemo, useState } from 'react'
import { Check, ImageDown } from 'lucide-react'
import RosterImage from './RosterImage'
import { Modal } from './Shared'
import { emptyStandardRows, propose, type RotationRules } from '@/lib/autoRoster'
import { draftWarnings, firstSaturday, rehearsal, usesMonthlyPair } from '@/lib/draft'
import { rehearsalOwner } from '@/lib/autoPorta'
import { serviceLabel } from '@/lib/services'
import { activeSchedule, type ServiceAccess } from '@/lib/serviceAccess'
import type { TeamSetup } from '@/lib/teamSetup'
import { fmt, label } from '@/lib/logic'
import { panelNames, type Roster } from '@/types/draft'

type Props = {
  roster: Roster
  previous?: Roster
  rules?: RotationRules
  access?: ServiceAccess
  setup?: TeamSetup
  collective?:boolean
  congregation?:string
  busy: boolean
  failure: string
  save: (value: Roster) => void
  close: () => void
}

export default function RotationPreview({roster, previous, rules, access, setup, busy, failure, save, close, collective, congregation}: Props) {
  const [showImage,setShowImage]=useState(false)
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
  const canExport = collective && !!congregation?.trim() && !!result?.rows.length &&
    !plan?.vacancies && (!result.rows.some(row=>usesMonthlyPair(team,row)) || !!result.reserve.trim())
  if (showImage && canExport && result) {
    return <RosterImage roster={result} congregation={congregation} soundRules={rules?.som}
      portaRules={rules?.porta} close={()=>setShowImage(false)}/>
  }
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
      <p className="muted">Confira os nomes e os avisos. {collective?'A referência fica disponível para conferência. A publicação é separada.':'Salvar mantém esta escala em rascunho na sua área privada.'}</p>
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
      {canExport && <button className="secondary" disabled={busy} onClick={()=>setShowImage(true)}>
        <ImageDown size={19} aria-hidden/>Ver e baixar PNG
      </button>}
      <button className="action" disabled={busy||!result.rows.length} onClick={()=>save(result)}>
        <Check size={18} aria-hidden/>{busy?'Salvando…':collective?'Salvar referência para revisão':'Salvar escala em rascunho'}
      </button>
      <button className="secondary" disabled={busy} onClick={close}>Voltar sem salvar</button>
    </>}
  </Modal>
}
