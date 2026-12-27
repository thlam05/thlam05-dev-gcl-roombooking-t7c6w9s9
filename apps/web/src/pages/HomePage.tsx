import { useQuery } from "@tanstack/react-query";
import { PageHeader } from "@/components/layout/page-header";
import { ErrorState, LoadingState } from "@/components/layout/states";
import { Badge } from "@/components/ui/badge";
import { site } from "@/config/site";
import { api } from "@/lib/api";

// The landing page. Feature tickets replace the body with the room list and calendar.
export default function HomePage() {
  const health = useQuery({ queryKey: ["health"], queryFn: api.health });
  return (
    <div className="space-y-6">
      <PageHeader title={site.name} description={site.description} />
      {health.isLoading ? (
        <LoadingState rows={1} label="Checking the service" />
      ) : health.isError ? (
        <ErrorState message="The booking service is not reachable right now." onRetry={() => health.refetch()} />
      ) : (
        <Badge variant="outline" data-testid="api-status">
          API: {health.data?.status === "ok" ? "ok" : "unreachable"}
        </Badge>
      )}
    </div>
  );
}
