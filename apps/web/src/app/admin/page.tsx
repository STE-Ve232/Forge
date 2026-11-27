export default function AdminPage() {
  return (
    <main className="platform-page">
      <header className="platform-page-header"><div><p className="platform-eyebrow">CONTROL PLANE</p><h1>Administration</h1></div><span className="status-chip offline">RESTRICTED</span></header>
      <section className="metrics-grid"><article><span>Users</span><strong>—</strong><small>Requires authenticated control-plane API</small></article><article><span>Projects</span><strong>—</strong><small>Requires database connection</small></article><article><span>Open tickets</span><strong>—</strong><small>Support service not configured</small></article><article><span>Security alerts</span><strong>—</strong><small>Security service not configured</small></article></section>
      <section className="platform-card"><div className="card-heading"><h2>Admin audit log</h2></div><div className="real-state"><h3>Access unavailable</h3><p>Administrative access requires server-side RBAC and an established organization context.</p></div></section>
    </main>
  );
}
