import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, Link } from 'react-router-dom';
import { ShieldAlert, RefreshCw } from 'lucide-react';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toaster } from '@/components/ui/sonner';
import SessionRequestDialog from './components/SessionRequestDialog';
import { OfflineIndicator } from './components/OfflineIndicator';
import { KycRequiredGate } from './components/KycRequiredGate';
import { AccountVisitTracker } from './components/AccountVisitTracker';
import { hydrateOperatorSession } from './lib/operatorSession';
import Landing from './pages/Landing';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    const retryDelays = [250, 700];
    let lastError: unknown;
    for (let i = 0; i <= retryDelays.length; i++) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (i < retryDelays.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelays[i]));
        }
      }
    }
    throw lastError;
  });
}

const Auth = lazyWithRetry(() => import('./pages/Auth'));
const OperatorLogin = lazyWithRetry(() => import('./pages/operator/OperatorLogin'));
const Layout = lazyWithRetry(() => import('./components/Layout'));
const Dashboard = lazyWithRetry(() => import('./pages/Dashboard'));
const Wallet = lazyWithRetry(() => import('./pages/Wallet'));
const ExchangeMoney = lazyWithRetry(() => import('./pages/ExchangeMoney'));
const SendMoney = lazyWithRetry(() => import('./pages/SendMoney'));
const CashIn = lazyWithRetry(() => import('./pages/CashIn'));
const ExchangeRates = lazyWithRetry(() => import('./pages/ExchangeRates'));
const LiveRates = lazyWithRetry(() => import('./pages/LiveRates'));
const Messages = lazyWithRetry(() => import('./pages/Messages'));
const Notifications = lazyWithRetry(() => import('./pages/Notifications'));
const Profile = lazyWithRetry(() => import('./pages/Profile'));
const Settings = lazyWithRetry(() => import('./pages/Settings'));
const WaitingPage = lazyWithRetry(() => import('./pages/WaitingPage'));
const Recharge = lazyWithRetry(() => import('./pages/Recharge'));
const AddMoney = lazyWithRetry(() => import('./pages/AddMoney'));
const Appeal = lazyWithRetry(() => import('./pages/Appeal'));
const Referrals = lazyWithRetry(() => import('./pages/Referrals'));

const AdminLayout = lazyWithRetry(() => import('./pages/admin/AdminLayout'));
const AdminDashboard = lazyWithRetry(() => import('./pages/admin/AdminDashboard'));
const AdminDeposits = lazyWithRetry(() => import('./pages/admin/AdminDeposits'));
const AdminSendMoney = lazyWithRetry(() => import('./pages/admin/AdminSendMoney'));
const AdminWithdraw = lazyWithRetry(() => import('./pages/admin/AdminWithdraw'));
const AdminExchange = lazyWithRetry(() => import('./pages/admin/AdminExchange'));
const AdminRecharge = lazyWithRetry(() => import('./pages/admin/AdminRecharge'));
const AdminUsers = lazyWithRetry(() => import('./pages/admin/AdminUsers'));
const AdminVisitors = lazyWithRetry(() => import('./pages/admin/AdminVisitors'));
const AdminRates = lazyWithRetry(() => import('./pages/admin/AdminRates'));
const AdminNotifications = lazyWithRetry(() => import('./pages/admin/AdminNotifications'));
const AdminMessages = lazyWithRetry(() => import('./pages/admin/AdminMessages'));
const AdminDisputes = lazyWithRetry(() => import('./pages/admin/AdminDisputes'));
const AdminSettings = lazyWithRetry(() => import('./pages/admin/AdminSettings'));
const AdminSecurity = lazyWithRetry(() => import('./pages/admin/AdminSecurity'));
const AdminSubAdmins = lazyWithRetry(() => import('./pages/admin/AdminSubAdmins'));
const AdminSubAdminLogs = lazyWithRetry(() => import('./pages/admin/AdminSubAdminLogs'));
const AdminGuardian = lazyWithRetry(() => import('./pages/admin/AdminGuardian'));

// Operator Pages
const OperatorLayout = lazyWithRetry(() => import('./pages/operator/OperatorLayout'));
const OperatorDashboard = lazyWithRetry(() => import('./pages/operator/OperatorDashboard'));
const OperatorAddMoney = lazyWithRetry(() => import('./pages/operator/OperatorAddMoney'));
const OperatorExchange = lazyWithRetry(() => import('./pages/operator/OperatorExchange'));
const OperatorMessages = lazyWithRetry(() => import('./pages/operator/OperatorMessages'));
const OperatorHistory = lazyWithRetry(() => import('./pages/operator/OperatorHistory'));
const OperatorWallet = lazyWithRetry(() => import('./pages/operator/OperatorWallet'));
const OperatorProfile = lazyWithRetry(() => import('./pages/operator/OperatorProfile'));
const OperatorStatus = lazyWithRetry(() => import('./pages/operator/OperatorStatus'));

const RouteLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-950 flex-col gap-4">
    <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
  </div>
);

const ProtectedRoute = ({ children, adminOnly = false, operatorOnly = false }: { children: React.ReactNode, adminOnly?: boolean, operatorOnly?: boolean }) => {
  const { user, isAdmin, loading } = useAuth();
  const hydratedOp = hydrateOperatorSession();
  const operatorSession = hydratedOp?.id ? JSON.stringify(hydratedOp) : sessionStorage.getItem('operator_session');

  if (loading && !operatorSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 flex-col gap-4">
        <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-blue-500/50 text-[10px] font-bold uppercase tracking-widest animate-pulse">Securing Connection</p>
      </div>
    );
  }

  if (operatorOnly) {
    if (!operatorSession) return <Navigate to="/overview" replace />;
    return <>{children}</>;
  }

  if (!user) {
    return <Navigate to="/overview" />;
  }

  if (adminOnly && !isAdmin) {
    return <Navigate to="/overview" />;
  }

  return <>{children}</>;
};

const SystemMaintenanceGate = ({ children }: { children: React.ReactNode }) => {
  const { isAdmin } = useAuth();
  const location = useLocation();
  const [maintenance, setMaintenance] = React.useState<{
    active: boolean;
    reason: string;
  }>({ active: false, reason: '' });

  const checkStatus = React.useCallback(async () => {
    try {
      const res = await fetch('/api/system/status');
      if (!res.ok) return;
      const data = await res.json();
      setMaintenance({
        active: Boolean(data?.emergencyLockdown),
        reason: data?.lockdownReason || '',
      });
    } catch {
      // ignore transient network check errors
    }
  }, []);

  React.useEffect(() => {
    const startTimer = setTimeout(() => void checkStatus(), 250);
    const timer = setInterval(() => void checkStatus(), 30_000);
    return () => {
      clearTimeout(startTimer);
      clearInterval(timer);
    };
  }, [checkStatus]);

  const isAdminRoute =
    location.pathname.startsWith('/admin-dashboard') ||
    location.pathname.startsWith('/secure-admin-login-987');

  if (maintenance.active && !isAdmin && !isAdminRoute) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
        <div className="max-w-lg w-full bg-slate-900/90 border border-amber-500/30 rounded-3xl p-8 text-center space-y-5 shadow-2xl">
          <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
            <ShieldAlert className="w-8 h-8 text-amber-400" />
          </div>
          <h1 className="text-2xl font-display font-bold text-white">
            সিস্টেম নিরাপত্তাজনিত রক্ষণাবেক্ষণে আছে
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            {maintenance.reason ||
              'নিরাপত্তা ও ডাটা রক্ষণাবেক্ষণের জন্য TukTak Exchange সাময়িকভাবে বিরতিতে রয়েছে। আপনার অ্যাকাউন্ট তথ্য ও ব্যালেন্স সম্পূর্ণ নিরাপদ আছে।'}
          </p>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => void checkStatus()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-sm font-bold text-white transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              স্ট্যাটাস চেক করুন
            </button>
          </div>
          <div className="pt-2">
            <Link
              to="/secure-admin-login-987"
              className="text-xs text-slate-500 hover:text-slate-300 underline"
            >
              Admin Access
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

export default function App() {
  return (
    <ErrorBoundary>
      <Router>
        <AuthProvider>
          <div className="min-h-screen bg-slate-950 text-white selection:bg-blue-500/30">
            <SessionRequestDialog />
            <AccountVisitTracker />
            <OfflineIndicator />
            <SystemMaintenanceGate>
              <Suspense fallback={<RouteLoader />}>
                <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/overview" element={<Landing />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/secure-admin-login-987" element={<Auth defaultAdminMode={true} />} />
                <Route path="/live-rates" element={<LiveRates />} />
                
                <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/wallet" element={<KycRequiredGate><Wallet /></KycRequiredGate>} />
                  <Route path="/exchange" element={<KycRequiredGate><ExchangeMoney /></KycRequiredGate>} />
                  <Route path="/send" element={<KycRequiredGate><SendMoney /></KycRequiredGate>} />
                  <Route path="/cash-in" element={<KycRequiredGate><CashIn /></KycRequiredGate>} />
                  <Route path="/rates" element={<ExchangeRates />} />
                  <Route path="/messages" element={<Messages />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="/profile" element={<Profile />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/referrals" element={<KycRequiredGate><Referrals /></KycRequiredGate>} />
                  <Route path="/recharge" element={<KycRequiredGate><Recharge /></KycRequiredGate>} />
                  <Route path="/add-money" element={<KycRequiredGate><AddMoney /></KycRequiredGate>} />
                  <Route path="/appeal/:txId" element={<KycRequiredGate><Appeal /></KycRequiredGate>} />
                  <Route path="/waiting/:txId" element={<KycRequiredGate><WaitingPage /></KycRequiredGate>} />
                </Route>
                
                <Route path="/admin-dashboard" element={<ProtectedRoute adminOnly><AdminLayout /></ProtectedRoute>}>
                  <Route index element={<AdminDashboard />} />
                  <Route path="deposits" element={<AdminDeposits />} />
                  <Route path="send-money" element={<AdminSendMoney />} />
                  <Route path="exchange" element={<AdminExchange />} />
                  <Route path="withdraw" element={<AdminWithdraw />} />
                  <Route path="recharge" element={<AdminRecharge />} />
                  <Route path="sub-admins" element={<AdminSubAdmins />} />
                  <Route path="sub-admin-logs" element={<AdminSubAdminLogs />} />
                  <Route path="users" element={<AdminUsers />} />
                  <Route path="visitors" element={<AdminVisitors />} />
                  <Route path="rates" element={<AdminRates />} />
                  <Route path="notifications" element={<AdminNotifications />} />
                  <Route path="messages" element={<AdminMessages />} />
                  <Route path="disputes" element={<AdminDisputes />} />
                  <Route path="appeal/:txId" element={<Appeal />} />
                  <Route path="security" element={<AdminSecurity />} />
                  <Route path="guardian" element={<AdminGuardian />} />
                  <Route path="settings" element={<AdminSettings />} />
                </Route>

                {/* Operator Panel Routes */}
                <Route path="/secure-operator-portal-742" element={<OperatorLogin />} />
                <Route path="/operator/login" element={<Navigate to="/" replace />} />
                <Route path="/operator" element={<ProtectedRoute operatorOnly><OperatorLayout /></ProtectedRoute>}>
                  <Route index element={<Navigate to="/operator/dashboard" />} />
                  <Route path="dashboard" element={<OperatorDashboard />} />
                  <Route path="orders/add-money" element={<OperatorAddMoney type="add_money" />} />
                  <Route path="orders/cash-in" element={<OperatorAddMoney type="cash_in" />} />
                  <Route path="orders/exchange" element={<OperatorExchange mode="exchange" />} />
                  <Route path="orders/withdraw" element={<OperatorExchange mode="withdraw" />} />
                  <Route path="orders/recharge" element={<OperatorExchange mode="recharge" />} />
                  <Route path="messages" element={<OperatorMessages />} />
                  <Route path="history" element={<OperatorHistory />} />
                  <Route path="wallet" element={<OperatorWallet />} />
                  <Route path="appeal/:txId" element={<Appeal />} />
                  <Route path="profile" element={<OperatorProfile />} />
                  <Route path="status" element={<OperatorStatus />} />
                </Route>
                
                <Route path="*" element={<Navigate to="/" />} />
                </Routes>
              </Suspense>
            </SystemMaintenanceGate>
            <Toaster position="top-right" theme="dark" closeButton />
          </div>
        </AuthProvider>
      </Router>
    </ErrorBoundary>
  );
}
