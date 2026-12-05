import React, { Suspense, lazy } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Toaster } from '@/components/ui/sonner';
import SplashScreen from './components/SplashScreen';
import SessionRequestDialog from './components/SessionRequestDialog';
import './lib/i18n';

import { AnimatePresence } from 'framer-motion';
import Landing from './pages/Landing';
import Auth from './pages/Auth';

const Layout = lazy(() => import('./components/Layout'));
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Wallet = lazy(() => import('./pages/Wallet'));
const ExchangeMoney = lazy(() => import('./pages/ExchangeMoney'));
const SendMoney = lazy(() => import('./pages/SendMoney'));
const CashIn = lazy(() => import('./pages/CashIn'));
const ExchangeRates = lazy(() => import('./pages/ExchangeRates'));
const LiveRates = lazy(() => import('./pages/LiveRates'));
const Messages = lazy(() => import('./pages/Messages'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Profile = lazy(() => import('./pages/Profile'));
const Settings = lazy(() => import('./pages/Settings'));
const WaitingPage = lazy(() => import('./pages/WaitingPage'));
const Recharge = lazy(() => import('./pages/Recharge'));
const AddMoney = lazy(() => import('./pages/AddMoney'));
const Appeal = lazy(() => import('./pages/Appeal'));

const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const AdminDeposits = lazy(() => import('./pages/admin/AdminDeposits'));
const AdminSendMoney = lazy(() => import('./pages/admin/AdminSendMoney'));
const AdminWithdraw = lazy(() => import('./pages/admin/AdminWithdraw'));
const AdminExchange = lazy(() => import('./pages/admin/AdminExchange'));
const AdminRecharge = lazy(() => import('./pages/admin/AdminRecharge'));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers'));
const AdminRates = lazy(() => import('./pages/admin/AdminRates'));
const AdminNotifications = lazy(() => import('./pages/admin/AdminNotifications'));
const AdminMessages = lazy(() => import('./pages/admin/AdminMessages'));
const AdminDisputes = lazy(() => import('./pages/admin/AdminDisputes'));
const AdminSettings = lazy(() => import('./pages/admin/AdminSettings'));
const AdminSubAdmins = lazy(() => import('./pages/admin/AdminSubAdmins'));
const AdminSubAdminLogs = lazy(() => import('./pages/admin/AdminSubAdminLogs'));

// Operator Pages
const OperatorLogin = lazy(() => import('./pages/operator/OperatorLogin'));
const OperatorLayout = lazy(() => import('./pages/operator/OperatorLayout'));
const OperatorDashboard = lazy(() => import('./pages/operator/OperatorDashboard'));
const OperatorAddMoney = lazy(() => import('./pages/operator/OperatorAddMoney'));
const OperatorExchange = lazy(() => import('./pages/operator/OperatorExchange'));
const OperatorMessages = lazy(() => import('./pages/operator/OperatorMessages'));
const OperatorHistory = lazy(() => import('./pages/operator/OperatorHistory'));
const OperatorWallet = lazy(() => import('./pages/operator/OperatorWallet'));
const OperatorProfile = lazy(() => import('./pages/operator/OperatorProfile'));
const OperatorStatus = lazy(() => import('./pages/operator/OperatorStatus'));

const RouteLoader = () => (
  <div className="min-h-screen flex items-center justify-center bg-slate-950 flex-col gap-4">
    <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
  </div>
);

const ProtectedRoute = ({ children, adminOnly = false, operatorOnly = false }: { children: React.ReactNode, adminOnly?: boolean, operatorOnly?: boolean }) => {
  const { user, isAdmin, loading } = useAuth();
  const operatorSession = sessionStorage.getItem('operator_session');

  if (loading && !operatorSession) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 flex-col gap-4">
        <div className="w-12 h-12 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
        <p className="text-blue-500/50 text-[10px] font-bold uppercase tracking-widest animate-pulse">Securing Connection</p>
      </div>
    );
  }

  if (operatorOnly) {
    if (!operatorSession) return <Navigate to="/operator/login" />;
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

export default function App() {
  const [showSplash, setShowSplash] = React.useState(true);

  React.useEffect(() => {
    const timer = setTimeout(() => {
      setShowSplash(false);
    }, 400); // Faster splash to reduce "black screen" feel
    return () => clearTimeout(timer);
  }, []);

  return (
    <ErrorBoundary>
      <Router>
        <AuthProvider>
          <div className="min-h-screen bg-slate-950 text-white selection:bg-blue-500/30">
            <AnimatePresence>
              {showSplash && <SplashScreen />}
            </AnimatePresence>
            <SessionRequestDialog />
            <Suspense fallback={<RouteLoader />}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/overview" element={<Landing />} />
                <Route path="/auth" element={<Auth />} />
                <Route path="/secure-admin-login-987" element={<Auth defaultAdminMode={true} />} />
                <Route path="/live-rates" element={<LiveRates />} />
                
                <Route element={<ProtectedRoute><Layout /></ProtectedRoute>}>
                  <Route path="/dashboard" element={<Dashboard />} />
                  <Route path="/wallet" element={<Wallet />} />
                  <Route path="/exchange" element={<ExchangeMoney />} />
                  <Route path="/send" element={<SendMoney />} />
                  <Route path="/cash-in" element={<CashIn />} />
                  <Route path="/rates" element={<ExchangeRates />} />
                  <Route path="/messages" element={<Messages />} />
                  <Route path="/notifications" element={<Notifications />} />
                  <Route path="/profile" element={<Profile />} />
                  <Route path="/settings" element={<Settings />} />
                  <Route path="/recharge" element={<Recharge />} />
                  <Route path="/add-money" element={<AddMoney />} />
                  <Route path="/appeal/:txId" element={<Appeal />} />
                  <Route path="/waiting/:txId" element={<WaitingPage />} />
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
                  <Route path="rates" element={<AdminRates />} />
                  <Route path="notifications" element={<AdminNotifications />} />
                  <Route path="messages" element={<AdminMessages />} />
                  <Route path="disputes" element={<AdminDisputes />} />
                  <Route path="appeal/:txId" element={<Appeal />} />
                  <Route path="settings" element={<AdminSettings />} />
                </Route>

                {/* Operator Panel Routes */}
                <Route path="/operator/login" element={<OperatorLogin />} />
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
            <Toaster position="top-right" theme="dark" closeButton />
          </div>
        </AuthProvider>
      </Router>
    </ErrorBoundary>
  );
}
