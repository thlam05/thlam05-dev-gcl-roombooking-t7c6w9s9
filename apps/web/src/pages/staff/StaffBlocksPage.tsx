import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, ApiError, BLOCK_REASONS, type BlockInput, type ConflictingBooking } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export default function StaffBlocksPage() {
  const client = useQueryClient();
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: api.rooms });
  const blocks = useQuery({ queryKey: ["blocks"], queryFn: api.blocks });
  const [roomId, setRoomId] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState<string>(BLOCK_REASONS[0]);
  const [conflicts, setConflicts] = useState<ConflictingBooking[] | null>(null);

  const roomName = (id: number) => rooms.data?.find((r) => r.id === id)?.name ?? `Room ${id}`;
  const input = (): BlockInput => ({
    roomId: Number(roomId || rooms.data?.[0]?.id),
    startsAt: new Date(startsAt).toISOString(),
    endsAt: new Date(endsAt).toISOString(),
    reason,
  });

  const create = useMutation({
    mutationFn: (confirm: boolean) => api.createBlock({ ...input(), ...(confirm ? { confirm: true } : {}) }),
    onSuccess: (res) => {
      setConflicts(null);
      toast.success(res.cancelled ? `Block added, ${res.cancelled} booking(s) cancelled` : "Block added");
      void client.invalidateQueries({ queryKey: ["blocks"] });
    },
    onError: (err) => {
      const list = err instanceof ApiError ? (err.body as { error?: { bookings?: ConflictingBooking[] } })?.error?.bookings : undefined;
      if (err instanceof ApiError && err.status === 409 && list) setConflicts(list);
      else toast.error(err.message);
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.removeBlock(id),
    onSuccess: () => {
      toast.success("Block removed");
      void client.invalidateQueries({ queryKey: ["blocks"] });
    },
    onError: (err) => toast.error(err.message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setConflicts(null);
    create.mutate(false);
  };

  return (
    <>
      <PageHeader title="Blocks" description="Take a room out of use for a period. Removing a block frees its time." />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Add a block</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="block-room">Room</Label>
                <NativeSelect id="block-room" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                  {rooms.data?.map((r) => (
                    <NativeSelectOption key={r.id} value={String(r.id)}>
                      {r.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-2">
                <Label htmlFor="block-reason">Reason</Label>
                <NativeSelect id="block-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
                  {BLOCK_REASONS.map((r) => (
                    <NativeSelectOption key={r} value={r}>
                      {r}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-2">
                <Label htmlFor="block-starts">Starts</Label>
                <Input id="block-starts" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="block-ends">Ends</Label>
                <Input id="block-ends" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} required />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" disabled={create.isPending || !rooms.data?.length}>
                  Add block
                </Button>
              </div>
            </form>
            {conflicts ? (
              <Alert variant="destructive" className="mt-4">
                <AlertTitle>This block clashes with {conflicts.length} booking(s)</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-5">
                    {conflicts.map((b) => (
                      <li key={b.id}>
                        {roomName(b.roomId)}: {formatDateTime(b.startsAt)} to {formatDateTime(b.endsAt)}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2">Continuing cancels these bookings and emails each member.</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button size="sm" variant="destructive" disabled={create.isPending} onClick={() => create.mutate(true)}>
                      Cancel bookings and add block
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => setConflicts(null)}>
                      Keep bookings
                    </Button>
                  </div>
                </AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>

        {blocks.isLoading ? <LoadingState rows={3} /> : null}
        {blocks.error ? <ErrorState message={blocks.error.message} onRetry={() => void blocks.refetch()} /> : null}
        {blocks.data?.length === 0 ? <EmptyState title="No active blocks" description="Add a block above to close a room for a period." /> : null}
        {blocks.data?.map((b) => (
          <Card key={b.id} data-testid={`block-${b.id}`}>
            <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-6">
              <div>
                <p className="font-medium">
                  {roomName(b.roomId)}: {b.reason}
                </p>
                <p className="text-sm text-muted-foreground">
                  {formatDateTime(b.startsAt)} to {formatDateTime(b.endsAt)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => remove.mutate(b.id)} aria-label={`Remove block for ${roomName(b.roomId)}`}>
                Remove
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
