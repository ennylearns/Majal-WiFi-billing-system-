import React, { createContext, useContext } from 'react'
import type { FrontendRuntime } from './index'

const RuntimeContext = createContext<FrontendRuntime | undefined>(undefined)

export interface RuntimeProviderProps {
  runtime: FrontendRuntime
  children: React.ReactNode
}

export const RuntimeProvider: React.FC<RuntimeProviderProps> = ({
  runtime,
  children,
}) => {
  return (
    <RuntimeContext.Provider value={runtime}>{children}</RuntimeContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRuntime(): FrontendRuntime {
  const context = useContext(RuntimeContext)
  if (!context) {
    throw new Error('useRuntime must be used within a RuntimeProvider')
  }
  return context
}
