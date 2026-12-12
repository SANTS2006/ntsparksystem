import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";
export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => { document.documentElement.classList.toggle("dark", dark); try { localStorage.setItem("theme", dark ? "dark" : "light"); } catch { /* private mode */ } }, [dark]);
  return { dark, toggle: () => setDark((d) => !d) };
}
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { dark, toggle } = useTheme();
  return <button type="button" onClick={toggle} aria-label={dark ? "Switch to light mode" : "Switch to dark mode"} title={dark ? "Light mode" : "Dark mode"} className={`grid h-10 w-10 place-items-center rounded-xl text-body hover:bg-slate-100 ${className}`}>{dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}</button>;
}
