import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Navbar from './Navbar';
import Sidebar from './Sidebar';
import BottomNav from './BottomNav';
import CountryOnboardingModal from './CountryOnboardingModal';
import dashboardBg from '@/assets/images/dashboard_fintech_bg_1797662003075.jpg';

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#030714] text-slate-50 flex flex-col overflow-x-hidden relative">
      {/* Ambient architectural fintech backdrop */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <img
          src={dashboardBg}
          alt=""
          decoding="async"
          fetchPriority="low"
          className="w-full h-full object-cover opacity-55 scale-105"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-[#030714]/70 via-[#030714]/75 to-[#030714]/95" />
      </div>

      <div className="relative z-10 flex flex-col min-h-screen">
        <CountryOnboardingModal />
        <Navbar onMenuClick={() => setSidebarOpen(!sidebarOpen)} />
        <div className="flex flex-1 overflow-hidden relative">
          <Sidebar 
            isOpen={sidebarOpen} 
            onClose={() => setSidebarOpen(false)}
            className={sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"} 
          />
          
          {/* Overlay for mobile sidebar */}
          {sidebarOpen && (
            <div 
              className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden"
              onClick={() => setSidebarOpen(false)}
            />
          )}

          <main className="flex-1 overflow-y-auto p-4 lg:p-8 pb-32 lg:pb-8">
            <div className="max-w-7xl mx-auto">
              <Outlet />
            </div>
          </main>
        </div>
        <BottomNav />
      </div>
    </div>
  );
}
