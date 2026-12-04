using System;
using System.Collections.Generic;
using System.Linq;
using backend.Models;

namespace backend.Services
{
    public class BranchContactDto
    {
        public int BranchId { get; set; }
        public string BranchCode { get; set; } = string.Empty;
        public string BranchName { get; set; } = string.Empty;
        public string DepartmentName { get; set; } = string.Empty;
        public string WorkGroup { get; set; } = string.Empty;
        public string FullAddress { get; set; } = string.Empty;
        public string Phone { get; set; } = string.Empty;
        public string Fax { get; set; } = string.Empty;
    }

    public static class BranchContactHelper
    {
        public static string FormatFullAddress(MstAgentBranch? b)
        {
            if (b == null) return string.Empty;
            var parts = new List<string>();
            if (!string.IsNullOrWhiteSpace(b.HouseNo)) parts.Add($"เลขที่ {b.HouseNo.Trim()}");
            if (!string.IsNullOrWhiteSpace(b.BuildingName)) parts.Add(b.BuildingName.Trim());
            if (!string.IsNullOrWhiteSpace(b.Village)) parts.Add(b.Village.Trim());
            if (!string.IsNullOrWhiteSpace(b.Soi))
            {
                var soi = b.Soi.Trim();
                parts.Add(soi.StartsWith("ซ.") || soi.StartsWith("ซอย") ? soi : $"ซ.{soi}");
            }
            if (!string.IsNullOrWhiteSpace(b.Road))
            {
                var road = b.Road.Trim();
                parts.Add(road.StartsWith("ถ.") || road.StartsWith("ถนน") ? road : $"ถ.{road}");
            }

            bool isBkk = !string.IsNullOrWhiteSpace(b.Province) &&
                         (b.Province.Contains("กรุงเทพ") || b.Province.Contains("กทม"));

            if (!string.IsNullOrWhiteSpace(b.SubDistrict))
            {
                var sd = b.SubDistrict.Trim();
                parts.Add(sd.StartsWith("แขวง") || sd.StartsWith("ต.") || sd.StartsWith("ตำบล")
                    ? sd
                    : (isBkk ? $"แขวง{sd}" : $"ต.{sd}"));
            }
            if (!string.IsNullOrWhiteSpace(b.District))
            {
                var dt = b.District.Trim();
                parts.Add(dt.StartsWith("เขต") || dt.StartsWith("อ.") || dt.StartsWith("อำเภอ")
                    ? dt
                    : (isBkk ? $"เขต{dt}" : $"อ.{dt}"));
            }
            if (!string.IsNullOrWhiteSpace(b.Province))
            {
                var pv = b.Province.Trim();
                parts.Add(pv.StartsWith("จ.") || pv.StartsWith("จังหวัด") || isBkk ? pv : $"จ.{pv}");
            }
            if (!string.IsNullOrWhiteSpace(b.Postcode)) parts.Add(b.Postcode.Trim());

            return string.Join(" ", parts);
        }

        public static BranchContactDto? ToDto(MstAgentBranch? b)
        {
            if (b == null) return null;
            return new BranchContactDto
            {
                BranchId = b.Id,
                BranchCode = b.BranchCode?.Trim() ?? "",
                BranchName = b.Name?.Trim() ?? "",
                DepartmentName = !string.IsNullOrWhiteSpace(b.DepartmentName) ? b.DepartmentName.Trim() : $"สาขา{b.Name?.Trim()}",
                WorkGroup = b.WorkGroup?.Trim() ?? "",
                FullAddress = FormatFullAddress(b),
                Phone = b.Phone?.Trim() ?? "",
                Fax = b.Fax?.Trim() ?? ""
            };
        }

        public static MstAgentBranch? FindBranch(IEnumerable<MstAgentBranch> branches, int? branchId, string? branchNameHint)
        {
            if (branchId.HasValue)
            {
                var byId = branches.FirstOrDefault(b => b.Id == branchId.Value);
                if (byId != null) return byId;
            }
            if (!string.IsNullOrWhiteSpace(branchNameHint))
            {
                var h = branchNameHint.Trim();
                var exact = branches.FirstOrDefault(b =>
                    string.Equals(b.Name?.Trim(), h, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(b.DepartmentName?.Trim(), h, StringComparison.OrdinalIgnoreCase));
                if (exact != null) return exact;

                var stripped = h.Replace("สาขา", "").Trim();
                if (!string.IsNullOrEmpty(stripped))
                {
                    return branches.FirstOrDefault(b =>
                        (!string.IsNullOrEmpty(b.Name) && (b.Name.Contains(stripped, StringComparison.OrdinalIgnoreCase) || stripped.Contains(b.Name, StringComparison.OrdinalIgnoreCase))));
                }
            }
            return null;
        }
    }
}
