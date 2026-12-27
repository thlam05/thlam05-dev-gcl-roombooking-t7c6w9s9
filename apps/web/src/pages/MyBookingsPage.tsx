import { useMutation } from "@tanstack/react-query";
import { CalendarDays } from "lucide-react";
import { useLocation } from "wouter";
import { errorText } from "@/components/auth-card";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/states";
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
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";

function DeleteMyAccount() {
  const { user, refresh } = useAuth();
  const [, navigate] = useLocation();
  const remove = useMutation({
    mutationFn: api.deleteMe,
    onSuccess: async () => {
      await refresh();
      navigate("/");
    },
  });
  if (user?.role !== "member") return null;
  return (
    <section className="mt-10 space-y-3 border-t pt-6" aria-labelledby="account-heading">
      <h2 id="account-heading" className="text-lg font-semibold">
        Your account
      </h2>
      {remove.isError ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{errorText(remove.error)}</AlertDescription>
        </Alert>
      ) : null}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="destructive">Delete my account</Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete your account?</AlertDialogTitle>
            <AlertDialogDescription>
              We will email you a confirmation, then erase your name, email and password. Past bookings stay on the
              calendar without your name. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep my account</AlertDialogCancel>
            <AlertDialogAction onClick={() => remove.mutate()}>Delete account</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export default function MyBookingsPage() {
  return (
    <>
      <PageHeader title="My bookings" description="Your upcoming and past room bookings." />
      <EmptyState icon={CalendarDays} title="No bookings yet" description="Rooms you book will be listed here." />
      <DeleteMyAccount />
    </>
  );
}
