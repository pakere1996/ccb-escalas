import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Providers } from '@/components/Providers'
import { useSession } from '@/contexts/AuthContext'
import { ConnectionContext, useWorkspace } from '@/hooks/useSupabase'
import Login from '@/pages/Login'
import Index from '@/pages/Index'

import MySchedule from '@/pages/MySchedule'
import Dashboard from '@/pages/Dashboard'
import Common from '@/pages/Common'
import Admin from '@/pages/Admin'
import Events from '@/pages/Events'
import Profile from '@/pages/Profile'
import Register from '@/pages/Register'
import HistoryPage from '@/pages/History'
import NotFound from '@/pages/NotFound'

type Session = ReturnType<typeof useSession>
function Workspace({session}:{session:Session}){
  const {workspace,problem,busy,save,connection}=useWorkspace(session.userId!)
  if(!workspace&&problem) return <div className="login"><div className="panel stack">
    <h1>Acesso indisponível</h1><p role="alert">{problem}</p>
    <button className="action" disabled={connection.refreshing} onClick={()=>connection.refetch()}>{connection.refreshing?'Atualizando…':'Tentar novamente'}</button>
    <button className="secondary" onClick={session.leave}>Sair</button>
  </div></div>
  if(!workspace)return <div className="login" role="status">Preparando a agenda…</div>
  return <ConnectionContext.Provider value={connection}>
    <Index key={JSON.stringify([workspace.me.org_id, workspace.me.id, workspace.me.admin,
      workspace.data.grades.filter(g=>g.person_id===workspace.me.id&&g.active).map(g=>g.id).sort()])} {...workspace} busy={busy} save={save} leave={session.leave} switchDemo={session.setUserId} userId={session.userId!}>
    {({props,mine,managed,extras,home,pathname,openExchange})=>(
      <Routes key={pathname==='/comum'?'comum':props.team+props.month}>
        <Route path="/" element={mine.length?<Dashboard {...props} openExchange={openExchange}/>:<Navigate to={home} replace/>}/>
        {(mine.length>0||props.me.admin)&&<Route path="/escala" element={<MySchedule {...props}/>}/>}
        {managed.length>0&&<Route path="/painel" element={<Admin {...props}/>}/>}
        {extras&&<Route path="/extras" element={<Events {...props}/>}/>}
        {props.me.admin&&<><Route path="/comum" element={<Common {...props}/>}/><Route path="/cadastros" element={<Register {...props}/>}/><Route path="/historico" element={<HistoryPage {...props}/>}/></>}
        <Route path="/perfil" element={<Profile {...props} leave={session.leave}/>}/>
        <Route path="*" element={['/escala','/painel','/extras','/cadastros','/historico','/comum'].includes(pathname)?<Navigate to={home} replace/>:<NotFound/>}/>
      </Routes>
    )}
  </Index>
  </ConnectionContext.Provider>
}
export default function App(){
  const session=useSession()
  if(session.userId===undefined)return <div className="login">Carregando…</div>
  return <BrowserRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
    {session.problem&&<p role="alert">Falha ao sair. Verifique a conexão e tente novamente.</p>}
    {session.userId?<Providers key={session.userId}><Workspace session={session}/></Providers>:<Login start={session.setUserId}/>}
  </BrowserRouter>
}
