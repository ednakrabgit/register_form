using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace backend.Models
{
    [Table("mst_announcements")]
    public class SystemAnnouncement
    {
        [Key]
        [Column("id")]
        public int Id { get; set; }

        [Required]
        [MaxLength(200)]
        [Column("title")]
        public string Title { get; set; } = "";

        [Required]
        [MaxLength(1500)]
        [Column("message")]
        public string Message { get; set; } = "";

        [Required]
        [MaxLength(20)]
        [Column("severity")]
        public string Severity { get; set; } = "Info"; // Info | Warning | Urgent

        [Required]
        [MaxLength(150)]
        [Column("target_audience")]
        public string TargetAudience { get; set; } = "public,applicant,branch_manager";

        [MaxLength(500)]
        [Column("link_url")]
        public string? LinkUrl { get; set; }

        [MaxLength(100)]
        [Column("link_label")]
        public string? LinkLabel { get; set; }

        [Column("start_at")]
        public DateTime? StartAt { get; set; }

        [Column("end_at")]
        public DateTime? EndAt { get; set; }

        [Column("is_active")]
        public bool IsActive { get; set; } = true;

        [Column("is_dismissible")]
        public bool IsDismissible { get; set; } = true;

        [Column("display_order")]
        public int DisplayOrder { get; set; } = 0;

        [MaxLength(150)]
        [Column("created_by")]
        public string? CreatedBy { get; set; }

        [Column("created_at")]
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        [Column("updated_at")]
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
