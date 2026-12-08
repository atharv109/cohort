import { redirect } from "next/navigation";
import { StaffShell } from "@/components/StaffShell";

// Every staff page sits behind login. With NEXT_PUBLIC_AUTH_DISABLED=true (local dev) the gate is open.
export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  let email = "local dev";
  if (process.env.NEXT_PUBLIC_AUTH_DISABLED !== "true") {
    const { auth0 } = await import("@/lib/auth0");
    const session = await auth0.getSession();
    if (!session) redirect("/auth/login?returnTo=/dashboard");
    email = session.user.email ?? session.user.name ?? "signed in";
  }
  return <StaffShell email={email}>{children}</StaffShell>;
}
