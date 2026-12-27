import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { PageHeader } from "@/components/layout/page-header";
import { ErrorState, LoadingState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { api, type HoursRow } from "@/lib/api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type Day = { open: boolean; opens: string; closes: string };

const toDays = (rows: HoursRow[]): Day[] =>
  DAYS.map((_, weekday) => {
    const row = rows.find((r) => r.weekday === weekday);
    return row ? { open: true, opens: row.opens, closes: row.closes } : { open: false, opens: "09:00", closes: "17:00" };
  });

export default function StaffHoursPage() {
  const hours = useQuery({ queryKey: ["hours"], queryFn: api.hours });
  const [days, setDays] = useState<Day[]>(() => toDays([]));
  useEffect(() => {
    if (hours.data) setDays(toDays(hours.data));
  }, [hours.data]);
  const save = useMutation({
    mutationFn: () =>
      api.saveHours(days.flatMap((d, weekday) => (d.open ? [{ weekday, opens: d.opens, closes: d.closes }] : []))),
    onSuccess: () => toast.success("Opening hours saved"),
    onError: (err) => toast.error(err.message),
  });
  const set = (i: number, patch: Partial<Day>) => setDays(days.map((d, n) => (n === i ? { ...d, ...patch } : d)));

  return (
    <>
      <PageHeader title="Hours" description="Opening hours for each weekday. Days left unticked are closed." />
      {hours.isLoading ? <LoadingState rows={7} /> : null}
      {hours.error ? <ErrorState message={hours.error.message} onRetry={() => void hours.refetch()} /> : null}
      {hours.data ? (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          {days.map((d, i) => (
            <div key={DAYS[i]} className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3">
              <div className="flex w-32 items-center gap-2">
                <Checkbox id={`day-${i}`} checked={d.open} onCheckedChange={(v) => set(i, { open: v === true })} />
                <Label htmlFor={`day-${i}`}>{DAYS[i]}</Label>
              </div>
              <div className="flex items-center gap-2">
                <Label htmlFor={`opens-${i}`} className="sr-only">
                  {DAYS[i]} opens
                </Label>
                <Input
                  id={`opens-${i}`}
                  type="time"
                  className="w-32"
                  value={d.opens}
                  disabled={!d.open}
                  onChange={(e) => set(i, { opens: e.target.value })}
                />
                <span aria-hidden>to</span>
                <Label htmlFor={`closes-${i}`} className="sr-only">
                  {DAYS[i]} closes
                </Label>
                <Input
                  id={`closes-${i}`}
                  type="time"
                  className="w-32"
                  value={d.closes}
                  disabled={!d.open}
                  onChange={(e) => set(i, { closes: e.target.value })}
                />
              </div>
            </div>
          ))}
          <Button type="submit" disabled={save.isPending}>
            Save hours
          </Button>
        </form>
      ) : null}
    </>
  );
}
