import { useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "./api";

// Invisible target in the navbar. 5 clicks within the window → backend issues a fresh random 6-digit code.
export function FiveClickZone({ windowMs = 2500 }: { windowMs?: number }) {
  const times = useRef<number[]>([]);
  const nav = useNavigate();
  const onClick = async () => {
    const now = Date.now();
    times.current = [...times.current.filter((t) => now - t < windowMs), now];
    if (times.current.length < 5) return;
    times.current = [];
    try { const { code } = await api<{ code: string }>("/platform-admin/route-code", { method: "POST" }); nav(`/${code}/login`); } catch { /* silent: no feedback to probers */ }
  };
  return <div aria-hidden="true" onClick={onClick} className="h-8 flex-1 cursor-default select-none" />;
}
