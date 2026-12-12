import { Link } from "react-router-dom";
import { BadgeCheck, Lock, QrCode } from "lucide-react";
import { Logo } from "../ui/kit";

const COLS: { title: string; links: [string, string][] }[] = [
  { title: "Travellers", links: [["/", "Find a trip"], ["/my-bookings", "My bookings"], ["/feedback", "Give feedback"], ["/register", "Create an account"]] },
  { title: "Company", links: [["/about", "About us"], ["/how-it-works", "How it works"], ["/faq", "FAQ"], ["/contact", "Contact"]] },
  { title: "Legal", links: [["/legal/privacy-policy", "Privacy policy"], ["/legal/terms-and-conditions", "Terms & conditions"], ["/legal/refund-policy", "Refund policy"], ["/legal/cancellation-policy", "Cancellation policy"], ["/legal/payment-policy", "Payment policy"], ["/legal/cookie-policy", "Cookie policy"]] },
];
export function Footer() {
  return <footer className="on-dark mt-16 bg-brand-900 text-slate-300">
    <div className="mx-auto grid w-[90%] gap-10 py-14 md:grid-cols-[1.4fr_repeat(3,1fr)]">
      <div><Logo chip className="h-14 w-28" /><p className="mt-5 max-w-sm text-sm leading-relaxed text-slate-400">One platform for transport parks: live seats and fares, cashier and online booking, QR tickets, fleet, manifests and finance — for passengers, drivers and park operators.</p>
        <ul className="mt-6 grid gap-2.5 text-sm text-slate-300">{[[Lock, "Encrypted, isolated park data"], [QrCode, "QR tickets for fast boarding"], [BadgeCheck, "Secure online payments"]].map(([I, t]: any) => <li key={t} className="flex items-center gap-2.5"><I className="h-4 w-4 text-lime-400" aria-hidden />{t}</li>)}</ul></div>
      {COLS.map((c) => <nav key={c.title} aria-label={c.title}><h2 className="text-xs font-semibold uppercase tracking-wider text-white">{c.title}</h2>
        <ul className="mt-4 grid gap-2.5 text-sm">{c.links.map(([to, l]) => <li key={to}><Link to={to} className="text-slate-400 transition hover:text-white">{l}</Link></li>)}</ul></nav>)}
    </div>
    <div className="border-t border-white/10"><div className="mx-auto flex w-[90%] flex-wrap items-center justify-between gap-3 py-5 text-xs text-slate-400"><p>© {new Date().getFullYear()} NTS Digital Solutions. All rights reserved.</p><p>NTS Transport Park Platform</p></div></div>
  </footer>;
}
