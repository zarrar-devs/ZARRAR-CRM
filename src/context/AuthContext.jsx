import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { account } from '../lib/appwrite';
import { listAll, T, Query } from '../lib/api';
import { roleFromLabels } from '../lib/roles';
import { clearSupabaseAccessToken } from '../lib/supabase';

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    clearSupabaseAccessToken();
    try {
      const u = await account.get();
      setUser(u);
      setRole(u.status === false ? null : roleFromLabels(u.labels));
    } catch {
      clearSupabaseAccessToken();
      setUser(null);
      setRole(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const login = async (email, password) => {
    await account.createEmailPasswordSession({ email, password });
    await refresh();
  };
  const logout = async () => {
    clearSupabaseAccessToken();
    try { await account.deleteSession({ sessionId: 'current' }); } catch { /* already signed out */ }
    setUser(null);
    setRole(null);
  };

  return <Ctx.Provider value={{ user, role, loading, login, logout, refresh }}>{children}</Ctx.Provider>;
}

/** Employees table (every signed-in staff role can read it, so names and avatars resolve everywhere). */
export async function loadEmployees() {
  return listAll(T.employees, [Query.orderAsc('name')]);
}
