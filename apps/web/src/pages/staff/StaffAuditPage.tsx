import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/layout/page-header";
import { EmptyState, ErrorState, LoadingState } from "@/components/layout/states";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

export default function StaffAuditPage() {
  const audit = useQuery({ queryKey: ["audit"], queryFn: api.auditLog });

  return (
    <>
      <PageHeader title="Audit log" description="The latest staff and system actions. Ids only: no names or addresses." />
      {audit.isLoading ? <LoadingState rows={5} label="Loading audit log" /> : null}
      {audit.error ? <ErrorState message={audit.error.message} onRetry={() => void audit.refetch()} /> : null}
      {audit.data?.length === 0 ? (
        <EmptyState title="Nothing logged yet" description="Actions such as editing rooms or adding blocks appear here." />
      ) : null}
      {audit.data?.length ? (
        <Card>
          <CardContent className="pt-6">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Target</TableHead>
                  <TableHead className="hidden sm:table-cell">Actor id</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {audit.data.map((e) => (
                  <TableRow key={e.id} data-testid={`audit-${e.id}`}>
                    <TableCell>{formatDateTime(e.at)}</TableCell>
                    <TableCell className="font-medium">{e.action}</TableCell>
                    <TableCell>
                      {e.targetType}
                      {e.targetId === null ? "" : ` #${e.targetId}`}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">{e.actorUserId ?? "system"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </>
  );
}
