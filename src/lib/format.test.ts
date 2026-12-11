import { readCookie } from "./cookies";
import { formatBytes, timeAgo } from "./format";
import { ApiError } from "./problem";

describe("formatBytes", () => {
  it.each([
    [0, "0 B"],
    [1023, "1023 B"],
    [1536, "1.5 KB"],
    [100 * 1024 * 1024, "100 MB"],
    [null, "—"],
  ])("%s → %s", (input, out) => expect(formatBytes(input)).toBe(out));
});

describe("timeAgo", () => {
  const now = new Date("2026-01-10T12:00:00Z");
  it("describes recent and older times", () => {
    expect(timeAgo("2026-01-10T11:59:50Z", now)).toBe("just now");
    expect(timeAgo("2026-01-10T11:55:00Z", now)).toBe("5 minutes ago");
    expect(timeAgo("2026-01-09T12:00:00Z", now)).toBe("yesterday");
  });
});

describe("readCookie", () => {
  it("reads and decodes a cookie", () => {
    expect(readCookie("b", "a=1; b=x%20y; c=3")).toBe("x y");
    expect(readCookie("z", "a=1")).toBeNull();
  });
});

describe("ApiError", () => {
  it("exposes field errors from a 422 problem", () => {
    const err = new ApiError(422, {
      type: "about:blank",
      title: "Validation failed",
      status: 422,
      code: "validation_error",
      errors: [{ loc: ["body", "password"], msg: "too short" }],
    });
    expect(err.fieldErrors()).toEqual({ password: "too short" });
    expect(err.message).toBe("Validation failed");
  });

  it("describes network failures", () => {
    expect(new ApiError(0, null).code).toBe("network_error");
  });
});
