import { Ban, BarChart3, Clock, DoorOpen, Mail, ScrollText, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Link } from "@/lib/router";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const tools = [
  { href: "/staff/members", title: "Members", description: "Close, reopen or delete members, and manage staff accounts.", icon: Users },
  { href: "/staff/rooms", title: "Rooms", description: "Add rooms and change seats, description or status.", icon: DoorOpen },
  { href: "/staff/hours", title: "Hours", description: "Set opening hours for each weekday.", icon: Clock },
  { href: "/staff/blocks", title: "Blocks", description: "Close a room for an event, cleaning or repair.", icon: Ban },
  { href: "/staff/report", title: "Report", description: "Monthly bookings, usage and cancellations.", icon: BarChart3 },
  { href: "/staff/audit", title: "Audit log", description: "Who did what, by id.", icon: ScrollText },
  { href: "/staff/test-inbox", title: "Test inbox", description: "Every stored email, and any that failed to send.", icon: Mail },
];

export default function StaffPage() {
  return (
    <>
      <PageHeader title="Staff" description="Manage rooms, opening hours and blocks." />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tools.map((t) => (
          <Link key={t.href} href={t.href} className="rounded-xl focus-visible:ring-2 focus-visible:ring-ring">
            <Card className="h-full transition-colors hover:bg-muted">
              <CardHeader>
                <t.icon className="size-5 text-muted-foreground" aria-hidden />
                <CardTitle>{t.title}</CardTitle>
                <CardDescription>{t.description}</CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </>
  );
}
