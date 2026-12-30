import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Toaster } from 'sonner'

// Each sign-in receives its own cache. Never reuse a previous user's query results.
export function Providers({children}:{children:ReactNode}) {
  const [client]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:1,refetchOnWindowFocus:true}}}))
  return <QueryClientProvider client={client}>
    {children}<Toaster richColors position="top-center" closeButton />
  </QueryClientProvider>
}
