import { describe, expect, it } from "vitest";
import { passwordProblem } from "@/components/password-card";

describe("sign-in password rule", () => {
  it("rejects short and mismatched passwords, accepts a matching one", () => {
    expect(passwordProblem("short", "short")).toMatch(/at least 8/);
    expect(passwordProblem("LongEnough#1", "LongEnough#2")).toMatch(/same/);
    expect(passwordProblem("LongEnough#1", "LongEnough#1")).toBeNull();
  });
});
