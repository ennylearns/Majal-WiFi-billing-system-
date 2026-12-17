import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import type {
  AdminAuthActionOutcome,
  AdminAuthModule,
  AdminLoginOutcome,
  OperatorSignupInput,
} from "../modules/admin-auth";
import { useRuntime } from "../runtime";
import type { User } from "../types";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AdminLoginOutcome>;
  signup: (input: OperatorSignupInput) => Promise<AdminLoginOutcome>;
  forgotPassword: (email: string) => Promise<AdminAuthActionOutcome>;
  resetPassword: (
    token: string,
    password: string
  ) => Promise<AdminAuthActionOutcome>;
  logout: () => void;
  refreshProfile: () => Promise<void>;
  isAuthenticated: boolean;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export interface AuthProviderProps {
  children: React.ReactNode;
  module?: AdminAuthModule;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({
  children,
  module: authModule,
}) => {
  const { adminAuth } = useRuntime();
  const resolvedAuthModule = authModule ?? adminAuth;

  const snapshot = useSyncExternalStore(
    resolvedAuthModule.subscribe,
    resolvedAuthModule.getSnapshot,
    resolvedAuthModule.getSnapshot
  );

  useEffect(() => {
    void resolvedAuthModule.initialize();
  }, [resolvedAuthModule]);

  const login = useCallback(
    (email: string, password: string) =>
      resolvedAuthModule.login(email, password),
    [resolvedAuthModule]
  );

  const signup = useCallback(
    (input: OperatorSignupInput) => resolvedAuthModule.signup(input),
    [resolvedAuthModule]
  );

  const forgotPassword = useCallback(
    (email: string) => resolvedAuthModule.forgotPassword(email),
    [resolvedAuthModule]
  );

  const resetPassword = useCallback(
    (token: string, password: string) =>
      resolvedAuthModule.resetPassword(token, password),
    [resolvedAuthModule]
  );

  const logout = useCallback(() => {
    resolvedAuthModule.logout();
  }, [resolvedAuthModule]);

  const refreshProfile = useCallback(
    () => resolvedAuthModule.refreshProfile(),
    [resolvedAuthModule]
  );

  const value = useMemo<AuthContextType>(
    () => ({
      user: snapshot.user,
      loading: snapshot.loading,
      login,
      signup,
      forgotPassword,
      resetPassword,
      logout,
      refreshProfile,
      isAuthenticated: snapshot.isAuthenticated,
      isAdmin: snapshot.isAdmin,
    }),
    [
      snapshot,
      login,
      signup,
      forgotPassword,
      resetPassword,
      logout,
      refreshProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

// eslint-disable-next-line react-refresh/only-export-components
export default useAuth;
