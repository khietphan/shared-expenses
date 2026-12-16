// nexxo-fp: eff32534
import { describe, it, expect } from "vitest";
import { initial, isLocked, isRetryable, onResult, type SubmitStatus } from "./idempotency-key";

describe("initial", () => {
  it("generates a non-empty key", () => {
    expect(initial().key).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("generates a different key per call (remount)", () => {
    expect(initial().key).not.toBe(initial().key);
  });
});

describe("isRetryable", () => {
  it.each<[SubmitStatus, boolean]>([
    [null, true],
    [500, true],
    [503, true],
    [200, false],
    [201, false],
    [400, false],
    [409, false],
    [422, false],
  ])("status %s -> %s", (status, expected) => {
    expect(isRetryable(status)).toBe(expected);
  });
});

describe("onResult", () => {
  it.each<SubmitStatus>([null, 500, 503])("keeps the key on status %s", (status) => {
    const state = initial();
    expect(onResult(state, status)).toBe(state);
  });

  it("keeps the key across repeated retryable failures", () => {
    const state = initial();
    const after = [null, 500, 503, null].reduce<typeof state>((s, st) => onResult(s, st), state);
    expect(after.key).toBe(state.key);
  });

  it.each<SubmitStatus>([200, 201])("issues a new key after success %s", (status) => {
    const state = initial();
    expect(onResult(state, status).key).not.toBe(state.key);
  });

  it.each<SubmitStatus>([400, 409, 422])("issues a new key on 4xx %s", (status) => {
    const state = initial();
    expect(onResult(state, status).key).not.toBe(state.key);
  });
});

describe("isLocked", () => {
  it.each<[boolean, boolean, boolean]>([
    [false, false, false],
    [true, false, true],
    [false, true, true],
    [true, true, true],
  ])("submitting %s, retryable %s -> %s", (submitting, retryable, expected) => {
    expect(isLocked(submitting, retryable)).toBe(expected);
  });
});
