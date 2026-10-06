import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

type Theme = "dark" | "light";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void }>({ theme: "dark", setTheme: () => {} });

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("dark");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    try { setTheme(localStorage.getItem("tradestrike-app-theme") === "light" ? "light" : "dark"); } catch {}
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.classList.toggle("light", theme === "light");
    try { localStorage.setItem("tradestrike-app-theme", theme); } catch {}
  }, [theme, ready]);
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export const useAppTheme = () => useContext(ThemeContext);

export function AppThemeSelect() {
  const { theme, setTheme } = useAppTheme();
  return (
    <div role="group" aria-label="Application theme" className="flex shrink-0 gap-1 rounded-md border border-border bg-background p-1">
      <Button size="sm" variant={theme === "light" ? "secondary" : "ghost"} aria-pressed={theme === "light"} onClick={() => setTheme("light")} className="h-8 px-2 sm:px-3"><Sun className="h-4 w-4" />White</Button>
      <Button size="sm" variant={theme === "dark" ? "secondary" : "ghost"} aria-pressed={theme === "dark"} onClick={() => setTheme("dark")} className="h-8 px-2 sm:px-3"><Moon className="h-4 w-4" />Dark</Button>
    </div>
  );
}