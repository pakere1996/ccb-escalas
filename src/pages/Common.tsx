import { useState } from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {requestConfig} from '@/lib/teamRpc'
import {Link} from 'react-router-dom'
import { CalendarDays, FileUp } from 'lucide-react'
import { datesForRule, readStructure, serviceDates, weekdays, type Structure } from '@/lib/dyad'
import { fmt, label } from '@/lib/logic'
import { posts } from '@/lib/reference'
import { demo } from '@/lib/supabase'
import { teamNames, teams, type ScreenProps } from '@/types/model'

function example(org: string, destino: string): Structure {
  return {
    formato: 'ccb-estrutura/v1', destino, comum: { id: 'exemplo', nome: org },
    cargos: [...teams.map(team => ({
      id: team, nome: teamNames[team], postos: posts[team].map((nome, i) => ({ id: team + i, nome })),
    }))],
    tipos_servico: [{ id: 'c', nome: 'Culto' }, { id: 'e', nome: 'Ensaio local' }],
    dias_servico: [
      { id: 'domingo', tipo_servico_id: 'c', dia_semana: 0, ordinal: null, hora_inicio: '19:30', hora_fim: null },
      { id: 'primeiro', tipo_servico_id: 'e', dia_semana: 0, ordinal: 1, hora_inicio: '17:00', hora_fim: null },
    ],
  }
}

export default function Common({ me, org, month }: ScreenProps) {
  const [reference, setReference] = useState<Structure | null>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [name,rename]=useState(org)
  const [updating,setUpdating]=useState(false)
  const [notice,say]=useState('')
  const client=useQueryClient()
  const [weekday, setWeekday] = useState(0)
  const [ordinal, setOrdinal] = useState(0)
  if (!me.active || !me.admin) return null
  const data = reference ?? ((import.meta.env.DEV || import.meta.env.MODE==='teste-celular') && demo ? example(org, me.org_id) : null)
  const dates = data ? serviceDates(month, data) : []
  const projected = datesForRule(month, { dia_semana: weekday, ordinal: ordinal || null })
  async function load(file: File) {
    setReading(true)
    setError('')
    try {
      if (file.size > 524288) throw Error('O arquivo de estrutura pode ter até 512 KiB.')
      setReference(readStructure(await file.text(), org, me.org_id))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Confira o arquivo.')
    } finally {
      setReading(false)
    }
  }

  return <div className="stack">
    <section className="panel stack">
      <h2>Cadastro da comum</h2>
      <p className="muted">A alteração vale para todos os participantes desta instalação. Os vínculos das equipes serão mantidos.</p>
      <label className="field">Nome da comum<input value={name} maxLength={100} onChange={e=>rename(e.target.value)}/></label>
      <button className="secondary" disabled={updating||!name.trim()||name.trim()===org} onClick={async()=>{
        setUpdating(true);say('')
        try{
          const result=await requestConfig(me,'som','rename',{before:org,name:name.trim()}) as {name:string}
          rename(result.name);setReference(null)
          await client.invalidateQueries({queryKey:['workspace']});say('Nome salvo.')
        }catch{say('Não foi possível atualizar a comum. Verifique a versão do banco e recarregue a tela.')}
        finally{setUpdating(false)}
      }}>Salvar nome</button>
      {notice&&<p role="status">{notice}</p>}
      <Link className="action" to="/montar">Configurar cargos, serviços e escalas</Link>
    </section>
    <section className="panel stack">
      <div className="split">
        <div><small className="eyebrow">Comum</small><h2>{org}</h2></div>
        <label className="secondary relative cursor-pointer focus-within:ring-2">
          <FileUp size={18} aria-hidden/>Abrir estrutura
          <input className="sr-only" type="file" accept=".json,application/json" disabled={reading}
            onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) void load(file) }}/>
        </label>
      </div>
      <p className="muted">Consulte os cargos, postos e serviços fixos da versão anterior. Use apenas o arquivo de estrutura da comum, sem cadastros pessoais. O arquivo fica nesta tela e não altera a agenda.</p>
      {reading && <p role="status">Conferindo o arquivo…</p>}
      {error && <p role="alert">{error}</p>}
      {reference ? <div className="split">
        <span className="badge">Em leitura · {reference.comum.nome}</span>
        <button className="text-button" onClick={() => { setReference(null); setError('') }}>Fechar arquivo</button>
      </div> : data && <p className="notice">Exemplo fictício para conferência. Os postos e as datas reais dependem do cadastro anterior.</p>}
    </section>
    {data && <div className="grid2">
      <section className="panel stack">
        <h2>Cargos e postos</h2>
        {data.cargos.map(c => <div key={c.id} className="record">
          <h3>{c.nome}</h3>
          {c.postos.length ? <div className="line mt-2">{c.postos.map(p => <span key={p.id} className="badge">{p.nome}</span>)}</div> :
            <p className="muted">Sem postos informados</p>}
        </div>)}
        {!data.cargos.length && <p>Nenhum cargo ativo nesta referência.</p>}
        <p className="muted">O cargo indica uma função na comum. Os acessos ao aplicativo são definidos nos cadastros.</p>
      </section>
      <section className="panel stack">
        <h2>Serviços fixos</h2><strong>{label(month)}</strong>
        {dates.map(({ name, date, rule }) => <div key={rule.id + date} className="border-b pb-3">
          <div className="split"><strong>{name}</strong><span>{fmt(date)}</span></div>
          <div className="muted">{weekdays[rule.dia_semana]} · {rule.hora_inicio || 'Horário a confirmar'}
            {rule.hora_fim && ' até ' + rule.hora_fim}</div>
        </div>)}
        {!dates.length && <p>Nenhum serviço fixo neste mês.</p>}
        <p className="muted">Confira mudanças de data, cancelamentos e serviços extras nos avisos da comum.</p>
      </section>
    </div>}
    <section className="panel stack">
      <h2 className="line"><CalendarDays aria-hidden/>Conferir uma repetição</h2>
      <div className="grid2">
        <label className="field">Dia da semana
          <select value={weekday} onChange={e => setWeekday(Number(e.target.value))}>
            {weekdays.map((name, day) => <option key={day} value={day}>{name}</option>)}
          </select>
        </label>
        <label className="field">Ocorrência no mês
          <select value={ordinal} onChange={e => setOrdinal(Number(e.target.value))}>
            <option value={0}>Todas</option>
            {[1,2,3,4,5].map(n => <option value={n} key={n}>{n}ª ocorrência</option>)}
          </select>
        </label>
      </div>
      <div className="line" role="status">{projected.length ? projected.map(d =>
        <span key={d} className="badge">{fmt(d)}</span>) : 'Não há essa ocorrência neste mês.'}</div>
    </section>
  </div>
}
