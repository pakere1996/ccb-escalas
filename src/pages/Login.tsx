import { useState, type FormEvent } from 'react'
import { ArrowRight, KeyRound, Mail } from 'lucide-react'
import { supabase, demo, demoAccount, mobileDemo } from '@/lib/supabase'
import { signInByEmail } from '@/lib/signIn'
import { Brand } from '@/components/Shared'

export default function Login({start}:{start:(id:string)=>void}){
  const [email,setEmail]=useState('')
  const [step,setStep]=useState(false)
  const [token,setToken]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function submit(e:FormEvent){
    e.preventDefault()
    if(!supabase||busy)return
    setBusy(true);setError('')
    try {
      await signInByEmail(supabase.auth, email, step ? token : undefined)
      if(!step)setStep(true)
    } catch {
      setError(step?'O código não foi aceito. Confira o código e tente de novo.':'Confira seu e-mail e sua conexão. Se ainda não tiver convite, procure o responsável.')
    } finally {setBusy(false)}
  }
  return <div className="login"><div className="panel stack">
    <Brand/>
    <h1>CCB Escalas</h1>
    {demo?<button className="action" onClick={()=>start(demoAccount)}>{mobileDemo?'Voltar ao teste':'Abrir demonstração local'}</button>:
      !supabase?<p role="alert">A conexão com o Supabase ainda não foi configurada.</p>:
      <form onSubmit={submit} className="stack">
        {step?<><p>Confira a mensagem enviada para {email}. Se recebeu um link, abra-o no mesmo navegador em que pediu o acesso.</p>
          <label className="field">Código recebido<input type="text" inputMode="numeric" autoComplete="one-time-code" value={token} onChange={e=>setToken(e.target.value.trim())} required pattern="[0-9]{6,10}"/></label></>:
          <><p className="muted">Use o e-mail do seu convite para entrar sem senha.</p>
          <label className="field">E-mail<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="seu@email.com"/></label></>}
        {error&&<p role="alert">{error}</p>}
        <button type="submit" className="action" disabled={busy}>{step?<KeyRound/>:<Mail/>}{busy?'Aguarde…':step?'Entrar':'Receber código'}<ArrowRight/></button>
        {step&&<button type="button" className="secondary" onClick={()=>{setToken('');setStep(false);setError('')}}>Voltar ao e-mail</button>}
      </form>}
    </div></div>
}
