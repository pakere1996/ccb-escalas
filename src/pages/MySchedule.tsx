import { Link } from 'react-router-dom'
import { assignmentLabel } from '@/lib/services'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, CalendarDays, RefreshCw } from 'lucide-react'
import { Empty, Modal } from '@/components/Shared'
import { useExchange } from '@/hooks/useExchange'
import { today } from '@/lib/calendar'
import { fmt, label, shortDays, stamp } from '@/lib/logic'
import { teamNames, type ScreenProps } from '@/types/model'

type Agenda = NonNullable<ReturnType<typeof useExchange>['agenda']>
type Slot = Agenda['slots'][number]
type Request = Agenda['requests'][number]
type Dialog = { kind: 'publish'; updated: string } | { kind: 'offer'; from: string; to: string; revision: string }
const results = { accepted: 'Aceita', declined: 'Recusada', cancelled: 'Cancelada', expired: 'Expirada', pending: 'Pendente' }

function day(slot: Slot) {
  const weekday = shortDays[new Date(slot.date + 'T12:00:00Z').getUTCDay()]
  return weekday + ', ' + fmt(slot.date)
}

function details(slot: Slot) {
  return assignmentLabel(slot)
}

export default function MySchedule(props: ScreenProps & {slotId?:string}) {
  const { me, data, team, month } = props
  const { agenda, loading, busy, error, reload, act } = useExchange(props)
  const [dialog, setDialog] = useState<Dialog>()
  const [notice, setNotice] = useState('')
  const waiting = busy || props.busy || loading
  const snapshot = me.active && me.admin ? data.snapshots.find(s =>
    s.org_id === me.org_id && s.team === team && s.month === month) : undefined
  const scope = teamNames[team] + ' · ' + label(month)
  const now = today()
  const slots = [...(agenda?.slots ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const byId = new Map(slots.map(s => [s.id, s]))
  const mine = slots.filter(s => s.mine)
  const focusSlot = useRef<HTMLLIElement>(null)
  const requested = mine.find(slot=>slot.id===props.slotId)?.id
  useEffect(()=>{
    if(!requested || !focusSlot.current) return
    focusSlot.current.focus({preventScroll:true})
    focusSlot.current.scrollIntoView({block:'center'})
  },[requested])
  const pending = agenda?.requests.filter(r => r.status === 'pending') ?? []
  const history = agenda?.requests.filter(r => r.status !== 'pending') ?? []
  const incoming = pending.filter(r => r.incoming)
  const sent = pending.filter(r => !r.incoming)
  const revision = agenda?.revision
  const published = !!(revision || agenda?.version || agenda?.published_at)
  const publishing = dialog?.kind === 'publish' && snapshot && agenda && !published
  const from = dialog?.kind === 'offer' ? byId.get(dialog.from) : undefined


  async function finish(operation: Promise<boolean>, message: string) {
    setNotice('')
    if (await operation) {
      setDialog(undefined)
      setNotice(message)
    }
  }

  function close() {
    if (!busy) setDialog(undefined)
  }
  function refresh() {
    setNotice('')
    void reload()
  }

  const failure = error && <div className="notice split">
    <p role="alert">{error}</p>
    <button className="secondary" disabled={waiting} onClick={refresh}>Tentar novamente</button>
  </div>

  const reserved = new Set(pending.flatMap(r => [r.from_slot, r.to_slot]))
  const myDates = new Set(mine.map(s => s.date))
  function offerOptions(slot: Slot) {
    if (reserved.has(slot.id) || mine.some(s => s.date === slot.date && s.id !== slot.id)) return []
    return slots.filter(other => !other.mine && other.date > now && !myDates.has(other.date) && !reserved.has(other.id) &&
      other.service === slot.service && other.post === slot.post && other.shift === slot.shift)
  }
  const options = from?.mine && from.date > now ? offerOptions(from) : []

  const to = dialog?.kind === 'offer' ? options.find(slot => slot.id === dialog.to) : undefined

  function proposal(request: Request) {
    const { id, incoming } = request
    const give = byId.get(incoming ? request.to_slot : request.from_slot)
    const take = byId.get(incoming ? request.from_slot : request.to_slot)
    if (!give || !take) return <p key={id} role="alert">Atualize a escala para conferir esta proposta.</p>
    const expired = give.date <= now || take.date <= now
    return <article key={id} className="record stack">
      <div>
        <h3>{incoming ? 'De ' : 'Para '}{take.name}</h3>
        <p className="muted">{details(give)}</p>
      </div>
      <div>
        <p>Você assume <strong>{day(take)}</strong>.</p>
        <p>{take.name} assume <strong>{day(give)}</strong>.</p>
      </div>
      {expired && <p className="notice">Só é possível trocar datas futuras.</p>}
      {revision && <div className="line">
        {incoming ? <>
          <button className="action" disabled={waiting || expired || !give.mine || take.mine}
            onClick={() => finish(act('accept', { revision, id }), 'Troca aceita. Você assume ' + day(take) + '.')}>Aceitar e assumir {fmt(take.date)}</button>
          <button className="secondary" disabled={waiting}
            onClick={() => finish(act('decline', { revision, id }), 'Proposta recusada.')}>Recusar e manter {fmt(give.date)}</button>
        </> : <button className="secondary" disabled={waiting}
          onClick={() => finish(act('cancel', { revision, id }), 'Proposta retirada.')}>Retirar proposta</button>}
      </div>}
    </article>
  }

  return <div className="stack">
    <div className="split">
      <div>
        <strong>{scope}</strong>
        {agenda?.published_at && <p className="muted">Publicada em {stamp(agenda.published_at)} · {agenda.version}</p>}
      </div>
      <button className="text-button" disabled={waiting} onClick={refresh}><RefreshCw aria-hidden/>Atualizar</button>
    </div>
    {loading && <p role="status">Carregando a escala…</p>}
    {busy && !dialog && <p role="status">Salvando…</p>}
    {notice && <p className="receipt" role="status">{notice}</p>}
    {!dialog && failure}
    {agenda && !published && <section className="panel stack">
      <h2>Escala ainda não publicada</h2>
      {snapshot ? <>
        <p>Escala salva com {snapshot.assignments.length} {snapshot.assignments.length===1?'posto':'postos'}. Confira os nomes antes de publicar.</p>
        <Link to="/montar/salvas" className="secondary self-start">Ver escala salva</Link>
        <button className="action self-start" disabled={waiting}
          onClick={() => setDialog({ kind: 'publish', updated: snapshot.updated_at })}>Publicar escala</button>
      </> : me.admin?<><p>Gere a escala e salve a prévia antes de publicar.</p>
        <Link className="action self-start" to="/montar">Montar escala</Link></>:
        <p className="muted">Quando a escala estiver publicada, você poderá consultar suas datas e combinar trocas aqui.</p>}
    </section>}
    {published && <>
      {!!incoming.length && <section className="panel stack">
        <h2>Propostas recebidas ({incoming.length})</h2>
        <p className="muted">Ao aceitar, a escala das duas pessoas muda no aplicativo.</p>
        {incoming.map(proposal)}
      </section>}
      {(!me.admin||mine.length>0)&&<section className="panel stack">
        <h2 className="line"><CalendarDays aria-hidden/>Minhas datas</h2>
        {mine.length ? <>
          <p className="muted">Você pode trocar datas futuras do mesmo serviço, posto e turno. A troca só vale quando a outra pessoa aceita.</p>
          <ul className="divide-y">{mine.map(slot => <li key={slot.id}
            ref={slot.id===requested ? focusSlot : undefined} tabIndex={slot.id===requested ? -1 : undefined}
            className={slot.id===requested ? 'split rounded-xl bg-secondary p-3 text-primary outline-2' : 'split py-3'}>
            <div>
              <strong>{day(slot)}</strong>
              <p className="muted">{details(slot)}</p>
            </div>
            {slot.date > now && revision && (reserved.has(slot.id)
              ? <span className="badge warn">Proposta pendente</span>
              : offerOptions(slot).length
              ? <button className="secondary" disabled={waiting} aria-label={'Propor troca para ' + day(slot) + ' · ' + details(slot)}
                onClick={() => setDialog({ kind: 'offer', from: slot.id, to: '', revision })}>
                <ArrowLeftRight aria-hidden/>Propor troca
              </button>
              : <span className="muted">Sem outra data compatível</span>)}
          </li>)}</ul>
        </> : <Empty>Você não tem designações nesta equipe neste mês.</Empty>}
      </section>}
      {!!sent.length && <section className="panel stack">
        <h2>Propostas enviadas ({sent.length})</h2>
        <p className="muted">Aguardando resposta</p>
        {sent.map(proposal)}
      </section>}
      {!!history.length && <details className="panel">
        <summary className="font-semibold">Histórico de trocas ({history.length})</summary>
        <ul className="divide-y">{history.map(r => {
          const first = byId.get(r.from_slot)
          const second = byId.get(r.to_slot)
          return <li key={r.id} className="py-3">
            <strong>{r.incoming ? 'Recebida' : 'Enviada'} · {results[r.status]}</strong>
            {first && second && <p className="muted">{day(first)} ↔ {day(second)} · {details(first)}</p>}
          </li>
        })}</ul>
      </details>}
      <details className="panel" open={me.admin&&!mine.length}>
        <summary className="font-semibold">Escala da equipe</summary>
        <ul className="divide-y">{slots.map(slot => <li key={slot.id} className="py-3">
          <strong>{day(slot)} · {slot.name}</strong>{slot.mine && <span className="badge ml-2">Você</span>}
          <p className="muted">{details(slot)}</p>
        </li>)}</ul>
      </details>
    </>}
    {dialog && <Modal title={dialog.kind === 'publish' ? 'Publicar escala' : 'Propor troca'} onClose={close}>
      <strong>{scope}</strong>
      {dialog.kind === 'publish' && publishing && snapshot && dialog.updated === snapshot.updated_at ? <>
        <div>
          <p>{snapshot.version} · {snapshot.assignments.length} designações</p>
          <p className="muted">Referência de {stamp(snapshot.updated_at)}</p>
        </div>
        {!!snapshot.warnings.length && <details className="notice">
          <summary>Avisos da referência ({snapshot.warnings.length})</summary>
          <ul className="list-disc pl-4">{snapshot.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </details>}
        <p>A equipe poderá ver as datas e combinar trocas pelo aplicativo. Só é possível publicar uma vez por mês para esta equipe.</p>
        <p className="muted">O Excel permanece igual e nenhuma mensagem será enviada pelo WhatsApp.</p>
        {failure}
        <button className="action" disabled={waiting}
          onClick={() => finish(act('publish', { snapshot_id: snapshot.id, updated_at: snapshot.updated_at }), 'Escala publicada no aplicativo.')}>
          {busy ? 'Publicando…' : 'Confirmar publicação'}
        </button>
      </> : dialog.kind === 'offer' && from && revision === dialog.revision && options.length > 0 ? <>
        <div>
          <p>Sua data <strong>{day(from)}</strong></p>
          <p className="muted">{details(from)}</p>
        </div>
        <fieldset disabled={waiting}>
          <legend className="font-semibold">Qual data você pode assumir?</legend>
          <div className="mt-2 max-h-[32dvh] divide-y overflow-auto rounded-xl border px-3">
            {options.map(slot => <label className="line py-2" key={slot.id}>
              <input type="radio" name="to" checked={dialog.to === slot.id}
                onChange={() => setDialog({ ...dialog, to: slot.id })}/>
              <span>{day(slot)} · {slot.name}</span>
            </label>)}
          </div>
        </fieldset>
        {to && <p>Se {to.name} aceitar, você assume <strong>{day(to)}</strong> e {to.name} assume <strong>{day(from)}</strong>.</p>}
        {failure}
        <button className="action" disabled={waiting || !to}
          onClick={() => finish(act('offer', { revision, from_slot: from.id, to_slot: dialog.to }), 'Proposta enviada. Aguarde a resposta no aplicativo.')}>
          {busy ? 'Enviando…' : 'Enviar proposta'}
        </button>
      </> : failure || <p role="alert">A escala mudou. Feche e confira as datas novamente.</p>}
      <button className="secondary" disabled={busy} onClick={close}>Voltar</button>
    </Modal>}
  </div>
}
