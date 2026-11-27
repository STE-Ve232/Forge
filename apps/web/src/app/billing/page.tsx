"use client";

import { useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const WEB = typeof window === "undefined" ? "http://localhost:3000" : window.location.origin;

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API}/api${path}`, {
    ...init,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.message ?? `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

type Subscription = { id: string; status: string; stripePriceId: string | null; currentPeriodEnd: string | null } | null;

export default function BillingPage() {
  const [status, setStatus] = useState<{ configured: boolean; currency: string; testMode: boolean } | null>(null);
  const [subscription, setSubscription] = useState<Subscription>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    api<{ configured: boolean; currency: string; testMode: boolean }>("/billing/status")
      .then(setStatus)
      .catch((cause: Error) => setError(cause.message));
    api<Subscription>("/billing/subscription")
      .then(setSubscription)
      .catch((cause: Error) => {
        if (!cause.message.includes("Authentication")) setError(cause.message);
      });
  }, []);

  async function checkout(priceId: string) {
    setWorking(true);
    setError("");
    try {
      const result = await api<{ url: string }>("/billing/checkout", {
        method: "POST",
        body: JSON.stringify({
          priceId,
          successUrl: `${WEB}/billing?checkout=success`,
          cancelUrl: `${WEB}/billing?checkout=cancelled`,
        }),
      });
      if (result.url) window.location.assign(result.url);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setWorking(false);
    }
  }

  return (
    <main className="platform-page">
      <header className="platform-page-header">
        <div><p className="platform-eyebrow">ACCOUNT</p><h1>Billing</h1></div>
        <span className="status-chip">{status?.configured ? status.testMode ? "STRIPE TEST MODE" : "STRIPE LIVE" : "NOT CONFIGURED"}</span>
      </header>
      {error && <div className="global-error">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      <section className="platform-grid">
        <article className="platform-card">
          <div className="card-heading"><h2>Current plan</h2><span className="status-chip">{subscription?.status?.toUpperCase() ?? "NO SUBSCRIPTION"}</span></div>
          <div className="plan-placeholder">
            <p>{subscription?.stripePriceId ? `Price ${subscription.stripePriceId}` : "Stripe subscription provider required"}</p>
            <strong>{subscription ? subscription.status : "—"}</strong>
          </div>
        </article>
        <article className="platform-card">
          <div className="card-heading"><h2>Usage</h2></div>
          <div className="usage-row"><span>AI tokens</span><strong>Not metered</strong></div>
          <div className="usage-row"><span>Bandwidth</span><strong>Not metered</strong></div>
          <div className="usage-row"><span>Storage</span><strong>Not metered</strong></div>
        </article>
      </section>
      <section className="platform-card">
        <div className="card-heading"><h2>Subscriptions</h2></div>
        {status?.configured ? (
          <div className="billing-plans">
            <button className="billing-plan" disabled={working} onClick={() => checkout(process.env.NEXT_PUBLIC_STRIPE_STARTER_PRICE_ID ?? "")}><span>Starter</span><strong>Configured Stripe price</strong></button>
            <button className="billing-plan" disabled={working} onClick={() => checkout(process.env.NEXT_PUBLIC_STRIPE_PRO_PRICE_ID ?? "")}><span>Pro</span><strong>Configured Stripe price</strong></button>
          </div>
        ) : (
          <div className="real-state"><h3>Stripe is not configured</h3><p>Set server-side Stripe credentials and price IDs to enable checkout and signed webhooks.</p></div>
        )}
      </section>
    </main>
  );
}
