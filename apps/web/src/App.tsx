import { lazy, Suspense } from "react";
import { Route, Switch } from "wouter";
import { AppShell } from "@/components/layout/app-shell";
import { LoadingState } from "@/components/layout/states";
import { RequireRole } from "@/lib/auth";
import CalendarPage from "./pages/CalendarPage";
import ConfirmPage from "./pages/ConfirmPage";
import HomePage from "./pages/HomePage";
import LoginPage from "./pages/LoginPage";
import MyBookingsPage from "./pages/MyBookingsPage";
import ResetPage from "./pages/ResetPage";
import SignUpPage from "./pages/SignUpPage";
import StaffPage from "./pages/StaffPage";
import TestInboxPage from "./pages/TestInboxPage";
import StaffAuditPage from "./pages/staff/StaffAuditPage";
import StaffReportPage from "./pages/staff/StaffReportPage";
import StaffBlocksPage from "./pages/staff/StaffBlocksPage";
import StaffMembersPage from "./pages/staff/StaffMembersPage";
import StaffHoursPage from "./pages/staff/StaffHoursPage";
import StaffRoomsPage from "./pages/staff/StaffRoomsPage";

// Example pages (src/examples) exist only in development: in a production build
// `import.meta.env.DEV` is false, so this import is removed from the bundle.
const ExampleRoutes = import.meta.env.DEV ? lazy(() => import("@/examples/ExampleRoutes")) : null;

export default function App() {
  return (
    <AppShell>
      <Suspense fallback={<LoadingState rows={3} />}>
        <Switch>
          <Route path="/" component={HomePage} />
          <Route path="/calendar">
            <RequireRole role="member">
              <CalendarPage />
            </RequireRole>
          </Route>
          <Route path="/signup" component={SignUpPage} />
          <Route path="/confirm" component={ConfirmPage} />
          <Route path="/login" component={LoginPage} />
          <Route path="/reset" component={ResetPage} />
          <Route path="/my-bookings">
            <RequireRole role="member">
              <MyBookingsPage />
            </RequireRole>
          </Route>
          <Route path="/staff">
            <RequireRole role="staff">
              <StaffPage />
            </RequireRole>
          </Route>
          <Route path="/staff/test-inbox">
            <RequireRole role="staff">
              <TestInboxPage />
            </RequireRole>
          </Route>
          <Route path="/staff/members">
<RequireRole role="staff">
<StaffMembersPage />
</RequireRole>
</Route>
<Route path="/staff/rooms">
            <RequireRole role="staff">
              <StaffRoomsPage />
            </RequireRole>
          </Route>
          <Route path="/staff/hours">
            <RequireRole role="staff">
              <StaffHoursPage />
            </RequireRole>
          </Route>
          <Route path="/staff/blocks">
            <RequireRole role="staff">
              <StaffBlocksPage />
            </RequireRole>
          </Route>
          <Route path="/staff/report">
            <RequireRole role="staff">
              <StaffReportPage />
            </RequireRole>
          </Route>
          <Route path="/staff/audit">
            <RequireRole role="staff">
              <StaffAuditPage />
            </RequireRole>
          </Route>
          {ExampleRoutes && <Route path="/examples/*?" component={ExampleRoutes} />}
          <Route>
            <p className="text-muted-foreground">Page not found.</p>
          </Route>
        </Switch>
      </Suspense>
    </AppShell>
  );
}
