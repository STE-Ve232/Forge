"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const items = [
  { href: "/", label: "Workspace", icon: "⌘" },
  { href: "/dashboard", label: "Dashboard", icon: "▦" },
  { href: "/deployments", label: "Deployments", icon: "△" },
  { href: "/databases", label: "Databases", icon: "◫" },
  { href: "/billing", label: "Billing", icon: "◎" },
  { href: "/marketplace", label: "Marketplace", icon: "◇" },
  { href: "/admin", label: "Admin", icon: "◆" },
];

export function PlatformNav() {
  const pathname = usePathname();
  if (pathname === "/") return null;

  return (
    <aside className="platform-nav">
      <Link href="/" className="platform-brand" aria-label="Forge workspace">
        <span className="platform-brand-mark">F</span>
        <span>forge</span>
      </Link>
      <nav aria-label="Primary navigation">
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={pathname === item.href ? "active" : ""}
            title={item.label}
          >
            <span className="nav-icon">{item.icon}</span>
            <span>{item.label}</span>
          </Link>
        ))}
      </nav>
      <Link href="/settings" className={pathname === "/settings" ? "platform-settings active" : "platform-settings"}>
        <span className="nav-icon">⚙</span>
        <span>Settings</span>
      </Link>
    </aside>
  );
}
