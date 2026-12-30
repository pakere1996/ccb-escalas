import { useContext, useEffect, useRef, type ReactNode } from 'react'
import { Content } from '@radix-ui/react-dialog'
import { ConnectionContext } from '@/hooks/useSupabase'
import logo from '@/ccb.png'
import { Check, ChevronLeft, ChevronRight, CircleHelp, X, WifiOff, RefreshCw } from 'lucide-react'
import { Dialog,DialogClose,DialogPortal,DialogOverlay,DialogHeader,DialogTitle,DialogDescription } from '@/components/ui/dialog'
import { addMonth, daysOf } from '@/lib/calendar'
import { label, shortDays } from '@/lib/logic'

export function Brand() {
  return <div className="brand">
    <img src={logo} width="568" height="288" alt="Congregação Cristã no Brasil"/>
  </div>
}
export function ConnectionNotice() {
  const state = useContext(ConnectionContext)
  const notice = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (state?.failure || state?.stale) notice.current?.scrollIntoView({ block: 'nearest' })
  }, [state?.failure, state?.stale])
  if (!state) return null
  const { stale, offline, refreshing, refetch, failure, setFailure } = state
  return <div ref={notice} className="grid gap-2 empty:hidden">
    {import.meta.env.DEV && state.laboratory && <label className="sandbox">
      Teste de conexão
      <select aria-label="Teste de conexão" disabled={state.busy} value={state.simulation}
        onChange={e => state.simulate(e.target.value as typeof state.simulation)}>
        <option value="normal">Normal</option>
        <option value="slow">Demorar 3 segundos para salvar</option>
        <option value="offline">Sem conexão</option>
        <option value="before">Falhar antes de salvar</option>
        <option value="after">Perder a resposta após salvar</option>
      </select>
    </label>}
    {stale && <div className="notice stack" role="status">
      <div className="line"><WifiOff aria-hidden/><strong>{offline ? 'Sem conexão' : 'A agenda pode estar desatualizada'}</strong></div>
      <p>Os dados preenchidos ficam nesta tela. Mantenha o formulário aberto. Quando a agenda atualizar, confira os dados e toque em salvar.</p>
      <button type="button" className="secondary" disabled={offline || refreshing} onClick={() => refetch()}>
        <RefreshCw aria-hidden/>{refreshing ? 'Atualizando…' : 'Atualizar agenda'}
      </button>
    </div>}
    {failure && <div className="notice split" role="alert">
      <span className="min-w-0 flex-1 basis-48">{failure}</span>
      <button type="button" className="secondary" onClick={() => setFailure('')}>Entendi</button>
    </div>}
  </div>
}

export function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}) {
  const state = useContext(ConnectionContext)
  const clear = state?.setFailure
  useEffect(() => () => clear?.(''), [clear])
  return <Dialog open onOpenChange={open=>{if(!open && !state?.busy) onClose()}}>
    <DialogPortal>
      <DialogOverlay/>
      <Content className="fixed left-1/2 top-1/2 z-50 grid grid-cols-1 max-h-[92dvh] w-[94%] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-2xl border bg-background p-5 shadow-lg sm:p-7"
        onInteractOutside={e => { if (state?.stale || state?.busy || state?.failure) e.preventDefault() }}>
        <DialogHeader><DialogTitle className="pr-10 text-left text-xl">{title}</DialogTitle>
          <DialogDescription className="sr-only">Confira os dados antes de continuar.</DialogDescription>
        </DialogHeader>
        <ConnectionNotice/>
        {state?.busy && <p className="sr-only" role="status">Salvando alterações…</p>}
        <fieldset className="grid min-w-0 grid-cols-1 gap-4" aria-busy={state?.busy} disabled={state?.busy}>{children}</fieldset>
        <DialogClose aria-label="Fechar" disabled={state?.busy}
          className="absolute right-1 top-1 grid size-[44px] place-items-center rounded-lg hover:bg-accent">
          <X aria-hidden size={20}/>
        </DialogClose>
      </Content>
    </DialogPortal>
  </Dialog>
}
export function Empty({children}:{children:ReactNode}) {
  return <div className="empty"><CircleHelp size={22}/><span>{children}</span></div>
}
export function Period({month,set,disabled}:{month:string;set:(s:string)=>void;disabled?:boolean}) {
  return <div className="period">
    <button aria-label="Mês anterior" disabled={disabled||month<='1900-01-01'} onClick={()=>set(addMonth(month,-1))}><ChevronLeft size={17}/></button>
    <label>{label(month)}<input aria-label="Selecionar mês" disabled={disabled} type="month" min="1900-01" max="2200-12" value={month.slice(0,7)}
      onChange={e=>{if(e.target.validity.valid&&e.target.value)set(e.target.value+'-01')}}/></label>
    <button aria-label="Próximo mês" disabled={disabled||month>='2200-12-01'} onClick={()=>set(addMonth(month,1))}><ChevronRight size={17}/></button>
  </div>
}
const symbols: Record<string,string> = { blocked:'−', maybe:'?', extra:'+', assigned:'✓', off:'×' }
export function DayMark({kind}:{kind:string}) {
  return <span className={'day-mark '+kind} aria-hidden>{symbols[kind]}</span>
}

export function CalendarGrid({month,cell,select,selected,disabled}:{
  month:string; cell:(date:string)=>string[]; select:(d:string)=>void; selected?:string | readonly string[]; disabled?:boolean
}) {
  return <div className="calendar-wrap">
    <div className="calendar" role="group" aria-label={'Calendário de '+label(month)}>
      {shortDays.map(s=><small aria-hidden key={s}>{s}</small>)}
      {daysOf(month).map((d,i)=>{
        const [kind,description]=cell(d)
        const day=Number(d.slice(-2))
        const weekday=new Date(d+'T00:00:00Z').getUTCDay()
        const pressed=typeof selected==='string'?d===selected:selected?.includes(d)??false
        return <button key={d} type="button" disabled={disabled||kind==='off'} className={kind||''}
          style={i===0?{gridColumnStart:weekday+1}:undefined}
          aria-label={day+' de '+label(month)+(description?' · '+description:'')}
          aria-pressed={pressed} onClick={()=>select(d)}>
          <span className="day-short" aria-hidden>{shortDays[weekday]}</span>
          <span>{day}</span>
          {kind && <DayMark kind={kind}/>}
          {pressed && !kind && <Check size={13} strokeWidth={3} aria-hidden/>}
        </button>
      })}
    </div>
  </div>
}
