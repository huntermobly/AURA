import { lazy, Suspense } from 'react'
import { Link, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom'
import { AppLayout } from './components/layout/AppLayout'
import { Toaster } from './components/ui/Toaster'
import { AuraLogo, EmptyState } from './components/ui/Misc'
import { UIProvider } from './context/UIContext'
import { useSession } from './lib/session'
import { tr } from './i18n/strings'

// Each screen loads when it is first opened.
const Login = lazy(() => import('./pages/auth/Login'))
const Onboarding = lazy(() => import('./pages/auth/Onboarding'))
const Home = lazy(() => import('./pages/Home'))
const EventPage = lazy(() => import('./pages/Event'))
const Team = lazy(() => import('./pages/Team'))
const Journey = lazy(() => import('./pages/Journey'))
const Schedule = lazy(() => import('./pages/Schedule'))
const Announcements = lazy(() => import('./pages/Announcements'))
const Problems = lazy(() => import('./pages/Problems'))
const Mentors = lazy(() => import('./pages/Mentors'))
const EventDay = lazy(() => import('./pages/EventDay'))
const Submission = lazy(() => import('./pages/Submission'))
const Results = lazy(() => import('./pages/Results'))
const Rewards = lazy(() => import('./pages/Rewards'))
const Rating = lazy(() => import('./pages/Rating'))
const Community = lazy(() => import('./pages/Community'))
const Profile = lazy(() => import('./pages/Profile'))

function NotFound() {
  return <div className="card"><EmptyState title={tr("Page not found")} description={tr("That page doesn’t exist in the student app.")} action={<Link to="/" className="btn-primary">{tr("Go home")}</Link>} /></div>
}

function Splash() {
  return <div className="grid min-h-screen place-items-center"><div className="animate-pulse"><AuraLogo size={56} /></div></div>
}

/** Signed in with a finished profile, else to /login or /onboarding. */
function RequireRegistered() {
  const { signedIn, loading, registered, me } = useSession()
  const { pathname } = useLocation()
  if (loading) return <Splash />
  if (!signedIn || !me) return <Navigate to="/login" replace state={{ from: pathname }} />
  if (!registered) return <Navigate to="/onboarding" replace />
  return <Outlet />
}

/** Login screens: a signed-in participant goes straight in. */
function GuestOnly() {
  const { signedIn, loading, registered, me } = useSession()
  if (loading) return <Splash />
  if (signedIn && me) return <Navigate to={registered ? '/' : '/onboarding'} replace />
  return <Outlet />
}

function SignedIn() {
  const { signedIn, loading, me } = useSession()
  if (loading) return <Splash />
  if (!signedIn || !me) return <Navigate to="/login" replace />
  return <Outlet />
}

export default function App() {
  return (
    <UIProvider>
      <Suspense fallback={<Splash />}>
        <Routes>
          <Route element={<GuestOnly />}>
            <Route path="/login" element={<Login />} />
            <Route path="/signup" element={<Login mode="signup" />} />
          </Route>
          <Route element={<SignedIn />}>
            <Route path="/onboarding" element={<Onboarding />} />
          </Route>
          <Route element={<RequireRegistered />}>
            <Route element={<AppLayout />}>
              <Route index element={<Home />} />
              <Route path="/event" element={<EventPage />} />
              <Route path="/team" element={<Team />} />
              <Route path="/journey" element={<Journey />} />
              <Route path="/schedule" element={<Schedule />} />
              <Route path="/announcements" element={<Announcements />} />
              <Route path="/problems" element={<Problems />} />
              <Route path="/mentors" element={<Mentors />} />
              <Route path="/event-day" element={<EventDay />} />
              <Route path="/submission" element={<Submission />} />
              <Route path="/results" element={<Results />} />
              <Route path="/rewards" element={<Rewards />} />
              <Route path="/rating" element={<Rating />} />
              <Route path="/community" element={<Community />} />
              <Route path="/profile" element={<Profile />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
      <Toaster />
    </UIProvider>
  )
}
