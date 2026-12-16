// nexxo-fp: 8ca6e0c8
import { redirect } from "next/navigation";
import { getSessionUser } from "./session";

function appOrigin(): string {
  const origin = process.env.APP_ORIGIN;
  if (!origin) throw new Error("APP_ORIGIN is not set");
  return origin;
}

export function safeNext(next: string | null | undefined): string {
  if (!next) return "/";
  const origin = new URL(appOrigin()).origin;
  try {
    const u = new URL(next, origin);
    if (u.origin !== origin) return "/";
    const p = u.pathname + u.search + u.hash;
    return p.startsWith("//") || p.startsWith("/\\") ? "/" : p;
  } catch {
    return "/";
  }
}

export async function requireUser(path: string) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=" + encodeURIComponent(path));
  if (user.displayName === null) redirect("/welcome?next=" + encodeURIComponent(path));
  return { ...user, displayName: user.displayName };
}
