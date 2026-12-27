import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Mail } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";

export default function TestInboxPage() {
  const inbox = useQuery({ queryKey: ["staff-emails"], queryFn: api.staffEmails, refetchInterval: 15_000 });

  return (
    <>
      <PageHeader title="Test inbox" description="Every email the system has stored, newest first." />
      {inbox.isLoading ? (
        <LoadingState rows={3} label="Loading emails" />
      ) : inbox.error ? (
        <ErrorState message={inbox.error.message} onRetry={() => void inbox.refetch()} />
      ) : inbox.data && inbox.data.emails.length === 0 ? (
        <EmptyState icon={Mail} title="No emails yet" description="Emails appear here as soon as the system sends one." />
      ) : inbox.data ? (
        <div className="space-y-4">
          {inbox.data.failedCount > 0 ? (
            <Alert variant="destructive" data-testid="failed-banner">
              <AlertTriangle />
              <AlertTitle>Some emails could not be delivered</AlertTitle>
              <AlertDescription>
                {inbox.data.failedCount} {inbox.data.failedCount === 1 ? "email" : "emails"} failed after{" "}
                {inbox.data.maxAttempts} attempts.
              </AlertDescription>
            </Alert>
          ) : null}
          <ul className="space-y-3">
            {inbox.data.emails.map((email) => (
              <li key={email.id} data-testid={`email-${email.id}`}>
                <Card>
                  <CardHeader className="gap-2">
                    <CardTitle className="break-words text-base">{email.subject}</CardTitle>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                      <span className="break-all">To: {email.to}</span>
                      <Badge variant={email.status === "failed" ? "destructive" : "secondary"}>{email.status}</Badge>
                      <span>
                        {email.attempts} {email.attempts === 1 ? "attempt" : "attempts"}
                      </span>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <pre className="whitespace-pre-wrap break-words text-sm">{email.text}</pre>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}
