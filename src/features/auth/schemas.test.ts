import { registerSchema, tokenFromHash } from "./schemas";

describe("auth schemas", () => {
  it("requires matching passwords of at least 10 characters", () => {
    const base = { name: "Ada", email: "ada@example.com" };
    expect(registerSchema.safeParse({ ...base, password: "short", confirm: "short" }).success).toBe(
      false,
    );
    const mismatch = registerSchema.safeParse({
      ...base,
      password: "long-enough-1",
      confirm: "long-enough-2",
    });
    expect(mismatch.success).toBe(false);
    expect(mismatch.error?.issues[0]?.path).toEqual(["confirm"]);
    expect(
      registerSchema.safeParse({ ...base, password: "long-enough-1", confirm: "long-enough-1" })
        .success,
    ).toBe(true);
  });

  it("reads tokens from the URL fragment", () => {
    expect(tokenFromHash("#token=abc.def")).toBe("abc.def");
    expect(tokenFromHash("")).toBeNull();
    expect(tokenFromHash(`#token=${"x".repeat(5000)}`)).toBeNull();
  });
});
