import { PASSWORD_MIN_LENGTH } from "@scaffold/shared";
import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { AUTH_ERROR_ID, AuthCard, errorText } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Link } from "@/lib/router";
import { api } from "@/lib/api";

export default function SignUpPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const signUp = useMutation({ mutationFn: api.signUp });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signUp.mutate({ name, email, password });
  };

  if (signUp.isSuccess) {
    return (
      <AuthCard title="Check your email" description={`We sent a confirmation link to ${email}.`}>
        <p className="text-sm text-muted-foreground">Open the link to activate your account, then sign in.</p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Create an account"
      description="Join to book study and meeting rooms."
      error={signUp.isError ? errorText(signUp.error) : null}
    >
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="signup-name">Name</FieldLabel>
            <Input
              id="signup-name"
              autoComplete="name"
              required
              aria-invalid={signUp.isError || undefined}
              aria-describedby={signUp.isError ? AUTH_ERROR_ID : undefined}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="signup-email">Email</FieldLabel>
            <Input
              id="signup-email"
              aria-invalid={signUp.isError || undefined}
              aria-describedby={signUp.isError ? AUTH_ERROR_ID : undefined}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="signup-password">Password</FieldLabel>
            <Input
              id="signup-password"
              aria-invalid={signUp.isError || undefined}
              aria-describedby={signUp.isError ? AUTH_ERROR_ID : undefined}
              type="password"
              autoComplete="new-password"
              required
              minLength={PASSWORD_MIN_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <FieldDescription>At least {PASSWORD_MIN_LENGTH} characters.</FieldDescription>
          </Field>
          <Button type="submit" className="w-full" disabled={signUp.isPending}>
            {signUp.isPending ? "Creating account" : "Create account"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="underline underline-offset-4">
              Sign in
            </Link>
          </p>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
