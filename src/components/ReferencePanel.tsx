import { assignmentLabel, serviceLabel } from '@/lib/services'
import { useState } from 'react'
import { FileUp, ShieldAlert, TriangleAlert } from 'lucide-react'
import { Link, useLocation } from 'react-router-dom'
import { Modal } from '@/components/Shared'
import { type conflicts, fmt, label, nameOf, stamp } from '@/lib/logic'
import { loadWire } from '@/lib/teamRpc'
import { activePosts } from '@/lib/teamSetup'
import { decodeConfig,teamLinks } from '@/lib/collective'
import { activeCustom } from '@/lib/serviceAccess'
import { parseReference } from '@/lib/reference'
import { teamNames, type Report, type ScreenProps, type Snapshot } from '@/types/model'

type Props = ScreenProps & {
  snapshot?: Snapshot
  flags: ReturnType<typeof conflicts>
  gaps: { r: Report; message: string }[]
}

function Warnings({ items }: { items: string[] }) {
  if (!items.length) return null
  return <details className="rounded-xl state-maybe p-3 text-sm">
    <summary className="cursor-pointer font-semibold">Avisos da leitura ({items.length})</summary>
    <ul className="mt-2 max-h-48 list-disc space-y-2 overflow-y-auto pl-5">
      {items.map((notice, i) => <li key={i}>{notice}</li>)}
    </ul>
  </details>
}

function ReferenceImport({ data, me, team, month, busy, save, snapshot }: Props) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [preview, setPreview] = useState<Snapshot | null>(null)

  async function load(file: File) {
    setLoading(true)
    setError('')
    try {
      if (!file.name.toLowerCase().endsWith('.json') || file.size > 1024 * 1024) {
        throw new Error('Escolha um arquivo JSON de até 1 MiB. A planilha do Excel fica no computador.')
      }
      const wire=await loadWire(me,team)
      const cfg=decodeConfig(wire,team,teamLinks(data,me.org_id,team))
      const result = parseReference(await file.text(), team, month, data.people, data.memberships,{
        services:activeCustom(cfg.access),posts:activePosts(cfg.setup).map(p=>p.name)
      })
      setPreview({
        ...result, team, month, id: snapshot?.id ?? crypto.randomUUID(),
        org_id: me.org_id, updated_at: snapshot?.updated_at ?? '',
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir o arquivo.')
    } finally {
      setLoading(false)
    }
  }

  async function apply() {
    if (!preview || !me.admin || preview.org_id !== me.org_id || team !== preview.team || month !== preview.month) return
    if (await save({ table: 'snapshots', row: preview, create: !preview.updated_at }, 'Referência atualizada. A planilha continua intacta.')) {
      setPreview(null)
    }
  }

  return <div className="space-y-2">
    <label className="secondary relative cursor-pointer focus-within:ring-2 focus-within:ring-primary">
      <FileUp size={17}/>{loading ? 'Lendo arquivo…' : 'Importar referência'}
      <input type="file" accept=".json,application/json" disabled={busy || loading} className="sr-only"
        aria-label="Importar referência" onChange={event => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void load(file)
        }}/>
    </label>
    <p className="muted text-sm">Use o JSON gerado pelo extrator local. A planilha permanece no Excel.</p>
    {error && <p role="alert" className="text-sm text-foreground">{error}</p>}
    {preview && <Modal title="Conferir a referência" onClose={() => { if (!busy) setPreview(null) }}>
      <div className="stack min-w-0">
        <div>
          <h3>{teamNames[team]} · {label(month)}</h3>
          <p className="muted break-words">{preview.version}</p>
        </div>
        <Warnings items={preview.warnings}/>
        <div>
          <p className="mb-2 font-semibold">{preview.assignments.length} designações para conferir</p>
          <ul className="max-h-[35dvh] divide-y overflow-y-auto rounded-xl border px-3 text-sm" tabIndex={0}>
            {preview.assignments.map((a, i) => {
              const member = data.memberships.find(m => m.id === a.membership_id)
              return <li key={i} className="py-3">
                <strong>{fmt(a.date)} · {nameOf(data, member?.person_id ?? null)}</strong>
                <p>{assignmentLabel(a)}</p>
              </li>
            })}
          </ul>
        </div>
        <p className="text-sm">{snapshot
          ? 'A nova leitura substituirá a referência desta equipe e deste mês no aplicativo.'
          : 'O aplicativo guardará a referência desta equipe e deste mês.'} Nenhuma escala será alterada.</p>
        <div className="line">
          <button className="action" disabled={busy} onClick={apply}>Confirmar importação</button>
          <button className="secondary" disabled={busy} onClick={() => setPreview(null)}>Cancelar</button>
        </div>
      </div>
    </Modal>}
  </div>
}

export default function ReferencePanel(props: Props) {
  const { me, month, team, flags, gaps, snapshot, data } = props
  const { hash } = useLocation()
  const names = new Map(data.memberships
    .filter(m => m.org_id === me.org_id && m.team === team)
    .map(m => [m.id,nameOf(data,m.person_id)]))
  const dates = [...new Set(snapshot?.assignments.map(a => a.date))].sort()
  return <section className="panel stack" id="referencia" tabIndex={-1}>
    <div className="split" id="conflitos" tabIndex={-1}>
      <h2>Escala de {label(month)}</h2>
      {snapshot && <span className="badge">{snapshot.assignments.length} designações</span>}
    </div>
    {snapshot ? <div className="space-y-2">
      <p className="muted text-sm">Salva em {stamp(snapshot.updated_at)} · {snapshot.version}</p>
      <Warnings items={snapshot.warnings}/>
    </div> : <p className="muted">Ainda não há escala salva para {teamNames[team]} neste mês. Os avisos de indisponibilidade serão usados na montagem.</p>}
    {snapshot && flags.length > 0 && <div>
      <h3 className="line text-foreground"><ShieldAlert size={18}/>Conflitos e dúvidas ({flags.length})</h3>
      <ul className="divide-y">{flags.map((a, i) => <li key={i} className="split py-3 text-sm">
        <div><strong>{fmt(a.date)} · {a.name}</strong>
          <p className="muted">{assignmentLabel(a)}</p>
        </div>
        <span className="rounded-lg state-alert px-2 py-1 font-semibold">{a.reason}</span>
      </li>)}</ul>
    </div>}
    {gaps.length > 0 && <div>
      <h3 className="line text-foreground"><TriangleAlert size={18}/>Serviços extras a conferir ({gaps.length})</h3>
      <ul className="divide-y">{gaps.map(({ r, message }) => <li className="py-3 text-sm" key={r.id}>
        <strong>{fmt(r.date)} · {serviceLabel(r.service)} · {r.time || 'Horário a confirmar'}</strong>
        <p>{message}</p>
      </li>)}</ul>
    </div>}
    {snapshot && !flags.length && !gaps.length && <p>Nenhum conflito encontrado com as indisponibilidades registradas.</p>}
    {snapshot && <details open={hash === '#referencia'}>
      <summary className="font-semibold text-primary">Ver escala salva</summary>
      <p className="muted text-sm">Confira os postos antes de publicar. As trocas aceitas aparecem apenas na escala publicada.</p>
      {dates.map(date => <div key={date} className="border-b py-3">
        <strong>{fmt(date)}</strong>
        <ul>{snapshot.assignments.filter(a => a.date === date).map((a,i) =>
          <li className="split py-1 text-sm" key={i}>
            <span className="muted">{assignmentLabel(a)}</span>
            <strong>{names.get(a.membership_id) ?? 'Confira o cadastro'}</strong>
          </li>)}
        </ul>
      </div>)}
    </details>}
    {me.admin && <>
      <Link className="secondary" to="/montar">Montar escala</Link>
      <details>
        <summary className="font-semibold text-primary">Importar dados de uma escala</summary>
        <ReferenceImport {...props}/>
      </details>
    </>}
  </section>
}
