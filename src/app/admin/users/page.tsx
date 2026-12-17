import type { Metadata } from "next";
import { DataTable } from "@/components/staff/DataTable";
import { ADMIN_ROWS, adminUsersScreen } from "@/lib/server/adminUsers";
import { shownEmail } from "@/lib/signIn";

/** Read per request; never indexed. */
export const instant = false;
export const metadata: Metadata = { title: "Users · Kindred Snap", robots: { index: false, follow: false } };

const when = (iso: string) => iso.slice(0, 16).replace("T", " ") + " UTC";

/**
 * Admins only (SNAP_ADMIN_EMAILS): every account and its number of cases. The proxy answers everyone else as a missing
 * path; requireAdmin (in adminUsersScreen) refuses again here. Nothing of a case is read beyond its owner id.
 */
export default async function AdminUsersPage() {
  const { total, capped, rows } = await adminUsersScreen();
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-4 px-6 py-8">
      <h1 className="text-2xl">Users</h1>
      <p>{total === 1 ? "1 account" : `${total} accounts`}</p>
      {capped && <p className="text-sm">Showing the newest {ADMIN_ROWS} by last seen.</p>}
      <DataTable>
        <thead>
          <tr>
            <th scope="col">Email</th>
            <th scope="col">Name</th>
            <th scope="col">First seen</th>
            <th scope="col">Last seen</th>
            <th scope="col">Cases</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td className="break-all">{shownEmail(r.email)}</td>
              <td>{r.name ?? ""}</td>
              <td className="font-mono whitespace-nowrap">{when(r.firstSeenAt)}</td>
              <td className="font-mono whitespace-nowrap">{when(r.lastSeenAt)}</td>
              <td className="font-mono">{r.cases}</td>
            </tr>
          ))}
        </tbody>
      </DataTable>
    </main>
  );
}
