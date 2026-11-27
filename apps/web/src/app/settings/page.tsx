"use client";

import { useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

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

type Capabilities = { password: boolean; google: boolean; github: boolean; microsoft: boolean; apple: boolean; otp: boolean; passkeys: boolean };
type Organization = { id: string; name: string; slug: string; members: Array<{ role: string; userId: string }> };

export default function SettingsPage() {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Capabilities>("/auth/capabilities")
      .then(setCapabilities)
      .catch((cause: Error) => setError(cause.message));
    api<Organization[]>("/organizations")
      .then(setOrganizations)
      .catch((cause: Error) => {
        if (!cause.message.includes("Authentication")) setError(cause.message);
      });
  }, []);

  return (
    <main className="platform-page settings-page">
      <header className="platform-page-header"><div><p className="platform-eyebrow">ACCOUNT</p><h1>Settings</h1></div></header>
      {error && <div className="global-error">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      <section className="settings-layout">
        <aside className="settings-menu"><button className="active">Organizations</button><button>Security</button><button>AI providers</button></aside>
        <div className="settings-content platform-card">
          <h2>Organizations and authentication</h2>
          <p>Enterprise settings reflect configured server capabilities. OAuth and MFA providers are never marked enabled until real credentials are available.</p>
          {organizations.length > 0 && <div className="organization-list">{organizations.map((organization) => (
            <article key={organization.id}><strong>{organization.name}</strong><span>{organization.slug}</span><span>{organization.members.length} member(s)</span></article>
          ))}</div>}
          <div className="auth-capabilities">
            {capabilities && Object.entries(capabilities).map(([name, enabled]) => (
              <div key={name}><span>{name.toUpperCase()}</span><strong className={enabled ? "status-online" : "status-offline"}>{enabled ? "Configured" : "Not configured"}</strong></div>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
