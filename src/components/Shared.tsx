import { useContext, useEffect, useRef, type ReactNode } from 'react'
import { Content } from '@radix-ui/react-dialog'
import { ConnectionContext } from '@/hooks/useSupabase'
import logo from '@/ccb.png'
import { ChevronLeft, ChevronRight, CircleHelp, X, WifiOff, RefreshCw } from 'lucide-react'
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
      <Content className="fixed left-1/2 top-1/2 z-50 grid max-h-[92dvh] w-[94%] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-2xl border bg-background p-5 shadow-lg sm:p-7"
        onInteractOutside={e => { if (state?.stale || state?.busy || state?.failure) e.preventDefault() }}>
        <DialogHeader><DialogTitle className="pr-10 text-left text-xl">{title}</DialogTitle>
          <DialogDescription className="sr-only">Confira os dados antes de continuar.</DialogDescription>
        </DialogHeader>
        <ConnectionNotice/>
        <fieldset className="grid min-w-0 grid-cols-1 gap-4" disabled={state?.busy}>{children}</fieldset>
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
export function Period({month,set}:{month:string;set:(s:string)=>void}) {
  return <div className="period">
    <button aria-label="Mês anterior" disabled={month<='1900-01-01'} onClick={()=>set(addMonth(month,-1))}><ChevronLeft size={17}/></button>
    <label>{label(month)}<input aria-label="Selecionar mês" type="month" min="1900-01" max="2200-12" value={month.slice(0,7)}
      onChange={e=>{if(e.target.validity.valid&&e.target.value)set(e.target.value+'-01')}}/></label>
    <button aria-label="Próximo mês" disabled={month>='2200-12-01'} onClick={()=>set(addMonth(month,1))}><ChevronRight size={17}/></button>
  </div>
}
export function CalendarGrid({month,cell,select,selected}:{month:string;cell:(date:string)=>string[];select:(d:string)=>void;selected?:string}) {
  return <div className="calendar">
    {shortDays.map(s=><small key={s}>{s}</small>)}
    {daysOf(month).map((d,i)=>{
      const marks=cell(d)
      return <button key={d} className={marks[0]||''} style={i===0?{gridColumnStart:new Date(d+'T12:00:00Z').getUTCDay()+1}:undefined}
        aria-label={Number(d.slice(-2))+' de '+label(month)+' '+(marks[1]||'')} aria-pressed={d===selected} onClick={()=>select(d)}>
        {Number(d.slice(-2))}{marks[0]&&<i/>}
      </button>
    })}
  </div>
}
export function CalendarArt(){
  return <svg aria-hidden="true" className="art" viewBox="0 0 230 175" fill="none">
    <circle cx="125" cy="90" r="79" fill="#CDD4DC"/>
    <circle cx="188" cy="33" r="19" fill="#98CDBD"/>
    <path d="M48 140Q13 127 18 88Q48 93 48 140M48 140Q32 97 68 73Q81 108 48 140M174 147Q174 100 220 84Q225 128 174 147" fill="#5DB196"/>
    <g transform="rotate(-9 117 88)">
      <rect x="53" y="38" width="137" height="111" rx="13" fill="#49656C"/>
      <rect x="48" y="34" width="137" height="110" rx="13" fill="white"/>
      <path d="M48 48Q48 34 61 34H172Q185 34 185 47V65H48Z" fill="#033D60"/>
      <path d="M80 25V44M151 25V44" stroke="#201E1E" strokeWidth="8" strokeLinecap="round"/>
      {[0,1,2,3].map(x=>[0,1,2].map(y=><rect key={x+'-'+y} x={66+27*x} y={76+20*y} width="17" height="12" rx="3" fill={(x+y)%4===0?'#49656C':'#CDD4DC'}/>))}
    </g>
    <circle cx="174" cy="128" r="30" fill="#033D60" stroke="#FFFFFF" strokeWidth="4"/>
    <path d="m162 128 8 8 16-17" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}
