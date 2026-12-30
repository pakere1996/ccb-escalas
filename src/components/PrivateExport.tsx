import type { ComponentProps } from 'react'
import RosterImage from './RosterImage'

type Props = Omit<ComponentProps<typeof RosterImage>, 'original' | 'congregation'> & { original:boolean }

async function readOriginal(team:Props['roster']['team']) {
  const response=await fetch('/api/image/'+team,{cache:'no-store'})
  if(!response.ok || !response.headers.get('content-type')?.startsWith('image/png')) throw Error()
  return response.blob()
}

export default function PrivateExport({original,...props}:Props) {
  return <RosterImage {...props} original={original?readOriginal:undefined}/>
}
