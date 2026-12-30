import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Providers } from '@/components/Providers'
import { useSession } from '@/contexts/AuthContext'
import { useWorkspace } from '@/hooks/useSupabase'
import Login from '@/pages/Login'
import Index from '@/pages/Index'

import Dashboard from '@/pages/Dashboard'
import Admin from '@/pages/Admin'
import Events from '@/pages/Events'
import Profile from '@/pages/Profile'
import Register from '@/pages/Register'
import HistoryPage from '@/pages/History'
import NotFound from '@/pages/NotFound'

type Session = ReturnType<typeof useSession>
function Workspace({session}:{session:Session}){
  const {query,busy,save}=useWorkspace(session.userId!)
  if(query.isError) return <div className="login"><div className="panel stack">
    <h1>Acesso indisponível</h1><p role="alert">{query.error.message.startsWith('Conta sem')?query.error.message:'Não foi possível carregar o painel. Verifique sua conexão.'}</p>
    {import.meta.env.DEV&&<p>{query.error.message}</p>}
    <button className="action" onClick={()=>query.refetch()}>Tentar novamente</button>
    <button className="secondary" onClick={session.leave}>Sair</button>
  </div></div>
  if(!query.data)return <div className="login" role="status">Preparando a agenda…</div>
  return <Index {...query.data} busy={busy} save={save} leave={session.leave} switchDemo={session.setUserId} userId={session.userId!}>
    {({props,mine,managed,extras,home,pathname})=>(
      <Routes key={props.team+props.month}>
        <Route path="/" element={mine.length?<Dashboard {...props}/>:<Navigate to={home} replace/>}/>
        {managed.length>0&&<Route path="/painel" element={<Admin {...props}/>}/>}
        {extras&&<Route path="/extras" element={<Events {...props}/>}/>}
        {props.me.admin&&<><Route path="/cadastros" element={<Register {...props}/>}/><Route path="/historico" element={<HistoryPage {...props}/>}/></>}
        <Route path="/perfil" element={<Profile {...props} leave={session.leave}/>}/>
        <Route path="*" element={['/painel','/extras','/cadastros','/historico'].includes(pathname)?<Navigate to={home} replace/>:<NotFound/>}/>
      </Routes>
    )}
  </Index>
}
export default function App(){
  const session=useSession()
  if(session.userId===undefined)return <div className="login">Carregando…</div>
  return <BrowserRouter future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
    {session.problem&&<p role="alert">Falha ao sair. Verifique a conexão e tente novamente.</p>}
    {session.userId?<Providers key={session.userId}><Workspace session={session}/></Providers>:<Login start={session.setUserId}/>}
  </BrowserRouter>
}
