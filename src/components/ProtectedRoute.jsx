import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Spinner } from './ui';

function AccessDenied() {
  const { user, logout } = useAuth();
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-5 py-10 text-ink">
      <div className="card w-full max-w-md p-8 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-sunken text-muted">
          <span className="text-xl font-black">!</span>
        </div>
        <h1 className="mt-4 text-lg font-extrabold">CRM access not assigned</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          {user?.email ? `You are signed in as ${user.email}, but this account does not have an active CRM staff role.` : 'This account does not have an active CRM staff role.'}
          {' '}Ask an owner or admin to check your employee record.
        </p>
        <button type="button" className="btn btn-ghost mt-5" onClick={logout}>Sign out</button>
      </div>
    </div>
  );
}

export default function ProtectedRoute({ children }) {
  const { user, role, loading } = useAuth();
  const location = useLocation();

  if (loading) return <Spinner label="Checking your session" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (!role) return <AccessDenied />;
  return children;
}

export { AccessDenied };
