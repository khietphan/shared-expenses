// nexxo-fp: c190d0e9
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/auth/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

import { getSessionUser } from "@/server/auth/session";
import WelcomePage from "./page";

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("WelcomePage", () => {
  it("keeps next through sign-in when signed out", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const page = WelcomePage({ searchParams: Promise.resolve({ next: "/invite/abc" }) });
    const signIn = "/sign-in?next=" + encodeURIComponent("/welcome?next=%2Finvite%2Fabc");
    await expect(page).rejects.toThrow(`REDIRECT:${signIn}`);
  });
});
