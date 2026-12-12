import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { Button, Field, Input } from '../components/ui';

export default function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await login(email.trim(), password);
    } catch (err) {
      setError(err.code === 401 ? 'Incorrect email or password.' : err.code === 429 ? 'Too many attempts. Wait a minute and try again.' : err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <div className="hidden flex-col justify-between bg-side p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-md bg-[#F4B942] font-black text-[#0E1A2B]">Z</div>
          <span className="text-lg font-extrabold tracking-wide">ZARRAR</span>
        </div>
        <div>
          <p className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">Every client, closing and payment in one place.</p>
          <p className="mt-4 max-w-md text-white/60">Revenue is counted only from payments actually received. Contract value, outstanding balance and recurring revenue are always kept separate.</p>
        </div>
        <p className="text-xs text-white/40">Internal system. Authorised team members only.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className="w-full max-w-sm space-y-4">
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight">Sign in</h1>
            <p className="mt-1 text-sm text-muted">Use the account your owner or admin created for you.</p>
          </div>
          <Field label="Email"><Input type="email" autoComplete="username" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <div>
            <label htmlFor="login-password" className="mb-1 block text-xs font-semibold text-muted">Password</label>
            <div className="relative">
              <input id="login-password" type={show ? 'text' : 'password'} className="input pr-11" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
              <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? 'Hide password' : 'Show password'} className="absolute right-2 top-1.5 rounded p-1.5 text-muted hover:bg-sunken hover:text-ink">
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          {error && <p className="rounded-md border border-bad/40 bg-bad/10 p-2.5 text-sm text-bad" role="alert">{error}</p>}
          <Button type="submit" loading={busy} className="w-full">Sign in</Button>
        </form>
      </div>
    </div>
  );
}
