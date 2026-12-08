import { API_BASE_URL, API_ORIGIN } from '../../../config/api';
import { useState, useEffect } from 'react';
import { useRegistration } from '../../../context/RegistrationContext';
import Button from '../../../components/Button';
import Select from '../../../components/Select';
import TrainingHours5ySummary from '../../../components/TrainingHours5ySummary';

export default function Tab5Course() {
  const { nextStep, prevStep, formData, updateData, sysConfig } = useRegistration();
  const [errors, setErrors] = useState({});

  const parsedAdvanceDays = Number.parseInt(sysConfig?.RENEW_COURSE_EXPIRY_DAYS_ADVANCE ?? '30', 10);
  const advanceDays = Number.isNaN(parsedAdvanceDays) ? 30 : Math.max(0, parsedAdvanceDays);

  const formatThaiDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('th-TH', { year: 'numeric', month: 'short', day: 'numeric' });
  };

  const handleCheckboxChange = (name, value, isChecked) => {
    const currentArray = formData[name] || [];
    let newArray;
    if (isChecked) {
      newArray = [...currentArray, value.toString()];
    } else {
      newArray = currentArray.filter(item => {
        if (item.toString() === value.toString()) return false;
        if (name === 'selectedSubjects') {
          const match = renewOtherOptions.find(o => o.id.toString() === value.toString());
          if (match && (match.name === item || match.name.includes(item.toString().trim()))) return false;
        }
        if (name === 'previousCourses') {
          const match = renewCourseCheckboxes.find(o => o.id.toString() === value.toString());
          if (match && (match.name === item || match.name.includes(item.toString().trim()))) return false;
        }
        return true;
      });
    }
    const updates = { [name]: newArray };
    if (name === 'previousCourses' && isChecked) {
      const checkedCourse = renewCourseCheckboxes.find(c => c.id.toString() === value.toString());
      if (checkedCourse && !checkedCourse.isNonOic) {
        updates.selectedSubjects = (formData.selectedSubjects || []).filter(selVal => {
          const opt = renewOtherOptions.find(o => o.id.toString() === selVal.toString().trim());
          if (!opt) return true;
          if (opt.isNonOic) return true;
          return opt.subjectId?.toString() !== checkedCourse.id.toString();
        });
      }
    }
    updateData(updates);
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const handleNext = (e) => {
    e.preventDefault();
    const newErrors = {};

    if (!formData.courseType) {
      newErrors.courseType = 'กรุณาเลือกระดับคอร์สที่ต้องการอบรม';
    }

    const selectedCourseObj = courseOptions.find(c => c.id?.toString() === formData.courseType);
    const isComplex = selectedCourseObj && selectedCourseObj.dateId === null;

    if (formData.courseType && !isComplex && !formData.trainingDate) {
      newErrors.trainingDate = 'กรุณาเลือกรอบวันอบรม';
    }

    if (formData.courseType && !isComplex && selectedCourseObj?.isRegistrationClosed) {
      const adv = selectedCourseObj.advanceDays ?? advanceDays;
      const closeLabel = formatThaiDate(selectedCourseObj.registrationCloseDate);
      newErrors.courseType = `ขออภัย รอบอบรม "${selectedCourseObj.courseName}" ปิดรับลงทะเบียนแล้ว (ต้องลงทะเบียนล่วงหน้าอย่างน้อย ${adv} วันก่อนวันอบรมจริง${closeLabel ? ` ปิดรับหลังวันที่ ${closeLabel}` : ''})`;
    } else if (formData.courseType && !isComplex && selectedCourseObj?.isFull && !selectedCourseObj?.waitlistEnabled) {
      newErrors.trainingDate = `ขออภัย รอบอบรม "${selectedCourseObj.courseName}" เต็มแล้ว (${selectedCourseObj.enrolledCount}/${selectedCourseObj.maxSeats} ที่นั่ง)`;
    }

    if (isComplex) {
      const validSelected = (formData.selectedSubjects || []).filter(val => {
        const cleanVal = val.toString().trim();
        return renewOtherOptions.some(opt => opt.id.toString() === cleanVal || opt.name === cleanVal || opt.name.includes(cleanVal));
      });
      if (validSelected.length === 0) {
        newErrors.selectedSubjects = 'กรุณาเลือกวิชาที่ประสงค์จะเข้าอบรมอย่างน้อย 1 วิชา';
      } else {
        const closedCutoffSelected = renewOtherOptions.find(opt =>
          validSelected.some(val => val.toString().trim() === opt.id.toString() || val.toString().trim() === opt.name) &&
          opt.isRegistrationClosed
        );
        const closedFullSelected = renewOtherOptions.find(opt =>
          validSelected.some(val => val.toString().trim() === opt.id.toString() || val.toString().trim() === opt.name) &&
          opt.isFull &&
          !opt.waitlistEnabled
        );
        if (closedCutoffSelected) {
          const adv = closedCutoffSelected.advanceDays ?? advanceDays;
          newErrors.selectedSubjects = `ขออภัย รอบวิชา "${closedCutoffSelected.subjectName || closedCutoffSelected.name}" ปิดรับลงทะเบียนแล้ว (ต้องลงทะเบียนก่อนวันอบรมจริงอย่างน้อย ${adv} วัน) กรุณาเลือกรอบอื่น`;
        } else if (closedFullSelected) {
          newErrors.selectedSubjects = `ขออภัย วิชา "${closedFullSelected.name}" เต็มแล้ว (${closedFullSelected.enrolledCount}/${closedFullSelected.maxSeats} ที่นั่ง) กรุณายกเลิกวิชานี้และเลือกวิชาอื่น`;
        } else {
          const duplicateOicSelected = renewOtherOptions.find(opt => {
            const isSel = validSelected.some(val => val.toString().trim() === opt.id.toString() || val.toString().trim() === opt.name);
            if (!isSel || opt.isNonOic) return false;
            const passedInForm = (formData.previousCourses || []).some(pId => pId.toString().trim() === opt.subjectId?.toString()) ||
              (formData.stampedPreviousCourses || []).some(pId => pId.toString().trim() === opt.subjectId?.toString());
            return opt.isAlreadyPassed || passedInForm;
          });
          if (duplicateOicSelected) {
            newErrors.selectedSubjects = `วิชา "${duplicateOicSelected.subjectName || duplicateOicSelected.name}" เป็นวิชา คปภ. ที่เคยอบรมผ่านแล้ว ไม่สามารถลงทะเบียนซ้ำได้`;
          }
        }
      }
    }

    if ((formData.deductionPrivilege || []).includes('MasterDegree') && !formData.masterDegreeStatus) {
      newErrors.masterDegreeStatus = 'กรุณาระบุสถานะการยื่นเอกสาร';
    }

    // We check if it is a renewal course (IDs 2, 3, 4, 9 for agent, and 6, 7, 8, 10 for broker)
    if (['2', '3', '4', '9', '6', '7', '8', '10'].includes(formData.courseType)) {
      if (!formData.licenseNo?.trim() || !formData.licenseExpire) {
        newErrors.courseType = 'กรุณาย้อนกลับไปกรอก "เลขที่ใบอนุญาต" และ "วันที่บัตรหมดอายุ" ในส่วนที่ 4';
      }
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      // Optional: scroll to the first error
      const firstErrorId = Object.keys(newErrors)[0];
      document.getElementById(firstErrorId)?.scrollIntoView({ behavior: 'smooth' });
      return;
    }

    nextStep();
  };

  const [courseOptions, setCourseOptions] = useState([]);
  const [isLoadingCourses, setIsLoadingCourses] = useState(true);
  const [renewCourseCheckboxes, setRenewCourseCheckboxes] = useState([]);
  const [renewOtherOptions, setRenewOtherOptions] = useState([]);

  const cleanNationIdParam = (formData.idCard || formData.nationalId || '').replace(/\D/g, '');
  const [refreshingSeats, setRefreshingSeats] = useState(false);

  const loadCourseAndSeatData = async () => {
    try {
      setIsLoadingCourses(true);
      setRefreshingSeats(true);
      const agentType = formData.agentType || 'agent';
      const nidQuery = cleanNationIdParam.length === 13 ? `&nationId=${cleanNationIdParam}` : '';

      const [coursesRes, otherRes] = await Promise.all([
        fetch(`${API_BASE_URL}/masterdata/renew-courses?agentType=${agentType}${nidQuery}&includeClosedUpcoming=true`),
        fetch(`${API_BASE_URL}/masterdata/renew-other-courses?includeClosedUpcoming=true${nidQuery}`)
      ]);
      if (coursesRes.ok) {
        setCourseOptions(await coursesRes.json());
      }
      if (otherRes.ok) {
        const data = await otherRes.json();
        setRenewOtherOptions(data.map(item => ({
          id: item.id.toString(),
          subjectId: item.subjectId,
          subjectName: item.subjectName,
          name: item.displayName,
          courseDate: item.courseDate,
          advanceDays: item.advanceDays,
          registrationCloseDate: item.registrationCloseDate,
          isRegistrationClosed: Boolean(item.isRegistrationClosed),
          daysUntilTraining: item.daysUntilTraining,
          pillarId: item.pillarId,
          isNonOic: Boolean(item.isNonOic || item.pillarId === 4),
          isAlreadyPassed: Boolean(item.isAlreadyPassed),
          attendedCount: item.attendedCount ?? 0,
          maxSeats: item.maxSeats ?? 0,
          waitlistEnabled: Boolean(item.waitlistEnabled),
          enrolledCount: item.enrolledCount ?? 0,
          waitlistCount: item.waitlistCount ?? 0,
          remainingSeats: item.remainingSeats,
          isFull: Boolean(item.isFull),
          seatStatusLabel: item.seatStatusLabel || 'ไม่จำกัดที่นั่ง'
        })));
      }
    } catch (err) {
      console.error("Failed to load courses/seats", err);
    } finally {
      setIsLoadingCourses(false);
      setRefreshingSeats(false);
    }
  };

  useEffect(() => {
    void loadCourseAndSeatData();
  }, [formData.agentType, cleanNationIdParam]);

  useEffect(() => {
    const fetchRenewCheckboxes = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/masterdata/renewcourse`);
        if (res.ok) {
          const data = await res.json();
          setRenewCourseCheckboxes(data.map(item => ({
            id: item.id.toString(),
            name: item.name,
            defaultPillarId: item.defaultPillarId,
            isNonOic: item.defaultPillarId === 4 || (item.defaultPillarName || '').toLowerCase().includes('non-oic')
          })));
        }
      } catch (err) {
        console.error("Failed to load renew courses", err);
      }
    };
    void fetchRenewCheckboxes();
  }, []);

  // Auto-normalize array fields matching by name
  useEffect(() => {
    let updates = {};
    if (courseOptions?.length > 0 && formData.courseType) {
      const found = courseOptions.find(c => c.id?.toString() === formData.courseType || c.courseName === formData.courseType);
      if (found) {
        if (found.id?.toString() !== formData.courseType) {
          updates.courseType = found.id.toString();
        }
        // Normalize trainingDate if it matches dateDisplay
        if (formData.trainingDate && found.dateDisplay && formData.trainingDate === found.dateDisplay) {
            updates.trainingDate = found.dateId.toString();
        } else if (formData.trainingDate && found.dateId && formData.trainingDate === found.dateId.toString()) {
          // Do nothing
        }
      }
    }
    if (renewCourseCheckboxes?.length > 0 && formData.previousCourses?.length > 0) {
      const normalized = formData.previousCourses.map(val => {
        const cleanVal = val.toString().trim();
        const isNum = /^\d+$/.test(cleanVal);
        const found = renewCourseCheckboxes.find(t => t.id.toString() === cleanVal || t.name === cleanVal || (!isNum && t.name.includes(cleanVal)));
        return found ? found.id.toString() : cleanVal;
      });
      if (JSON.stringify(normalized) !== JSON.stringify(formData.previousCourses)) {
        updates.previousCourses = normalized;
      }
    }
    if (renewOtherOptions?.length > 0 && formData.selectedSubjects?.length > 0) {
      const normalized = formData.selectedSubjects.map(val => {
        const cleanVal = val.toString().trim();
        const isNum = /^\d+$/.test(cleanVal);
        const found = renewOtherOptions.find(t => t.id.toString() === cleanVal || t.name === cleanVal || (!isNum && t.name.includes(cleanVal)));
        return found ? found.id.toString() : cleanVal;
      });
      if (JSON.stringify(normalized) !== JSON.stringify(formData.selectedSubjects)) {
        updates.selectedSubjects = normalized;
      }
    }
    if (Object.keys(updates).length > 0) {
      updateData(updates);
    }
  }, [formData.courseType, formData.trainingDate, formData.previousCourses, formData.selectedSubjects, courseOptions, renewCourseCheckboxes, renewOtherOptions]);

  const selectedCourseObj = courseOptions.find(c => c.id?.toString() === formData.courseType);
  const isComplexCourse = selectedCourseObj && selectedCourseObj.dateId === null;
  const showDeductionPrivilege = formData.courseType === '9' || formData.courseType === '10';

  const renderSeatBadge = (item) => {
    if (!item || !item.maxSeats || item.maxSeats <= 0) {
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
          ไม่จำกัดที่นั่ง
        </span>
      );
    }
    if (item.isFull) {
      if (item.waitlistEnabled) {
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shrink-0">
            <i className="fas fa-clock text-[10px]"></i>
            {item.seatStatusLabel || `เต็มแล้ว (${item.maxSeats}/${item.maxSeats}) — เปิดรับสำรอง`}
          </span>
        );
      }
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 shrink-0">
          <i className="fas fa-ban text-[10px]"></i>
          เต็มแล้ว ({item.enrolledCount}/{item.maxSeats} ที่นั่ง)
        </span>
      );
    }
    const lowSeats = item.remainingSeats !== null && item.remainingSeats <= Math.max(5, Math.floor(item.maxSeats * 0.15));
    return (
      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
        lowSeats
          ? 'bg-orange-50 text-orange-800 border-orange-300'
          : 'bg-emerald-50 text-emerald-800 border-emerald-300'
      }`}>
        <i className="fas fa-chair text-[10px]"></i>
        ว่าง {item.remainingSeats} / {item.maxSeats} ที่นั่ง
      </span>
    );
  };

  return (
    <div className="bg-white p-6 md:p-8 rounded-lg shadow-sm border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-6 border-b pb-2">
        <h3 className="text-xl font-semibold text-primary">
          <i className="fa-solid fa-chalkboard-user"></i> 5. หลักสูตรที่ประสงค์เข้าอบรม
        </h3>
        <button
          type="button"
          onClick={() => void loadCourseAndSeatData()}
          disabled={refreshingSeats}
          className="text-xs px-3 py-1.5 rounded-md border border-blue-200 bg-blue-50 text-primary hover:bg-blue-100 font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <i className={`fas fa-sync-alt ${refreshingSeats ? 'fa-spin' : ''}`}></i>
          อัปเดตที่นั่งคงเหลือล่าสุด
        </button>
      </div>
      
      <form onSubmit={handleNext} noValidate>
        <div className="mb-5 p-3.5 rounded-lg border border-amber-200 bg-amber-50/80 text-amber-900 text-xs sm:text-sm flex items-start gap-2.5">
          <i className="fas fa-calendar-times text-amber-600 mt-0.5"></i>
          <div>
            <strong>เงื่อนไขระยะเวลาลงทะเบียน:</strong> ผู้สมัครต้องลงทะเบียนล่วงหน้าอย่างน้อย <strong>{advanceDays} วัน</strong> ก่อนวันอบรมจริง ระบบจะปิดรับลงทะเบียนแต่ละรอบก่อนวันอบรมจริง {advanceDays} วัน
          </div>
        </div>

        <div className="mb-6">
          <span className="block mb-2 font-medium text-textMain">ระดับคอร์ส <span className="text-red-500 font-bold">*</span></span>
          <div className="flex flex-col gap-3">
            {courseOptions.map((course, idx) => {
              const isClosedFull = Boolean(course.dateId !== null && course.maxSeats > 0 && course.isFull && !course.waitlistEnabled);
              const isClosedCutoff = Boolean(course.dateId !== null && course.isRegistrationClosed);
              const isDisabled = isClosedFull || isClosedCutoff;
              const adv = course.advanceDays ?? advanceDays;
              const closeLabel = formatThaiDate(course.registrationCloseDate);
              return (
                <label
                  key={idx}
                  className={`flex flex-wrap items-center justify-between gap-2 p-3 border rounded-md transition-colors ${
                    isDisabled
                      ? 'bg-gray-100 opacity-70 cursor-not-allowed border-gray-200'
                      : `bg-white cursor-pointer ${errors.courseType ? 'border-error' : 'hover:bg-gray-50'}`
                  }`}
                >
                  <div className="flex items-center gap-3 flex-wrap">
                    <input
                      type="radio"
                      name="courseType"
                      className="w-4 h-4 accent-primary"
                      value={course.id?.toString()}
                      disabled={isDisabled}
                      checked={formData.courseType === course.id?.toString()}
                      onChange={() => {
                        if (isDisabled) return;
                        const stampedKeep = Array.isArray(formData.stampedPreviousCourses) ? formData.stampedPreviousCourses : [];
                        updateData({ courseType: course.id?.toString(), trainingDate: '', previousCourses: stampedKeep, selectedSubjects: [] });
                        if (errors.courseType) setErrors(prev => ({ ...prev, courseType: '' }));
                      }}
                    />
                    <span className="font-medium text-gray-800">
                      {course.courseName}
                      {course.dateDisplay ? <span className="text-slate-500 font-normal ml-1.5">({course.dateDisplay})</span> : null}
                    </span>
                    {isClosedCutoff && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300 shrink-0">
                        <i className="fas fa-lock text-[10px]"></i>
                        ปิดรับลงทะเบียนแล้ว (ปิดก่อนวันอบรม {adv} วัน{closeLabel ? ` • ปิดรับ ${closeLabel}` : ''})
                      </span>
                    )}
                    {!isClosedCutoff && course.dateId !== null && closeLabel && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200 shrink-0">
                        <i className="fas fa-calendar-check text-[10px]"></i>
                        เปิดรับถึง {closeLabel}
                      </span>
                    )}
                  </div>
                  {course.dateId !== null && !isClosedCutoff && renderSeatBadge(course)}
                </label>
              );
            })}
          </div>
          {errors.courseType && <p className="text-error text-sm mt-2">{errors.courseType}</p>}
        </div>

        {isComplexCourse && (
          <div className="mb-6 animate-[fadeIn_0.3s]">
            {cleanNationIdParam.length === 13 && (
              <div className="mb-6">
                <TrainingHours5ySummary
                  nationId={cleanNationIdParam}
                  forceShowRenew4={true}
                  allowReset={true}
                  onResetSuccess={() => {
                    const nonOicIds = renewCourseCheckboxes.filter(c => c.isNonOic).map(c => c.id.toString());
                    updateData({
                      previousCourses: (formData.previousCourses || []).filter(p => nonOicIds.includes(p.toString().trim())),
                      stampedPreviousCourses: []
                    });
                    void loadCourseAndSeatData();
                  }}
                />
              </div>
            )}
            
            <span className="block mb-2 font-medium text-textMain mt-2">
              หากท่านถือใบอนุญาตเป็นตัวแทนหรือนายหน้าประกันวินาศภัยที่ต่ออายุครั้งที่ 4 เป็นต้นไป โปรดระบุวิชา คปภ. ที่ท่านเคยเข้าอบรมในรอบการสะสมชั่วโมงอบรมปัจจุบัน (5 ปี)<br/>
              <span className="text-error text-sm font-normal">* สำคัญ * : วิชา คปภ. ที่เคยอบรมผ่านแล้วจะไม่สามารถลงทะเบียนอบรมซ้ำได้อีก (ยกเว้นหลักสูตร Non-OIC ที่สามารถอบรมซ้ำได้ไม่จำกัดครั้ง)</span>
            </span>
            <div className="p-4 border border-border rounded-md bg-gray-50 flex flex-col gap-3 mb-6">
              {renewCourseCheckboxes.filter(c => !c.isNonOic).map((course, idx) => {
                const isStamped = (formData.stampedPreviousCourses || []).some(val => val.toString().trim() === course.id.toString());
                const isChecked = isStamped || (formData.previousCourses || []).some(val => {
                  const strVal = val.toString().trim();
                  if (strVal === course.id.toString()) return true;
                  if (course.name === strVal) return true;
                  // Only do substring match if it's NOT a numeric ID
                  if (!/^\d+$/.test(strVal) && course.name.includes(strVal)) return true;
                  return false;
                });
                return (
                  <label key={idx} className={`flex items-start gap-3 p-2 rounded-md border transition-colors ${isStamped ? 'bg-emerald-50/80 border-emerald-300 cursor-default' : 'border-transparent cursor-pointer'}`}>
                    <input
                      type="checkbox"
                      name="previousCourses"
                      className={`mt-1 w-4 h-4 ${isStamped ? 'accent-emerald-600' : 'accent-primary cursor-pointer'}`}
                      value={course.id}
                      checked={isChecked}
                      disabled={isStamped}
                      onChange={(e) => {
                        if (isStamped) return;
                        const isCheckedNow = e.target.checked;
                        handleCheckboxChange('previousCourses', course.id, isCheckedNow);
                      }}
                    />
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-sm ${isStamped ? 'font-semibold text-emerald-950' : ''}`}>{course.name}</span>
                      {isStamped && (
                        <span className="text-[11px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full border border-emerald-300">
                          ✓ ผ่านการอบรมแล้ว (Stamp ผล)
                        </span>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            <label className="block mb-3 font-medium text-primary text-lg">{selectedCourseObj.courseName} <span className="text-red-500 font-bold">*</span></label>
            <div className="mb-4">
              <span className="text-error text-sm block mb-1">* เลือกได้มากกว่า 1 วิชา *</span>
              <span className="text-error text-sm block mb-2">* วิชา คปภ. (Pillar 1–3) ที่เคยอบรมผ่านแล้วในรอบ 5 ปีปัจจุบันจะถูกล็อกไม่ให้ลงทะเบียนซ้ำ • หลักสูตร Non-OIC ไม่นับ ชม. แต่ลงทะเบียนอบรมได้ไม่จำกัดครั้ง *</span>
              <div className="flex flex-col gap-3">
                {renewOtherOptions.length === 0 ? (
                  <div className="p-4 border border-dashed border-slate-300 rounded-md bg-slate-50 text-slate-600 text-sm text-center">
                    ขณะนี้ไม่มีรอบอบรมที่เปิดรับลงทะเบียน (ต้องลงทะเบียนล่วงหน้าอย่างน้อย {advanceDays} วันก่อนวันอบรมจริง)
                  </div>
                ) : renewOtherOptions.slice().sort((a, b) => {
                  const dateA = a.courseDate ? new Date(a.courseDate).getTime() : 0;
                  const dateB = b.courseDate ? new Date(b.courseDate).getTime() : 0;
                  if (dateA !== dateB) return dateA - dateB;
                  return (a.pillarId || 0) - (b.pillarId || 0);
                }).map((otherCourse, idx) => {
                  const isNonOic = Boolean(otherCourse.isNonOic || otherCourse.pillarId === 4);
                  const passedBySubjectId = !isNonOic && (
                    otherCourse.isAlreadyPassed ||
                    (formData.stampedPreviousCourses || []).some(pId => pId.toString().trim() === otherCourse.subjectId?.toString()) ||
                    (formData.previousCourses || []).some(pId => {
                      const cleanPid = pId.toString().trim();
                      if (otherCourse.subjectId && cleanPid === otherCourse.subjectId.toString()) return true;
                      const prevName = renewCourseCheckboxes.find(c => c.id === cleanPid)?.name || '';
                      return Boolean(prevName && otherCourse.name.includes(prevName));
                    })
                  );
                  const isAlreadyTaken = !isNonOic && passedBySubjectId;
                  const isClosedFull = Boolean(otherCourse.maxSeats > 0 && otherCourse.isFull && !otherCourse.waitlistEnabled);
                  const isClosedCutoff = Boolean(otherCourse.isRegistrationClosed);
                  const isDisabled = isAlreadyTaken || isClosedFull || isClosedCutoff;
                  const adv = otherCourse.advanceDays ?? advanceDays;
                  const closeLabel = formatThaiDate(otherCourse.registrationCloseDate);
                  return (
                    <label key={idx} className={`flex flex-wrap items-center justify-between gap-2 p-3 border rounded-md ${
                      isDisabled
                        ? 'bg-gray-100 opacity-75 cursor-not-allowed border-gray-200'
                        : isNonOic
                          ? 'bg-teal-50/40 hover:bg-teal-50/70 cursor-pointer border-teal-200'
                          : 'bg-white hover:bg-gray-50 cursor-pointer'
                    }`}>
                      <div className="flex items-start gap-3 flex-1 min-w-[240px]">
                        <input
                          type="checkbox"
                          name="selectedSubjects"
                          className={`mt-1 w-4 h-4 ${isDisabled ? '' : 'accent-primary cursor-pointer'}`}
                          value={otherCourse.id}
                          checked={!isAlreadyTaken && !isClosedCutoff && (formData.selectedSubjects || []).some(val => {
                            const strVal = val.toString().trim();
                            if (strVal === otherCourse.id.toString()) return true;
                            if (otherCourse.name === strVal) return true;
                            if (!/^\d+$/.test(strVal) && otherCourse.name.includes(strVal)) return true;
                            return false;
                          })}
                          disabled={isDisabled}
                          onChange={(e) => handleCheckboxChange('selectedSubjects', otherCourse.id, e.target.checked)}
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm">{otherCourse.name}</span>
                          {isClosedCutoff && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                              ปิดรับลงทะเบียนแล้ว (ปิดก่อนวันอบรม {adv} วัน)
                            </span>
                          )}
                          {!isClosedCutoff && closeLabel && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                              ปิดรับสมัคร {closeLabel}
                            </span>
                          )}
                          {isAlreadyTaken && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                              ✓ ผ่านแล้ว — ลงซ้ำไม่ได้
                            </span>
                          )}
                          {isNonOic && (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-teal-100 text-teal-800 border border-teal-300">
                              Non-OIC • ไม่นับ ชม. / อบรมซ้ำได้{otherCourse.attendedCount > 0 ? ` (เคยอบรม ${otherCourse.attendedCount} ครั้ง)` : ''}
                            </span>
                          )}
                        </div>
                      </div>
                      {!isClosedCutoff && renderSeatBadge(otherCourse)}
                    </label>
                  );
                })}
              </div>
              {errors.selectedSubjects && <p className="text-error text-sm mt-2">{errors.selectedSubjects}</p>}
            </div>

          </div>
        )}

        {formData.courseType && !isComplexCourse && selectedCourseObj?.dateDisplay && (
          <div className="mb-6 animate-[fadeIn_0.3s]" id="trainingDate">
            <label className="block mb-3 font-medium text-primary text-lg">{selectedCourseObj.courseName} <span className="text-red-500 font-bold">*</span></label>
            <div className="flex flex-col gap-3">
              {(() => {
                const isClosedFull = Boolean(selectedCourseObj.maxSeats > 0 && selectedCourseObj.isFull && !selectedCourseObj.waitlistEnabled);
                const isClosedCutoff = Boolean(selectedCourseObj.isRegistrationClosed);
                const isDisabled = isClosedFull || isClosedCutoff;
                const adv = selectedCourseObj.advanceDays ?? advanceDays;
                const closeLabel = formatThaiDate(selectedCourseObj.registrationCloseDate);
                return (
                  <label className={`flex flex-wrap items-center justify-between gap-2 p-3 border rounded-md ${isDisabled ? 'bg-gray-100 opacity-70 cursor-not-allowed' : 'bg-white cursor-pointer hover:bg-gray-50'} ${errors.trainingDate ? 'border-error' : ''}`}>
                    <div className="flex items-center gap-3 flex-wrap">
                      <input
                        type="radio"
                        name="trainingDate"
                        className="w-4 h-4 accent-primary"
                        disabled={isDisabled}
                        value={selectedCourseObj.dateId?.toString()}
                        checked={!isClosedCutoff && formData.trainingDate === selectedCourseObj.dateId?.toString()}
                        onChange={(e) => { updateData({ trainingDate: e.target.value }); if (errors.trainingDate) setErrors(prev => ({ ...prev, trainingDate: '' })); }}
                      />
                      <span>{selectedCourseObj.dateDisplay}</span>
                      {isClosedCutoff && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                          ปิดรับลงทะเบียนแล้ว (ปิดก่อนวันอบรม {adv} วัน{closeLabel ? ` • ปิดรับ ${closeLabel}` : ''})
                        </span>
                      )}
                      {!isClosedCutoff && closeLabel && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-blue-50 text-blue-700 border border-blue-200">
                          เปิดรับถึง {closeLabel}
                        </span>
                      )}
                    </div>
                    {!isClosedCutoff && renderSeatBadge(selectedCourseObj)}
                  </label>
                );
              })()}
            </div>
            {errors.trainingDate && <p className="text-error text-sm mt-2">{errors.trainingDate}</p>}
          </div>
        )}

        {showDeductionPrivilege && (
          <>
            <hr className="border-t border-border my-8" />
            <div className="mb-6 animate-[fadeIn_0.3s]">
              <span className="block mb-3 font-medium text-textMain">สำเร็จการศึกษาตั้งแต่ระดับปริญญาโทขึ้นไป หรือ ไม่ <span className="text-red-500 font-bold">*</span></span>
              <div className="flex flex-col gap-3 p-4 border border-border rounded-md bg-white">
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="deductionPrivilege"
                    className="w-4 h-4 accent-primary"
                    value="MasterDegree"
                    checked={(formData.deductionPrivilege || []).includes('MasterDegree')}
                    onChange={(e) => {
                      updateData({ deductionPrivilege: ['MasterDegree'] });
                    }}
                  />
                  <span>ใช่ (สำเร็จการศึกษาตั้งแต่ระดับปริญญาโทขึ้นไป)</span>
                </label>
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="radio"
                    name="deductionPrivilege"
                    className="w-4 h-4 accent-primary"
                    value="None"
                    checked={!(formData.deductionPrivilege || []).includes('MasterDegree')}
                    onChange={(e) => {
                      updateData({ deductionPrivilege: [], masterDegreeStatus: '' });
                    }}
                  />
                  <span>ไม่ใช่</span>
                </label>
              </div>

              {(formData.deductionPrivilege || []).includes('MasterDegree') && (
                <div className="mt-6 animate-[fadeIn_0.3s]" id="masterDegreeStatus">
                  <span className="block mb-1 font-medium text-textMain">สถานะการยื่นเอกสาร <span className="text-red-500 font-bold">*</span></span>
                  <span className="text-error text-sm block mb-4">* หากท่านเคยยื่นเอกสารและบันทึกในระบบของสำนักงาน คปภ. แล้วไม่ต้องยื่นซ้ำ</span>
                  <div className="flex flex-col gap-3">
                    <label className="flex items-center gap-3 cursor-pointer p-3 border rounded-md bg-white hover:bg-gray-50">
                      <input type="radio" name="masterDegreeStatus" className="w-4 h-4 accent-primary" value="เคยยื่นเอกสาร" checked={formData.masterDegreeStatus === "เคยยื่นเอกสาร" || formData.masterDegreeStatus === "เคยยื่นเอกสารลดหย่อนก่อนหน้านี้แล้ว"} onChange={(e) => { updateData({ masterDegreeStatus: "เคยยื่นเอกสาร" }); if (errors.masterDegreeStatus) setErrors(prev => ({ ...prev, masterDegreeStatus: '' })); }} />
                      เคยยื่นเอกสาร
                    </label>
                    <label className="flex items-center gap-3 cursor-pointer p-3 border rounded-md bg-white hover:bg-gray-50">
                      <input type="radio" name="masterDegreeStatus" className="w-4 h-4 accent-primary" value="ไม่เคยยื่นเอกสาร" checked={formData.masterDegreeStatus === "ไม่เคยยื่นเอกสาร" || formData.masterDegreeStatus === "ไม่เคยยื่นเอกสารลดหย่อนก่อนหน้านี้แล้ว"} onChange={(e) => { updateData({ masterDegreeStatus: "ไม่เคยยื่นเอกสาร" }); if (errors.masterDegreeStatus) setErrors(prev => ({ ...prev, masterDegreeStatus: '' })); }} />
                      ไม่เคยยื่นเอกสาร
                    </label>
                  </div>
                  {errors.masterDegreeStatus && <p className="text-error text-sm mt-2">{errors.masterDegreeStatus}</p>}
                </div>
              )}
            </div>
          </>
        )}

        <div className="flex justify-between mt-10 pt-5 border-t border-border">
          <Button type="button" variant="secondary" onClick={prevStep}><i className="fas fa-arrow-left"></i> ย้อนกลับ</Button>
          <Button type="submit">ถัดไป <i className="fas fa-arrow-right"></i></Button>
        </div>
      </form>
    </div>
  );
}
