using System.ComponentModel.DataAnnotations;
using System.ComponentModel.DataAnnotations.Schema;

namespace backend.Models
{
    [Table("trn_export_audit_log")]
    public class ExportAuditLog
    {
        [Key]
        [Column("id")]
        public int Id { get; set; }

        [Column("user_id")]
        public int? UserId { get; set; }

        [Required]
        [MaxLength(150)]
        [Column("exporter_username")]
        public string ExporterUsername { get; set; } = "unknown";

        [MaxLength(80)]
        [Column("exporter_role")]
        public string? ExporterRole { get; set; }

        [Required]
        [MaxLength(80)]
        [Column("report_source")]
        public string ReportSource { get; set; } = "export_data";

        [MaxLength(250)]
        [Column("report_title")]
        public string? ReportTitle { get; set; }

        [Required]
        [MaxLength(30)]
        [Column("file_format")]
        public string FileFormat { get; set; } = "xlsx";

        [MaxLength(300)]
        [Column("file_name")]
        public string? FileName { get; set; }

        [Column("row_count")]
        public int RowCount { get; set; }

        [MaxLength(50)]
        [Column("column_mode")]
        public string? ColumnMode { get; set; }

        [Column("filter_criteria_json")]
        public string? FilterCriteriaJson { get; set; }

        [MaxLength(600)]
        [Column("filter_summary")]
        public string? FilterSummary { get; set; }

        [MaxLength(250)]
        [Column("branch_scope")]
        public string? BranchScope { get; set; }

        [MaxLength(100)]
        [Column("ip_address")]
        public string? IpAddress { get; set; }

        [MaxLength(250)]
        [Column("user_agent")]
        public string? UserAgent { get; set; }

        [Required]
        [MaxLength(30)]
        [Column("status")]
        public string Status { get; set; } = "Success";

        [MaxLength(150)]
        [Column("preset_name")]
        public string? PresetName { get; set; }

        [Column("exported_at")]
        public DateTime ExportedAt { get; set; } = DateTime.UtcNow;
    }

    [Table("mst_report_presets")]
    public class SavedReportPreset
    {
        [Key]
        [Column("id")]
        public int Id { get; set; }

        [Required]
        [MaxLength(120)]
        [Column("name")]
        public string Name { get; set; } = "";

        [MaxLength(400)]
        [Column("description")]
        public string? Description { get; set; }

        [Required]
        [MaxLength(60)]
        [Column("report_source")]
        public string ReportSource { get; set; } = "export_data";

        [Column("owner_user_id")]
        public int? OwnerUserId { get; set; }

        [Required]
        [MaxLength(150)]
        [Column("owner_username")]
        public string OwnerUsername { get; set; } = "";

        [Column("is_shared")]
        public bool IsShared { get; set; } = false;

        [Required]
        [Column("config_json")]
        public string ConfigJson { get; set; } = "{}";

        [Column("use_count")]
        public int UseCount { get; set; } = 0;

        [Column("last_used_at")]
        public DateTime? LastUsedAt { get; set; }

        [Column("created_at")]
        public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

        [Column("updated_at")]
        public DateTime UpdatedAt { get; set; } = DateTime.UtcNow;
    }
}
