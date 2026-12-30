import { useState, useEffect } from 'react'
import { CalendarDays,ArrowLeftRight,CalendarPlus2,ChartNoAxesCombined,ContactRound,History,Building2,LogOut,Users,Menu,X } from 'lucide-react'
import { Link,NavLink,useNavigate,useLocation } from 'react-router-dom'
import { demo } from '@/lib/supabase'
import { addMonth,today } from '@/lib/calendar'
import { canManage,current,monthOf } from '@/lib/logic'
import { teamNames,teams,type ScreenProps,type Workspace,type Team,type Save } from '@/types/model'
import { Brand,ConnectionNotice,Period } from '@/components/Shared'
type Props=Workspace & {busy:boolean;save:Save;leave:()=>void;switchDemo:(s:string)=>void;userId:string;
  children:(context:{props:ScreenProps;mine:Team[];managed:Team[];extras:boolean;home:string;pathname:string;openExchange:(team:Team,month:string)=>void})=>React.ReactNode
}
export default function Index({data,org,me,busy,save,leave,switchDemo,userId,children}:Props){
  const [month,setMonth]=useState(()=>addMonth(monthOf(today()),1))
  const [picked,choose]=useState<Team>('som')
  const [open,setOpen]=useState(false)
  const [accounts,setAccounts]=useState<{id:string;name:string}[]>([])
  const {pathname}=useLocation()
  const navigate=useNavigate()
  useEffect(()=>{if(import.meta.env.DEV&&demo)import('@/lib/demo').then(m=>setAccounts(m.accounts))},[])
  const mine=teams.filter(t=>data.memberships.some(m=>m.person_id===me.id&&m.team===t&&current(m)))
  const managed=teams.filter(t=>canManage(data,me,t))
  const extras=managed.length>0||data.grades.some(g=>g.person_id===me.id&&g.active)||data.reports.some(r=>r.person_id===me.id)
  const options=pathname==='/'||(pathname==='/escala'&&!me.admin)?mine:managed
  const team=options.includes(picked)?picked:options[0]||'som'
  const home=mine.length?'/':managed.length?'/painel':extras?'/extras':'/perfil'
  const pages=[
    {to:'/',title:'Meu mês',icon:CalendarDays,show:!!mine.length},
    {to:'/escala',title:'Escala e trocas',icon:ArrowLeftRight,show:!!mine.length||me.admin},
    {to:'/painel',title:'Visão da equipe',icon:ChartNoAxesCombined,show:!!managed.length},
    {to:'/extras',title:'Serviços extras',icon:CalendarPlus2,show:extras},
    {to:'/cadastros',title:'Cadastros',icon:Users,show:me.admin},
    {to:'/comum',title:'Comum e serviços',icon:Building2,show:me.admin},
    {to:'/historico',title:'Histórico',icon:History,show:me.admin},
    {to:'/perfil',title:'Meu perfil',icon:ContactRound,show:true}
  ].filter(p=>p.show)
  const group=pathname==='/'||pathname==='/painel'||pathname==='/escala'
  function openExchange(target: Team, period: string) {
    if (!mine.includes(target)) return
    choose(target)
    setMonth(period)
    navigate('/escala')
  }
  const props={data,me,org,month,team,busy,save}
  const pending=data.reports.filter(r=>r.person_id===me.id&&(r.status==='pending'||r.status==='adjust')).length
  return <div className="layout">
    {import.meta.env.DEV && demo && new URLSearchParams(window.location.search).get('texto') === '200' &&
      <style>{'html {font-size:200%}'}</style>}
    <header className="mobile"><strong>CCB Escalas</strong><button aria-label={open?'Fechar menu':'Abrir menu'} aria-expanded={open} onClick={()=>setOpen(!open)}>{open?<X/>:<Menu/>}</button></header>
    {open&&<button className="scrim" aria-label="Fechar navegação" onClick={()=>setOpen(false)}/>}
    <aside className={open?'open':''}>
      <Brand/><div className="church"><strong>CCB Escalas</strong><span>{org}</span></div>
      <nav>{pages.map(p=><NavLink end key={p.to} to={p.to} onClick={()=>setOpen(false)}><p.icon/>{p.title}
        {p.to==='/extras'&&pending>0&&<b>{pending}</b>}</NavLink>)}</nav>
      <div className="bottom"><Link to="/perfil" onClick={()=>setOpen(false)}><span className="avatar">{me.name.charAt(0)}</span>{me.name}</Link>
        <button disabled={busy} onClick={leave}><LogOut/> Sair</button></div>
    </aside>
    <main>
      {import.meta.env.DEV&&demo&&<div className="sandbox"><span>Simulação local · dados fictícios</span>
        <select aria-label="Alternar usuário de teste" disabled={busy} value={userId} onChange={e=>{switchDemo(e.target.value);navigate('/',{replace:true})}}>
          {accounts.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select>
      </div>}
      <div className="split page-head"><div><small className="eyebrow">{org}</small><h1>{pages.find(p=>p.to===pathname)?.title}</h1></div>
        <div className="line toolbar">
          {group&&!!options.length&&<select aria-label="Equipe" value={team} onChange={e=>choose(e.target.value as Team)}>{options.map(t=><option key={t} value={t}>{teamNames[t]}</option>)}</select>}
          {(group||pathname==='/extras'||pathname==='/comum'||pathname==='/cadastros')&&<Period month={month} set={setMonth}/>}
        </div>
      </div>
      <ConnectionNotice/>
      {children({props,mine,managed,extras,home,pathname,openExchange})}
      <footer>Horário de Goiânia · CCB Escalas</footer>
    </main>
  </div>
}
