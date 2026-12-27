import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarDays } from "lucide-react";
import { useLocation } from "wouter";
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
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item";
import { api, type MyBooking } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBookingDay, formatSlotRange } from "@/lib/booking-time";

const STATUS_WORDS: Record<MyBooking["status"], string> = {
  confirmed: "Confirmed",
  completed: "Completed",
  cancelled_member: "Cancelled by you",
  cancelled_staff: "Cancelled by staff",
};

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
  const client = useQueryClient();
  const bookings = useQuery({ queryKey: ["my-bookings"], queryFn: api.myBookings });
  const cancel = useMutation({
    mutationFn: (id: number) => api.cancelBooking(id),
    onSuccess: () => client.invalidateQueries({ queryKey: ["my-bookings"] }),
  });
  const now = Date.now();
  return (
    <>
      <PageHeader title="My bookings" description="Your upcoming and past room bookings." />
      {bookings.isLoading ? (
        <LoadingState rows={3} label="Loading your bookings" />
      ) : bookings.isError ? (
        <ErrorState message="Your bookings could not be loaded." onRetry={() => bookings.refetch()} />
      ) : (bookings.data ?? []).length === 0 ? (
        <EmptyState icon={CalendarDays} title="No bookings yet" description="Rooms you book will be listed here." />
      ) : (
        <ItemGroup className="gap-3">
          {cancel.isError ? <p role="alert" className="text-destructive">{cancel.error.message}</p> : null}
          {(bookings.data ?? []).map((b) => (
            <Item key={b.id} variant="outline" data-testid={`booking-${b.id}`}>
              <ItemContent>
                <ItemTitle>{b.roomName}</ItemTitle>
                <ItemDescription>
                  {formatBookingDay(b.startsAt)}, {formatSlotRange(b.startsAt, b.endsAt)}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Badge variant="outline">{STATUS_WORDS[b.status]}</Badge>
                {b.status === "confirmed" && new Date(b.startsAt).getTime() > now ? (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Cancel booking for ${b.roomName}`}
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate(b.id)}
                  >
                    Cancel
                  </Button>
                ) : null}
              </ItemActions>
            </Item>
          ))}
        </ItemGroup>
      )}
      <DeleteMyAccount />
    </>
  );
}
