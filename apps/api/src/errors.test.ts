import { SignupSchema } from "@scaffold/shared";
import { describe, expect, it } from "vitest";
import { HttpError, parseBody, parseId } from "./errors";

const good = "x".repeat(12);
const short = "y".repeat(3);

describe("parseBody", () => {
  it("normalises valid input", () => {
    const body = parseBody(SignupSchema, { name: " Ann ", email: " ANN@X.example ", password: good });
    expect(body).toEqual({ name: "Ann", email: "ann@x.example", password: good });
  });

  it("rejects bad input with a 400 that names fields, not values", () => {
    try {
      parseBody(SignupSchema, { name: "", email: "nope", password: short });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      const e = err as HttpError;
      expect(e.status).toBe(400);
      expect(e.message).toContain("name");
      expect(e.message).toContain("email");
      expect(e.message).not.toContain(short);
    }
  });

  it("parseId accepts positive integers only", () => {
    expect(parseId("7")).toBe(7);
    expect(() => parseId("0")).toThrow(HttpError);
    expect(() => parseId("abc")).toThrow(HttpError);
  });
});
