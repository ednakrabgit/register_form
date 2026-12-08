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
    public class MenuHierarchyTests
    {
        private static readonly JsonSerializerOptions CamelJson = new()
        {
            PropertyNamingPolicy = JsonNamingPolicy.CamelCase
        };

        private static RolesController CreateController(backend.Data.AppDbContext db, string role = "Superadmin")
        {
            var claims = new List<Claim>
            {
                new Claim(ClaimTypes.Name, "tester"),
                new Claim(ClaimTypes.Role, role)
            };
            return new RolesController(db)
            {
                ControllerContext = new ControllerContext
                {
                    HttpContext = new DefaultHttpContext
                    {
                        User = new ClaimsPrincipal(new ClaimsIdentity(claims, "TestAuth"))
                    }
                }
            };
        }

        private static void SeedMenus(backend.Data.AppDbContext db)
        {
            db.Menus.AddRange(
                new Menu { Id = 1, MenuKey = "dashboard", MenuName = "Dashboard", Category = "Admin", Path = "/admin", SortOrder = 1 },
                new Menu { Id = 2, MenuKey = "config", MenuName = "ตั้งค่าระบบ (System Config)", Category = "Admin", Path = "/admin/config", SortOrder = 2 },
                new Menu { Id = 3, MenuKey = "users", MenuName = "จัดการผู้ใช้งาน & กำหนดสิทธิ์", Category = "Admin", Path = "/admin/users", SortOrder = 3 },
                new Menu { Id = 4, MenuKey = "master_data", MenuName = "จัดการข้อมูล (Master Data)", Category = "Admin", Path = "/admin/master-data", SortOrder = 4 },
                new Menu { Id = 5, MenuKey = "audit_logs", MenuName = "ประวัติการแก้ไข (Audit Logs)", Category = "Admin", Path = "/admin/audit-logs", SortOrder = 5 },
                new Menu { Id = 6, MenuKey = "system_logs", MenuName = "บันทึกระบบ (System Logs)", Category = "Admin", Path = "/admin/system-logs", SortOrder = 6 }
            );
            db.SaveChanges();
        }

        [Fact]
        public async Task UpdateMenuHierarchy_PersistsParentAndSortOrder_AndGetMenusReturnsOrderedHierarchy()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedMenus(db);

            var controller = CreateController(db, "Superadmin");
            var dto = new RolesController.UpdateMenuHierarchyDto
            {
                Items = new List<RolesController.MenuHierarchyItemDto>
                {
                    new() { Id = 2, MenuKey = "config", ParentMenuKey = null, SortOrder = 1 },
                    new() { Id = 6, MenuKey = "system_logs", ParentMenuKey = "config", SortOrder = 2 },
                    new() { Id = 5, MenuKey = "audit_logs", ParentMenuKey = "config", SortOrder = 3 },
                    new() { Id = 4, MenuKey = "master_data", ParentMenuKey = "config", SortOrder = 4 },
                    new() { Id = 3, MenuKey = "users", ParentMenuKey = "config", SortOrder = 5 },
                    new() { Id = 1, MenuKey = "dashboard", ParentMenuKey = null, SortOrder = 6 }
                }
            };

            var res = Assert.IsType<OkObjectResult>(await controller.UpdateMenuHierarchy(dto));
            var json = JsonSerializer.SerializeToElement(res.Value, CamelJson);
            Assert.Equal(6, json.GetProperty("menus").GetArrayLength());

            var getRes = Assert.IsType<OkObjectResult>(await controller.GetMenus());
            var menus = Assert.IsAssignableFrom<List<Menu>>(getRes.Value);
            Assert.Equal(new[] { "config", "system_logs", "audit_logs", "master_data", "users", "dashboard" }, menus.Select(m => m.MenuKey).ToArray());
            Assert.Null(menus.First(m => m.MenuKey == "config").ParentMenuKey);
            Assert.Equal("config", menus.First(m => m.MenuKey == "users").ParentMenuKey);
            Assert.Equal("config", menus.First(m => m.MenuKey == "system_logs").ParentMenuKey);
        }

        [Fact]
        public async Task UpdateMenuHierarchy_RejectsSelfParentAndDepthOverTwo()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedMenus(db);
            var controller = CreateController(db, "Admin");

            // Self-parent rejected
            var selfParentRes = await controller.UpdateMenuHierarchy(new RolesController.UpdateMenuHierarchyDto
            {
                Items = new List<RolesController.MenuHierarchyItemDto>
                {
                    new() { Id = 2, MenuKey = "config", ParentMenuKey = "config", SortOrder = 1 }
                }
            });
            Assert.IsType<BadRequestObjectResult>(selfParentRes);

            // 3-level nesting rejected (master_data -> users -> config)
            var deepRes = await controller.UpdateMenuHierarchy(new RolesController.UpdateMenuHierarchyDto
            {
                Items = new List<RolesController.MenuHierarchyItemDto>
                {
                    new() { Id = 2, MenuKey = "config", ParentMenuKey = null, SortOrder = 1 },
                    new() { Id = 3, MenuKey = "users", ParentMenuKey = "config", SortOrder = 2 },
                    new() { Id = 4, MenuKey = "master_data", ParentMenuKey = "users", SortOrder = 3 }
                }
            });
            Assert.IsType<BadRequestObjectResult>(deepRes);
        }

        [Fact]
        public async Task ResetMenuHierarchy_RestoresDefaultConfigSubmenus()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedMenus(db);
            // Put dashboard under users initially (custom messy state)
            db.Menus.First(m => m.MenuKey == "dashboard").ParentMenuKey = "users";
            await db.SaveChangesAsync();

            var controller = CreateController(db, "Superadmin");
            var res = Assert.IsType<OkObjectResult>(await controller.ResetMenuHierarchy());
            Assert.Equal(200, res.StatusCode);

            var menus = db.Menus.ToList();
            Assert.Null(menus.First(m => m.MenuKey == "dashboard").ParentMenuKey);
            Assert.Null(menus.First(m => m.MenuKey == "config").ParentMenuKey);
            Assert.Equal("config", menus.First(m => m.MenuKey == "users").ParentMenuKey);
            Assert.Equal("config", menus.First(m => m.MenuKey == "master_data").ParentMenuKey);
            Assert.Equal("config", menus.First(m => m.MenuKey == "audit_logs").ParentMenuKey);
            Assert.Equal("config", menus.First(m => m.MenuKey == "system_logs").ParentMenuKey);
        }

        [Theory]
        [InlineData("Viewer")]
        [InlineData("Applicant")]
        public async Task UpdateMenuHierarchy_ForbidsViewerOrApplicant(string role)
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;
            SeedMenus(db);

            var controller = CreateController(db, role);
            var res = await controller.UpdateMenuHierarchy(new RolesController.UpdateMenuHierarchyDto
            {
                Items = new List<RolesController.MenuHierarchyItemDto>
                {
                    new() { Id = 3, MenuKey = "users", ParentMenuKey = "config", SortOrder = 1 }
                }
            });
            var status = Assert.IsType<ObjectResult>(res);
            Assert.Equal(403, status.StatusCode);
        }
    }
}
