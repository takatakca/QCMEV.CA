/** Les rapports : ce que le restaurant vend, le livre pour son comptable, et celui que Revenu Québec demande. */
import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';

const TABS = [['/reports/sales', 'Ventes du restaurant'], ['/reports/book', 'Livre des ventes'], ['/reports/user-report', "Rapport de l'utilisateur"]] as const;

export default function ReportTabs() {
  const { pathname } = useRouter();
  return (
    <nav aria-label="Rapports" className="mb-4 flex gap-1 border-b border-gray-200 print:hidden">
      {TABS.map(([href, label]) => (
        <Link key={href} href={href} aria-current={pathname === href ? 'page' : undefined}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${pathname === href ? 'border-brand-500 text-brand-700' : 'border-transparent text-gray-600 hover:text-gray-900'}`}>{label}</Link>
      ))}
    </nav>
  );
}
