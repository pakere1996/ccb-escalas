import { useState, useEffect, useRef } from 'react'
import { House,CalendarDays,ArrowLeftRight,CalendarPlus2,CalendarMinus2,ContactRound,History,Building2,LogOut,Users,Menu,X,ChevronLeft,ListChecks,FolderOpen } from 'lucide-react'
import {useQuery} from '@tanstack/react-query'
import { requestConfig } from '@/lib/teamRpc'
import { Link,NavLink,useNavigate,useLocation } from 'react-router-dom'
import { Content } from '@radix-ui/react-dialog'
import { Dialog, DialogClose, DialogDescription, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { demo, mobileDemo } from '@/lib/supabase'
import { initialMonth,plannerTitles } from '@/lib/planning'
import { canManage,current } from '@/lib/logic'
import { teamNames,teams,type ScreenProps,type Workspace,type Team,type Save } from '@/types/model'
import { Brand,ConnectionNotice,Period } from '@/components/Shared'
type Props=Workspace & {busy:boolean;save:Save;leave:()=>void;switchDemo:(s:string)=>void;userId:string;
  children:(context:{props:ScreenProps;mine:Team[];managed:Team[];extras:boolean;home:string;pathname:string;openExchange:(team:Team,month:string,slotId?:string)=>void;slotId?:string;controls:React.ReactNode;onMonthChange:(month:string)=>void})=>React.ReactNode
}
export default function Index({data,org,me,busy,save,leave,switchDemo,userId,children}:Props){
  const [calendarMonth,setMonth]=useState(()=>initialMonth(data.snapshots,me.org_id,me.admin&&!data.memberships.some(m=>m.person_id===me.id&&current(m))))
  const [picked,choose]=useState<Team>('som')
  // A shortcut into a published month must not change the member's collection month.
  const [exchange,setExchange]=useState<{team:Team;month:string;slotId?:string}>()
  const [open,setOpen]=useState(false)
  const [accounts,setAccounts]=useState<{id:string;name:string;shortName:string}[]>([])
  const {pathname,hash,key}=useLocation()
  const [largeText]=useState(()=>import.meta.env.DEV && demo && new URLSearchParams(window.location.search).get('texto')==='200')
  const schedule=pathname==='/escala'?exchange:undefined
  const month=schedule?.month??calendarMonth
  useEffect(()=>{if(pathname!=='/escala')setExchange(undefined)},[pathname])
  const lastKey=useRef(key)
  const heading=useRef<HTMLHeadingElement>(null)
  useEffect(()=>{
    if(lastKey.current===key && !hash) return
    lastKey.current=key
    const target = hash==='#datas'||hash==='#conflitos'||hash==='#referencia' ? document.getElementById(hash.slice(1)) : null
    if(target) {
      target.focus({preventScroll:true})
      target.scrollIntoView({block:'start'})
    } else {
      window.scrollTo(0,0)
      heading.current?.focus({preventScroll:true})
    }
  },[pathname,hash,key])
  useEffect(()=>{
    const wide=window.matchMedia('(min-width:1001px)')
    const close=()=>{if(wide.matches)setOpen(false)}
    wide.addEventListener('change',close)
    return ()=>wide.removeEventListener('change',close)
  },[])
  const navigate=useNavigate()
  useEffect(()=>{if((import.meta.env.DEV || import.meta.env.MODE==='teste-celular') && demo)import('@/lib/demo').then(m=>setAccounts(m.accounts))},[])
  const mine=teams.filter(t=>data.memberships.some(m=>m.person_id===me.id&&m.team===t&&current(m)))
  const managed=teams.filter(t=>canManage(data,me,t))
  const extras=managed.length>0||data.grades.some(g=>g.person_id===me.id&&g.active)||data.reports.some(r=>r.person_id===me.id)
  const options=pathname==='/'||(pathname==='/escala'&&!me.admin)?mine:managed
  const desired=schedule?.team??picked
  const team=options.includes(desired)?desired:options[0]||'som'
  const home=mine.length?'/':me.admin?'/montar':managed.length?'/painel':extras?'/extras':'/perfil'
  const planner=me.admin&&Object.prototype.hasOwnProperty.call(plannerTitles,pathname)
  const pages=[
    {to:'/',title:'Meu mês',icon:CalendarDays,show:!!mine.length},
    {to:'/montar',title:'Montar escala',icon:CalendarDays,show:me.admin},
    {to:'/montar/servicos',title:'Serviços e quantidades',icon:ListChecks,show:me.admin},
    {to:'/painel',title:'Indisponibilidades',icon:CalendarMinus2,show:!!managed.length},
    {to:'/montar/integrantes',title:'Integrantes',icon:Users,show:me.admin},
    {to:'/extras',title:'Serviços extras',icon:CalendarPlus2,show:extras},
    {to:'/montar/salvas',title:'Escalas salvas',icon:FolderOpen,show:me.admin},
    {to:'/escala',title:'Escala e trocas',icon:ArrowLeftRight,show:!!mine.length||me.admin},
    {to:'/cadastros',title:'Cadastros e acessos',icon:Users,show:me.admin},
    {to:'/comum',title:'Comum e serviços',icon:Building2,show:me.admin},
    {to:'/historico',title:'Histórico',icon:History,show:me.admin},
    {to:'/perfil',title:'Meu perfil',icon:ContactRound,show:true}
  ].filter(p=>p.show)
  const group=pathname==='/'||pathname==='/painel'||planner||pathname==='/escala'||(me.admin&&pathname==='/extras')
  function openExchange(target: Team, period: string, slotId?:string) {
    if (!mine.includes(target)) return
    setExchange({team:target,month:period,slotId})
    navigate('/escala')
  }
  function changeTeam(value:Team) {
    if(pathname==='/escala'&&(!me.admin||schedule)) setExchange({team:value,month})
    else choose(value)
  }
  function changeMonth(value:string) {
    if(pathname==='/escala'&&(!me.admin||schedule)) setExchange({team,month:value})
    else setMonth(value)
  }
  const catalog=useQuery({queryKey:['service-catalog',me.id,me.org_id],gcTime:0,retry:false,
    queryFn:async()=>await requestConfig(me,team,'catalog') as Partial<Record<Team,string[]>>})
  const props={data,me,org,month,team,busy,save,catalog:catalog.data}
  const pending=data.reports.filter(r=>r.person_id===me.id&&(r.status==='pending'||r.status==='adjust')).length
  const controls=<div className="line toolbar">
    {group && options.length>1 && <label className="team-picker"><span className={planner?'':'sr-only'}>Equipe</span><select aria-label="Equipe" value={team} disabled={busy}
      onChange={e=>changeTeam(e.target.value as Team)}>{options.map(t=><option key={t} value={t}>{teamNames[t]}</option>)}</select></label>}
    {group && options.length===1 && <strong className="team-label">{teamNames[team]}</strong>}
    {(group||pathname==='/extras'||pathname==='/comum'||pathname==='/cadastros')&&(planner?<div className="month-picker"><span>Mês</span><Period month={month} set={changeMonth} disabled={busy}/></div>:<Period month={month} set={changeMonth} disabled={busy}/> )}
  </div>
  const menu=<>
    <Brand/><div className="church"><strong>CCB Escalas</strong><span>{org}</span></div>
    <nav aria-label="Menu principal">{pages.map(p=><NavLink end key={p.to} to={p.to} onClick={()=>setOpen(false)}>
      <p.icon aria-hidden/>{p.title}{p.to==='/extras'&&pending>0&&<b>{pending}</b>}
    </NavLink>)}</nav>
    <div className="bottom"><Link to="/perfil" onClick={()=>setOpen(false)}>
      <span className="avatar" aria-hidden>{me.name.charAt(0)}</span>{me.name}</Link>
      <button disabled={busy} onClick={leave}><LogOut aria-hidden/> Sair</button></div>
  </>
  const tabs = me.admin && !mine.length ? [
    {to:'/montar',label:'Escalas',icon:CalendarDays},
    {to:'/montar/servicos',label:'Serviços',icon:ListChecks},
    {to:'/painel',label:'Ausências',icon:CalendarMinus2},
    {to:'/escala',label:'Trocas',icon:ArrowLeftRight},
  ] : [
    {to:'/montar',label:'Escalas',icon:CalendarDays,show:me.admin},
    {to:'/',label:'Início',icon:House,show:!!mine.length},
    {to:'/#datas',label:'Datas',icon:CalendarDays,show:!!mine.length},
    {to:'/escala',label:'Trocas',icon:ArrowLeftRight,show:!!mine.length},
    {to:'/painel',label:'Equipe',icon:Users,show:!mine.length&&!!managed.length},
    {to:'/extras',label:'Extras',icon:CalendarPlus2,show:extras},
    {to:'/perfil',label:'Perfil',icon:ContactRound,show:!mine.length}
  ].filter(t=>t.show)
  return <div className="layout">
    {largeText &&
      <style>{'html {font-size:200%}'}</style>}
    <header className="mobile">
      <strong>CCB Escalas</strong>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><button aria-label="Abrir menu"><Menu aria-hidden/></button></DialogTrigger>
        <DialogPortal>
          <DialogOverlay className="menu-shade"/>
          <Content className="nav-panel mobile-panel" onCloseAutoFocus={event=>{
            if(!window.matchMedia('(max-width:1000px)').matches)event.preventDefault()
          }}>
            <DialogTitle className="sr-only">Menu</DialogTitle>
            <DialogDescription className="sr-only">Escolha a tela que deseja abrir.</DialogDescription>
            <DialogClose className="close-nav" aria-label="Fechar menu"><X aria-hidden/></DialogClose>
            {menu}
          </Content>
        </DialogPortal>
      </Dialog>
    </header>
    <aside className="nav-panel">{menu}</aside>
    <main>
      {(import.meta.env.DEV || import.meta.env.MODE==='teste-celular') && demo&&<div className={mobileDemo?'test-profiles':'sandbox'}>
        {mobileDemo ? <p><strong>Teste com dados fictícios</strong> · Recarregar reinicia o teste.</p>
          : <span>Simulação local · dados fictícios</span>}
        <select aria-label="Alternar usuário de teste" disabled={busy} value={userId} onChange={e=>{switchDemo(e.target.value);navigate('/',{replace:true})}}>
          {accounts.map(a=><option key={a.id} value={a.id}>{mobileDemo ? a.shortName : a.name}</option>)}</select>
      </div>}
      {me.admin&&pathname!=='/montar'&&pathname!=='/'&&<Link className="return-planner" to="/montar">
        <ChevronLeft aria-hidden size={18}/>Voltar a montar escala
      </Link>}
      <div className={'split page-head'+(planner?' head-planner':'')}>
        <div><small className="eyebrow">{org}</small>
          <h1 tabIndex={-1} ref={heading}>{pathname==='/'?'Olá, '+me.name.trim().split(/\s+/)[0]:planner?plannerTitles[pathname]:pages.find(p=>p.to===pathname)?.title}</h1>
        </div>
        {pathname!=='/'&&controls}
      </div>
      <ConnectionNotice/>
      {catalog.isError&&<p className="notice">Catálogo adicional indisponível. Recarregue antes de informar um serviço personalizado.</p>}
      {children({props,mine,managed,extras,home,pathname,openExchange,slotId:schedule?.slotId,controls,onMonthChange:setMonth})}
      <footer>Horário de Goiânia · CCB Escalas</footer>
    </main>
    <nav className="mobile-tabs" aria-label="Atalhos">
      {tabs.map(t=><Link key={t.to} to={t.to}
        aria-current={(t.to===pathname+hash||me.admin&&t.to==='/painel'&&pathname==='/painel')?'page':undefined}>
        <t.icon aria-hidden/><span>{t.label}</span>
      </Link>)}
    </nav>
  </div>
}
