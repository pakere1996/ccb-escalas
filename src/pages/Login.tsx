import { useState, type FormEvent } from 'react'
import { ArrowRight, KeyRound, Mail } from 'lucide-react'
import { supabase, demo } from '@/lib/supabase'
import { Brand,CalendarArt } from '@/components/Shared'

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
      const address=email.trim().toLowerCase()
      const res=step ? await supabase.auth.verifyOtp({email:address,token,type:'email'}) :
        await supabase.auth.signInWithOtp({email:address,options:{shouldCreateUser:false}})
      if(res.error)throw res.error
      if(!step)setStep(true)
    } catch {
      setError(step?'O código não foi aceito. Confira o código e tente de novo.':'Confira seu e-mail e sua conexão. Se ainda não tiver convite, procure o responsável.')
    } finally {setBusy(false)}
  }
  return <div className="login"><div className="panel stack">
    <Brand/><CalendarArt/><h1>Bem-vindo</h1>
    {demo?<button className="action" onClick={()=>start('demo-0')}>Abrir demonstração local</button>:
      !supabase?<p role="alert">A conexão com o Supabase ainda não foi configurada.</p>:
      <form onSubmit={submit} className="stack">
        {step?<><p>Confira a mensagem enviada para {email}. Se recebeu um link, abra-o neste aparelho.</p>
          <label className="field">Código recebido<input type="text" inputMode="numeric" autoComplete="one-time-code" value={token} onChange={e=>setToken(e.target.value.trim())} required pattern="[0-9]{6,10}"/></label></>:
          <><p className="muted">Use o e-mail do seu convite para entrar sem senha.</p>
          <label className="field">E-mail<input type="email" autoComplete="email" required value={email} onChange={e=>setEmail(e.target.value)} placeholder="seu@email.com"/></label></>}
        {error&&<p role="alert">{error}</p>}
        <button type="submit" className="action" disabled={busy}>{step?<KeyRound/>:<Mail/>}{busy?'Aguarde…':step?'Entrar':'Receber código'}<ArrowRight/></button>
        {step&&<button type="button" className="secondary" onClick={()=>{setToken('');setStep(false);setError('')}}>Voltar ao e-mail</button>}
      </form>}
    </div></div>
}
