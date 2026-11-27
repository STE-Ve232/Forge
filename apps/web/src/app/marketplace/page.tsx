const categories = ["Templates", "Components", "Plugins", "AI agents", "Themes"];

export default function MarketplacePage() {
  return (
    <main className="platform-page">
      <header className="platform-page-header"><div><p className="platform-eyebrow">CREATOR ECONOMY</p><h1>Marketplace</h1></div><button className="primary" disabled>Submit listing</button></header>
      <div className="category-row">{categories.map((category) => <button key={category} disabled>{category}</button>)}</div>
      <section className="platform-card">
        <div className="real-state large"><span className="real-state-icon">◇</span><h2>Marketplace not configured</h2><p>Seller onboarding, catalog data, checkout, and payout services must be connected before listings become available.</p></div>
      </section>
    </main>
  );
}
