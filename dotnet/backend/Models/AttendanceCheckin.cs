using System;
using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace backend.Models
{
    [Table("trn_attendance_checkin")]
    public class TrnAttendanceCheckin
    {
        [Key]
        [Column("id")]
        [DatabaseGenerated(DatabaseGeneratedOption.Identity)]
        public int Id { get; set; }

        [Column("nation_id")]
        [MaxLength(13)]
        public string NationId { get; set; } = string.Empty;

        [Column("course_id")]
        public int? CourseId { get; set; }

        [Column("course_date_id")]
        public int? CourseDateId { get; set; }

        [Column("renew_other_id")]
        public int? RenewOtherId { get; set; }

        [Column("session_key")]
        [MaxLength(100)]
        public string SessionKey { get; set; } = string.Empty;

        [Column("session_label")]
        [MaxLength(500)]
        public string? SessionLabel { get; set; }

        [Column("branch_id")]
        public int? BranchId { get; set; }

        [Column("checked_in_at")]
        public DateTime CheckedInAt { get; set; } = DateTime.UtcNow;

        [Column("checked_in_by")]
        [MaxLength(100)]
        public string? CheckedInBy { get; set; }

        [Column("method")]
        [MaxLength(30)]
        public string Method { get; set; } = "qr";

        [Column("note")]
        [MaxLength(500)]
        public string? Note { get; set; }
    }
}
