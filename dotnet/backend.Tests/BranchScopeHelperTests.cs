using System;
using System.Collections.Generic;
using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using System.Threading.Tasks;
using Microsoft.AspNetCore.Http;
using Microsoft.IdentityModel.Tokens;
using Xunit;
using backend.Common;
using backend.Models;

namespace backend.Tests
{
    public class BranchScopeHelperTests
    {
        private static string MintJwt(int userId, string username, string role, string? allowedBranchIds = null)
        {
            var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes("ViriyahUnitTestSuperSecretJwtKey_MustBeAtLeast32Chars!"));
            var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
            var claims = new List<Claim>
            {
                new(ClaimTypes.NameIdentifier, userId.ToString()),
                new(ClaimTypes.Name, username),
                new(ClaimTypes.Role, role)
            };
            if (!string.IsNullOrEmpty(allowedBranchIds))
            {
                claims.Add(new Claim("AllowedBranchIds", allowedBranchIds));
            }
            var token = new JwtSecurityToken(
                issuer: "ViriyahTestIssuer",
                audience: "ViriyahTestAudience",
                claims: claims,
                expires: DateTime.UtcNow.AddHours(1),
                signingCredentials: creds);
            return new JwtSecurityTokenHandler().WriteToken(token);
        }

        private static DefaultHttpContext CreateHttpContextWithBearer(string jwt)
        {
            var http = new DefaultHttpContext();
            http.Request.Headers["Authorization"] = $"Bearer {jwt}";
            return http;
        }

        [Fact]
        public void ParseAndSerializeBranchIds_HandlesDuplicatesWhitespaceAndInvalidValues()
        {
            var parsed = BranchScopeHelper.ParseBranchIds(" 11, 5, abc, 11 , 2 , ");
            Assert.Equal(new List<int> { 2, 5, 11 }, parsed);

            Assert.Equal("2,5,11", BranchScopeHelper.SerializeBranchIds(new[] { 11, 2, 5, 2, -1, 0 }));
            Assert.Null(BranchScopeHelper.SerializeBranchIds(Array.Empty<int>()));
        }

        [Theory]
        [InlineData("สาขาพัทยา", "พัทยา")]
        [InlineData("  สาขา กรุงเกษม ", "กรุงเกษม")]
        [InlineData("ขอนแก่น", "ขอนแก่น")]
        [InlineData(null, "")]
        public void NormalizeBranchName_StripsPrefixAndSpaces(string? input, string expected)
        {
            Assert.Equal(expected, BranchScopeHelper.NormalizeBranchName(input));
        }

        [Fact]
        public void RoleHierarchy_EnforcesStrictLevelsAndDefaultPassword()
        {
            Assert.True(RoleHierarchy.CanManageRole("Superadmin", "Admin"));
            Assert.True(RoleHierarchy.CanManageRole("Admin", "branch.manager"));
            Assert.False(RoleHierarchy.CanManageRole("Admin", "Admin"));
            Assert.False(RoleHierarchy.CanManageRole("branch.manager", "Admin"));
            Assert.False(RoleHierarchy.CanManageRole("Viewer", "branch.manager"));
            Assert.True(RoleHierarchy.IsBranchScopedRole("branch.manager"));
            Assert.False(RoleHierarchy.IsBranchScopedRole("Admin"));
            Assert.Equal("56789", RoleHierarchy.GetDefaultPasswordFromNationId("1-1005-00156-78-9"));
            Assert.Null(RoleHierarchy.GetDefaultPasswordFromNationId("123"));
        }

        [Fact]
        public void GetCallerContext_ReadsLiveDbBranchScope_AndEnforcesFailClosed()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            var superadmin = new User { Username = "sa", PasswordHash = "x", Role = "Superadmin", IsActive = true };
            var bmAssigned = new User { Username = "bm1", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = "11,22", IsActive = true };
            var bmEmpty = new User { Username = "bm_empty", PasswordHash = "x", Role = "branch.manager", AllowedBranchIds = null, IsActive = true };
            db.Users.AddRange(superadmin, bmAssigned, bmEmpty);
            db.SaveChanges();

            // Superadmin is NEVER branch-scoped
            var saCtx = BranchScopeHelper.GetCallerContext(CreateHttpContextWithBearer(MintJwt(superadmin.Id, "sa", "Superadmin")), db);
            Assert.False(saCtx.IsBranchScoped);

            // branch.manager reads live DB AllowedBranchIds even if JWT claim is stale ("99")
            var bmCtx = BranchScopeHelper.GetCallerContext(CreateHttpContextWithBearer(MintJwt(bmAssigned.Id, "bm1", "branch.manager", "99")), db);
            Assert.True(bmCtx.IsBranchScoped);
            Assert.Equal(new HashSet<int> { 11, 22 }, bmCtx.AllowedBranchIds);

            // branch.manager with no AllowedBranchIds MUST still be branch-scoped (Fail-Closed)
            var emptyCtx = BranchScopeHelper.GetCallerContext(CreateHttpContextWithBearer(MintJwt(bmEmpty.Id, "bm_empty", "branch.manager")), db);
            Assert.True(emptyCtx.IsBranchScoped);
            Assert.Empty(emptyCtx.AllowedBranchIds);
        }

        [Fact]
        public async Task GetAllowedNationIdsAsync_MatchesBranchIdAndFallbackBrokerBranch_AndFailsClosedOnEmpty()
        {
            using var factory = new TestDbFactory();
            var db = factory.Context;

            db.AgentRegions.Add(new MstAgentRegion { Id = 3, Name = "ภาค 3 (ภาคตะวันออก)" });
            db.AgentBranches.AddRange(
                new MstAgentBranch { Id = 11, Name = "พัทยา", RegionId = 3 },
                new MstAgentBranch { Id = 12, Name = "ชลบุรี", RegionId = 3 }
            );
            db.Persons.AddRange(
                new Person { NationId = "1111111111111", FirstNameTh = "เอ", LastNameTh = "พัทยา" },
                new Person { NationId = "2222222222222", FirstNameTh = "บี", LastNameTh = "พัทยาFallback" },
                new Person { NationId = "3333333333333", FirstNameTh = "ซี", LastNameTh = "ชลบุรี" }
            );
            db.PersonAffiliations.AddRange(
                new PersonAffiliation { NationId = "1111111111111", BranchId = 11 },
                new PersonAffiliation { NationId = "2222222222222", BranchId = null, BrokerBranch = "สาขา พัทยา" },
                new PersonAffiliation { NationId = "3333333333333", BranchId = 12 }
            );
            await db.SaveChangesAsync();

            // Allowed only branch 11
            var allowed = await BranchScopeHelper.GetAllowedNationIdsAsync(db, new HashSet<int> { 11 });
            Assert.Contains("1111111111111", allowed);
            Assert.Contains("2222222222222", allowed);
            Assert.DoesNotContain("3333333333333", allowed);

            // Fail-Closed: empty allowed branches => empty result
            var failClosed = await BranchScopeHelper.GetAllowedNationIdsAsync(db, new HashSet<int>());
            Assert.Empty(failClosed);
        }
    }
}
