import { createContext, useContext } from 'react'

export const NavigationContext = createContext(null)

export function useRouter() {
  const context = useContext(NavigationContext)
  if (!context) throw new Error('useRouter must be used inside RouterProvider')
  return context
}
