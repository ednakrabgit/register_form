import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Lock, Mail, User, Phone, CreditCard, ArrowRight, Eye, EyeOff, AlertCircle, CheckCircle2, ShieldCheck } from 'lucide-react';
import { ViriyahHotlineBadge, ViriyahSlogan } from '../../components/ViriyahBrandElements';

export default function Register() {
  const [formData, setFormData] = useState({
    email: '',
    password: '',
    confirmPassword: '',
    nationId: '',
    fullName: '',
    phone: '',
    acceptPdpa: false
  });

  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const { register } = useAuth();
  const navigate = useNavigate();

  // Validate Thai National ID Checksum
  const validateThaiID = (id) => {
    const cleanId = id.replace(/\D/g, '');
    if (cleanId.length !== 13) return false;
    let sum = 0;
    for (let i = 0; i < 12; i++) {
      sum += Number.parseInt(cleanId.charAt(i), 10) * (13 - i);
    }
    const checkDigit = (11 - (sum % 11)) % 10;
    return checkDigit === Number.parseInt(cleanId.charAt(12), 10);
  };

  const isIdValid = formData.nationId.replace(/\D/g, '').length === 13 && validateThaiID(formData.nationId);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (formData.password && formData.password !== formData.confirmPassword) {
      setError('รหัสผ่านและการยืนยันรหัสผ่านไม่ตรงกัน');
      return;
    }

    if (!validateThaiID(formData.nationId)) {
      setError('เลขประจำตัวประชาชน 13 หลักไม่ถูกต้องตามหลักการคำนวณของราชการ');
      return;
    }

    if (!formData.acceptPdpa) {
      setError('กรุณากดยินยอมข้อกำหนดการคุ้มครองข้อมูลส่วนบุคคล (PDPA)');
      return;
    }

    setLoading(true);

    try {
      await register({
        email: formData.email,
        password: formData.password,
        nationId: formData.nationId.replace(/\D/g, ''),
        fullName: formData.fullName,
        phone: formData.phone
      });

      // Navigate to registration form immediately
      void navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'สมัครสมาชิกไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen viriyah-pattern-gray flex flex-col justify-center py-10 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-lg">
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
          สมัครสมาชิกผู้เข้าอบรม (Applicant Sign Up)
        </h2>
        <p className="mt-1 text-center text-sm text-[#64748B]">
          สร้างบัญชีผู้ใช้งานเพื่อเริ่มกรอกฟอร์มลงทะเบียนและติดตามสถานะใบสมัคร
        </p>
      </div>

      <div className="mt-6 sm:mx-auto sm:w-full sm:max-w-lg">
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
            {/* Email */}
            <div>
              <label htmlFor="reg-email" className="block text-sm font-medium text-slate-700 mb-1">
                อีเมล (Email) <span className="text-red-500">*</span>
              </label>
              <div className="relative rounded-lg shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <Mail className="h-5 w-5" />
                </div>
                <input
                  id="reg-email"
                  type="email"
                  required
                  name="email"
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="name@example.com"
                  className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                />
              </div>
            </div>

            {/* National ID with Live Checksum */}
            <div>
              <div className="flex justify-between items-center mb-1">
                <label htmlFor="reg-nationId" className="block text-sm font-medium text-slate-700">
                  เลขประจำตัวประชาชน 13 หลัก <span className="text-red-500">*</span>
                </label>
                {formData.nationId && (
                  <span className={`text-xs flex items-center gap-1 font-medium ${isIdValid ? 'text-green-600' : 'text-red-500'}`}>
                    {isIdValid ? <><CheckCircle2 className="w-3.5 h-3.5" /> เลขบัตรถูกต้อง</> : 'เลขบัตรไม่ถูกต้อง'}
                  </span>
                )}
              </div>
              <div className="relative rounded-lg shadow-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                  <CreditCard className="h-5 w-5" />
                </div>
                <input
                  id="reg-nationId"
                  type="text"
                  required
                  maxLength={13}
                  name="nationId"
                  value={formData.nationId}
                  onChange={handleChange}
                  placeholder="กรอกเลขบัตรประชาชน 13 หลัก"
                  className={`block w-full pl-10 pr-3 py-2 border rounded-lg focus:ring-2 focus:ring-primary text-sm ${
                    formData.nationId.length === 13 
                      ? (isIdValid ? 'border-green-400 bg-green-50/20' : 'border-red-400 bg-red-50/20')
                      : 'border-slate-300'
                  }`}
                />
              </div>
            </div>

            {/* Full Name & Phone */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-fullName" className="block text-sm font-medium text-slate-700 mb-1">
                  ชื่อ-นามสกุล ภาษาไทย <span className="text-red-500">*</span>
                </label>
                <div className="relative rounded-lg shadow-sm">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <User className="h-5 w-5" />
                  </div>
                  <input
                    id="reg-fullName"
                    type="text"
                    required
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleChange}
                    placeholder="นายสมชาย ใจดี"
                    className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="reg-phone" className="block text-sm font-medium text-slate-700 mb-1">
                  เบอร์โทรศัพท์มือถือ <span className="text-red-500">*</span>
                </label>
                <div className="relative rounded-lg shadow-sm">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Phone className="h-5 w-5" />
                  </div>
                  <input
                    id="reg-phone"
                    type="tel"
                    required
                    maxLength={10}
                    name="phone"
                    value={formData.phone}
                    onChange={handleChange}
                    placeholder="0812345678"
                    className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                  />
                </div>
              </div>
            </div>

            {/* Passwords */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="reg-password" className="block text-sm font-medium text-slate-700 mb-1">
                  รหัสผ่าน (Password) <span className="text-xs font-normal text-slate-400">(เว้นว่างได้)</span>
                </label>
                <div className="relative rounded-lg shadow-sm">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="h-5 w-5" />
                  </div>
                  <input
                    id="reg-password"
                    type={showPassword ? "text" : "password"}
                    minLength={formData.password ? 5 : undefined}
                    name="password"
                    value={formData.password}
                    onChange={handleChange}
                    placeholder="เว้นว่าง = 5 หลักท้ายบัตร ปชช."
                    className="block w-full pl-10 pr-10 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="reg-confirmPassword" className="block text-sm font-medium text-slate-700 mb-1">
                  ยืนยันรหัสผ่าน {formData.password && <span className="text-red-500">*</span>}
                </label>
                <div className="relative rounded-lg shadow-sm">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <Lock className="h-5 w-5" />
                  </div>
                  <input
                    id="reg-confirmPassword"
                    type={showPassword ? "text" : "password"}
                    required={!!formData.password}
                    name="confirmPassword"
                    value={formData.confirmPassword}
                    onChange={handleChange}
                    placeholder="ยืนยันรหัสผ่าน (หากกำหนดเอง)"
                    className="block w-full pl-10 pr-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-primary text-sm"
                  />
                </div>
              </div>
            </div>
            <p className="text-xs text-slate-500 -mt-2">
              * หากไม่กำหนดรหัสผ่าน ระบบจะกำหนดเป็น <strong className="text-primary">เลข 5 หลักท้ายของรหัสบัตรประชาชน</strong> โดยอัตโนมัติ และสามารถใช้ได้ทั้งอีเมลหรือเลขบัตรประชาชนในการเข้าสู่ระบบ
            </p>

            {/* PDPA Consent Checkbox */}
            <div className="pt-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  name="acceptPdpa"
                  checked={formData.acceptPdpa}
                  onChange={handleChange}
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                />
                <span className="text-xs text-slate-600 leading-relaxed">
                  ข้าพเจ้ายินยอมให้บริษัท วิริยะประกันภัย จำกัด (มหาชน) จัดเก็บและประมวลผลข้อมูลส่วนบุคคลเพื่อการลงทะเบียนอบรมตาม พ.ร.บ. คุ้มครองข้อมูลส่วนบุคคล (PDPA)
                </span>
              </label>
            </div>

            <div className="pt-3">
              <button
                type="submit"
                disabled={loading || !isIdValid || !formData.acceptPdpa}
                className="w-full flex justify-center items-center gap-2 py-3 px-4 border border-transparent rounded-[10px] shadow-sm text-sm font-heading font-semibold text-white bg-[#0033A2] hover:bg-[#1434A2] focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#0033A2] transition-all disabled:opacity-50 cursor-pointer"
              >
                {loading ? 'กำลังสร้างบัญชี...' : 'ยืนยันการสมัครสมาชิก'}
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </div>
          </form>

          <div className="mt-6 border-t border-[#EAEDF2] pt-4 text-center">
            <p className="text-sm text-slate-600">
              มีบัญชีผู้ใช้งานอยู่แล้ว?{' '}
              <Link to="/login" className="font-semibold text-[#0033A2] hover:underline inline-flex items-center gap-1">
                เข้าสู่ระบบที่นี่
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
