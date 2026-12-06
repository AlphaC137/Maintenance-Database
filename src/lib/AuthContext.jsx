import React, { createContext, useState, useContext, useEffect } from 'react';
import { base44 } from '@/api/base44Client';
import { logAudit } from '@/lib/audit';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [isLoadingPublicSettings] = useState(false);
  const [authError, setAuthError] = useState(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [pendingApproval, setPendingApproval] = useState(false);
  const [appPublicSettings] = useState({ id: 'local_app', public_settings: {} });

  useEffect(() => {
    checkUserAuth();
  }, []);

  const checkUserAuth = async () => {
    try {
      setIsLoadingAuth(true);
      const currentUser = await base44.auth.me();
      setUser(currentUser);
      setIsAuthenticated(true);
      setAuthError(null);
      setPendingApproval(false);
    } catch (error) {
      setUser(null);
      setIsAuthenticated(false);
    } finally {
      setIsLoadingAuth(false);
      setAuthChecked(true);
    }
  };

  const login = async (email, password) => {
    let loggedInUser;
    try {
      loggedInUser = await base44.auth.loginViaEmailPassword(email, password);
    } catch (error) {
      await logAudit({ action: 'login_failed', entityType: 'User', entityName: email, actorEmail: email, description: `Failed login attempt for ${email}` });
      throw error;
    }
    setUser(loggedInUser);
    setIsAuthenticated(true);
    setPendingApproval(false);
    await logAudit({ action: 'login_succeeded', entityType: 'User', entityId: loggedInUser.id, entityName: loggedInUser.email, description: `Signed in: ${loggedInUser.email}` });
    return loggedInUser;
  };

  const register = async (email, password, fullName) => {
    const result = await base44.auth.register({ email, password, full_name: fullName });
    await logAudit({ action: 'user_registered', entityType: 'User', entityName: email, actorEmail: email, description: `Registration submitted for ${email}` });
    if (result?.isFirstUser && result.user) {
      setUser(result.user);
      setIsAuthenticated(true);
      setPendingApproval(false);
    } else if (result?.pending) {
      setPendingApproval(true);
    }
    return result;
  };

  const checkAppState = async () => {
    await checkUserAuth();
  };

  const logout = async (shouldRedirect = false) => {
    await logAudit({ action: 'logout', entityType: 'User', entityId: user?.id, entityName: user?.email, description: `Signed out: ${user?.email || 'user'}` });
    base44.auth.logout(shouldRedirect ? window.location.origin : null);
    setUser(null);
    setIsAuthenticated(false);
    setPendingApproval(false);
  };

  const navigateToLogin = () => {
    checkUserAuth();
  };

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoadingAuth,
      isLoadingPublicSettings,
      authError,
      appPublicSettings,
      authChecked,
      pendingApproval,
      login,
      register,
      logout,
      navigateToLogin,
      checkUserAuth,
      checkAppState
    }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
