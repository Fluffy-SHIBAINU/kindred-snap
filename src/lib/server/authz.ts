import type { Case, Role } from "@/lib/types";

/** `email` is the verified session's (absent only for a viewer built in tests or from an older source). */
export type Viewer = { id: string; role: Role; email?: string };

/** Staff and admins see every case. */
export function canStaff(viewer: Viewer | null): boolean {
  return viewer?.role === "staff" || viewer?.role === "admin";
}

/** The case owner, or staff. Everyone else gets the not-available page. */
export function canReadCase(viewer: Viewer | null, c: Pick<Case, "ownerId">): boolean {
  return !!viewer && (viewer.id === c.ownerId || canStaff(viewer));
}
