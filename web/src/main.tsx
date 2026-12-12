import React from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Frame } from "./layout/Frames";
import { NotificationsPage, NotificationDetail } from "./notifications";
import { FeedbackPage, FeedbackInbox } from "./feedback";
import { ProfilePage } from "./profile";
import { CustomerHome } from "./customer";
import { ToastProvider, PageLoader } from "./ui/kit";
import { AdminLogin, Home } from "./pages";
import { Pos } from "./pos";
import { Fleet, VehicleDetail, StaffDetail } from "./fleet";
import { BrandingSettings, ParkDashboard } from "./park";
import { Reconciliation } from "./reconciliation";
import { RefundDesk } from "./refunds";
import { api, setCsrf } from "./api";
import { LegalPage, HowItWorks, Faq, Contact } from "./site";
import { AdminShell, AdminForgot, AdminReset, AcceptInvite, AdminSecurity, LegalAdmin, Messages, Backups, Dashboard, Parks, Admins, Users, Transactions, AuditLog, Integrations } from "./admin";
import { Forgot, ResetPassword, Activate, MfaSettings } from "./auth";
import { StaffAdmin } from "./staff";
import { Expenses, MyBookings } from "./finance";
import { TripList } from "./trips";
import { Reports } from "./reports";
import { ManifestPage } from "./manifest";
import { Register } from "./register";
import { LoginSwitch } from "./switch";
import { BookingResult, Login, SeatPicker, TicketVerify } from "./booking";
import "./index.css";
import { initValidation } from "./ui/validation";
initValidation();

// Page refresh drops the in-memory CSRF token; /auth/me re-issues one for an existing session (silent when signed out).
api<{ csrfToken?: string }>("/auth/me").then((r) => r.csrfToken && setCsrf(r.csrfToken)).catch(() => null);

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={new QueryClient()}>
      <ToastProvider><BrowserRouter>
        <Routes><Route element={<Frame />}><Route path="/" element={<Home />} /><Route path="/feedback" element={<FeedbackPage />} /><Route path="/me" element={<CustomerHome />} /><Route path="/me/bookings" element={<MyBookings />} /><Route path="/me/feedback" element={<FeedbackPage />} /><Route path="/welcome" element={null} /><Route path="/notifications" element={<NotificationsPage />} /><Route path="/notifications/:id" element={<NotificationDetail />} /><Route path="/account/profile" element={<ProfilePage />} /><Route path="/park/:slug/feedback" element={<FeedbackInbox />} /><Route path="/trip/:id" element={<SeatPicker />} /><Route path="/login" element={<Login />} /><Route path="/booking/:ref" element={<BookingResult />} /><Route path="/t/:token" element={<TicketVerify />} /><Route path="/about" element={<LegalPage slug="about" />} /><Route path="/how-it-works" element={<HowItWorks />} /><Route path="/faq" element={<Faq />} /><Route path="/contact" element={<Contact />} /><Route path="/legal/:slug" element={<LegalPage />} /><Route path="/register" element={<Register />} /><Route path="/park/:slug/pos" element={<Pos />} /><Route path="/park/:slug" element={<ParkDashboard />} /><Route path="/park/:slug/refunds" element={<RefundDesk />} /><Route path="/park/:slug/reconciliation" element={<Reconciliation />} /><Route path="/park/:slug/settings" element={<BrandingSettings />} /><Route path="/park/:slug/fleet" element={<Fleet />} /><Route path="/park/:slug/fleet/:id" element={<VehicleDetail />} /><Route path="/park/:slug/staff/:userId" element={<StaffDetail />} /><Route path="/forgot" element={<Forgot />} /><Route path="/reset/:token" element={<ResetPassword />} /><Route path="/activate/:token" element={<Activate />} /><Route path="/account/security" element={<MfaSettings />} /><Route path="/my-bookings" element={<MyBookings />} /><Route path="/park/:slug/staff" element={<StaffAdmin />} /><Route path="/park/:slug/expenses" element={<Expenses />} /><Route path="/park/:slug/trips" element={<TripList />} /><Route path="/park/:slug/reports" element={<Reports />} /><Route path="/park/:slug/trips/:id/manifest" element={<ManifestPage />} /><Route path="/:code/login" element={<LoginSwitch />} /><Route path="/:code/forgot" element={<AdminForgot />} /><Route path="/:code/reset" element={<AdminReset />} /><Route path="/:code/accept-invite" element={<AcceptInvite />} /><Route path="/:code" element={<AdminShell />}><Route path="dashboard" element={<Dashboard />} /><Route path="parks" element={<Parks />} /><Route path="admins" element={<Admins />} /><Route path="users" element={<Users />} /><Route path="transactions" element={<Transactions />} /><Route path="audit" element={<AuditLog />} /><Route path="settings" element={<Integrations />} /><Route path="legal" element={<LegalAdmin />} /><Route path="messages" element={<Messages />} /><Route path="backups" element={<Backups />} /><Route path="security" element={<AdminSecurity />} /><Route path="profile" element={<ProfilePage admin />} /><Route path="feedback" element={<FeedbackInbox admin />} /><Route path="notifications" element={<NotificationsPage admin />} /><Route path="notifications/:id" element={<NotificationDetail admin />} /></Route></Route></Routes>
      </BrowserRouter></ToastProvider>
    </QueryClientProvider>
  </React.StrictMode>);
