import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AuthSession, AuthUser } from "@/lib/api";

interface AuthState {
  token: string | null;
  expiresAt: string | null;
  user: AuthUser | null;
  setSession: (session: AuthSession) => void;
  setUser: (user: AuthUser) => void;
  clear: () => void;
}

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      expiresAt: null,
      user: null,
      setSession: (session) => {
        window.localStorage.setItem("hilal.access_token", session.access_token);
        set({ token: session.access_token, expiresAt: session.expires_at, user: session.user });
      },
      setUser: (user) => set({ user }),
      clear: () => {
        if (typeof window !== "undefined") window.localStorage.removeItem("hilal.access_token");
        set({ token: null, expiresAt: null, user: null });
      },
    }),
    {
      name: "hilal.auth",
      partialize: (state) => ({
        token: state.token,
        expiresAt: state.expiresAt,
        user: state.user,
      }),
    },
  ),
);
