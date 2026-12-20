import { AdminNav } from "@/components/admin/AdminNav";
import { getCurrentCompany, isDebugUser } from "@/lib/admin";
import { db } from "@/lib/db";

const links = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/assessments", label: "Assessments" },
  { href: "/settings", label: "Settings" },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const [owner, company] = await Promise.all([isDebugUser(), getCurrentCompany()]);
  const waiting = owner ? await db.company.count({ where: { approved: false } }) : 0;
  const nav = owner ? [...links, { href: "/companies", label: waiting > 0 ? `Companies (${waiting} waiting)` : "Companies" }, { href: "/usage", label: "Usage" }, { href: "/leads", label: "Leads" }, { href: "/debug/proctor", label: "Proctor debug" }] : links;
  return (
    <div className="min-h-screen">
      <AdminNav links={nav} />
      {!company.approved && (
        <div role="status" className="border-b border-amber-500/30 bg-amber-500/10 px-6 py-3 text-sm text-amber-200">
          Your account is waiting for approval from the SpecRank team. You can look around, but creating assessments, positions and invitations unlocks once it is approved.
        </div>
      )}
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">{children}</div>
    </div>
  );
}
