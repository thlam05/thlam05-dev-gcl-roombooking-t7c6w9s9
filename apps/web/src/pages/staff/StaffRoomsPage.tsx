import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { api, type Room, type RoomInput } from "@/lib/api";

const EMPTY: RoomInput = { name: "", seats: 4, description: "", status: "open" };

function RoomForm({ room, onDone }: { room?: Room; onDone: () => void }) {
  const client = useQueryClient();
  const [form, setForm] = useState<RoomInput>(room ? { ...room } : EMPTY);
  const idp = room ? `room-${room.id}` : "room-new";
  const save = useMutation({
    mutationFn: () => (room ? api.updateRoom(room.id, form) : api.createRoom(form)),
    onSuccess: () => {
      toast.success(room ? "Room updated" : "Room added");
      void client.invalidateQueries({ queryKey: ["rooms"] });
      onDone();
    },
    onError: (err) => toast.error(err.message),
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  return (
    <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
      <div className="space-y-2">
        <Label htmlFor={`${idp}-name`}>Name</Label>
        <Input id={`${idp}-name`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idp}-seats`}>Seats</Label>
        <Input
          id={`${idp}-seats`}
          type="number"
          min={1}
          value={form.seats}
          onChange={(e) => setForm({ ...form, seats: Number(e.target.value) })}
          required
        />
      </div>
      <div className="space-y-2 sm:col-span-2">
        <Label htmlFor={`${idp}-description`}>Description</Label>
        <Input
          id={`${idp}-description`}
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${idp}-status`}>Status</Label>
        <NativeSelect
          id={`${idp}-status`}
          value={form.status}
          onChange={(e) => setForm({ ...form, status: e.target.value as Room["status"] })}
        >
          <NativeSelectOption value="open">Open</NativeSelectOption>
          <NativeSelectOption value="closed">Closed</NativeSelectOption>
        </NativeSelect>
      </div>
      <div className="flex flex-wrap items-end gap-2 sm:col-span-2">
        <Button type="submit" disabled={save.isPending}>
          {room ? "Save room" : "Add room"}
        </Button>
        {room ? (
          <Button type="button" variant="outline" onClick={onDone}>
            Cancel
          </Button>
        ) : null}
      </div>
    </form>
  );
}

export default function StaffRoomsPage() {
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: api.rooms });
  const [editing, setEditing] = useState<number | null>(null);
  return (
    <>
      <PageHeader title="Rooms" description="A closed room takes no new bookings but stays in reports." />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Add a room</CardTitle>
          </CardHeader>
          <CardContent>
            <RoomForm onDone={() => undefined} key={rooms.data?.length ?? 0} />
          </CardContent>
        </Card>
        {rooms.isLoading ? <LoadingState rows={3} /> : null}
        {rooms.error ? <ErrorState message={rooms.error.message} onRetry={() => void rooms.refetch()} /> : null}
        {rooms.data?.length === 0 ? (
          <EmptyState title="No rooms yet" description="Add the first room above." />
        ) : null}
        {rooms.data?.map((room) => (
          <Card key={room.id} data-testid={`room-${room.id}`}>
            <CardHeader>
              <CardTitle className="flex flex-wrap items-center gap-2">
                {room.name}
                <Badge variant={room.status === "open" ? "secondary" : "outline"}>
                  {room.status === "open" ? "Open" : "Closed"}
                </Badge>
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                {room.seats} seats. {room.description}
              </p>
            </CardHeader>
            <CardContent>
              {editing === room.id ? (
                <RoomForm room={room} onDone={() => setEditing(null)} />
              ) : (
                <Button variant="outline" size="sm" onClick={() => setEditing(room.id)} aria-label={`Edit ${room.name}`}>
                  Edit
                </Button>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </>
  );
}
