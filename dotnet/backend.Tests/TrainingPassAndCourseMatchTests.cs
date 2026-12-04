using System.Collections.Generic;
using Xunit;
using backend.Controllers;
using backend.Models;
using backend.Services;

namespace backend.Tests
{
    public class TrainingPassAndCourseMatchTests
    {
        // =====================================================================
        // 1. IsTrainingPassed — Decoupled Pass Status Rules
        // =====================================================================
        [Theory]
        [InlineData("ผ่าน")]
        [InlineData("ผ่านครบทุกวิชา")]
        [InlineData("ผ่าน (ครบทุกวิชา 2/2)")]
        [InlineData("อนุมัติ")]
        [InlineData("อนุมัติแล้ว")]
        [InlineData("passed")]
        [InlineData("PASSED")]
        [InlineData("pass")]
        [InlineData("approved")]
        [InlineData("สำเร็จ")]
        [InlineData("ผ่าน (ยืนยันวิชาแล้ว)")]
        [InlineData("ยืนยันครบ 2 วิชา")]
        public void IsTrainingPassed_ValidPassedStatuses_ReturnsTrue(string status)
        {
            Assert.True(TrainingImportService.IsTrainingPassed(status));
        }

        [Theory]
        [InlineData(null)]
        [InlineData("")]
        [InlineData("   ")]
        [InlineData("ไม่ผ่าน")]
        [InlineData("ไม่ผ่านการอบรม")]
        [InlineData("ไม่สำเร็จ")]
        [InlineData("failed")]
        [InlineData("FAIL")]
        [InlineData("ผ่าน (1/2 วิชา)")]
        [InlineData("ผ่าน 1/2 วิชา")]
        [InlineData("ผ่าน 0 วิชา")]
        [InlineData("รอตรวจสอบ")]
        [InlineData("confirmed")]
        public void IsTrainingPassed_NonPassedOrPartialStatuses_ReturnsFalse(string? status)
        {
            Assert.False(TrainingImportService.IsTrainingPassed(status));
        }

        // =====================================================================
        // 2. IsBasicCourseMatch — Strict Agent/Broker & Level Matching
        // =====================================================================
        [Theory]
        [InlineData(1, null, "หลักสูตรขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย", "ตว0")]
        [InlineData(1, null, "อบรมขอรับใบอนุญาตตัวแทน", "")]
        [InlineData(2, null, "ขอต่ออายุใบอนุญาตเป็นตัวแทนประกันวินาศภัย ครั้งที่ 1", "ตว.1")]
        [InlineData(3, null, "ขอต่ออายุตัวแทน 2", "ตว2")]
        [InlineData(4, null, "ขอต่ออายุตัวแทน 3", "ตว3")]
        [InlineData(5, null, "ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", "นว0")]
        [InlineData(11, null, "ขอรับใบอนุญาตนายหน้าประกันวินาศภัย", "นว.0")]
        [InlineData(6, null, "ขอต่ออายุใบอนุญาตเป็นนายหน้า ครั้งที่ 1", "นว1")]
        [InlineData(7, null, "ขอต่ออายุนายหน้า 2", "นว.2")]
        [InlineData(8, null, "ขอต่ออายุนายหน้า 3", "นว3")]
        [InlineData(null, "ขอต่ออายุใบอนุญาตเป็นตัวแทนประกันวินาศภัย 2", "ขอต่ออายุตัวแทน 2", "ตว2")]
        [InlineData(null, "ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", "ขอรับนายหน้า", "นว0")]
        public void IsBasicCourseMatch_ExactLevelAndType_ReturnsTrue(
            int? courseId, string? courseName, string stampCourseName, string stampCourseCode)
        {
            Assert.True(AdminController.IsBasicCourseMatch(courseId, courseName, stampCourseName, stampCourseCode));
        }

        [Theory]
        // Cross agent vs broker must NEVER match
        [InlineData(1, null, "ขอรับใบอนุญาตเป็นนายหน้าประกันวินาศภัย", "นว0")]
        [InlineData(2, null, "ขอต่ออายุใบอนุญาตเป็นนายหน้า 1", "นว1")]
        [InlineData(5, null, "ขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย", "ตว0")]
        [InlineData(6, null, "ขอต่ออายุใบอนุญาตเป็นตัวแทน 1", "ตว1")]
        // Cross renewal level must NEVER match
        [InlineData(1, null, "ขอต่ออายุตัวแทน 1", "ตว1")]
        [InlineData(2, null, "ขอต่ออายุตัวแทน 2", "ตว2")]
        [InlineData(3, null, "ขอต่ออายุตัวแทน 3", "ตว3")]
        [InlineData(7, null, "ขอต่ออายุนายหน้า 1", "นว1")]
        // Renew 4+ (id 9) must NEVER match as basic course
        [InlineData(9, "ขอต่ออายุใบอนุญาต 4 เป็นต้นไป", "ขอต่ออายุตัวแทน 4+", "A4P1_01")]
        public void IsBasicCourseMatch_MismatchedTypeOrLevel_ReturnsFalse(
            int? courseId, string? courseName, string stampCourseName, string stampCourseCode)
        {
            Assert.False(AdminController.IsBasicCourseMatch(courseId, courseName, stampCourseName, stampCourseCode));
        }

        // =====================================================================
        // 3. MatchRenewCourseIds — Guard Basic Courses & Match Renew 4+ Subjects
        // =====================================================================
        private static List<MstRenewCourse> CreateSampleRenewCourses() => new()
        {
            new MstRenewCourse { Id = 1, DefaultPillarId = 3, Name = "การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง" },
            new MstRenewCourse { Id = 2, DefaultPillarId = 1, Name = "การจัดการสินไหมทดแทนประกันภัย Non-Motor" },
            new MstRenewCourse { Id = 3, DefaultPillarId = 1, Name = "การประกันภัยความเสี่ยงภัยทรัพย์สิน" },
            new MstRenewCourse { Id = 4, DefaultPillarId = 2, Name = "การวางแผนเพื่อวัยเกษียณ" },
            new MstRenewCourse { Id = 5, DefaultPillarId = 2, Name = "การวางแผนภาษีสำหรับตัวแทนและนายหน้า" },
            new MstRenewCourse { Id = 12, DefaultPillarId = 1, Name = "กรมธรรม์ประกันภัยรถยนต์ไฟฟ้ารวมการคุ้มครองผู้ประสบภัยจากรถ" },
            new MstRenewCourse { Id = 15, DefaultPillarId = 3, Name = "พระราชบัญญัติจราจรทางบก พ.ศ.2522" }
        };

        private static List<MstCourseCurriculum> CreateSampleCurriculums() => new()
        {
            new MstCourseCurriculum { Id = 1, CourseType = "renew", CourseId = 12, TrainingCourseCode = "A4P1_01", CourseShortName = "ตนว4" },
            new MstCourseCurriculum { Id = 2, CourseType = "basic", CourseId = 1, TrainingCourseCode = "B0N0O00", CourseShortName = "ตว0" }
        };

        [Theory]
        [InlineData("ตว0", "ขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย", "หลักสูตรขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย")]
        [InlineData("ตว1", "ขอต่ออายุใบอนุญาตเป็นตัวแทน 1", "หลักสูตรขอต่ออายุใบอนุญาตตัวแทนครั้งที่ 1")]
        [InlineData("นว2", "ขอต่ออายุใบอนุญาตเป็นนายหน้า 2", "หลักสูตรขอต่ออายุใบอนุญาตนายหน้าครั้งที่ 2")]
        [InlineData("B0N0O00", "การประกันภัยความเสี่ยงภัยทรัพย์สิน", "หลักสูตรขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย")]
        public void MatchRenewCourseIds_BasicCourses_MustNeverStampInto5ySubjects(
            string code, string subjectName, string courseName)
        {
            var matched = TrainingImportService.MatchRenewCourseIds(
                code, subjectName, courseName, CreateSampleRenewCourses(), CreateSampleCurriculums());

            Assert.Empty(matched);
        }

        [Fact]
        public void MatchRenewCourseIds_DirectAndWhitespaceNormalizedName_MatchesCorrectIds()
        {
            var courses = CreateSampleRenewCourses();
            var curriculums = CreateSampleCurriculums();

            var matched = TrainingImportService.MatchRenewCourseIds(
                "A4P1_01",
                "กรมธรรม์ประกันภัยรถยนต์ไฟฟ้า รวมการคุ้มครองผู้ประสบภัยจากรถ และ พระราชบัญญัติจราจรทางบก พ.ศ.2522",
                "ขอต่ออายุใบอนุญาตครั้งที่ 4 เป็นต้นไป",
                courses,
                curriculums);

            Assert.Contains(12, matched);
            Assert.Contains(15, matched);
        }

        [Fact]
        public void MatchRenewCourseIds_KeywordVariations_DistinguishesNonMotorAndTaxPlanning()
        {
            var courses = CreateSampleRenewCourses();
            var curriculums = CreateSampleCurriculums();

            var matched = TrainingImportService.MatchRenewCourseIds(
                "A4P1_01",
                "สินไหมทดแทน Non-Motor + การวางแผนภาษี + ความเสี่ยงภัยทรัพย์สิน",
                "ต่ออายุครั้งที่ 4 เป็นต้นไป",
                courses,
                curriculums);

            Assert.Contains(2, matched);
            Assert.Contains(3, matched);
            Assert.Contains(5, matched);
            Assert.DoesNotContain(4, matched);
        }

        [Fact]
        public void MatchRenewCourseIds_MotorClaim_DoesNotFalselyMatchNonMotorSubject()
        {
            var courses = CreateSampleRenewCourses();
            var curriculums = CreateSampleCurriculums();

            var matched = TrainingImportService.MatchRenewCourseIds(
                "A4P1_01",
                "การจัดการสินไหมทดแทนรถยนต์",
                "ต่ออายุครั้งที่ 4 เป็นต้นไป",
                courses,
                curriculums);

            Assert.DoesNotContain(2, matched);
        }
    }
}
