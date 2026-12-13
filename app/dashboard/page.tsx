import { connection } from "next/server";
import { getServerSession } from "next-auth";
import AppShell from "../components/AppShell";
import MapWrapper from "./MapWrapper";

export default async function DashboardPage() {
  // The session is request-specific; keep the dashboard out of prerendering
  // so NextAuth can read the incoming cookies and headers safely.
  await connection();

  const session = await getServerSession();
  const email = session?.user?.email || "Admin";

  return (
    <AppShell
      email={email}
      name={session?.user?.name}
      active="map"
      eyebrow="Outlet workspace"
      title="Outlet Potential Explorer"
      subtitle="Analyze visitor volume and location viability across your next outlet."
      badge={{ label: "Live Map search", live: true }}
      mainClassName="overflow-hidden"
    >
      <div className="relative isolate flex min-h-[360px] flex-1 overflow-hidden rounded-2xl border border-white/10 bg-slate-950/40 shadow-2xl shadow-black/50 sm:min-h-[420px]">
        <MapWrapper />
      </div>
    </AppShell>
  );
}
