import { Route, Routes } from 'react-router'
import { GuestOnly, HomeRedirect, RequireAdmin, RequireAuth, RequireStaff } from './components/guards'
import { AppShell } from './layouts/AppShell'
import { ActivityPage } from './pages/ActivityPage'
import { AuctionOverviewPage } from './pages/AuctionOverviewPage'
import { AuctionsPage } from './pages/AuctionsPage'
import { CombinationsPage } from './pages/CombinationsPage'
import { DisplayPage } from './pages/DisplayPage'
import { ForgotPasswordPage } from './pages/auth/ForgotPasswordPage'
import { LoginPage } from './pages/auth/LoginPage'
import { ResetPasswordPage } from './pages/auth/ResetPasswordPage'
import { LivePage } from './pages/LivePage'
import { NotFoundPage } from './pages/NotFoundPage'
import { OwnersPage } from './pages/OwnersPage'
import { PairsPage } from './pages/PairsPage'
import { PlayerPage } from './pages/PlayerPage'
import { PlayersPage } from './pages/PlayersPage'
import { PrizesPage } from './pages/PrizesPage'
import { PursePage } from './pages/PursePage'
import { RegistrationPage } from './pages/RegistrationPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { SquadsPage } from './pages/SquadsPage'
import { TeamPage } from './pages/TeamPage'
import { TshirtsPage } from './pages/TshirtsPage'
import { UsersPage } from './pages/UsersPage'
import { WatchlistPage } from './pages/WatchlistPage'
import { WhatsAppPage } from './pages/WhatsAppPage'

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<GuestOnly><LoginPage /></GuestOnly>} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* Big screen: secret read-only link, no login. */}
      <Route path="/display/:token" element={<DisplayPage />} />
      {/* An owner's view of their team: secret read-only link, no login. */}
      <Route path="/team/:token" element={<TeamPage />} />

      <Route element={<RequireAuth><AppShell /></RequireAuth>}>
        <Route index element={<HomeRedirect />} />
        <Route path="auctions" element={<AuctionsPage />} />
        <Route path="auctions/:auctionId" element={<AuctionOverviewPage />} />
        <Route path="auctions/:auctionId/owners" element={<OwnersPage />} />
        <Route path="auctions/:auctionId/players" element={<PlayersPage />} />
        <Route path="auctions/:auctionId/players/:playerId" element={<PlayerPage />} />
        <Route path="auctions/:auctionId/combinations" element={<CombinationsPage />} />
        <Route path="auctions/:auctionId/watchlist" element={<WatchlistPage />} />
        <Route path="auctions/:auctionId/live" element={<LivePage />} />
        <Route path="auctions/:auctionId/squads" element={<SquadsPage />} />
        <Route path="auctions/:auctionId/pairs" element={<PairsPage />} />
        <Route path="auctions/:auctionId/registration" element={<RegistrationPage />} />
        <Route path="auctions/:auctionId/tshirts" element={<RequireStaff><TshirtsPage /></RequireStaff>} />
        <Route path="auctions/:auctionId/prizes" element={<PrizesPage />} />
        <Route path="auctions/:auctionId/reports" element={<ReportsPage />} />
        <Route path="auctions/:auctionId/purse" element={<PursePage />} />
        <Route path="auctions/:auctionId/settings" element={<RequireAdmin><SettingsPage /></RequireAdmin>} />
        <Route path="auctions/:auctionId/whatsapp" element={<RequireAdmin><WhatsAppPage /></RequireAdmin>} />
        <Route path="auctions/:auctionId/activity" element={<RequireAdmin><ActivityPage /></RequireAdmin>} />
        <Route path="users" element={<RequireAdmin><UsersPage /></RequireAdmin>} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  )
}
