import { Component, lazy, Suspense, type ReactNode } from 'react'
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Providers } from '@/components/Providers'
import { useSession } from '@/contexts/AuthContext'
import { ConnectionContext, useWorkspace } from '@/hooks/useSupabase'
import { Brand } from '@/components/Shared'
import { mobileDemo } from '@/lib/supabase'
import Login from '@/pages/Login'
import Index from '@/pages/Index'

import Dashboard from '@/pages/Dashboard'
import NotFound from '@/pages/NotFound'

const Router = mobileDemo ? HashRouter : BrowserRouter
const MySchedule = lazy(() => import('@/pages/MySchedule'))
const Planner = lazy(()=>import('@/pages/Planner'))
const Common = lazy(() => import('@/pages/Common'))
const Admin = lazy(() => import('@/pages/Admin'))
const Events = lazy(() => import('@/pages/Events'))
const Profile = lazy(() => import('@/pages/Profile'))
const Register = lazy(() => import('@/pages/Register'))
const HistoryPage = lazy(() => import('@/pages/History'))

// A failed route download must leave the rest of the app and navigation usable.
class PageBoundary extends Component<{children:ReactNode}> {
  state = {failed:false}
  static getDerivedStateFromError() { return {failed:true} }
  render() {
    return this.state.failed ? <section className="panel stack">
      <p role="alert">Não foi possível abrir a tela. Verifique a conexão e tente novamente.</p>
      <button className="secondary" onClick={()=>window.location.reload()}>Recarregar aplicativo</button>
    </section> : this.props.children
  }
}

type Session = ReturnType<typeof useSession>
function Workspace({session}:{session:Session}){
  const {workspace,problem,busy,save,connection}=useWorkspace(session.userId!)
  if (mobileDemo && !workspace) return <main className="login">
    <div className="panel stack max-w-sm text-center">
      <Brand/>
      <h1>CCB Escalas</h1>
      {problem ? <>
        <p role="alert">Não foi possível abrir o teste. Confira a conexão e tente novamente em um navegador atualizado.</p>
        <button className="action" onClick={()=>window.location.reload()}>Reabrir teste</button>
      </> : <>
        <p role="status" className="font-semibold text-primary">Preparando a agenda de teste…</p>
        <p className="muted">Na primeira abertura, o celular baixa os exemplos. Isso pode levar alguns segundos.</p>
      </>}
    </div>
  </main>
  if(!workspace&&problem) return <div className="login"><div className="panel stack">
    <h1>Acesso indisponível</h1><p role="alert">{problem}</p>
    <button className="action" disabled={connection.refreshing} onClick={()=>connection.refetch()}>{connection.refreshing?'Atualizando…':'Tentar novamente'}</button>
    <button className="secondary" onClick={session.leave}>Sair</button>
  </div></div>
  if(!workspace)return <div className="login" role="status">Preparando a agenda…</div>
  return <ConnectionContext.Provider value={connection}>
    <Index key={JSON.stringify([workspace.me.org_id, workspace.me.id, workspace.me.admin,
      workspace.data.grades.filter(g=>g.person_id===workspace.me.id&&g.active).map(g=>g.id).sort()])} {...workspace} busy={busy} save={save} leave={session.leave} switchDemo={session.setUserId} userId={session.userId!}>
    {({props,mine,managed,extras,home,pathname,openExchange,slotId,onMonthChange,controls})=>(
      <PageBoundary key={pathname}>
      <Suspense fallback={<p className="panel" role="status">Carregando tela…</p>}>
      <Routes key={pathname==='/comum'||pathname==='/extras'?pathname:props.team+props.month}>
        <Route path="/" element={mine.length?<Dashboard {...props} openExchange={openExchange} controls={controls}/>:<Navigate to={home} replace/>}/>
        {(mine.length>0||props.me.admin)&&<Route path="/escala" element={<MySchedule {...props} slotId={slotId}/>}/>}
        {managed.length>0&&<Route path="/painel" element={<Admin {...props}/>}/>}
        {extras&&<Route path="/extras" element={<Events {...props} onMonthChange={onMonthChange}/>}/>}
        {props.me.admin&&<><Route path="/montar/:area?" element={<Planner {...props} onMonthChange={onMonthChange}/>}/><Route path="/comum" element={<Common {...props}/>}/><Route path="/cadastros" element={<Register {...props}/>}/><Route path="/historico" element={<HistoryPage {...props}/>}/></>}
        <Route path="/perfil" element={<Profile {...props} leave={session.leave}/>}/>
        <Route path="*" element={['/escala','/painel','/extras','/cadastros','/historico','/comum','/montar'].includes(pathname)?<Navigate to={home} replace/>:<NotFound/>}/>
      </Routes>
      </Suspense>
      </PageBoundary>
    )}
  </Index>
  </ConnectionContext.Provider>
}
export default function App(){
  const session=useSession()
  if(session.userId===undefined)return <div className="login">Carregando…</div>
  return <Router future={{v7_startTransition:true,v7_relativeSplatPath:true}}>
    {session.problem&&<p role="alert">Falha ao sair. Verifique a conexão e tente novamente.</p>}
    {session.userId?<Providers key={session.userId}><Workspace session={session}/></Providers>:<Login start={session.setUserId}/>}
  </Router>
}
