import { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lock, User, ArrowRight, Eye, EyeOff, AlertCircle } from 'lucide-react';
import BroadcastBanner from '../../components/BroadcastBanner';
import { ViriyahHotlineBadge, ViriyahSlogan } from '../../components/ViriyahBrandElements';

export default function Login() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from?.pathname || null;
  const isAdminLogin = location.pathname.startsWith('/admin');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const user = await login(username, password);
      
      if (from && from !== '/login' && from !== '/admin/login') {
        void navigate(from, { replace: true });
      } else if (isAdminLogin) {
        if (user?.role === 'Applicant') {
          void navigate('/admin/trainees', { replace: true });
        } else {
          void navigate('/admin', { replace: true });
        }
      } else {
        if (user?.role && user.role !== 'Applicant') {
          void navigate('/admin', { replace: true });
        } else {
          void navigate('/', { replace: true });
        }
      }
    } catch (err) {
      setError(err.message || 'เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setLoading(false);
    }
  };


  return (
    <div className="min-h-screen viriyah-pattern-gray flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="flex justify-center mb-5">
          <div className="bg-white px-5 py-3 rounded-[10px] shadow-sm border border-[#EAEDF2] flex items-center gap-3.5">
            <img src="/logo.jpg" alt="วิริยะประกันภัย" className="h-10 w-auto object-contain" />
            <div className="border-l border-[#EAEDF2] pl-3.5">
              <div className="font-heading font-bold text-[#0033A2] text-base leading-tight">วิริยะประกันภัย</div>
              <div className="text-[11px] tracking-wider text-[#64748B] font-medium">THE VIRIYAH INSURANCE</div>
            </div>
          </div>
        </div>
        <h2 className="font-heading text-center text-2xl font-bold tracking-tight text-[#0033A2]">
          {isAdminLogin ? 'เข้าสู่ระบบจัดการ (Admin Login)' : 'เข้าสู่ระบบ (Sign In)'}
        </h2>
        <p className="mt-1 text-center text-sm text-[#64748B]">
          {isAdminLogin 
            ? 'เข้าสู่ระบบสำหรับเจ้าหน้าที่และผู้สมัครเพื่อจัดการข้อมูล' 
            : 'กรุณาเข้าสู่ระบบด้วยอีเมล หรือรหัสบัตรประชาชนเพื่อเริ่มทำรายการ'}
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-xl px-4 sm:px-0">
        <BroadcastBanner audience="public" className="mb-5" />
      </div>

      <div className="mt-2 sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white rounded-[10px] shadow-[0_8px_28px_rgba(0,51,162,0.08)] border border-[#EAEDF2] overflow-hidden">
          <div className="h-1.5 bg-[#0033A2] flex">
            <div className="w-[82%] bg-[#0033A2]"></div>
            <div className="w-[18%] bg-[#FCAF17]"></div>
          </div>
          <div className="py-8 px-6 sm:px-10">
          {error && (
            <div className="mb-4 bg-red-50 border-l-4 border-red-500 p-3 rounded-r-lg flex items-center gap-2 text-sm text-red-700">
              <AlertCircle className="w-5 h-5 flex-shrink-0 text-red-500" />
              <span>{error}</span>
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            <div>
              <label htmlFor="login-username" className="block text-sm font-medium text-slate-700 mb-1">
                อีเมล หรือ รหัสบัตรประชาชน (Email / Citizen ID)
              </label>
              <div className="relative rounded-lg shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <User className="h-5 w-5" />
                </div>
                <input
                  id="login-username"
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="เช่น user@email.com หรือ เลขบัตร ปชช. 13 หลัก"
                  className="block w-full pl-10 pr-3 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                />
              </div>
            </div>

            <div>
              <label htmlFor="login-password" className="block text-sm font-medium text-slate-700 mb-1">
                รหัสผ่าน (Password)
              </label>
              <div className="relative rounded-lg shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Lock className="h-5 w-5" />
                </div>
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="กรอกรหัสผ่าน"
                  className="block w-full pl-10 pr-10 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                * สำหรับผู้เข้าอบรม: รหัสผ่านเริ่มต้นคือ <span className="font-semibold text-primary">เลขบัตรประชาชน 5 หลักสุดท้าย</span>
              </p>
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={loading}
                className="w-full flex justify-center items-center gap-2 py-3 px-4 border border-transparent rounded-[10px] shadow-sm text-sm font-heading font-semibold text-white bg-[#0033A2] hover:bg-[#1434A2] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#0033A2] transition-all disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          </form>

          <div className="mt-6 border-t border-[#EAEDF2] pt-4 text-center">
            <p className="text-sm text-slate-600">
              ยังไม่มีบัญชีผู้สมัครเข้าอบรม?{' '}
              <Link to="/register" className="font-semibold text-[#0033A2] hover:underline inline-flex items-center gap-1">
                สมัครสมาชิกที่นี่
              </Link>
            </p>
          </div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-center gap-3">
          <ViriyahSlogan variant="blue" className="text-xs" />
          <ViriyahHotlineBadge size="sm" />
        </div>
      </div>
    </div>
  );
}
