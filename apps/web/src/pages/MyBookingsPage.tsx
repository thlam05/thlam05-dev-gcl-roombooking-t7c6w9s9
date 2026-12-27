import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/states";

export default function MyBookingsPage() {
  return (
    <>
      <PageHeader title="My bookings" description="Your upcoming and past room bookings." />
      <EmptyState icon={CalendarDays} title="No bookings yet" description="Rooms you book will be listed here." />
    </>
  );
}
