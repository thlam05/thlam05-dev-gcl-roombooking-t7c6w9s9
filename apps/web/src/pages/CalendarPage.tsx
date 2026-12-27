import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, bookingAlternatives, type CalendarRoom, type CalendarSlot } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { formatBookingDay, formatSlotRange, formatTime, todayLocal } from "@/lib/booking-time";

type Target = { room: CalendarRoom; slot: CalendarSlot };

const STATE_WORDS = { free: "Free", booked: "Booked", closed: "Closed" } as const;
const DURATIONS = [30, 60, 90, 120];

function SlotAction({ room, slot, isStaff, onPick }: { room: CalendarRoom; slot: CalendarSlot; isStaff: boolean; onPick: (t: Target) => void }) {
  const label = `${room.name}, ${formatSlotRange(slot.start, slot.end)}`;
  if (slot.state === "free") {
    return (
      <Button variant="outline" size="sm" aria-label={`Book ${label}`} onClick={() => onPick({ room, slot })}>
        Free
      </Button>
    );
  }
  if (slot.state === "booked" && slot.bookingId !== undefined) {
    return (
      <Button variant="secondary" size="sm" aria-label={`Booked, cancel ${label}`} onClick={() => onPick({ room, slot })}>
        {isStaff && slot.memberName ? slot.memberName : "Your booking"}
      </Button>
    );
  }
  return <span>{STATE_WORDS[slot.state]}</span>;
}

function BookDialog({ target, isStaff, onClose }: { target: Target; isStaff: boolean; onClose: () => void }) {
  const client = useQueryClient();
  const [minutes, setMinutes] = useState(60);
  const [memberId, setMemberId] = useState("");
  const book = useMutation({
    mutationFn: () => {
      const startsAt = target.slot.start;
      const endsAt = new Date(new Date(startsAt).getTime() + minutes * 60_000).toISOString();
      return api.book({
        roomId: target.room.roomId,
        startsAt,
        endsAt,
        ...(isStaff && memberId ? { memberId: Number(memberId) } : {}),
      });
    },
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["calendar"] });
      await client.invalidateQueries({ queryKey: ["my-bookings"] });
      onClose();
    },
  });
  const alternatives = bookingAlternatives(book.error);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Book {target.room.name}</DialogTitle>
          <DialogDescription>Starting at {formatTime(target.slot.start)}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="duration">Length</Label>
            <NativeSelect
              id="duration"
              aria-invalid={book.isError || undefined}
              aria-describedby={book.isError ? "book-error" : undefined}
              value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
              {DURATIONS.map((d) => (
                <NativeSelectOption key={d} value={d}>
                  {d} minutes
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          {isStaff ? (
            <div className="space-y-2">
              <Label htmlFor="member-id">Member ID (leave empty to book for yourself)</Label>
              <Input id="member-id" inputMode="numeric" value={memberId} onChange={(e) => setMemberId(e.target.value)} />
            </div>
          ) : null}
          {book.isError ? (
            <Alert variant="destructive" role="alert" id="book-error">
              <AlertTitle>Could not book</AlertTitle>
              <AlertDescription>
                <p>{book.error.message}</p>
                {alternatives.length ? (
                  <ul className="mt-2 list-disc pl-5">
                    {alternatives.map((a) => (
                      <li key={`${a.roomId}-${a.startsAt}`}>
                        {a.roomName}, {formatSlotRange(a.startsAt, a.endsAt)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          <Button onClick={() => book.mutate()} disabled={book.isPending}>
            {book.isPending ? "Booking" : "Confirm booking"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({ target, onClose }: { target: Target; onClose: () => void }) {
  const client = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => api.cancelBooking(target.slot.bookingId as number),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["calendar"] });
      await client.invalidateQueries({ queryKey: ["my-bookings"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Cancel this booking?</DialogTitle>
          <DialogDescription>
            {target.room.name}, {formatSlotRange(target.slot.start, target.slot.end)}
          </DialogDescription>
        </DialogHeader>
        {cancel.isError ? (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{cancel.error.message}</AlertDescription>
          </Alert>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Keep booking
          </Button>
          <Button variant="destructive" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
            Cancel booking
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function CalendarPage() {
  const { user } = useAuth();
  const isStaff = user?.role === "staff";
  const [date, setDate] = useState(todayLocal());
  const [target, setTarget] = useState<Target | null>(null);
  const calendar = useQuery({ queryKey: ["calendar", date], queryFn: () => api.calendar(date), enabled: Boolean(date) });
  const rooms = calendar.data ?? [];
  const columns = rooms.find((r) => r.slots.length > 0)?.slots ?? [];
  const close = () => setTarget(null);
  return (
    <div className="space-y-6">
      <PageHeader title="Room calendar" description={date ? formatBookingDay(`${date}T12:00:00Z`) : undefined} />
      <div className="max-w-xs space-y-2">
        <Label htmlFor="calendar-date">Date</Label>
        <Input id="calendar-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </div>
      {calendar.isLoading ? (
        <LoadingState rows={4} label="Loading the calendar" />
      ) : calendar.isError ? (
        <ErrorState message="The calendar could not be loaded." onRetry={() => calendar.refetch()} />
      ) : columns.length === 0 ? (
        <EmptyState title="The library is closed" description="There are no bookable times on this day. Choose another date." />
      ) : (
        <Tabs defaultValue="list">
          <TabsList>
            <TabsTrigger value="list">List</TabsTrigger>
            <TabsTrigger value="table">Table</TabsTrigger>
          </TabsList>
          <TabsContent value="list" className="mt-4 space-y-6">
            {rooms.map((room) => (
              <section key={room.roomId} aria-labelledby={`room-${room.roomId}`}>
                <h2 id={`room-${room.roomId}`} className="mb-2 text-lg font-semibold">
                  {room.name}
                </h2>
                <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {room.slots.map((slot) => (
                    <li key={slot.start} className="flex items-center justify-between gap-2 rounded-md border p-2">
                      <span>{formatSlotRange(slot.start, slot.end)}</span>
                      <span className="flex items-center gap-2">
                        <span className="text-sm text-muted-foreground">{STATE_WORDS[slot.state]}</span>
                        {slot.state !== "closed" ? (
                          <SlotAction room={room} slot={slot} isStaff={isStaff} onPick={setTarget} />
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </TabsContent>
          <TabsContent value="table" className="mt-4">
            <div className="overflow-x-auto">
              <Table>
                <caption className="sr-only">Room availability for {date}</caption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Room</TableHead>
                    {columns.map((c) => (
                      <TableHead key={c.start} scope="col">
                        {formatTime(c.start)}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rooms.map((room) => (
                    <TableRow key={room.roomId}>
                      <TableHead scope="row">{room.name}</TableHead>
                      {room.slots.map((slot) => (
                        <TableCell key={slot.start}>
                          <SlotAction room={room} slot={slot} isStaff={isStaff} onPick={setTarget} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </TabsContent>
        </Tabs>
      )}
      {target?.slot.state === "free" ? <BookDialog target={target} isStaff={isStaff} onClose={close} /> : null}
      {target?.slot.state === "booked" ? <CancelDialog target={target} onClose={close} /> : null}
    </div>
  );
}
