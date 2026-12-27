import { PASSWORD_MIN_LENGTH, type MemberSummary } from "@scaffold/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Users } from "lucide-react";
import { useState, type FormEvent } from "react";
import { errorText } from "@/components/auth-card";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatDate } from "@/lib/format";

const MEMBERS = ["staff", "members"];
const ACCOUNTS = ["staff", "accounts"];

function ConfirmDelete({
  label,
  description,
  onConfirm,
}: {
  label: string;
  description: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm">
          Delete
          <span className="sr-only"> {label}</span>
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete {label}?</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Delete account</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function MemberRow({ member, onChange }: { member: MemberSummary; onChange: (err: unknown) => void }) {
  const client = useQueryClient();
  const done = { onSuccess: () => client.invalidateQueries({ queryKey: MEMBERS }), onError: onChange };
  const setStatus = useMutation({
    mutationFn: (status: "active" | "closed") => api.staff.setStatus(member.id, status),
    ...done,
  });
  const remove = useMutation({ mutationFn: () => api.staff.deleteMember(member.id), ...done });

  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0 space-y-1">
        <p className="break-words font-medium">{member.name}</p>
        <p className="break-all text-sm text-muted-foreground">{member.email}</p>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Badge variant={member.status === "active" ? "secondary" : "outline"}>{member.status}</Badge>
          Joined {formatDate(member.createdAt)}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {member.status === "active" ? (
          <Button variant="outline" size="sm" disabled={setStatus.isPending} onClick={() => setStatus.mutate("closed")}>
            Close<span className="sr-only"> {member.name}</span>
          </Button>
        ) : null}
        {member.status === "closed" ? (
          <Button variant="outline" size="sm" disabled={setStatus.isPending} onClick={() => setStatus.mutate("active")}>
            Reopen<span className="sr-only"> {member.name}</span>
          </Button>
        ) : null}
        <ConfirmDelete
          label={member.name}
          description="Their name, email and password are erased and they are emailed. Their bookings stay on the calendar."
          onConfirm={() => remove.mutate()}
        />
      </div>
    </li>
  );
}

function Members() {
  const [actionError, setActionError] = useState<string | null>(null);
  const members = useQuery({ queryKey: MEMBERS, queryFn: api.staff.members });
  if (members.isLoading) return <LoadingState rows={3} label="Loading members" />;
  if (members.isError) {
    return <ErrorState message="Members could not be loaded." onRetry={() => void members.refetch()} />;
  }
  const rows = members.data?.members ?? [];
  if (rows.length === 0) {
    return <EmptyState icon={Users} title="No members yet" description="Members who sign up will be listed here." />;
  }
  return (
    <div className="space-y-3">
      {actionError ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}
      <ul className="divide-y rounded-md border px-4" aria-label="Members">
        {rows.map((m) => (
          <MemberRow key={m.id} member={m} onChange={(err) => setActionError(errorText(err))} />
        ))}
      </ul>
    </div>
  );
}

function StaffAccounts() {
  const client = useQueryClient();
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const accounts = useQuery({ queryKey: ACCOUNTS, queryFn: api.staff.accounts });
  const refresh = () => client.invalidateQueries({ queryKey: ACCOUNTS });
  const create = useMutation({
    mutationFn: api.staff.createAccount,
    onSuccess: () => {
      setName("");
      setEmail("");
      setPassword("");
      return refresh();
    },
  });
  const remove = useMutation({ mutationFn: api.staff.removeAccount, onSuccess: refresh });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate({ name, email, password });
  };
  const error = create.isError ? create.error : remove.isError ? remove.error : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Staff accounts</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        {error ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{errorText(error)}</AlertDescription>
          </Alert>
        ) : null}
        {accounts.isLoading ? <LoadingState rows={2} label="Loading staff accounts" /> : null}
        {accounts.isError ? (
          <ErrorState message="Staff accounts could not be loaded." onRetry={() => void accounts.refetch()} />
        ) : null}
        <ul className="divide-y" aria-label="Staff accounts">
          {(accounts.data?.staff ?? []).map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 py-2">
              <span className="min-w-0 break-all text-sm">
                {s.name} <span className="text-muted-foreground">({s.email})</span>
              </span>
              {s.id !== user?.id ? (
                <ConfirmDelete
                  label={s.name}
                  description="This staff account is removed and can no longer sign in."
                  onConfirm={() => remove.mutate(s.id)}
                />
              ) : null}
            </li>
          ))}
        </ul>
        <form onSubmit={submit}>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="staff-name">Name</FieldLabel>
              <Input id="staff-name" required value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="staff-email">Email</FieldLabel>
              <Input
                id="staff-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="staff-password">Temporary password</FieldLabel>
              <Input
                id="staff-password"
                type="password"
                autoComplete="new-password"
                required
                minLength={PASSWORD_MIN_LENGTH}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
            <Button type="submit" disabled={create.isPending}>
              Add staff account
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
    </Card>
  );
}

export default function StaffMembersPage() {
  return (
    <div className="space-y-8">
      <PageHeader title="Members" description="Manage members and staff accounts." />
      <section className="space-y-3" aria-labelledby="members-heading">
        <h2 id="members-heading" className="text-lg font-semibold">
          Members
        </h2>
        <Members />
      </section>
      <StaffAccounts />
    </div>
  );
}
