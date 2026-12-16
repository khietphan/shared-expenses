// nexxo-fp: d9b8677b
import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/components/sign-out-button";
import { getSessionUser } from "@/server/auth/session";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shared Expenses",
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const user = await getSessionUser();
  return (
    <html lang="en">
      <body>
        {user && (
          <header className="flex items-center justify-between border-b px-8 py-3">
            <Link href="/" className="font-semibold">
              Shared Expenses
            </Link>
            <div className="flex items-center gap-4">
              <span className="text-sm">{user.displayName ?? user.email}</span>
              <SignOutButton />
            </div>
          </header>
        )}
        {children}
      </body>
    </html>
  );
}
