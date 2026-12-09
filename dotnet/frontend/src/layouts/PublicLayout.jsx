import { Outlet, Link, useNavigate } from 'react-router-dom';
import { useRegistration } from '../context/RegistrationContext';
import { useAuth } from '../context/AuthContext';
import SystemClosed from '../pages/public/SystemClosed';
import { User, LogOut, FileText, CheckCircle2, LogIn, Globe } from 'lucide-react';
import { useState } from 'react';
import BroadcastBanner from '../components/BroadcastBanner';
import { ViriyahHotlineBadge, ViriyahSlogan } from '../components/ViriyahBrandElements';

export default function PublicLayout() {
  const { sysConfig } = useRegistration();
  const { user, isAuthenticated, logout } = useAuth();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const navigate = useNavigate();

  // Check system status
  let isSystemOpen = true;
  
  if (sysConfig) {
    if (sysConfig['SYSTEM_IS_ONLINE'] === 'false') {
      isSystemOpen = false;
    } else if (sysConfig['SYSTEM_OPEN_PERIODS']) {
      try {
        const periods = JSON.parse(sysConfig['SYSTEM_OPEN_PERIODS']);
        if (Array.isArray(periods) && periods.length > 0) {
          const now = new Date();
          let withinPeriod = false;
          
          for (const period of periods) {
            const openTime = period.open ? new Date(period.open) : null;
            const closeTime = period.close ? new Date(period.close) : null;
            
            if (openTime && closeTime) {
              if (now >= openTime && now <= closeTime) withinPeriod = true;
            } else if (openTime && !closeTime) {
              if (now >= openTime) withinPeriod = true;
            } else if (!openTime && closeTime) {
              if (now <= closeTime) withinPeriod = true;
            }
          }
          
          isSystemOpen = withinPeriod;
        }
      } catch (e) {
        console.error("Invalid SYSTEM_OPEN_PERIODS JSON", e);
      }
    }
  }

  if (!isSystemOpen) {
    return <SystemClosed />;
  }

  const handleLogout = () => {
    logout();
    void navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7FA]">
      {/* Official viriyah.co.th Inspired White Top Navigation Bar */}
      <nav className="sticky top-0 z-30 bg-white border-b border-[#EAEDF2]">
        <div className="max-w-[1160px] mx-auto px-4 sm:px-6 h-16 sm:h-[76px] flex items-center justify-between gap-4">
          {/* Brand Logo + Clearspace (CI pp.2-4) */}
          <Link to="/" className="flex items-center gap-3 shrink-0 py-1.5">
            <img src="/logo.jpg" alt="บริษัท วิริยะประกันภัย จำกัด (มหาชน)" className="h-9 sm:h-11 w-auto object-contain" />
            <div className="hidden md:flex flex-col border-l border-[#EAEDF2] pl-3">
              <span className="font-heading font-bold text-[#0033A2] text-base leading-tight">วิริยะประกันภัย</span>
              <span className="text-[11px] font-medium tracking-wider text-[#64748B]">THE VIRIYAH INSURANCE</span>
            </div>
          </Link>

          {/* Right Utility Strip: System Status, Slogan, 1557 Badge & Auth */}
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden lg:flex items-center gap-2 pr-3 border-r border-[#EAEDF2]">
              <ViriyahSlogan variant="blue" className="text-xs" />
            </div>

            <div className="hidden sm:block">
              <ViriyahHotlineBadge size="sm" />
            </div>

            {isAuthenticated ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-2 bg-[#F6F7FA] hover:bg-[#EAEDF2]/70 text-[#1E293B] border border-[#EAEDF2] px-3 py-1.5 rounded-[10px] transition-colors cursor-pointer"
                >
                  <span className="w-6 h-6 rounded-full bg-[#0033A2] text-white flex items-center justify-center shrink-0">
                    <User className="w-3.5 h-3.5" />
                  </span>
                  <span className="font-medium text-xs sm:text-sm max-w-[140px] truncate">{user?.fullName || user?.username}</span>
                  <span className="text-[10px] bg-[#FCAF17] text-[#0033A2] px-1.5 py-0.5 rounded font-bold">
                    {user?.role}
                  </span>
                </button>

                {dropdownOpen && (
                  <>
                    <button
                      type="button"
                      aria-label="ปิดเมนู"
                      className="fixed inset-0 z-40 bg-transparent border-0 cursor-default"
                      onClick={() => setDropdownOpen(false)}
                    />
                    <div 
                      className="absolute right-0 mt-2 w-52 bg-white rounded-[10px] shadow-xl py-2 z-50 text-slate-700 border border-[#EAEDF2] animate-in fade-in slide-in-from-top-2 duration-150"
                    >
                      <div className="px-4 py-2 border-b border-[#EAEDF2] text-xs">
                        <div className="font-bold text-slate-900">{user?.fullName || user?.username}</div>
                        <div className="text-slate-400 text-[11px] truncate">{user?.email || user?.username}</div>
                      </div>

                      <Link 
                        to="/my-registrations" 
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2 px-4 py-2 text-xs hover:bg-[#F6F7FA] text-slate-700"
                      >
                        <FileText className="w-4 h-4 text-[#0033A2]" />
                        ประวัติการสมัครของฉัน
                      </Link>

                      <Link 
                        to="/" 
                        onClick={() => setDropdownOpen(false)}
                        className="flex items-center gap-2 px-4 py-2 text-xs hover:bg-[#F6F7FA] text-slate-700"
                      >
                        <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                        แบบฟอร์มลงทะเบียน
                      </Link>

                      {['superadmin', 'admin', 'viewer', 'branch.manager'].includes(String(user?.role || '').toLowerCase()) && (
                        <Link 
                          to="/admin" 
                          onClick={() => setDropdownOpen(false)}
                          className="flex items-center gap-2 px-4 py-2 text-xs hover:bg-[#F6F7FA] text-[#0033A2] font-bold border-t border-[#EAEDF2]"
                        >
                          🛡️ ไปยังหน้าแอดมิน (Admin Portal)
                        </Link>
                      )}

                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2 px-4 py-2 text-xs text-red-600 hover:bg-red-50 text-left border-t border-[#EAEDF2] mt-1 cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        ออกจากระบบ
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div className="flex items-center">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-heading font-medium text-[#0033A2] hover:bg-[#F6F7FA] rounded-l-[10px] border border-[#EAEDF2] transition-colors"
                >
                  <LogIn className="w-3.5 h-3.5" /> เข้าสู่ระบบ
                </Link>
                <Link
                  to="/register"
                  className="inline-flex items-center px-3.5 py-2 text-xs sm:text-sm font-heading font-semibold bg-[#0033A2] hover:bg-[#1434A2] text-white rounded-r-[10px] border border-[#0033A2] transition-colors"
                >
                  สมัครสมาชิก
                </Link>
              </div>
            )}
          </div>
        </div>
      </nav>

      {/* Hero Band: Viriyah Blue (#0033A2) + Master Pattern (#005DB4) + 5% Gold Trim (#FCAF17) */}
      <header className="relative viriyah-pattern-blue text-white pt-9 pb-14 px-5 text-center border-b-4 border-[#FCAF17]">
        <div className="max-w-[1100px] mx-auto">
          <div className="inline-flex items-center gap-2 bg-white/10 border border-white/20 px-3 py-1 rounded-full text-xs text-white/95 mb-3">
            <span className="inline-block w-2 h-2 rounded-full bg-[#FCAF17]"></span>
            <span>ระบบลงทะเบียนและบริการข้อมูลผู้เข้าอบรมออนไลน์</span>
          </div>
          <h1 className="font-heading text-2xl sm:text-[32px] font-semibold tracking-tight text-white mb-1.5">
            ลงทะเบียนอบรมวิริยะประกันภัย
          </h1>
          <p className="text-sm sm:text-base text-white/90 font-light">
            ฟอร์มลงทะเบียนตัวแทนและนายหน้าประกันวินาศภัย (ระบบออนไลน์)
          </p>
        </div>
      </header>
      
      <main className="flex-1 px-4 sm:px-6">
        <div className="max-w-[1100px] mx-auto -mt-8 mb-12 bg-white p-5 sm:p-8 md:p-10 rounded-[10px] border border-[#EAEDF2] shadow-[0_8px_28px_rgba(0,51,162,0.06)] relative z-10">
          <BroadcastBanner
            audience={isAuthenticated && String(user?.role || '').toLowerCase() === 'applicant' ? 'applicant' : 'public'}
            className="mb-6"
          />
          <Outlet />
        </div>
      </main>

      {/* Official Viriyah Corporate Blue Footer (CI p.20 & viriyah.co.th) */}
      <footer className="viriyah-pattern-blue text-white border-t-4 border-[#FCAF17]">
        <div className="max-w-[1160px] mx-auto px-5 py-8 flex flex-col md:flex-row items-center md:items-start justify-between gap-6 text-sm">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 text-center sm:text-left">
            <div className="bg-white rounded-[8px] px-3 py-2 shrink-0">
              <img src="/logo.jpg" alt="Viriyah Insurance" className="h-9 w-auto object-contain" />
            </div>
            <div>
              <h3 className="font-heading text-[#FCAF17] font-semibold text-base mb-1">
                บริษัท วิริยะประกันภัย จำกัด (มหาชน)
              </h3>
              <p className="text-white/90 text-xs sm:text-[13px] leading-relaxed">
                เลขที่ 121/28, 121/65 อาคารอาร์ เอส ทาวเวอร์ ถนนรัชดาภิเษก แขวงดินแดง เขตดินแดง กรุงเทพฯ 10400
              </p>
              <p className="text-white/80 text-xs mt-1">
                โทร. 0 2129 8888 &nbsp;|&nbsp;{' '}
                <a
                  href="https://www.viriyah.co.th"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[#FCAF17] hover:underline font-medium"
                >
                  <Globe className="w-3 h-3" /> www.viriyah.co.th
                </a>
              </p>
            </div>
          </div>

          <div className="flex flex-col items-center md:items-end gap-2.5 shrink-0">
            <div className="flex items-center gap-3">
              <ViriyahSlogan variant="white" className="text-sm" />
              <ViriyahHotlineBadge size="sm" />
            </div>
            <p className="text-white/70 text-xs">
              &copy; {new Date().getFullYear()} The Viriyah Insurance Public Company Limited. All rights reserved.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}

