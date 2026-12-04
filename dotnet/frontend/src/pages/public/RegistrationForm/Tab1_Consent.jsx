import Button from '../../../components/Button';
import { useRegistration } from '../../../context/RegistrationContext';

export default function Tab1Consent() {
  const { nextStep, formData, updateData, sysConfig, consentMeta } = useRegistration();

  const currentVersion = consentMeta?.currentConsentVersion || sysConfig?.PDPA_CONSENT_VERSION || 'v1.0';
  const agreedVersion = consentMeta?.agreedConsentVersion;
  const requiresReconsent = Boolean(agreedVersion && consentMeta?.requiresReconsent);
  const alreadyAgreedCurrent = Boolean(agreedVersion && !requiresReconsent);
  const policySummary = (sysConfig?.PDPA_POLICY_SUMMARY || '').trim();

  return (
    <div className="animate-[fadeIn_0.5s]">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-6 border-b-2 border-border pb-3">
        <h2 className="text-2xl font-semibold text-primary flex items-center gap-3">
          <i className="fa-solid fa-file-contract"></i> 1. นโยบายความเป็นส่วนตัว (PDPA)
        </h2>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-blue-50 text-primary border border-blue-200 text-xs font-bold">
          <i className="fas fa-shield-alt"></i> เวอร์ชันนโยบาย: {currentVersion}
        </span>
      </div>

      {/* Automatic Re-Consent Alert when policy version changed */}
      {requiresReconsent && (
        <div className="mb-5 p-4 rounded-lg bg-amber-50 border border-amber-300 text-amber-950 text-sm space-y-1.5 shadow-2xs">
          <div className="font-bold flex items-center gap-2 text-amber-900">
            <i className="fas fa-exclamation-triangle text-amber-600"></i>
            <span>แจ้งปรับปรุงนโยบายคุ้มครองข้อมูลส่วนบุคคล (กรุณาให้ความยินยอมใหม่)</span>
          </div>
          <p className="text-xs leading-relaxed">
            บริษัทได้ปรับปรุงนโยบาย PDPA เป็นเวอร์ชัน <strong>{currentVersion}</strong> (เดิมท่านเคยให้ความยินยอมไว้ในเวอร์ชัน <strong>{agreedVersion}</strong>)
            กรุณาอ่านรายละเอียดและกดยินยอมใหม่อีกครั้งเพื่อดำเนินการต่อ
          </p>
          {policySummary && (
            <div className="mt-2 p-2.5 bg-white/80 border border-amber-200 rounded text-xs text-slate-700">
              <strong>สรุปสาระสำคัญที่ปรับปรุง:</strong> {policySummary}
            </div>
          )}
        </div>
      )}

      {/* Already accepted current version banner */}
      {alreadyAgreedCurrent && (
        <div className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <i className="fas fa-check-circle text-emerald-600 text-sm"></i>
            <span>
              ท่านเคยให้ความยินยอมนโยบาย PDPA เวอร์ชันปัจจุบัน (<strong>{agreedVersion}</strong>) เรียบร้อยแล้ว
              {consentMeta?.consentAcceptedAt && (
                <> เมื่อวันที่ {new Date(consentMeta.consentAcceptedAt).toLocaleDateString('th-TH')}</>
              )}
            </span>
          </div>
        </div>
      )}

      <div className="mb-6">
        <span className="block mb-2 font-medium text-textMain">คำประกาศความเป็นส่วนตัว (Privacy Notice)</span>
        <div className="bg-white p-5 rounded-lg border border-border text-sm text-textMuted leading-relaxed">
          <p className="font-bold text-black">เรียน ผู้เข้าอบรมทุกท่าน</p>
          <br/>
          <p>ศูนย์ฝึกอบรมและพัฒนานักประกันภัย บมจ.วิริยะประกันภัย ใคร่แจ้งให้ท่านทราบว่าท่านจำเป็นต้องตรวจสอบประวัติการอบรมของท่านผ่านระบบ e-Licensing ของสำนักงาน คปภ. ก่อนดำเนินการในขั้นตอนต่อไป</p>
          <p className="mt-2">การลงทะเบียนเพื่อเข้ารับการอบรมในปี 2569 โดยขอให้กรอกประวัติการอบรมที่ละเอียด ถูกต้อง และข้อมูลอื่น ๆ ซึ่งอาจรวมถึงข้อมูลส่วนบุคคลบางประเภทที่มีความอ่อนไหว (Sensitive Personal Data) อย่างไรก็ตาม ศูนย์ฝึกอบรมฯ ขอให้ท่านมั่นใจว่า ข้อมูลทั้งหมดจะถูกจัดเก็บ ใช้ด้วยความระมัดระวัง และคำนึงถึงความปลอดภัยสูงสุด ภายใต้นโยบายคุ้มครองข้อมูลส่วนบุคคล (PDPA) และจะไม่เปิดเผยต่อบุคคลภายนอกคามนโยบายการกำกับดูแลข้อมูลฯ ของบริษัทฯ</p>
          <br/>
          <p>การลงทะเบียนครั้งนี้ ขอให้ท่านกรอกข้อมูลด้วยความถูกต้อง การให้ข้อมูลที่คลาดเคลื่อนหรือไม่ถูกต้องจะส่งผลให้ระบบของ สำนักงาน คปภ. ปฏิเสธข้อมูลของท่าน และทำให้ท่านเสียประโยชน์</p>
          <br/>
          <p>ท่านที่ดำเนินการตามขั้นตอนที่ครบถ้วนตามที่แจ้งด้านล่าง จะได้รับการจัดสรรที่นั่งสำหรับการอบรมตามวันและเวลา ของการบันทึกในระบบ</p>
          <br/>
          <p className="font-bold text-black">*** ท่านที่ดำเนินการเรียบร้อยภายในเวลาที่กำหนดเท่านั้น จึงจะได้รับการจัดสรรที่นั่งอบรมให้ในปี 2569 ***</p>
          <br/>
          <p>หากท่านมีข้อสงสัยหรือต้องการสอบถามเพิ่มเติม กรุณาติดต่อ ผ่าน Line Official Account : @viriyahiptc หรือ <a href="https://lin.ee/4k6FJ6g" target="_blank" rel="noreferrer" className="text-primary underline">https://lin.ee/4k6FJ6g</a></p>
          <br/>
          <p>ศูนย์ฝึกอบรมฯ ยินดีให้คำแนะนำและอำนวยความสะดวกแก่ท่านในทุกขั้นตอน และขอขอบพระคุณเป็นอย่างสูงในความร่วมมือและความไว้วางใจที่มีต่อ ศูนย์ฝึกอบรมและพัฒนานักประกันภัย บมจ.วิริยะประกันภัย โดยเสมอมา</p>
          <br/>
          <p>ขอแสดงความนับถือ</p>
          <p className="mt-2">ศูนย์ฝึกอบรมและพัฒนานักประกันภัย<br/>บมจ.วิริยะประกันภัย</p>
        </div>
      </div>

      <div className="mb-6">
        <span className="block mb-2 font-medium text-textMain">
          รับทราบ <span className="text-red-500 font-bold">*</span>
        </span>
        <label 
          className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
            formData.pdpaConsent 
              ? 'border-primary bg-primary/5 ring-1 ring-primary' 
              : 'border-border bg-white hover:bg-gray-50'
          }`}
        >
          <input 
            type="checkbox" 
            className="w-5 h-5 accent-primary cursor-pointer rounded-full"
            checked={Boolean(formData.pdpaConsent)}
            onChange={(e) => updateData({ pdpaConsent: e.target.checked, consentVersion: currentVersion })}
          />
          <span className="text-textMain">
            ข้าพเจ้าได้อ่านและรับทราบนโยบายคุ้มครองข้อมูลส่วนบุคคล (เวอร์ชัน {currentVersion})
          </span>
        </label>
      </div>

      <div className="flex justify-end mt-10 pt-5 border-t border-border">
        <Button 
          onClick={nextStep} 
          disabled={!formData.pdpaConsent}
          className={!formData.pdpaConsent ? 'opacity-50 cursor-not-allowed' : ''}
        >
          ถัดไป <i className="fas fa-arrow-right ml-2"></i>
        </Button>
      </div>
    </div>
  );
}
