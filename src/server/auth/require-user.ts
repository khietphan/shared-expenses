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
    return u.origin === origin ? u.pathname + u.search + u.hash : "/";
  } catch {
    return "/";
  }
}

export async function requireUser(path: string) {
  const user = await getSessionUser();
  if (!user) redirect("/sign-in?next=" + encodeURIComponent(path));
  if (user.displayName === null) redirect("/welcome");
  return { ...user, displayName: user.displayName };
}
