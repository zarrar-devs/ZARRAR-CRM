import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import Layout from './components/Layout';
import ProtectedRoute, { AccessDenied } from './components/ProtectedRoute';
import { Spinner } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Clients from './pages/Clients';
import ClientDetail from './pages/ClientDetail';
import Closings from './pages/Closings';
import Performance from './pages/Performance';
import EmployeeProfile from './pages/EmployeeProfile';
import Finance from './pages/Finance';
import Expenses from './pages/Expenses';
import PendingPayments from './pages/PendingPayments';
import MaterialLibrary from './pages/MaterialLibrary';
import Team from './pages/Team';
import Reports from './pages/Reports';
import Settings from './pages/Settings';
import Tools from './pages/Tools';
import TeamChat from './pages/TeamChat';
import { NAV } from './lib/roles';

function LoginRoute() {
  const { user, role, loading } = useAuth();
  const location = useLocation();
  if (loading) return <Spinner label="Checking your session" />;
  if (user && !role) return <AccessDenied />;
  if (user) return <Navigate to={location.state?.from?.pathname || '/'} replace />;
  return <Login />;
}

function RoleGuard({ path, children }) {
  const { role } = useAuth();
  const item = NAV.find((entry) => entry.to === path);
  if (item && !item.roles.includes(role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
        <Route index element={<RoleGuard path="/"><Dashboard /></RoleGuard>} />
        <Route path="clients" element={<RoleGuard path="/clients"><Clients /></RoleGuard>} />
        <Route path="clients/:id" element={<RoleGuard path="/clients"><ClientDetail /></RoleGuard>} />
        <Route path="closings" element={<RoleGuard path="/closings"><Closings /></RoleGuard>} />
        <Route path="performance" element={<RoleGuard path="/performance"><Performance /></RoleGuard>} />
        <Route path="performance/:id" element={<RoleGuard path="/performance"><EmployeeProfile /></RoleGuard>} />
        <Route path="finance" element={<RoleGuard path="/finance"><Finance /></RoleGuard>} />
        <Route path="expenses" element={<RoleGuard path="/expenses"><Expenses /></RoleGuard>} />
        <Route path="pending-payments" element={<RoleGuard path="/pending-payments"><PendingPayments /></RoleGuard>} />
        <Route path="materials" element={<RoleGuard path="/materials"><MaterialLibrary /></RoleGuard>} />
        <Route path="team-chat" element={<RoleGuard path="/team-chat"><TeamChat /></RoleGuard>} />
        <Route path="tools" element={<Tools />} />
        <Route path="team" element={<RoleGuard path="/team"><Team /></RoleGuard>} />
        <Route path="reports" element={<RoleGuard path="/reports"><Reports /></RoleGuard>} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
