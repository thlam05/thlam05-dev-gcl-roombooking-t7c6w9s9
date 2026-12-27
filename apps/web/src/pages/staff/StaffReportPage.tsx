import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { PageHeader } from "@/components/layout/page-header";
import { ErrorState, LoadingState } from "@/components/layout/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { type ChartConfig, ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import { Label } from "@/components/ui/label";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type RoomStats } from "@/lib/api";
import { formatNumber } from "@/lib/format";

const chartConfig = {
  hoursBooked: { label: "Hours booked", color: "var(--chart-1)" },
  blockedHours: { label: "Blocked hours", color: "var(--chart-2)" },
} satisfies ChartConfig;

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const percent = (share: number) => `${formatNumber(share * 100, 1)}%`;
const hourLabel = (h: number | null) => (h === null ? "None" : `${String(h).padStart(2, "0")}:00`);
const dayLabel = (d: number | null) => (d === null ? "None" : (WEEKDAYS[d] ?? "None"));

function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number) as [number, number];
  return new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, 1)));
}

export default function StaffReportPage() {
  const [month, setMonth] = useState<string | undefined>(undefined);
  const rooms = useQuery({ queryKey: ["rooms"], queryFn: api.rooms });
  const report = useQuery({ queryKey: ["report", month], queryFn: () => api.monthlyReport(month) });

  const roomName = (id: number | null) =>
    id === null ? "All rooms" : (rooms.data?.find((r) => r.id === id)?.name ?? `Room ${id}`);
  const rows: RoomStats[] = report.data ? [report.data.all, ...report.data.rooms] : [];
  const chartData = (report.data?.rooms ?? []).map((r) => ({
    room: roomName(r.roomId),
    hoursBooked: r.hoursBooked,
    blockedHours: r.blockedHours,
  }));
  const selected = report.data?.month ?? month ?? "";

  return (
    <>
      <PageHeader
        title="Monthly report"
        description="Confirmed and completed bookings only count towards hours booked."
        actions={
          selected ? (
            <Button asChild variant="outline">
              <a href={`/api/staff/reports/monthly.csv?month=${encodeURIComponent(selected)}`}>Download CSV</a>
            </Button>
          ) : null
        }
      />
      <div className="space-y-6">
        <div className="max-w-xs space-y-2">
          <Label htmlFor="report-month">Month</Label>
          <NativeSelect id="report-month" value={selected} onChange={(e) => setMonth(e.target.value)}>
            {(report.data?.months ?? (selected ? [selected] : [])).map((m) => (
              <NativeSelectOption key={m} value={m}>
                {monthLabel(m)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>

        {report.isLoading ? <LoadingState rows={4} label="Loading report" /> : null}
        {report.error ? <ErrorState message={report.error.message} onRetry={() => void report.refetch()} /> : null}

        {report.data ? (
          <>
            <Card>
              <CardHeader>
                <CardTitle>Hours by room</CardTitle>
              </CardHeader>
              <CardContent>
                {chartData.length ? (
                  <ChartContainer config={chartConfig} className="h-56 w-full" role="img" aria-label="Hours booked and blocked per room">
                    <BarChart data={chartData} margin={{ left: 4, right: 4 }}>
                      <CartesianGrid vertical={false} />
                      <XAxis dataKey="room" tickLine={false} axisLine={false} tickMargin={8} interval="preserveStartEnd" />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      <Bar dataKey="hoursBooked" fill="var(--color-hoursBooked)" radius={4} />
                      <Bar dataKey="blockedHours" fill="var(--color-blockedHours)" radius={4} />
                    </BarChart>
                  </ChartContainer>
                ) : (
                  <p className="text-muted-foreground">There are no rooms to report on yet.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="pt-6">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Room</TableHead>
                      <TableHead className="text-right">Bookings</TableHead>
                      <TableHead className="text-right">Hours booked</TableHead>
                      <TableHead className="text-right">Share used</TableHead>
                      <TableHead className="hidden text-right sm:table-cell">Cancelled by member</TableHead>
                      <TableHead className="hidden text-right sm:table-cell">Cancelled by staff</TableHead>
                      <TableHead className="hidden text-right md:table-cell">Blocked hours</TableHead>
                      <TableHead className="hidden md:table-cell">Busiest day</TableHead>
                      <TableHead className="hidden md:table-cell">Busiest hour</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {rows.map((r) => (
                      <TableRow key={r.roomId ?? "all"} data-testid={`report-row-${r.roomId ?? "all"}`}>
                        <TableCell className="font-medium">{roomName(r.roomId)}</TableCell>
                        <TableCell className="text-right">{formatNumber(r.bookings)}</TableCell>
                        <TableCell className="text-right">{formatNumber(r.hoursBooked, 2)}</TableCell>
                        <TableCell className="text-right">{percent(r.shareUsed)}</TableCell>
                        <TableCell className="hidden text-right sm:table-cell">{formatNumber(r.cancelledByMember)}</TableCell>
                        <TableCell className="hidden text-right sm:table-cell">{formatNumber(r.cancelledByStaff)}</TableCell>
                        <TableCell className="hidden text-right md:table-cell">{formatNumber(r.blockedHours, 2)}</TableCell>
                        <TableCell className="hidden md:table-cell">{dayLabel(r.busiestWeekday)}</TableCell>
                        <TableCell className="hidden md:table-cell">{hourLabel(r.busiestHour)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="mt-3 text-sm text-muted-foreground sm:hidden">
                  Widen the screen, or download the CSV, for cancellations, blocked hours and busiest times.
                </p>
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </>
  );
}
