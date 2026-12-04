using System;
using System.Collections.Generic;
using System.Linq;
using System.Security.Claims;
using System.Text.Json;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;
using backend.Controllers;
using backend.Models;

namespace backend.Tests
{
    public class DashboardBoardPermissionsTests
    {
        private static JsonElement ToJsonElement(object? value)
        {
            var json = JsonSerializer.Serialize(value, new JsonSerializerOptions
            {
                PropertyNamingPolicy = JsonNamingPolicy.CamelCase
            });
            return JsonDocument.Parse(json).RootElement;
        }

        private static ControllerContext BuildContext(string role, string username = "super1")
        {
            return new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity(new[]
                    {
                        new Claim(ClaimTypes.Name, username),
                        new Claim(ClaimTypes.Role, role)
                    }, "TestAuth"))
                }
            };
        }

        [Fact]
        public async Task DashboardSubBoards_CanBeConfiguredPerRole_AndCoreKeysAreProtected()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            var bmRole = new Role
            {
                Id = 4,
                RoleCode = "branch.manager",
                RoleName = "ผู้จัดการสาขา (Branch Manager)",
                IsSystem = true
            };
            db.Roles.Add(bmRole);

            var dashMenu = new Menu
            {
                Id = 1,
                MenuKey = "dashboard",
                MenuName = "หน้าแรก (Dashboard)",
                Category = "Admin",
                Path = "/admin",
                SortOrder = 1
            };
            var kpiBoard = new Menu
            {
                Id = 105,
                MenuKey = "dashboard_kpi_cards",
                MenuName = "บอร์ดย่อย: การ์ดตัวเลขสรุป KPI (4 ช่อง)",
                Category = "DashboardBoard",
                Path = "/admin#board-kpi",
                SortOrder = 105
            };
            var licenseBoard = new Menu
            {
                Id = 103,
                MenuKey = "dashboard_license_expiry",
                MenuName = "บอร์ดย่อย: แจ้งเตือนใบอนุญาตใกล้หมดอายุ (30/60/90 วัน)",
                Category = "DashboardBoard",
                Path = "/admin#board-license-expiry",
                SortOrder = 103
            };
            db.Menus.AddRange(dashMenu, kpiBoard, licenseBoard);
            await db.SaveChangesAsync();

            var ctrl = new RolesController(db)
            {
                ControllerContext = BuildContext("Superadmin")
            };

            // Superadmin updates branch.manager to show dashboard + licenseBoard, hide kpiBoard
            var updRes = await ctrl.UpdateRole(4, new RolesController.UpdateRoleDto
            {
                RoleName = bmRole.RoleName,
                Description = bmRole.Description,
                Permissions = new List<RolesController.RolePermissionDto>
                {
                    new() { MenuKey = "dashboard", CanView = true, CanEdit = false },
                    new() { MenuKey = "dashboard_license_expiry", CanView = true, CanEdit = false },
                    new() { MenuKey = "dashboard_kpi_cards", CanView = false, CanEdit = false }
                }
            });
            Assert.IsType<OkObjectResult>(updRes);

            // Verify GetRole returns exact category & per-board permissions
            var getRes = Assert.IsType<OkObjectResult>(await ctrl.GetRole(4));
            var json = ToJsonElement(getRes.Value);
            var perms = json.GetProperty("permissions").EnumerateArray().ToList();

            var licPerm = perms.Single(p => p.GetProperty("menuKey").GetString() == "dashboard_license_expiry");
            Assert.Equal("DashboardBoard", licPerm.GetProperty("category").GetString());
            Assert.True(licPerm.GetProperty("canView").GetBoolean());

            var kpiPerm = perms.Single(p => p.GetProperty("menuKey").GetString() == "dashboard_kpi_cards");
            Assert.False(kpiPerm.GetProperty("canView").GetBoolean());

            // Core dashboard sub-board cannot be deleted
            var delRes = await ctrl.DeleteMenu(105);
            Assert.IsType<BadRequestObjectResult>(delRes);
        }
    }
}
