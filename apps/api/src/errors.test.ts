import { SignupSchema } from "@scaffold/shared";
import { describe, expect, it } from "vitest";
import { enqueueEmail, outbox, setEmailSender } from "./email";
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

describe("email interface", () => {
  it("collects in the fake outbox and can be swapped", async () => {
    outbox.length = 0;
    await enqueueEmail("confirm_email", { userId: 1, address: "a@x.example", data: { token: "t" } });
    expect(outbox).toHaveLength(1);
    const seen: string[] = [];
    setEmailSender(async (kind) => void seen.push(kind));
    await enqueueEmail("account_deleted", { address: "a@x.example" });
    setEmailSender(null);
    expect(seen).toEqual(["account_deleted"]);
    expect(outbox).toHaveLength(1);
  });
});
