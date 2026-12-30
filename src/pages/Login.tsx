import { useRef, useState, type FormEvent } from 'react'
import { ArrowRight, KeyRound, Mail } from 'lucide-react'
import { supabase, demo, demoAccount, mobileDemo } from '@/lib/supabase'
import { signInByEmail } from '@/lib/signIn'
import { Brand } from '@/components/Shared'

export default function Login({start}:{start:(id:string)=>void}){
  const submitting=useRef(false)
  const [email,setEmail]=useState('')
  const [step,setStep]=useState(false)
  const [token,setToken]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!supabase||busy||submitting.current)return
    submitting.current=true
    setBusy(true);setError('')
    try {
      await signInByEmail(supabase.auth, email, step ? token : undefined)
      if(!step)setStep(true)
    } catch {
      setError(step?'O código não foi aceito. Confira o código e tente de novo.':'Confira seu e-mail e sua conexão. Se ainda não tiver convite, procure o responsável.')
    } finally {submitting.current=false;setBusy(false)}
  }
  return <div className="login"><div className="panel stack">
    <Brand/>
    <header className="login-title"><h1>CCB Escalas</h1>
      <p>Jardim Presidente</p></header>
    {demo?<button className="action" onClick={()=>start(demoAccount)}>{mobileDemo?'Voltar ao teste':'Abrir demonstração local'}</button>:
      !supabase?<p role="alert">A conexão com o Supabase ainda não foi configurada.</p>:
      <form onSubmit={submit} className="stack" aria-busy={busy}>
        {step?<><p role="status">Confira a caixa de entrada e o spam de <strong>{email}</strong>. Se recebeu um link, abra-o neste navegador.</p>
          <label className="field">Código recebido<input autoFocus type="text" disabled={busy} inputMode="numeric" autoComplete="one-time-code" value={token} onChange={e=>setToken(e.target.value.trim())} required pattern="[0-9]{6,10}"/></label></>:
          <><p className="muted">Entre com seu e-mail cadastrado para informar sua disponibilidade e consultar a escala.</p>
          <label className="field">E-mail<input type="email" disabled={busy} autoCapitalize="none" spellCheck={false} autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="seu@email.com"/></label></>}
        {error&&<p role="alert">{error}</p>}
        <button type="submit" className="action" disabled={busy}>{step?<KeyRound/>:<Mail/>}{busy?'Aguarde…':step?'Entrar':'Receber acesso por e-mail'}<ArrowRight/></button>
        {step&&<button type="button" className="secondary" onClick={()=>{setToken('');setStep(false);setError('')}}>Voltar ao e-mail</button>}
        <p className="muted login-help">{step?'O acesso é pessoal. Não compartilhe o código ou o link.':'Primeiro acesso? Peça ao responsável da equipe para confirmar seu cadastro.'}</p>
      </form>}
    </div></div>
}
