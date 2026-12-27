import { afterEach, describe, expect, it } from "vitest";
import { config } from "./config";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("config", () => {
  it("defaults the idle timeout to 30 minutes and honours the override", () => {
    delete process.env.SESSION_IDLE_MINUTES;
    expect(config.sessionIdleMinutes()).toBe(30);
    process.env.SESSION_IDLE_MINUTES = "5";
    expect(config.sessionIdleMinutes()).toBe(5);
    process.env.SESSION_IDLE_MINUTES = "nonsense";
    expect(config.sessionIdleMinutes()).toBe(30);
  });

  it("treats empty values as unset", () => {
    process.env.PASSWORD_SEED = "";
    process.env.SMTP_URL = "";
    process.env.MAIL_FROM = "";
    process.env.APP_TIMEZONE = "";
    expect(config.passwordSeed()).toBeUndefined();
    expect(config.smtpUrl()).toBeUndefined();
    expect(config.mailFrom()).toBeUndefined();
    expect(config.timezone()).toBe("Europe/London");
  });

  it("detects production", () => {
    process.env.NODE_ENV = "production";
    expect(config.isProduction()).toBe(true);
  });
});
