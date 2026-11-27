import Link from "next/link";

export default function DashboardPage() {
  return (
    <main className="platform-page">
      <header className="platform-page-header">
        <div>
          <p className="platform-eyebrow">OVERVIEW</p>
          <h1>Dashboard</h1>
        </div>
        <Link className="primary" href="/">Open workspace</Link>
      </header>
      <section className="metrics-grid">
        <article><span>Projects</span><strong>—</strong><small>Connected workspace required</small></article>
        <article><span>Deployments</span><strong>—</strong><small>No deployment service connected</small></article>
        <article><span>Databases</span><strong>—</strong><small>No database service connected</small></article>
        <article><span>Monthly usage</span><strong>—</strong><small>Billing service not configured</small></article>
      </section>
      <section className="platform-grid">
        <article className="platform-card wide">
          <div className="card-heading"><h2>Recent activity</h2><Link href="/deployments">View deployments</Link></div>
          <div className="real-state"><span className="real-state-icon">⌁</span><h3>No activity available</h3><p>Activity appears after the API and backing services are connected.</p></div>
        </article>
        <article className="platform-card">
          <div className="card-heading"><h2>System status</h2><span className="status-chip offline">CHECK API</span></div>
          <div className="status-list"><div><span>Web</span><strong className="status-online">Running</strong></div><div><span>API</span><strong className="status-offline">Unavailable</strong></div><div><span>PostgreSQL</span><strong className="status-offline">Not connected</strong></div></div>
        </article>
      </section>
    </main>
  );
}
