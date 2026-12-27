import { PASSWORD_MIN_LENGTH } from "@scaffold/shared";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AuthCard, errorText } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { Link } from "@/lib/router";

// /reset asks for an email; /reset?token=... (the emailed link) sets the new password.
export default function ResetPage() {
  const token = new URLSearchParams(window.location.search).get("token");
  return token ? <NewPassword token={token} /> : <RequestReset />;
}

function RequestReset() {
  const [email, setEmail] = useState("");
  const request = useMutation({ mutationFn: api.resetRequest });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    request.mutate(email);
  };

  if (request.isSuccess) {
    return (
      <AuthCard title="Check your email" description="If an account exists for that address, a reset link is on its way.">
        <p className="text-sm text-muted-foreground">The link works once and expires after an hour.</p>
      </AuthCard>
    );
  }
  return (
    <AuthCard
      title="Reset your password"
      description="We will email you a link."
      error={request.isError ? errorText(request.error) : null}
    >
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="reset-email">Email</FieldLabel>
            <Input
              id="reset-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={request.isPending}>
            {request.isPending ? "Sending" : "Send reset link"}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}

function NewPassword({ token }: { token: string }) {
  const [password, setPassword] = useState("");
  const reset = useMutation({ mutationFn: api.reset });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    reset.mutate({ token, password });
  };

  if (reset.isSuccess) {
    return (
      <AuthCard title="Password changed" description="Sign in with your new password.">
        <Button asChild className="w-full">
          <Link href="/login">Sign in</Link>
        </Button>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Choose a new password" error={reset.isError ? errorText(reset.error) : null}>
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="reset-password">New password</FieldLabel>
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <FieldDescription>At least {PASSWORD_MIN_LENGTH} characters.</FieldDescription>
          </Field>
          <Button type="submit" className="w-full" disabled={reset.isPending}>
            {reset.isPending ? "Saving" : "Change password"}
          </Button>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
