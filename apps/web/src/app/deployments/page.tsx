"use client";

import { useEffect, useState } from "react";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

type Project = { id: string; name: string };
type Deployment = { id: string; status: string; imageTag: string | null; logs: string; createdAt: string };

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

export default function DeploymentsPage() {
  const [status, setStatus] = useState<{ configured: boolean; details: string } | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [projectId, setProjectId] = useState("");
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);

  useEffect(() => {
    api<{ configured: boolean; details: string }>("/deployments")
      .then(setStatus)
      .catch((cause: Error) => setError(cause.message));
    api<Project[]>("/projects")
      .then((items) => {
        setProjects(items);
        if (items[0]) setProjectId(items[0].id);
      })
      .catch((cause: Error) => setError(cause.message));
  }, []);

  useEffect(() => {
    if (!projectId) return;
    api<Deployment[]>(`/deployments/projects/${projectId}`)
      .then(setDeployments)
      .catch((cause: Error) => setError(cause.message));
  }, [projectId]);

  async function deploy() {
    if (!projectId) return;
    setWorking(true);
    setError("");
    try {
      const created = await api<Deployment>(`/deployments/projects/${projectId}/deploy`, { method: "POST" });
      setDeployments((current) => [created, ...current]);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setWorking(false);
    }
  }

  async function stop(id: string) {
    setError("");
    try {
      const stopped = await api<Deployment>(`/deployments/${id}/stop`, { method: "POST" });
      setDeployments((current) => current.map((item) => item.id === id ? stopped : item));
    } catch (cause) {
      setError((cause as Error).message);
    }
  }

  return (
    <main className="platform-page">
      <header className="platform-page-header">
        <div><p className="platform-eyebrow">HOSTING</p><h1>Deployments</h1></div>
        <button className="primary" disabled={!status?.configured || !projectId || working} onClick={() => void deploy()}>
          {working ? "Deploying…" : "Deploy project"}
        </button>
      </header>
      {error && <div className="global-error">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      {projects.length > 0 && (
        <section className="project-deploy-select">
          <label>Project
            <select value={projectId} onChange={(event) => setProjectId(event.target.value)}>
              {projects.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
            </select>
          </label>
        </section>
      )}
      <section className="platform-card">
        {deployments.length === 0 ? (
          <div className="real-state large">
            <span className="real-state-icon">{status?.configured ? "△" : "×"}</span>
            <h2>{status?.configured ? "Ready to deploy" : "Docker is not available"}</h2>
            <p>{status?.details ?? "Checking Docker on the API host…"}</p>
          </div>
        ) : (
          <div className="deployment-list">
            {deployments.map((deployment) => (
              <article key={deployment.id} className="deployment-row">
                <div><span className={`status-chip ${deployment.status === "running" ? "" : "offline"}`}>{deployment.status.toUpperCase()}</span><strong>{deployment.imageTag ?? "Container reference unavailable"}</strong><small>{new Date(deployment.createdAt).toLocaleString()}</small></div>
                {deployment.status === "running" && <button className="secondary-button" onClick={() => void stop(deployment.id)}>Stop</button>}
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
