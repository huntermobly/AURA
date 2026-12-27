import { lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import { useSession } from "./auth/Session";
import { Login } from "./auth/Login";
import { Skeleton } from "@aura/ui";
import { EventProvider } from "./lib/event";
import { canSee, homeFor } from "./layout/nav";
import { NoRole, Shell, Unauthorized, useTheme } from "./layout/Shell";
import "@fontsource-variable/plus-jakarta-sans";
import "./style.css";
import "./app.css";

/** A screen that loads when it is first opened. */
const page = <K extends string>(load: () => Promise<Record<K, ComponentType>>, name: K) => lazy(async () => ({ default: (await load())[name] }));

const mentors = () => import("./pages/Mentors");
const operations = () => import("./pages/Operations");

// Each role lands on its own home screen and can only open its own screens;
// anything else shows the "not available" page.
const PAGES: [string, ComponentType][] = [
  ["/dashboard", page(() => import("./pages/Dashboard"), "Dashboard")],
  ["/event", page(() => import("./pages/EventSetup"), "EventSetup")],
  ["/content", page(() => import("./pages/Content"), "Content")],
  ["/staff", page(() => import("./pages/Staff"), "Staff")],
  ["/participants", page(() => import("./pages/Participants"), "Participants")],
  ["/duplicates", page(() => import("./pages/Duplicates"), "Duplicates")],
  ["/eligibility", page(() => import("./pages/Eligibility"), "Eligibility")],
  ["/teams", page(() => import("./pages/Teams"), "Teams")],
  ["/waitlist", page(() => import("./pages/Waitlist"), "Waitlist")],
  ["/rooms", page(() => import("./pages/SlotsRooms"), "SlotsRooms")],
  ["/checkin", page(() => import("./pages/Checkin"), "Checkin")],
  ["/schedule", page(() => import("./pages/Schedule"), "Schedule")],
  ["/problems", page(() => import("./pages/Problems"), "Problems")],
  ["/announcements", page(() => import("./pages/Announcements"), "Announcements")],
  ["/messages", page(() => import("./pages/Messages"), "Messages")],
  ["/mentors", page(mentors, "Mentors")],
  ["/mentor", page(mentors, "MyMentoring")],
  ["/operations", page(operations, "Operations")],
  ["/my-work", page(operations, "MyWork")],
  ["/food", page(operations, "FoodCounter")],
  ["/judging", page(() => import("./pages/JudgingSetup"), "JudgingSetup")],
  ["/judge", page(() => import("./pages/JudgePanel"), "JudgePanel")],
  ["/results", page(() => import("./pages/Results"), "Results")],
  ["/rewards", page(() => import("./pages/Rewards"), "Rewards")],
  ["/exports", page(() => import("./pages/Exports"), "Exports")],
  ["/audit", page(() => import("./pages/AuditLog"), "AuditLog")],
];

function Guard({ path, children }: { path: string; children: ReactNode }) {
  const { role } = useSession();
  return canSee(role, path) ? <>{children}</> : <Unauthorized />;
}

function Routed() {
  const { user, role, loading, offline } = useSession();
  useTheme();

  if (loading) return <div className="boot">{offline ? "The local server isn’t answering. Start it with “pnpm dev”; this page then continues by itself." : "Loading AURA…"}</div>;
  if (!user) return <Login />;
  if (!role) return <NoRole />;

  return (
    <Shell>
      <Suspense fallback={<Skeleton />}>
      <Routes>
        {PAGES.map(([path, Page]) => (
          <Route key={path} path={path} element={<Guard path={path}><Page /></Guard>} />
        ))}
        <Route path="*" element={<Navigate to={homeFor(role)} replace />} />
      </Routes>
      </Suspense>
    </Shell>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <EventProvider>
        <Routed />
      </EventProvider>
    </BrowserRouter>
  );
}
