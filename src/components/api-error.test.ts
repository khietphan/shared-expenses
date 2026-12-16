// nexxo-fp: d36f36ae
import { describe, expect, it } from "vitest";
import { apiErrorMessage } from "./api-error";

describe("apiErrorMessage", () => {
  it("shows the validation message", () => {
    expect(apiErrorMessage({ error: "validation", message: "name: Too small" }, "Failed")).toBe(
      "name: Too small",
    );
  });

  it("maps rate limiting to readable text", () => {
    expect(apiErrorMessage({ error: "rate_limited" }, "Failed")).toBe(
      "Too many attempts, try again later",
    );
  });

  it("uses the fallback with the request id for internal errors", () => {
    expect(apiErrorMessage({ error: "internal", requestId: "r-1" }, "Failed")).toBe(
      "Failed (reference r-1)",
    );
  });

  it("never shows an unknown code", () => {
    expect(apiErrorMessage({ error: "forbidden_origin" }, "Failed")).toBe("Failed");
    expect(apiErrorMessage({}, "Failed")).toBe("Failed");
  });
});
