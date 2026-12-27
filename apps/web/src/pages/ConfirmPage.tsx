import { useMutation } from "@tanstack/react-query";
import { useEffect } from "react";
import { AuthCard, errorText } from "@/components/auth-card";
import { LoadingState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { Link } from "@/lib/router";

// The link in the confirmation email: /confirm?token=...
export default function ConfirmPage() {
  const token = new URLSearchParams(window.location.search).get("token");
  const confirm = useMutation({ mutationFn: api.confirm });
  const { mutate } = confirm;

  useEffect(() => {
    if (token) mutate(token);
  }, [token, mutate]);

  if (!token) {
    return (
      <AuthCard title="Confirm your email" error="This confirmation link is incomplete. Use the link from your email.">
        <span />
      </AuthCard>
    );
  }
  if (confirm.isError) {
    return (
      <AuthCard title="Confirm your email" error={errorText(confirm.error)}>
        <p className="text-sm text-muted-foreground">You can sign up again if the link has expired.</p>
      </AuthCard>
    );
  }
  if (confirm.isSuccess) {
    return (
      <AuthCard title="Email confirmed" description="Your account is active.">
        <Button asChild className="w-full">
          <Link href="/login">Sign in</Link>
        </Button>
      </AuthCard>
    );
  }
  return <LoadingState rows={2} label="Confirming your email" />;
}
