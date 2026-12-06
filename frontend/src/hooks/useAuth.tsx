import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react'
import type { AdminAuthModule, AdminLoginOutcome } from '../modules/admin-auth'
import { adminAuth } from '../runtime'
import type { User } from '../types'

interface AuthContextType {
  user: User | null
  loading: boolean
  login: (email: string, password: string) => Promise<AdminLoginOutcome>
  logout: () => void
  isAuthenticated: boolean
  isAdmin: boolean
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

export interface AuthProviderProps {
  children: React.ReactNode
  module?: AdminAuthModule
}

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  module: authModule = adminAuth,
}) => {
  const snapshot = useSyncExternalStore(
    authModule.subscribe,
    authModule.getSnapshot,
    authModule.getSnapshot
  )

  useEffect(() => {
    void authModule.initialize()
  }, [authModule])

  const login = useCallback(
    (email: string, password: string) => authModule.login(email, password),
    [authModule]
  )

  const logout = useCallback(() => {
    authModule.logout()
  }, [authModule])

  const value = useMemo<AuthContextType>(
    () => ({
      user: snapshot.user,
      loading: snapshot.loading,
      login,
      logout,
      isAuthenticated: snapshot.isAuthenticated,
      isAdmin: snapshot.isAdmin,
    }),
    [snapshot, login, logout]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

// eslint-disable-next-line react-refresh/only-export-components
export default useAuth
