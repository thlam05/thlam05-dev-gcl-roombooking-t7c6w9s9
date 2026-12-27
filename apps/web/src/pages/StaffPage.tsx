import { ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState } from "@/components/layout/states";

export default function StaffPage() {
  return (
    <>
      <PageHeader title="Staff" description="Manage rooms, blocks, members and reports." />
      <EmptyState icon={ShieldCheck} title="Nothing to manage yet" description="Staff tools will appear here." />
    </>
  );
}
