import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";

type Scheme = "system" | "light" | "dark";

const key = "hilal-color-scheme";
const query = "(prefers-color-scheme: dark)";

function readScheme(): Scheme {
  try {
    const stored = localStorage.getItem(key);
    if (stored === "light" || stored === "dark") return stored;
  } catch {
    // Use the system setting when storage is unavailable.
  }
  return "system";
}

function applyScheme(choice: Scheme, systemDark: boolean) {
  const dark = choice === "dark" || (choice === "system" && systemDark);
  document.documentElement.classList.toggle("dark", dark);
  document
    .querySelector('meta[name="color-scheme"]')
    ?.setAttribute("content", choice === "system" ? "light dark" : choice);
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", dark ? "#0b0c14" : "#edf0f8");
}

// Static, synchronous and independent of the client bundle.
export const themeBootstrap = `(()=>{let s;try{s=localStorage.getItem("hilal-color-scheme")}catch{}const choice=s==="light"||s==="dark"?s:"system";const dark=choice==="dark"||(choice==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",dark);document.querySelector('meta[name="color-scheme"]').content=choice==="system"?"light dark":choice;document.querySelector('meta[name="theme-color"]').content=dark?"#0b0c14":"#edf0f8"})()`;

const ThemeContext = createContext<{ scheme: Scheme; setScheme: (choice: Scheme) => void }>({
  scheme: "system",
  setScheme: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [scheme, setChoice] = useState<Scheme>("system");

  const currentChoice = useRef<Scheme>("system");
  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => applyScheme(currentChoice.current, media.matches);
    const readStorage = () => {
      currentChoice.current = readScheme();
      setChoice(currentChoice.current);
      sync();
    };
    const syncStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) readStorage();
    };
    readStorage();
    media.addEventListener("change", sync);
    window.addEventListener("storage", syncStorage);
    return () => {
      media.removeEventListener("change", sync);
      window.removeEventListener("storage", syncStorage);
    };
  }, []);

  const setScheme = (choice: Scheme) => {
    try {
      if (choice === "system") localStorage.removeItem(key);
      else localStorage.setItem(key, choice);
    } catch {
      // Explicit choices still apply for this session.
    }
    currentChoice.current = choice;
    setChoice(choice);
    applyScheme(choice, window.matchMedia(query).matches);
  };
  return <ThemeContext.Provider value={{ scheme, setScheme }}>{children}</ThemeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useTheme = () => useContext(ThemeContext);
