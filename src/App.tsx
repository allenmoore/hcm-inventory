import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { useApp } from "./lib/auth";
import { Account } from "./pages/Account";
import { Feeds } from "./pages/Feeds";
import { ForgotPassword } from "./pages/ForgotPassword";
import { History } from "./pages/History";
import { Import } from "./pages/Import";
import { Inventory } from "./pages/Inventory";
import { ItemDetail } from "./pages/ItemDetail";
import { ItemForm } from "./pages/ItemForm";
import { Locations } from "./pages/Locations";
import { Login } from "./pages/Login";
import { Reports } from "./pages/Reports";
import { ResetPassword } from "./pages/ResetPassword";
import { Scan } from "./pages/Scan";
import { TwoFactor } from "./pages/TwoFactor";
import { Users } from "./pages/Users";
import { Vendors } from "./pages/Vendors";
import { SignOutIcon } from "./components/icons";

export function App() {
  const { session, profile, loading, isAdmin, canManage, twoFactor, recovering, signOut } = useApp();

  if (loading) return <div className="center">Loading…</div>;

  if (!session) {
    return (
      <Routes>
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="*" element={<Login />} />
      </Routes>
    );
  }

  // Two-factor first, even when arriving from a password-reset link
  if (twoFactor) return <TwoFactor key={twoFactor} mode={twoFactor} />;

  if (recovering) return <ResetPassword />;

  if (!profile || !profile.active) {
    return (
      <div className="auth-page">
        <div className="auth-card stack">
          <h1>Account unavailable</h1>
          <p>This account is deactivated or not set up yet. Contact an administrator.</p>
          <button onClick={signOut}><SignOutIcon />Sign out</button>
        </div>
      </div>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Inventory />} />
        <Route path="scan" element={<Scan />} />
        <Route path="items/new" element={canManage ? <ItemForm key="new" /> : <Navigate to="/" />} />
        <Route path="items/:id" element={<ItemDetail />} />
        <Route path="items/:id/edit" element={canManage ? <ItemForm /> : <Navigate to="/" />} />
        <Route path="history" element={<History />} />
        <Route path="reports" element={<Reports />} />
        <Route path="vendors" element={canManage ? <Vendors /> : <Navigate to="/" />} />
        <Route path="locations" element={isAdmin ? <Locations /> : <Navigate to="/" />} />
        <Route path="users" element={isAdmin ? <Users /> : <Navigate to="/" />} />
        <Route path="import" element={isAdmin ? <Import /> : <Navigate to="/" />} />
        <Route path="feeds" element={isAdmin ? <Feeds /> : <Navigate to="/" />} />
        <Route path="account" element={<Account />} />
        <Route path="reset-password" element={<ResetPassword />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
