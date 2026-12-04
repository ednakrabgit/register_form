using System;
using System.Collections.Generic;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using backend.Data;

namespace backend.Tests
{
    /// <summary>
    /// Creates an isolated SQLite in-memory AppDbContext for fast, realistic integration tests.
    /// </summary>
    public sealed class TestDbFactory : IDisposable
    {
        private readonly SqliteConnection _connection;
        public AppDbContext Context { get; }

        public TestDbFactory()
        {
            _connection = new SqliteConnection("DataSource=:memory:");
            _connection.Open();

            var options = new DbContextOptionsBuilder<AppDbContext>()
                .UseSqlite(_connection)
                .Options;

            Context = new AppDbContext(options);
            Context.Database.EnsureCreated();
        }

        public static IConfiguration CreateTestConfiguration()
        {
            var settings = new Dictionary<string, string?>
            {
                ["Jwt:Key"] = "ViriyahUnitTestSuperSecretJwtKey_MustBeAtLeast32Chars!",
                ["Jwt:Issuer"] = "ViriyahTestIssuer",
                ["Jwt:Audience"] = "ViriyahTestAudience"
            };
            return new ConfigurationBuilder()
                .AddInMemoryCollection(settings)
                .Build();
        }

        public void Dispose()
        {
            Context.Dispose();
            _connection.Close();
            _connection.Dispose();
        }
    }
}
