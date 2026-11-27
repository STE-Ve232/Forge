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

type Table = { name: string; provider: string };

export default function DatabasesPage() {
  const [status, setStatus] = useState<{ provider: string; sqlEnabled: boolean } | null>(null);
  const [tables, setTables] = useState<Table[]>([]);
  const [sql, setSql] = useState("SELECT * FROM User LIMIT 25");
  const [result, setResult] = useState<{ rowCount: number; rows: Record<string, unknown>[] } | null>(null);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);

  useEffect(() => {
    api<{ provider: string; sqlEnabled: boolean }>("/databases/status")
      .then(setStatus)
      .catch((cause: Error) => setError(cause.message));
    api<Table[]>("/databases/tables")
      .then(setTables)
      .catch((cause: Error) => setError(cause.message));
  }, []);

  async function runQuery() {
    setRunning(true);
    setError("");
    try {
      setResult(await api("/databases/query", { method: "POST", body: JSON.stringify({ sql }) }));
    } catch (cause) {
      setResult(null);
      setError((cause as Error).message);
    } finally {
      setRunning(false);
    }
  }

  const columns = result?.rows[0] ? Object.keys(result.rows[0]) : [];

  return (
    <main className="platform-page">
      <header className="platform-page-header">
        <div><p className="platform-eyebrow">DATA</p><h1>Database Studio</h1></div>
        <button className="primary" disabled={running || !status?.sqlEnabled} onClick={() => void runQuery()}>
          {running ? "Running…" : "Run query"}
        </button>
      </header>
      {error && <div className="global-error">{error}<button onClick={() => setError("")}>Dismiss</button></div>}
      <section className="database-layout">
        <aside className="platform-card database-sidebar">
          <div className="card-heading"><h2>Tables</h2><span className="status-chip">{status?.provider ?? "CHECKING"}</span></div>
          {tables.length === 0 ? (
            <div className="real-state small"><p>No accessible tables.</p></div>
          ) : (
            <div className="table-list">{tables.map((table) => (
              <button key={table.name} onClick={() => setSql(`SELECT * FROM "${table.name}" LIMIT 25`)}>{table.name}</button>
            ))}</div>
          )}
        </aside>
        <section className="platform-card database-workbench">
          <div className="card-heading"><h2>Read-only SQL editor</h2><span className="status-chip">{status?.sqlEnabled ? "CONNECTED" : "UNAVAILABLE"}</span></div>
          <textarea aria-label="SQL query" value={sql} onChange={(event) => setSql(event.target.value)} disabled={!status?.sqlEnabled} />
          <div className="query-result">
            {result ? (
              <>
                <div className="result-meta">{result.rowCount} row{result.rowCount === 1 ? "" : "s"}</div>
                {result.rows.length > 0 ? (
                  <div className="result-table"><table><thead><tr>{columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{result.rows.map((row, index) => <tr key={index}>{columns.map((column) => <td key={column}>{String(row[column] ?? "")}</td>)}</tr>)}</tbody></table></div>
                ) : <div className="empty-result">No rows returned.</div>}
              </>
            ) : <div className="empty-result">Execute a read-only query to inspect results.</div>}
          </div>
        </section>
      </section>
    </main>
  );
}
