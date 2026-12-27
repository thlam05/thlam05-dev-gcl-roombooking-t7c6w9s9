// Every environment-driven setting in one place. Read lazily (functions, not constants) so
// tests can change process.env between cases.
export const config = {
  timezone: () => process.env.APP_TIMEZONE || "Europe/London",
  sessionIdleMinutes: () => {
    const n = Number(process.env.SESSION_IDLE_MINUTES);
    return Number.isFinite(n) && n > 0 ? n : 30;
  },
  // Absolute lifetime of a session regardless of activity.
  sessionMaxHours: 12,
  isProduction: () => process.env.NODE_ENV === "production",
  passwordSeed: () => process.env.PASSWORD_SEED || undefined,
  smtpUrl: () => process.env.SMTP_URL || undefined,
  mailFrom: () => process.env.MAIL_FROM || undefined,
  // Public origin of the web app, used for the links inside emails.
  appUrl: () => (process.env.APP_URL || "http://localhost:5000").replace(/\/+$/, ""),
};
