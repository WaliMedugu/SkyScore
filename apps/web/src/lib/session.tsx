// The signed-in staff member, shared across the app. Supabase Auth holds the session; the API says who it belongs to.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, errorText, post, type User } from "./api";
import { supabase } from "./supabase";

interface Session {
  user: User | null;
  /** True until the stored session has been checked. */
  loading: boolean;
  /** Why a signed-in account can't use SkyScore (no staff profile, deactivated). */
  problem: string | null;
  signIn: (email: string, password: string) => Promise<User>;
  signOut: () => Promise<void>;
  changePassword: (password: string) => Promise<void>;
  sendReset: (email: string) => Promise<void>;
}

const Ctx = createContext<Session>({
  user: null,
  loading: true,
  problem: null,
  signIn: async () => Promise.reject(new Error("no session")),
  signOut: async () => {},
  changePassword: async () => {},
  sendReset: async () => {},
});
export const useSession = () => useContext(Ctx);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [problem, setProblem] = useState<string | null>(null);
  const qc = useQueryClient();

  const loadMe = useCallback(async (): Promise<User | null> => {
    try {
      const me = await api<{ user: User }>("/me");
      setUser(me.user);
      setProblem(null);
      return me.user;
    } catch (e) {
      setUser(null);
      setProblem(errorText(e));
      await supabase.auth.signOut();
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) await loadMe();
      if (alive) setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        setUser(null);
        qc.clear();
      }
    });
    return () => {
      alive = false;
      data.subscription.unsubscribe();
    };
  }, [loadMe, qc]);

  const value: Session = {
    user,
    loading,
    problem,
    async signIn(email, password) {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
      if (error) throw new Error(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
      qc.clear();
      const u = await loadMe();
      if (!u) throw new Error(problem ?? "This account isn't set up for SkyScore. Ask your administrator.");
      return u;
    },
    async signOut() {
      await supabase.auth.signOut();
      setUser(null);
      qc.clear();
    },
    async changePassword(password) {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw new Error(error.message);
      await post("/me/password-changed");
      await loadMe();
    },
    async sendReset(email) {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: `${window.location.origin}/account/password` });
      if (error) throw new Error(error.message);
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const ROLE_LABEL: Record<User["role"], string> = { officer: "Loan officer", agent: "Field agent", dealer: "Agro-dealer", admin: "Administrator" };
