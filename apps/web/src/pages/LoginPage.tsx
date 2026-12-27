import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { AUTH_ERROR_ID, AuthCard, errorText } from "@/components/auth-card";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Link } from "@/lib/router";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [, navigate] = useLocation();
  const { refresh } = useAuth();
  const signIn = useMutation({
    mutationFn: api.signIn,
    onSuccess: async () => {
      await refresh();
      navigate("/");
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    signIn.mutate({ email, password });
  };

  return (
    <AuthCard
      title="Sign in"
      description="Use your library account."
      error={signIn.isError ? errorText(signIn.error) : null}
    >
      <form onSubmit={submit}>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="login-email">Email</FieldLabel>
            <Input
              id="login-email"
              aria-invalid={signIn.isError || undefined}
              aria-describedby={signIn.isError ? AUTH_ERROR_ID : undefined}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="login-password">Password</FieldLabel>
            <Input
              id="login-password"
              aria-invalid={signIn.isError || undefined}
              aria-describedby={signIn.isError ? AUTH_ERROR_ID : undefined}
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Button type="submit" className="w-full" disabled={signIn.isPending}>
            {signIn.isPending ? "Signing in" : "Sign in"}
          </Button>
          <p className="text-center text-sm text-muted-foreground">
            <Link href="/reset" className="underline underline-offset-4">
              Forgot your password?
            </Link>
            {" · "}
            <Link href="/signup" className="underline underline-offset-4">
              Create an account
            </Link>
          </p>
        </FieldGroup>
      </form>
    </AuthCard>
  );
}
