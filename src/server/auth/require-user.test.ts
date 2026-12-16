// nexxo-fp: 70e8abd5
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./session", () => ({ getSessionUser: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

import { redirect } from "next/navigation";
import { requireUser, safeNext } from "./require-user";
import { getSessionUser } from "./session";

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe("safeNext", () => {
  it("keeps relative path with query and hash", () => {
    expect(safeNext("/groups/abc?x=1#h")).toBe("/groups/abc?x=1#h");
  });

  it("reduces same-origin absolute URL to path", () => {
    expect(safeNext("http://localhost:3000/groups/x")).toBe("/groups/x");
  });

  it.each([
    ["backslash host", "/\\evil.example"],
    ["protocol-relative", "//evil.example"],
    ["dot-segment protocol-relative", "/.//evil.example"],
    ["dot-segment backslash host", "/./\\evil.example"],
    ["encoded dot-segment", "/%2e//evil.example"],
    ["parent-segment protocol-relative", "/a/..//evil.example"],
    ["foreign absolute", "https://evil.example"],
    ["javascript scheme", "javascript:alert(1)"],
  ])("rejects %s", (_name, input) => {
    expect(safeNext(input)).toBe("/");
  });

  it.each([null, undefined, ""])("returns / for %j", (input) => {
    expect(safeNext(input)).toBe("/");
  });
});

describe("requireUser", () => {
  it("redirects to sign-in with encoded next when no session", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    await expect(requireUser("/groups/abc")).rejects.toThrow(
      "REDIRECT:/sign-in?next=%2Fgroups%2Fabc",
    );
    expect(redirect).toHaveBeenCalledWith("/sign-in?next=%2Fgroups%2Fabc");
  });

  it("redirects to /welcome when displayName is null", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({
      id: "u1",
      email: "a@b.c",
      displayName: null,
      sessionId: "s1",
    });
    await expect(requireUser("/groups/abc")).rejects.toThrow(
      /^REDIRECT:\/welcome\?next=%2Fgroups%2Fabc$/,
    );
    expect(redirect).toHaveBeenCalledWith("/welcome?next=%2Fgroups%2Fabc");
  });

  it("returns user when session and displayName present", async () => {
    const user = { id: "u1", email: "a@b.c", displayName: "Ann", sessionId: "s1" };
    vi.mocked(getSessionUser).mockResolvedValue(user);
    await expect(requireUser("/groups/abc")).resolves.toEqual(user);
    expect(redirect).not.toHaveBeenCalled();
  });
});

describe("hashToken", () => {
  it("is 64-hex and deterministic", async () => {
    const { hashToken } = await vi.importActual<typeof import("./session")>("./session");
    const h = hashToken("tok");
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken("tok")).toBe(h);
    expect(hashToken("tok2")).not.toBe(h);
  });
});
