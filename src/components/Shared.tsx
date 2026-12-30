import type { ReactNode } from 'react'
import { CalendarCheck2, ChevronLeft, ChevronRight, CircleHelp } from 'lucide-react'
import { Dialog,DialogContent,DialogHeader,DialogTitle,DialogDescription } from '@/components/ui/dialog'
import { addMonth, daysOf } from '@/lib/calendar'
import { label, shortDays } from '@/lib/logic'

export function Brand() {
  return <div className="brand"><span><CalendarCheck2 size={25}/></span>CCB Escalas</div>
}
export function Modal({title,onClose,children}:{title:string;onClose:()=>void;children:ReactNode}) {
  return <Dialog open onOpenChange={open=>{if(!open)onClose()}}>
    <DialogContent className="max-h-[92dvh] w-[94%] overflow-y-auto rounded-2xl p-5 sm:p-7">
      <DialogHeader><DialogTitle className="pr-6 text-left text-xl">{title}</DialogTitle>
        <DialogDescription className="sr-only">Confira os dados antes de continuar.</DialogDescription>
      </DialogHeader>
      {children}
    </DialogContent>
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
    <circle cx="125" cy="90" r="79" fill="#c6eadb"/>
    <circle cx="188" cy="33" r="19" fill="#f6bd68"/>
    <path d="M48 140Q13 127 18 88Q48 93 48 140M48 140Q32 97 68 73Q81 108 48 140M174 147Q174 100 220 84Q225 128 174 147" fill="#5ba68a"/>
    <g transform="rotate(-9 117 88)">
      <rect x="53" y="38" width="137" height="111" rx="13" fill="#93cab3"/>
      <rect x="48" y="34" width="137" height="110" rx="13" fill="white"/>
      <path d="M48 48Q48 34 61 34H172Q185 34 185 47V65H48Z" fill="#16675e"/>
      <path d="M80 25V44M151 25V44" stroke="#103e3b" strokeWidth="8" strokeLinecap="round"/>
      {[0,1,2,3].map(x=>[0,1,2].map(y=><rect key={x+'-'+y} x={66+27*x} y={76+20*y} width="17" height="12" rx="3" fill={(x+y)%4===0?'#f2c371':'#dcefe8'}/>))}
    </g>
    <circle cx="174" cy="128" r="30" fill="#107463" stroke="#e0f3ec" strokeWidth="4"/>
    <path d="m162 128 8 8 16-17" stroke="white" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/>
  </svg>
}
