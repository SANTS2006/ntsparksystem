import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api } from "./api";
import { FileUpload } from "./FileUpload";

// Plain-text renderer: "# Heading" lines and blank-line paragraphs. React escapes everything, so edited content can't inject markup.
export function RichText({ body }: { body: string }) {
  return <>{body.split(/\n{2,}/).map((blk, i) => blk.split("\n").map((ln, j) => ln.startsWith("# ") ? <h2 key={`${i}-${j}`} className="mt-5 text-lg font-semibold">{ln.slice(2)}</h2> : <p key={`${i}-${j}`} className="mt-2 text-slate-700">{ln}</p>))}</>;
}

export function LegalPage({ slug: fixed }: { slug?: string }) {
  const p = useParams(); const slug = fixed ?? p.slug!;
  const q = useQuery({ queryKey: ["legal", slug], queryFn: () => api<{ title: string; body: string; draft: boolean; notice?: string; updatedAt?: string }>(`/public/legal/${slug}`), retry: false });
  if (q.isError) return <div className="mx-auto max-w-2xl p-6">Page not found.</div>;
  if (!q.data) return <div className="mx-auto max-w-2xl p-6">Loading…</div>;
  return (
    <div className="mx-auto max-w-2xl p-6"><h1 className="text-2xl font-bold">{q.data.title}</h1>
      {q.data.draft && <p role="note" className="mt-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{q.data.notice}</p>}
      {q.data.updatedAt && <p className="mt-1 text-xs text-muted">Last updated {new Date(q.data.updatedAt).toLocaleDateString()}</p>}
      <RichText body={q.data.body} /></div>);
}

const STEPS = [["Search", "Pick your destination and date to see live trips, fares and seats left."], ["Choose seats", "Select your seat on the seat map. Seats are held for 10 minutes while you pay."], ["Pay", "Pay securely online, or reserve and pay at the park counter."], ["Travel", "Show the QR ticket from your phone or print it. Staff scan it at boarding."]];
export const HowItWorks = () => (
  <div className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-bold">How it works</h1>
    <ol className="mt-4 grid gap-3 sm:grid-cols-2">{STEPS.map(([t, d], i) => <li key={t} className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><span className="text-sm text-blue-700">Step {i + 1}</span><h2 className="font-semibold">{t}</h2><p className="text-sm text-body">{d}</p></li>)}</ol></div>);

const FAQ: [string, string][] = [
  ["Do I need an account to buy a ticket?", "Not at the park: cashiers can sell you a ticket directly. Online booking needs a free account."],
  ["When is my booking confirmed?", "Only after your payment is verified by the payment provider. Returning from the payment page alone does not confirm it."],
  ["What if I pay but the seat hold expired?", "Our team is alerted and you will be refunded or re-booked. Keep your payment reference."],
  ["How do I get my ticket?", "By SMS and/or email once payment is confirmed, and in My bookings. Each ticket has a QR code."],
  ["Can I cancel or get a refund?", "Eligibility depends on the park's policy. See the Refund and Cancellation policies."],
  ["Is my phone number shared?", "Only the park you book with sees your booking details. We do not sell personal data."],
];
export const Faq = () => (
  <div className="mx-auto max-w-3xl p-6"><h1 className="text-2xl font-bold">Frequently asked questions</h1>
    <div className="mt-4 grid gap-2">{FAQ.map(([q, a]) => <details key={q} className="rounded-[14px] border border-line bg-white p-4 shadow-[var(--shadow-card)]"><summary className="cursor-pointer font-semibold">{q}</summary><p className="mt-2 text-sm text-body">{a}</p></details>)}</div></div>);

const CATS = ["GENERAL", "BOOKING", "PAYMENT", "REFUND", "PARK", "TECHNICAL", "OTHER"];
export function Contact() {
  const countries = useQuery({ queryKey: ["countries"], queryFn: () => api<{ code: string; name: string; dial: string }[]>("/public/countries"), staleTime: Infinity });
  const opened = useRef(Date.now());
  const [f, setF] = useState({ name: "", email: "", country: "SL", phone: "", category: "GENERAL", subject: "", message: "", website: "" });
  const [done, setDone] = useState(false), [err, setErr] = useState(""), [att, setAtt] = useState<string | undefined>();
  const dial = countries.data?.find((c) => c.code === f.country)?.dial ?? "";
  useEffect(() => { opened.current = Date.now(); }, []);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const send = useMutation({ mutationFn: () => api("/contact", { method: "POST", body: JSON.stringify({ ...f, phone: f.phone || undefined, attachmentId: att, startedAt: opened.current }) }), onSuccess: () => setDone(true),
    onError: (e: any) => setErr(e.status === 429 ? "Too many messages. Please try again later." : e.body?.issues?.[0]?.message ?? e.message) });
  if (done) return <div className="mx-auto mt-16 max-w-md rounded-2xl bg-white p-6 text-center shadow"><h1 className="text-2xl font-bold text-ink">Message sent</h1><p className="mt-2 text-body">Thank you. Our team will reply by email.</p></div>;
  const inp = "rounded border p-2";
  return (
    <form onSubmit={(e) => { e.preventDefault(); setErr(""); send.mutate(); }} className="mx-auto mt-8 grid max-w-xl gap-3 rounded-2xl border border-line bg-white p-6 shadow-[var(--shadow-card)]">
      <h1 className="text-2xl font-bold">Contact us</h1>
      <input required minLength={2} placeholder="Full name" className={inp} value={f.name} onChange={set("name")} />
      <input required type="email" placeholder="Email" className={inp} value={f.email} onChange={set("email")} />
      <select aria-label="Country" className={inp} value={f.country} onChange={set("country")}>{countries.data?.map((c) => <option key={c.code} value={c.code}>{c.name} ({c.dial})</option>)}</select>
      <div className="flex"><span className="rounded-l border border-r-0 bg-slate-100 px-3 py-2">{dial}</span><input type="tel" placeholder="Phone (optional)" className="w-full" value={f.phone} onChange={set("phone")} /></div>
      <select aria-label="Category" className={inp} value={f.category} onChange={set("category")}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
      <input required minLength={3} maxLength={150} placeholder="Subject" className={inp} value={f.subject} onChange={set("subject")} />
      <textarea required minLength={10} maxLength={3000} rows={5} placeholder="How can we help?" className={inp} value={f.message} onChange={set("message")} />
      <FileUpload path="/contact/attachment" maxMb={3} label="Attachment (optional, max 3 MB)" onDone={(r: { attachmentId: string }) => setAtt(r.attachmentId)} />
      <input tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 opacity-0" name="website" value={f.website} onChange={set("website")} />
      <button className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] px-4 py-2 text-sm font-semibold transition bg-brand-600 text-white shadow-sm hover:bg-brand-700 disabled:opacity-60" disabled={send.isPending}>{send.isPending ? "Sending…" : "Send message"}</button>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </form>);
}

export const Footer = () => (
  <footer className="mt-12 border-t border-line bg-white px-6 py-8 text-sm text-muted">
    <div className="mx-auto flex max-w-6xl flex-wrap gap-x-6 gap-y-2">
      {([["/about", "About"], ["/how-it-works", "How it works"], ["/faq", "FAQ"], ["/contact", "Contact"], ["/legal/privacy-policy", "Privacy"], ["/legal/terms-and-conditions", "Terms"], ["/legal/refund-policy", "Refunds"], ["/legal/cancellation-policy", "Cancellations"], ["/legal/payment-policy", "Payments"], ["/legal/cookie-policy", "Cookies"]] as const).map(([to, l]) => <Link key={to} to={to} className="hover:text-brand-600">{l}</Link>)}
    </div></footer>);
