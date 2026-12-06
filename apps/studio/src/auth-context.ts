import { createContext, useContext } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { CloudConfig } from './auth-config'
import type { AuthController, AuthSnapshot } from './auth-controller'

export interface AuthState extends AuthSnapshot {
  readonly config: CloudConfig
  readonly client: SupabaseClient | null
  readonly controller: AuthController | null
  readonly storageIssue: boolean
  readonly local: boolean
  setLocal(value: boolean): void
  logout(): Promise<void>
}
export const AuthContext = createContext<AuthState | null>(null)
export function useAuth(): AuthState {
  const value = useContext(AuthContext)
  if (!value) throw new Error('AuthProvider required')
  return value
}
