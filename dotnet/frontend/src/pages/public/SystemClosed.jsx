import React from 'react';
import BroadcastBanner from '../../components/BroadcastBanner';
import { ViriyahHotlineBadge, ViriyahSlogan } from '../../components/ViriyahBrandElements';

export default function SystemClosed() {
  return (
    <div className="min-h-screen viriyah-pattern-gray flex flex-col justify-center items-center p-4 font-sarabun">
      <div className="bg-white rounded-[10px] shadow-[0_8px_28px_rgba(0,51,162,0.08)] border border-[#EAEDF2] max-w-md w-full text-center overflow-hidden animate-[fadeIn_0.5s]">
        <div className="h-1.5 bg-[#0033A2] flex">
          <div className="w-[82%] bg-[#0033A2]"></div>
          <div className="w-[18%] bg-[#FCAF17]"></div>
        </div>
        <div className="p-8">
          <div className="flex justify-center mb-5">
            <img src="/logo.jpg" alt="วิริยะประกันภัย" className="h-10 w-auto object-contain" />
          </div>
          <div className="text-[#0033A2] mb-3">
            <i className="fas fa-tools text-5xl"></i>
          </div>
          <h1 className="font-heading text-2xl font-bold text-[#0033A2] mb-2">ระบบปิดให้บริการชั่วคราว</h1>
          <p className="text-[#64748B] text-sm mb-6 leading-relaxed">
            ขออภัยในความไม่สะดวก ขณะนี้ระบบอยู่นอกช่วงเวลาให้บริการ หรือกำลังอยู่ระหว่างการปรับปรุง กรุณาทำรายการใหม่อีกครั้งในภายหลัง
          </p>
          <div className="bg-[#F6F7FA] border border-[#EAEDF2] rounded-[10px] p-4 text-sm text-[#64748B]">
            สอบถามข้อมูลเพิ่มเติม กรุณาติดต่อฝ่ายสนับสนุน หรือตัวแทน/นายหน้าที่ท่านสังกัด
          </div>
          <div className="mt-5 flex items-center justify-center gap-3">
            <ViriyahSlogan variant="blue" className="text-xs" />
            <ViriyahHotlineBadge size="sm" />
          </div>
        </div>
      </div>
      <BroadcastBanner audience="public" className="mt-6 max-w-lg w-full text-left" />
    </div>
  );
}
