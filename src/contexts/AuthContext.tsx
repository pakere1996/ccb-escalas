import { useEffect, useState } from 'react'
import { demo, demoAccount, supabase } from '@/lib/supabase'

export function useSession(){
  const [userId,setUserId]=useState<string|null|undefined>(demo ? demoAccount : undefined)
  const [problem,setProblem]=useState(false)
  useEffect(()=>{
    if (!supabase) { if(!demo) setUserId(null); return }
    const {data}=supabase.auth.onAuthStateChange((_event,session)=>{
      setProblem(false)
      setUserId(session?.user.id ?? null)
    })
    return ()=>data.subscription.unsubscribe()
  },[])
  async function leave(){
    if (demo) { setUserId(null); return }
    try {
      const res=await supabase!.auth.signOut({scope:'local'})
      if(res.error) setProblem(true)
      else setUserId(null)
    } catch {setProblem(true)}
  }
  return {userId,setUserId,leave,problem}
}
