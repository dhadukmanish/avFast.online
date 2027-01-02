import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAuth, type Session } from '@/lib/store';
import { AppLayout } from '@/components/Layout';
import { Loading, Toasts } from '@/components/ui';
import Login from '@/pages/Login';
import Dashboard from '@/pages/Dashboard';
import Workers from '@/pages/Workers';
import WorkerForm from '@/pages/WorkerForm';
import WorkerView from '@/pages/WorkerView';
import PoliceForm from '@/pages/PoliceForm';
import Police from '@/pages/Police';
import Attendance, { TimesheetPage } from '@/pages/Attendance';
import Punch from '@/pages/Punch';
import Payouts, { Statement } from '@/pages/Payouts';
import Ledger from '@/pages/Ledger';
import PaymentHistory from '@/pages/PaymentHistory';
import DepartRegister from '@/pages/DepartRegister';
import Hisab from '@/pages/Hisab';
import Diary from '@/pages/Diary';
import Depart from '@/pages/Depart';
import SpotRegister from '@/pages/SpotRegister';
import Agencies from '@/pages/Agencies';
import Board from '@/pages/Board';
import Sites from '@/pages/Sites';
import Masters from '@/pages/Masters';
import Devices from '@/pages/Devices';
import Users from '@/pages/Users';
import Settings, { Account } from '@/pages/Settings';

function Guard({ children }: { children: JSX.Element }) {
  const { token, session, setSession, logout } = useAuth();
  const loc = useLocation();
  useEffect(() => {
    if (token && !session) api.get<Session>('/api/auth/me').then(setSession).catch(() => logout());
  }, [token, session, setSession, logout]);
  if (!token) return <Navigate to="/login" state={{ from: loc.pathname }} replace />;
  if (!session) return <Loading />;
  return children;
}
function AdminOnly({ children }: { children: JSX.Element }) {
  const role = useAuth((s) => s.session?.user.role);
  // Custom users: the layout checks the page against their permissions.
  return role === 'admin' || role === 'custom' ? children : <Navigate to="/" replace />;
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/workers/:id/police-form" element={<Guard><PoliceForm /></Guard>} />
        <Route path="/police/print" element={<Guard><PoliceForm /></Guard>} />
        <Route element={<Guard><AppLayout /></Guard>}>
          <Route index element={<Dashboard />} />
          <Route path="punch" element={<Punch />} />
          <Route path="attendance" element={<Attendance />} />
          <Route path="board" element={<Board />} />
          <Route path="workers" element={<Workers />} />
          <Route path="workers/new" element={<WorkerForm />} />
          <Route path="workers/spot" element={<SpotRegister />} />
          <Route path="workers/:id/edit" element={<WorkerForm />} />
          <Route path="workers/:id" element={<WorkerView />} />
          <Route path="police" element={<Police />} />
          <Route path="payouts" element={<AdminOnly><Payouts /></AdminOnly>} />
          <Route path="payouts/statement" element={<AdminOnly><Statement /></AdminOnly>} />
          <Route path="ledger" element={<AdminOnly><Ledger /></AdminOnly>} />
          <Route path="payment-history" element={<AdminOnly><PaymentHistory /></AdminOnly>} />
          <Route path="hisab" element={<AdminOnly><Hisab /></AdminOnly>} />
          <Route path="diary" element={<Diary />} />
          <Route path="timesheet" element={<TimesheetPage />} />
          <Route path="depart" element={<AdminOnly><Depart /></AdminOnly>} />
          <Route path="depart-register" element={<AdminOnly><DepartRegister /></AdminOnly>} />
          <Route path="agencies" element={<Agencies />} />
          <Route path="sites" element={<Sites />} />
          <Route path="masters" element={<Masters />} />
          <Route path="devices" element={<AdminOnly><Devices /></AdminOnly>} />
          <Route path="users" element={<AdminOnly><Users /></AdminOnly>} />
          <Route path="settings" element={<AdminOnly><Settings /></AdminOnly>} />
          <Route path="account" element={<Account />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
      <Toasts />
    </>
  );
}
