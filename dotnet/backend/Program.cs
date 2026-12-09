using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using backend.Data;
using backend.Common;
using backend.Repositories;
using Microsoft.AspNetCore.HttpOverrides;
using Serilog;
using Microsoft.Extensions.FileProviders;
using System.IO;

Log.Logger = new LoggerConfiguration()
    .WriteTo.Console()
    .WriteTo.File("logs/log-.txt", rollingInterval: RollingInterval.Day)
    .CreateBootstrapLogger();

try
{
    Log.Information("Starting web application");
    var builder = WebApplication.CreateBuilder(args);

    builder.Services.AddSerilog((services, lc) => lc
        .ReadFrom.Configuration(builder.Configuration)
        .ReadFrom.Services(services)
        .Enrich.FromLogContext()
        .WriteTo.Console()
        .WriteTo.File("logs/log-.txt", rollingInterval: RollingInterval.Day));

    // Add services to the container.

// Configure Database Connection using EF Core
// NOTE: This uses MySQL. When migrating to SQL Server with Data API builder, 
// you will replace this ORM setup with a typed HttpClient to the REST endpoint.
var connectionString = builder.Configuration.GetConnectionString("DefaultConnection");
builder.Services.AddDbContext<AppDbContext>(options =>
{
    var isCloudRun = !string.IsNullOrEmpty(Environment.GetEnvironmentVariable("K_SERVICE"));
    var dbPath = Path.Combine(AppContext.BaseDirectory, "app.db");
    if (!File.Exists(dbPath))
    {
        dbPath = Path.Combine(Directory.GetCurrentDirectory(), "app.db");
    }

    var isExplicitSqlite = connectionString?.Contains(".db", StringComparison.OrdinalIgnoreCase) == true;
    if (isCloudRun || isExplicitSqlite || (File.Exists(dbPath) && (string.IsNullOrEmpty(connectionString) || (connectionString.Contains("localhost", StringComparison.OrdinalIgnoreCase) && isCloudRun))))
    {
        var sqliteConnStr = (isExplicitSqlite && connectionString!.Contains("Data Source=", StringComparison.OrdinalIgnoreCase))
            ? connectionString
            : $"Data Source={dbPath}";
        Serilog.Log.Information("Using SQLite Database: {SqliteConnStr}", sqliteConnStr);
        options.UseSqlite(sqliteConnStr);
    }
    else
    {
        Serilog.Log.Information("Using SQL Server Database Connection");
        options.UseSqlServer(connectionString);
    }
});

var mySqlConnectionString = builder.Configuration.GetConnectionString("MySqlConnection");
builder.Services.AddDbContext<MySqlDbContext>(options =>
    options.UseMySql(mySqlConnectionString, ServerVersion.Parse("8.0.30-mysql")));

// Dependency Injection for Repositories
builder.Services.AddScoped<IRegisterRepository, RegisterRepository>();
builder.Services.AddScoped<IRegisterHistoryRepository, RegisterHistoryRepository>();
builder.Services.AddScoped<backend.Services.TrainingImportService>();
builder.Services.AddSingleton<backend.Services.IGcsStorageService, backend.Services.GcsStorageService>();
builder.Services.AddSingleton<backend.Services.IImageOrientationService, backend.Services.ImageOrientationService>();
builder.Services.AddSingleton<backend.Services.IImageProcessingService, backend.Services.ImageProcessingService>();
builder.Services.AddHttpClient<backend.Services.OicApiService>();
builder.Services.AddHostedService<backend.Services.OicFileWatcherService>();

builder.Services.AddControllers()
    .AddJsonOptions(options =>
    {
        options.JsonSerializerOptions.ReferenceHandler = System.Text.Json.Serialization.ReferenceHandler.IgnoreCycles;
    })
    .ConfigureApiBehaviorOptions(options =>
    {
        options.InvalidModelStateResponseFactory = context =>
        {
            var errors = context.ModelState.Values.SelectMany(v => v.Errors).Select(e => e.ErrorMessage);
            Serilog.Log.Error("Model State Validation Failed: {Errors}", string.Join(", ", errors));
            return new Microsoft.AspNetCore.Mvc.BadRequestObjectResult(context.ModelState);
        };
    });
// Learn more about configuring Swagger/OpenAPI at https://aka.ms/aspnetcore/swashbuckle
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(options =>
{
    var xmlFilename = $"{System.Reflection.Assembly.GetExecutingAssembly().GetName().Name}.xml";
    options.IncludeXmlComments(Path.Combine(AppContext.BaseDirectory, xmlFilename));
});

// Configure CORS for the React frontend (Local & Cloud Run)
builder.Services.AddCors(options =>
{
    options.AddPolicy("AllowFrontend", policy =>
    {
        policy.SetIsOriginAllowed(_ => true)
              .AllowAnyHeader()
              .AllowAnyMethod()
              .AllowCredentials()
              .WithExposedHeaders("X-Export-Audit-Id");
    });
});

// Enable Gzip/Brotli HTTP response compression (dramatically speeds up large JSON exports)
builder.Services.AddResponseCompression(options =>
{
    options.EnableForHttps = true;
});

// Configure JWT Bearer Authentication matching AuthController token signing
var jwtSecretKey = builder.Configuration["Jwt:SecretKey"] ?? "default_secret_key_needs_to_be_long_enough_for_hs256";
var jwtKeyBytes = System.Text.Encoding.ASCII.GetBytes(jwtSecretKey);
builder.Services.AddAuthentication(Microsoft.AspNetCore.Authentication.JwtBearer.JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(options =>
    {
        options.RequireHttpsMetadata = false;
        options.SaveToken = true;
        options.TokenValidationParameters = new Microsoft.IdentityModel.Tokens.TokenValidationParameters
        {
            ValidateIssuerSigningKey = true,
            IssuerSigningKey = new Microsoft.IdentityModel.Tokens.SymmetricSecurityKey(jwtKeyBytes),
            ValidateIssuer = false,
            ValidateAudience = false,
            ClockSkew = TimeSpan.FromMinutes(2)
        };
    });

// Configure ASP.NET Core Sliding Window RateLimiter per client IP
builder.Services.AddViriyahRateLimiting(builder.Configuration);

builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownNetworks.Clear();
    options.KnownProxies.Clear();
});

var app = builder.Build();

// Auto-migrate and seed database
try
{
    using (var scope = app.Services.CreateScope())
    {
        var context = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        
        // In a legacy DB scenario, EnsureCreated ignores everything if the DB exists.
        // Instead, we get the create script and run it command by command, ignoring "Table already exists" errors.
        // Ensure DB exists (without running schema scripts which contain GO)
        context.Database.EnsureCreated();

        if (context.Database.IsSqlite())
        {
            context.Database.ExecuteSqlRaw("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
            try { context.Database.ExecuteSqlRaw("ALTER TABLE person ADD COLUMN Remark TEXT;"); } catch {}
            try { context.Database.ExecuteSqlRaw("ALTER TABLE personaffiliation ADD COLUMN OldAgentCodeVoluntary TEXT;"); } catch {}
            try { context.Database.ExecuteSqlRaw("ALTER TABLE personaffiliation ADD COLUMN OldAgentCodeCompulsory TEXT;"); } catch {}
            // Performance indexes for fast course/export queries
            string[] sqliteIndexes = new[]
            {
                @"CREATE TABLE IF NOT EXISTS trn_attendance_checkin (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    nation_id TEXT NOT NULL,
                    course_id INTEGER NULL,
                    course_date_id INTEGER NULL,
                    renew_other_id INTEGER NULL,
                    session_key TEXT NOT NULL,
                    session_label TEXT NULL,
                    branch_id INTEGER NULL,
                    checked_in_at TEXT NOT NULL,
                    checked_in_by TEXT NULL,
                    method TEXT NOT NULL DEFAULT 'qr',
                    note TEXT NULL
                );",
                "CREATE UNIQUE INDEX IF NOT EXISTS UX_trn_attendance_nation_session ON trn_attendance_checkin (nation_id, session_key);",
                "CREATE INDEX IF NOT EXISTS IX_trn_attendance_session ON trn_attendance_checkin (session_key);",
                "CREATE INDEX IF NOT EXISTS IX_personcourse_CourseId_DateId ON personcourse (CourseId, CourseDateId);",
                "CREATE INDEX IF NOT EXISTS IX_personcourse_CourseId_RenewOtherId ON personcourse (CourseId, RenewOtherId);",
                "CREATE INDEX IF NOT EXISTS IX_personothersalesarea_OtherId ON personothersalesarea (OtherId);",
                "CREATE INDEX IF NOT EXISTS IX_personothercompanies_OtherId ON personothercompanies (OtherId);",
                "CREATE INDEX IF NOT EXISTS IX_personotherspecialty_OtherId ON personotherspecialty (OtherId);",
                @"CREATE TABLE IF NOT EXISTS trn_export_audit_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NULL,
                    exporter_username TEXT NOT NULL,
                    exporter_role TEXT NULL,
                    report_source TEXT NOT NULL DEFAULT 'export_data',
                    report_title TEXT NULL,
                    file_format TEXT NOT NULL DEFAULT 'xlsx',
                    file_name TEXT NULL,
                    row_count INTEGER NOT NULL DEFAULT 0,
                    column_mode TEXT NULL,
                    filter_criteria_json TEXT NULL,
                    filter_summary TEXT NULL,
                    branch_scope TEXT NULL,
                    ip_address TEXT NULL,
                    user_agent TEXT NULL,
                    status TEXT NOT NULL DEFAULT 'Success',
                    preset_name TEXT NULL,
                    exported_at TEXT NOT NULL
                );",
                "CREATE INDEX IF NOT EXISTS IX_trn_export_audit_log_exported_at ON trn_export_audit_log (exported_at);",
                "CREATE INDEX IF NOT EXISTS IX_trn_export_audit_log_username ON trn_export_audit_log (exporter_username);",
                @"CREATE TABLE IF NOT EXISTS mst_report_presets (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    description TEXT NULL,
                    report_source TEXT NOT NULL DEFAULT 'export_data',
                    owner_user_id INTEGER NULL,
                    owner_username TEXT NOT NULL,
                    is_shared INTEGER NOT NULL DEFAULT 0,
                    config_json TEXT NOT NULL DEFAULT '{}',
                    use_count INTEGER NOT NULL DEFAULT 0,
                    last_used_at TEXT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );",
                "CREATE INDEX IF NOT EXISTS IX_mst_report_presets_owner ON mst_report_presets (owner_username);",
                @"CREATE TABLE IF NOT EXISTS mst_announcements (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    severity TEXT NOT NULL DEFAULT 'Info',
                    target_audience TEXT NOT NULL DEFAULT 'public,applicant,branch_manager',
                    link_url TEXT NULL,
                    link_label TEXT NULL,
                    start_at TEXT NULL,
                    end_at TEXT NULL,
                    is_active INTEGER NOT NULL DEFAULT 1,
                    is_dismissible INTEGER NOT NULL DEFAULT 1,
                    display_order INTEGER NOT NULL DEFAULT 0,
                    created_by TEXT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );",
                "CREATE INDEX IF NOT EXISTS IX_mst_announcements_active ON mst_announcements (is_active, start_at, end_at);"
            };
            foreach (var idxSql in sqliteIndexes)
            {
                try
                {
                    using var cmd = context.Database.GetDbConnection().CreateCommand();
                    if (cmd.Connection!.State != System.Data.ConnectionState.Open) cmd.Connection.Open();
                    cmd.CommandText = idxSql;
                    cmd.ExecuteNonQuery();
                }
                catch (Exception idxEx)
                {
                    Serilog.Log.Warning(idxEx, "SQLite startup DDL skipped: {Message}", idxEx.Message);
                }
            }

            // Ensure new columns on existing SQLite tables (ConsentVersion, Seat Quota & Waitlist)
            void EnsureSqliteColumn(string tableName, string colName, string colDef)
            {
                try
                {
                    using var cmd = context.Database.GetDbConnection().CreateCommand();
                    cmd.CommandText = $"PRAGMA table_info({tableName});";
                    if (cmd.Connection!.State != System.Data.ConnectionState.Open) cmd.Connection.Open();
                    var cols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                    using (var r = cmd.ExecuteReader())
                    {
                        while (r.Read()) cols.Add(r.GetString(1));
                    }
                    if (!cols.Contains(colName))
                    {
                        context.Database.ExecuteSqlRaw($"ALTER TABLE {tableName} ADD COLUMN {colName} {colDef};");
                    }
                }
                catch { }
            }

            foreach (var tbl in new[] { "mst_renew_dates", "mst_renew_other", "mst_renew_basic" })
            {
                EnsureSqliteColumn(tbl, "max_seats", "INTEGER NOT NULL DEFAULT 0");
                EnsureSqliteColumn(tbl, "waitlist_enabled", "INTEGER NOT NULL DEFAULT 0");
            }
            EnsureSqliteColumn("person", "TrainingCycleResetAt", "TEXT NULL");
            EnsureSqliteColumn("person", "TrainingCycleResetBy", "TEXT NULL");
            EnsureSqliteColumn("personcourse", "SeatStatus", "TEXT NULL DEFAULT 'confirmed'");
            EnsureSqliteColumn("personcourse", "WaitlistPosition", "INTEGER NULL");
            EnsureSqliteColumn("personregistration", "ConsentVersion", "TEXT NULL");
            EnsureSqliteColumn("personregistration", "ConsentAcceptedAt", "TEXT NULL");
            EnsureSqliteColumn("persondocument", "VerifyStatus", "TEXT NOT NULL DEFAULT 'Pending'");
            EnsureSqliteColumn("persondocument", "RejectReason", "TEXT NULL");
            EnsureSqliteColumn("persondocument", "VerifiedBy", "TEXT NULL");
            EnsureSqliteColumn("persondocument", "VerifiedAt", "TEXT NULL");
            EnsureSqliteColumn("admin_menus", "ParentMenuKey", "TEXT NULL");
        }
        else if (context.Database.IsSqlServer())
        {
        // Ensure new columns exist
        string[] schemaMigrations = new[]
        {
            "IF OBJECT_ID('person', 'U') IS NOT NULL AND COL_LENGTH('person', 'Remark') IS NULL BEGIN ALTER TABLE person ADD Remark NVARCHAR(MAX) NULL; END",
            "IF OBJECT_ID('person', 'U') IS NOT NULL AND COL_LENGTH('person', 'TrainingCycleResetAt') IS NULL BEGIN ALTER TABLE person ADD TrainingCycleResetAt DATETIME2 NULL; END",
            "IF OBJECT_ID('person', 'U') IS NOT NULL AND COL_LENGTH('person', 'TrainingCycleResetBy') IS NULL BEGIN ALTER TABLE person ADD TrainingCycleResetBy NVARCHAR(100) NULL; END",
            "IF OBJECT_ID('personregistration', 'U') IS NOT NULL AND COL_LENGTH('personregistration', 'DeductionPrivilege') IS NULL BEGIN ALTER TABLE personregistration ADD DeductionPrivilege NVARCHAR(MAX) NULL; END",
            "IF OBJECT_ID('personregistration', 'U') IS NOT NULL AND COL_LENGTH('personregistration', 'MasterDegreeStatus') IS NULL BEGIN ALTER TABLE personregistration ADD MasterDegreeStatus NVARCHAR(MAX) NULL; END",
            "IF OBJECT_ID('personregistration', 'U') IS NOT NULL AND COL_LENGTH('personregistration', 'ConsentVersion') IS NULL BEGIN ALTER TABLE personregistration ADD ConsentVersion NVARCHAR(50) NULL; END",
            "IF OBJECT_ID('personregistration', 'U') IS NOT NULL AND COL_LENGTH('personregistration', 'ConsentAcceptedAt') IS NULL BEGIN ALTER TABLE personregistration ADD ConsentAcceptedAt DATETIME2 NULL; END",
            "IF OBJECT_ID('personcourse', 'U') IS NOT NULL AND COL_LENGTH('personcourse', 'SeatStatus') IS NULL BEGIN ALTER TABLE personcourse ADD SeatStatus NVARCHAR(20) NULL CONSTRAINT DF_personcourse_SeatStatus DEFAULT 'confirmed'; END",
            "IF OBJECT_ID('personcourse', 'U') IS NOT NULL AND COL_LENGTH('personcourse', 'WaitlistPosition') IS NULL BEGIN ALTER TABLE personcourse ADD WaitlistPosition INT NULL; END",
            "IF OBJECT_ID('persondocument', 'U') IS NOT NULL AND COL_LENGTH('persondocument', 'VerifyStatus') IS NULL BEGIN ALTER TABLE persondocument ADD VerifyStatus NVARCHAR(30) NOT NULL CONSTRAINT DF_persondocument_VerifyStatus DEFAULT 'Pending'; END",
            "IF OBJECT_ID('persondocument', 'U') IS NOT NULL AND COL_LENGTH('persondocument', 'RejectReason') IS NULL BEGIN ALTER TABLE persondocument ADD RejectReason NVARCHAR(500) NULL; END",
            "IF OBJECT_ID('persondocument', 'U') IS NOT NULL AND COL_LENGTH('persondocument', 'VerifiedBy') IS NULL BEGIN ALTER TABLE persondocument ADD VerifiedBy NVARCHAR(150) NULL; END",
            "IF OBJECT_ID('persondocument', 'U') IS NOT NULL AND COL_LENGTH('persondocument', 'VerifiedAt') IS NULL BEGIN ALTER TABLE persondocument ADD VerifiedAt DATETIME2 NULL; END",
            "IF OBJECT_ID('personaffiliation', 'U') IS NOT NULL AND COL_LENGTH('personaffiliation', 'OldAgentCodeVoluntary') IS NULL BEGIN ALTER TABLE personaffiliation ADD OldAgentCodeVoluntary NVARCHAR(50) NULL; END",
            "IF OBJECT_ID('personaffiliation', 'U') IS NOT NULL AND COL_LENGTH('personaffiliation', 'OldAgentCodeCompulsory') IS NULL BEGIN ALTER TABLE personaffiliation ADD OldAgentCodeCompulsory NVARCHAR(50) NULL; END",
            "DECLARE @qtables TABLE (name VARCHAR(100)); INSERT INTO @qtables VALUES ('mst_renew_dates'), ('mst_renew_other'), ('mst_renew_basic'); DECLARE @qtbl VARCHAR(100); DECLARE q_cur CURSOR FOR SELECT name FROM @qtables; OPEN q_cur; FETCH NEXT FROM q_cur INTO @qtbl; WHILE @@FETCH_STATUS = 0 BEGIN IF OBJECT_ID(@qtbl, 'U') IS NOT NULL BEGIN IF COL_LENGTH(@qtbl, 'max_seats') IS NULL EXEC('ALTER TABLE ' + @qtbl + ' ADD max_seats INT NOT NULL DEFAULT 0;'); IF COL_LENGTH(@qtbl, 'waitlist_enabled') IS NULL EXEC('ALTER TABLE ' + @qtbl + ' ADD waitlist_enabled BIT NOT NULL DEFAULT 0;'); END; FETCH NEXT FROM q_cur INTO @qtbl; END; CLOSE q_cur; DEALLOCATE q_cur;",
            "IF OBJECT_ID('registrations', 'U') IS NOT NULL AND COL_LENGTH('registrations', 'master_degree_status') IS NULL BEGIN ALTER TABLE registrations ADD master_degree_status NVARCHAR(MAX) NULL; END",
            "IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_course', 'default_pillar_id') IS NULL BEGIN ALTER TABLE mst_renew_course ADD default_pillar_id INT NULL; END",
            "IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_course', 'course_code') IS NOT NULL BEGIN ALTER TABLE mst_renew_course DROP COLUMN course_code; END",
            "IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_course', 'announcement_code') IS NOT NULL BEGIN ALTER TABLE mst_renew_course DROP COLUMN announcement_code; END",
            "IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_course', 'course_short_name') IS NOT NULL BEGIN ALTER TABLE mst_renew_course DROP COLUMN course_short_name; END",
            "IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_course', 'curriculum_code') IS NOT NULL BEGIN ALTER TABLE mst_renew_course DROP COLUMN curriculum_code; END",
            "IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_course', 'oic_course_code') IS NOT NULL BEGIN ALTER TABLE mst_renew_course DROP COLUMN oic_course_code; END",
            "IF OBJECT_ID('mst_renew_basic', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_basic', 'course_code') IS NOT NULL BEGIN ALTER TABLE mst_renew_basic DROP COLUMN course_code; END",
            "IF OBJECT_ID('mst_renew_basic', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_basic', 'announcement_code') IS NOT NULL BEGIN ALTER TABLE mst_renew_basic DROP COLUMN announcement_code; END",
            "IF OBJECT_ID('mst_renew_basic', 'U') IS NOT NULL AND COL_LENGTH('mst_renew_basic', 'course_short_name') IS NOT NULL BEGIN ALTER TABLE mst_renew_basic DROP COLUMN course_short_name; END",
            "IF OBJECT_ID('mst_course_curriculum', 'U') IS NULL BEGIN CREATE TABLE mst_course_curriculum (id INT IDENTITY(1,1) PRIMARY KEY, course_type NVARCHAR(20) NOT NULL, course_id INT NOT NULL, agent_type NVARCHAR(20) NULL, training_course_code NVARCHAR(100) NULL, announcement_code NVARCHAR(100) NULL, curriculum_code NVARCHAR(100) NULL, course_short_name NVARCHAR(100) NULL, display_order INT DEFAULT 0, status NVARCHAR(20) DEFAULT 'active'); END",
            "IF OBJECT_ID('trn_training_result', 'U') IS NULL BEGIN CREATE TABLE trn_training_result (id INT IDENTITY(1,1) PRIMARY KEY, nation_id NVARCHAR(13) NULL, person_registration_id INT NULL, original_license_no NVARCHAR(50) NULL, training_course_code NVARCHAR(100) NULL, training_course_name NVARCHAR(500) NULL, training_date_display NVARCHAR(100) NULL, training_status NVARCHAR(50) NULL, deduction_privilege NVARCHAR(10) NULL, deduction_doc_status NVARCHAR(50) NULL, progress_percent NVARCHAR(20) NULL, score_percent NVARCHAR(20) NULL, enrollment_url NVARCHAR(1000) NULL, verified_title_th NVARCHAR(100) NULL, verified_first_name_th NVARCHAR(200) NULL, verified_last_name_th NVARCHAR(200) NULL, verified_license_no NVARCHAR(50) NULL, verified_license_issue_date NVARCHAR(50) NULL, verified_license_expiry_date NVARCHAR(50) NULL, verified_applicant_type NVARCHAR(100) NULL, verified_license_type NVARCHAR(200) NULL, verified_insurance_type NVARCHAR(200) NULL, stamp_date DATETIME DEFAULT GETDATE(), import_file_name NVARCHAR(500) NULL, is_data_mismatch NVARCHAR(10) DEFAULT 'N'); END",
            "IF OBJECT_ID('trn_export_audit_log', 'U') IS NULL BEGIN CREATE TABLE trn_export_audit_log (id INT IDENTITY(1,1) PRIMARY KEY, user_id INT NULL, exporter_username NVARCHAR(150) NOT NULL, exporter_role NVARCHAR(80) NULL, report_source NVARCHAR(80) NOT NULL DEFAULT 'export_data', report_title NVARCHAR(250) NULL, file_format NVARCHAR(30) NOT NULL DEFAULT 'xlsx', file_name NVARCHAR(300) NULL, row_count INT NOT NULL DEFAULT 0, column_mode NVARCHAR(50) NULL, filter_criteria_json NVARCHAR(MAX) NULL, filter_summary NVARCHAR(600) NULL, branch_scope NVARCHAR(250) NULL, ip_address NVARCHAR(100) NULL, user_agent NVARCHAR(250) NULL, status NVARCHAR(30) NOT NULL DEFAULT 'Success', preset_name NVARCHAR(150) NULL, exported_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()); END",
            "IF OBJECT_ID('mst_report_presets', 'U') IS NULL BEGIN CREATE TABLE mst_report_presets (id INT IDENTITY(1,1) PRIMARY KEY, name NVARCHAR(120) NOT NULL, description NVARCHAR(400) NULL, report_source NVARCHAR(60) NOT NULL DEFAULT 'export_data', owner_user_id INT NULL, owner_username NVARCHAR(150) NOT NULL, is_shared BIT NOT NULL DEFAULT 0, config_json NVARCHAR(MAX) NOT NULL DEFAULT '{}', use_count INT NOT NULL DEFAULT 0, last_used_at DATETIME2 NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()); END",
            "IF OBJECT_ID('mst_announcements', 'U') IS NULL BEGIN CREATE TABLE mst_announcements (id INT IDENTITY(1,1) PRIMARY KEY, title NVARCHAR(200) NOT NULL, message NVARCHAR(1500) NOT NULL, severity NVARCHAR(20) NOT NULL DEFAULT 'Info', target_audience NVARCHAR(150) NOT NULL DEFAULT 'public,applicant,branch_manager', link_url NVARCHAR(500) NULL, link_label NVARCHAR(100) NULL, start_at DATETIME2 NULL, end_at DATETIME2 NULL, is_active BIT NOT NULL DEFAULT 1, is_dismissible BIT NOT NULL DEFAULT 1, display_order INT NOT NULL DEFAULT 0, created_by NVARCHAR(150) NULL, created_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME(), updated_at DATETIME2 NOT NULL DEFAULT SYSUTCDATETIME()); END",
            "IF OBJECT_ID('admin_menus', 'U') IS NOT NULL AND COL_LENGTH('admin_menus', 'ParentMenuKey') IS NULL BEGIN ALTER TABLE admin_menus ADD ParentMenuKey NVARCHAR(50) NULL; END",
            "DECLARE @tables TABLE (name VARCHAR(100)); INSERT INTO @tables VALUES ('mst_titles'), ('mst_gender'), ('mst_blood'), ('mst_religion'), ('mst_territories'), ('mst_expertises'), ('mst_companies'), ('mst_renew_pillars'), ('mst_renew_basic'), ('mst_renew_other'), ('mst_renew_dates'), ('mst_renew_course'), ('mst_provinces'), ('mst_districts'), ('mst_sub_districts'), ('mst_agent_regions'), ('mst_agent_branches'); DECLARE @tbl VARCHAR(100); DECLARE tbl_cursor CURSOR FOR SELECT name FROM @tables; OPEN tbl_cursor; FETCH NEXT FROM tbl_cursor INTO @tbl; WHILE @@FETCH_STATUS = 0 BEGIN IF OBJECT_ID(@tbl, 'U') IS NOT NULL BEGIN IF COL_LENGTH(@tbl, 'is_active_backend') IS NULL EXEC('ALTER TABLE ' + @tbl + ' ADD is_active_backend BIT NOT NULL DEFAULT 1;'); IF COL_LENGTH(@tbl, 'is_active_frontend') IS NULL EXEC('ALTER TABLE ' + @tbl + ' ADD is_active_frontend BIT NOT NULL DEFAULT 1;'); IF COL_LENGTH(@tbl, 'start_active_datetime') IS NULL EXEC('ALTER TABLE ' + @tbl + ' ADD start_active_datetime DATETIME NULL;'); IF COL_LENGTH(@tbl, 'end_active_datetime') IS NULL EXEC('ALTER TABLE ' + @tbl + ' ADD end_active_datetime DATETIME NULL;'); END; FETCH NEXT FROM tbl_cursor INTO @tbl; END; CLOSE tbl_cursor; DEALLOCATE tbl_cursor;"
        };

        foreach (var sql in schemaMigrations)
        {
            try
            {
                using var cmd = context.Database.GetDbConnection().CreateCommand();
                if (cmd.Connection!.State != System.Data.ConnectionState.Open) cmd.Connection.Open();
                cmd.CommandText = sql;
                cmd.ExecuteNonQuery();
            }
            catch (Exception ex)
            {
                Console.WriteLine($"Warning: Migration '{sql}' skipped: {ex.Message}");
            }
        }

        try
        {
            context.Database.ExecuteSqlRaw(@"
                IF OBJECT_ID('mst_course_curriculum', 'U') IS NOT NULL AND OBJECT_ID('mst_course_detail', 'U') IS NOT NULL
                BEGIN
                    -- 1. Insert any missing curriculum packages from mst_course_detail
                    INSERT INTO mst_course_curriculum (course_type, course_id, agent_type, training_course_code, announcement_code, curriculum_code, course_short_name, display_order, status)
                    SELECT d.course_type, d.course_id, d.agent_type, d.course_code, d.announcement_code, d.curriculum_code, d.course_short_name, MIN(d.display_order), 'active'
                    FROM mst_course_detail d
                    LEFT JOIN mst_course_curriculum c ON 
                        d.course_type = c.course_type AND 
                        d.course_id = c.course_id AND 
                        ISNULL(d.agent_type,'') = ISNULL(c.agent_type,'') AND
                        ISNULL(d.course_code,'') = ISNULL(c.training_course_code,'') AND
                        ISNULL(d.curriculum_code,'') = ISNULL(c.curriculum_code,'')
                    WHERE c.id IS NULL
                    GROUP BY d.course_type, d.course_id, d.agent_type, d.course_code, d.announcement_code, d.curriculum_code, d.course_short_name;

                    -- 2. Insert any missing sub-details linked by curriculum ID
                    INSERT INTO mst_course_sub_detail (curriculum_id, oic_course_code, sub_course_name, display_order, status)
                    SELECT c.id, d.oic_course_code, d.sub_course_name, d.display_order, d.status
                    FROM mst_course_detail d
                    INNER JOIN mst_course_curriculum c ON 
                        d.course_type = c.course_type AND 
                        d.course_id = c.course_id AND 
                        ISNULL(d.agent_type,'') = ISNULL(c.agent_type,'') AND
                        ISNULL(d.course_code,'') = ISNULL(c.training_course_code,'') AND
                        ISNULL(d.curriculum_code,'') = ISNULL(c.curriculum_code,'')
                    LEFT JOIN mst_course_sub_detail s ON
                        s.curriculum_id = c.id AND
                        ISNULL(s.oic_course_code,'') = ISNULL(d.oic_course_code,'') AND
                        ISNULL(s.sub_course_name,'') = ISNULL(d.sub_course_name,'')
                    WHERE s.id IS NULL;

                    -- 3. Drop legacy mst_course_detail table
                    DROP TABLE mst_course_detail;
                END
            ");
        }
        catch (Exception ex)
        {
            Serilog.Log.Error(ex, "Failed to execute mst_course_curriculum migration from mst_course_detail");
        }

        try 
        {
            context.Database.ExecuteSqlRaw("IF COL_LENGTH('oic_raw_api_store', 'is_latest') IS NULL BEGIN ALTER TABLE oic_raw_api_store ADD is_latest BIT DEFAULT 0 NOT NULL; END");
            context.Database.ExecuteSqlRaw(@"
                WITH LatestRecords AS (
                    SELECT raw_id, ROW_NUMBER() OVER(PARTITION BY id_card_number ORDER BY raw_id DESC) as rn
                    FROM oic_raw_api_store
                )
                UPDATE oic_raw_api_store
                SET is_latest = CASE WHEN l.rn = 1 THEN 1 ELSE 0 END
                FROM oic_raw_api_store o
                INNER JOIN LatestRecords l ON o.raw_id = l.raw_id;
            ");

            context.Database.ExecuteSqlRaw("IF COL_LENGTH('oic_agent_profile_store', 'is_latest') IS NULL BEGIN ALTER TABLE oic_agent_profile_store ADD is_latest BIT DEFAULT 0 NOT NULL; END");
            context.Database.ExecuteSqlRaw(@"
                WITH LatestProfiles AS (
                    SELECT profile_id, ROW_NUMBER() OVER(PARTITION BY id_card_number ORDER BY profile_id DESC) as rn
                    FROM oic_agent_profile_store
                )
                UPDATE oic_agent_profile_store
                SET is_latest = CASE WHEN l.rn = 1 THEN 1 ELSE 0 END
                FROM oic_agent_profile_store p
                INNER JOIN LatestProfiles l ON p.profile_id = l.profile_id;
            ");

            context.Database.ExecuteSqlRaw(@"
                IF OBJECT_ID('mst_renew_course', 'U') IS NOT NULL
                BEGIN
                    UPDATE mst_renew_course SET name = N'การกำกับดูแลบริษัทประกันภัยตามระดับความเสี่ยง' WHERE id = 1;
                    UPDATE mst_renew_course SET name = N'การจัดการสินไหมทดแทน Non-Motor' WHERE id = 2;
                    UPDATE mst_renew_course SET name = N'การประกันภัยความเสี่ยงภัยทรัพย์สิน' WHERE id = 3;
                    UPDATE mst_renew_course SET name = N'การวางแผนเพื่อวัยเกษียณ' WHERE id = 4;
                    UPDATE mst_renew_course SET name = N'การวางแผนภาษีสำหรับตัวแทนและนายหน้าประกันภัย' WHERE id = 5;
                    UPDATE mst_renew_course SET name = N'การประกันภัยต่อ' WHERE id = 6;
                    UPDATE mst_renew_course SET name = N'จรรยาบรรณและศีลธรรมของตัวแทน/นายหน้าประกันภัย' WHERE id = 7;
                    UPDATE mst_renew_course SET name = N'พระราชบัญญัติจราจรทางบก พ.ศ.2522 (แก้ไขเพิ่มเติม 2562)และการพิจารณาคดีแพ่ง/คดีอาญา จากเหตุที่เกิดจากอุบัติเหตุจราจร' WHERE id = 8;
                    UPDATE mst_renew_course SET name = N'พระราชบัญญัติคุ้มครองข้อมูลส่วนบุคคล' WHERE id = 9;
                    UPDATE mst_renew_course SET name = N'เสนอขายถูกหลักประกันภัยเติบโต' WHERE id = 10;
                    UPDATE mst_renew_course SET name = N'กฎหมายว่าด้วยการป้องกันและปราบปรามการฟอกเงินและต่อต้านการสนับสนุนทางการเงินแก่การก่อการร้าย' WHERE id = 11;
                    UPDATE mst_renew_course SET name = N'กรมธรรม์ประกันภัยรถยนต์ไฟฟ้ารวมการคุ้มครองผู้ประสบภัยจากรถ' WHERE id = 12;
                    UPDATE mst_renew_course SET name = N'พ.ร.บ.การทวงถามหนี้' WHERE id = 13;
                    UPDATE mst_renew_course SET name = N'ความเสี่ยงต่อความรับผิดในฐานะตัวแทน/นายหน้าประกันภัย' WHERE id = 14;
                    UPDATE mst_renew_course SET name = N'การตลาดยุคใหม่' WHERE id = 15;
                    UPDATE mst_renew_course SET name = N'รู้จักประกันภัยสุขภาพ' WHERE id = 16;
                    UPDATE mst_renew_course SET name = N'การพิจารณารับประกันภัยรถยนต์' WHERE id = 17;
                END

                IF OBJECT_ID('mst_agent_branches', 'U') IS NOT NULL
                BEGIN
                    UPDATE mst_agent_branches SET name = N'กิจกรรมพิเศษ1' WHERE id = 35;
                    UPDATE mst_agent_branches SET name = N'กิจกรรมพิเศษ2' WHERE id = 36;
                END

                IF OBJECT_ID('mst_course_curriculum', 'U') IS NOT NULL
                BEGIN
                    UPDATE mst_course_curriculum SET course_short_name = LTRIM(RTRIM(course_short_name)) WHERE course_short_name LIKE '%ตนว4%';
                END

                IF OBJECT_ID('mst_course_sub_detail', 'U') IS NOT NULL
                BEGIN
                    UPDATE mst_course_sub_detail 
                    SET sub_course_name = REPLACE(sub_course_name, N'นาที่', N'นาที') 
                    WHERE sub_course_name LIKE N'%นาที่%';

                    UPDATE mst_course_sub_detail 
                    SET sub_course_name = REPLACE(sub_course_name, N'ชั่วโมง)', N'ชั่วโมง') 
                    WHERE id = 72;
                END

                IF OBJECT_ID('mst_renew_basic', 'U') IS NOT NULL
                BEGIN
                    UPDATE mst_renew_basic SET course_name = N'ขอรับใบอนุญาตเป็นตัวแทนประกันวินาศภัย' WHERE id = 1;
                END
            ");
        }
        catch (Exception ex)
        {
            Serilog.Log.Error(ex, "Failed to update is_latest column in oic_raw_api_store or oic_agent_profile_store");
        }
        }

        // Ensure AllowedBranchIds column exists on admin_users (SQLite & SQL Server)
        try
        {
            if (context.Database.IsSqlite())
            {
                using var cmd = context.Database.GetDbConnection().CreateCommand();
                cmd.CommandText = "PRAGMA table_info(admin_users);";
                if (cmd.Connection!.State != System.Data.ConnectionState.Open) cmd.Connection.Open();
                bool hasAllowedBranchIds = false;
                using (var reader = cmd.ExecuteReader())
                {
                    while (reader.Read())
                    {
                        if (string.Equals(reader.GetString(1), "AllowedBranchIds", StringComparison.OrdinalIgnoreCase))
                        {
                            hasAllowedBranchIds = true;
                            break;
                        }
                    }
                }
                if (!hasAllowedBranchIds)
                {
                    context.Database.ExecuteSqlRaw("ALTER TABLE admin_users ADD COLUMN AllowedBranchIds TEXT NULL;");
                    Serilog.Log.Information("Added AllowedBranchIds column to SQLite admin_users");
                }
            }
            else
            {
                context.Database.ExecuteSqlRaw(@"
                    IF OBJECT_ID('admin_users', 'U') IS NOT NULL AND COL_LENGTH('admin_users', 'AllowedBranchIds') IS NULL
                    BEGIN
                        ALTER TABLE admin_users ADD AllowedBranchIds NVARCHAR(MAX) NULL;
                    END
                ");
            }
        }
        catch (Exception ex)
        {
            Serilog.Log.Warning(ex, "Failed to ensure AllowedBranchIds column on admin_users: {Message}", ex.Message);
        }

        // Ensure extended address & contact columns exist on mst_agent_branches (SQLite & SQL Server)
        try
        {
            var branchCols = new (string Name, string SqlServerType)[]
            {
                ("branch_code", "NVARCHAR(50)"),
                ("department_name", "NVARCHAR(255)"),
                ("work_group", "NVARCHAR(255)"),
                ("house_no", "NVARCHAR(100)"),
                ("building_name", "NVARCHAR(255)"),
                ("soi", "NVARCHAR(150)"),
                ("road", "NVARCHAR(200)"),
                ("village", "NVARCHAR(150)"),
                ("sub_district", "NVARCHAR(150)"),
                ("district", "NVARCHAR(150)"),
                ("province", "NVARCHAR(150)"),
                ("postcode", "NVARCHAR(20)"),
                ("phone", "NVARCHAR(100)"),
                ("fax", "NVARCHAR(100)")
            };

            if (context.Database.IsSqlite())
            {
                using var cmd = context.Database.GetDbConnection().CreateCommand();
                cmd.CommandText = "PRAGMA table_info(mst_agent_branches);";
                if (cmd.Connection!.State != System.Data.ConnectionState.Open) cmd.Connection.Open();
                var existingCols = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                using (var reader = cmd.ExecuteReader())
                {
                    while (reader.Read()) existingCols.Add(reader.GetString(1));
                }
                foreach (var (colName, _) in branchCols)
                {
                    if (!existingCols.Contains(colName))
                    {
                        context.Database.ExecuteSqlRaw($"ALTER TABLE mst_agent_branches ADD COLUMN {colName} TEXT NULL;");
                    }
                }
            }
            else
            {
                foreach (var (colName, sqlType) in branchCols)
                {
                    context.Database.ExecuteSqlRaw($@"
                        IF OBJECT_ID('mst_agent_branches', 'U') IS NOT NULL AND COL_LENGTH('mst_agent_branches', '{colName}') IS NULL
                        BEGIN
                            ALTER TABLE mst_agent_branches ADD {colName} {sqlType} NULL;
                        END
                    ");
                }
            }
        }
        catch (Exception ex)
        {
            Serilog.Log.Warning(ex, "Failed to ensure extended columns on mst_agent_branches: {Message}", ex.Message);
        }

        // Convert legacy Pillar 4 into Non-OIC master pillar
        try
        {
            var pillar4 = context.RenewPillars.FirstOrDefault(p => p.Id == 4);
            if (pillar4 != null && (string.Equals(pillar4.Name?.Trim(), "Pillar 4", StringComparison.OrdinalIgnoreCase)
                || (pillar4.Name?.Contains("หัวข้อพิเศษ") == true)))
            {
                pillar4.Name = "Non-OIC";
                context.SaveChanges();
            }
        }
        catch (Exception ex)
        {
            Serilog.Log.Warning(ex, "Failed to rename Pillar 4 to Non-OIC: {Message}", ex.Message);
        }

        // Auto-seed and synchronize admin_roles, admin_menus & admin_role_permissions across all environments
        try
        {
            if (!context.Roles.Any(r => r.RoleCode.ToLower() == "branch.manager"))
            {
                context.Roles.Add(new backend.Models.Role
                {
                    RoleCode = "branch.manager",
                    RoleName = "ผู้จัดการสาขา (Branch Manager)",
                    Description = "ดูข้อมูลผู้สมัครและรายงานเฉพาะสาขาที่กำหนดสิทธิ์เท่านั้น (Read-Only)",
                    IsSystem = true,
                    CreatedAt = DateTime.UtcNow
                });
                context.SaveChanges();
            }

            var defaultMenus = new (string Key, string Name, string Cat, string Icon, string Path, int Sort)[]
            {
                ("dashboard", "หน้าแรก (Dashboard)", "Admin", "fas fa-home", "/admin", 1),
                // Granular Dashboard Sub-Boards directly under Dashboard (Category = DashboardBoard)
                ("dashboard_branch_banner", "แบนเนอร์สิทธิ์สาขา & 1-Click Export", "DashboardBoard", "fas fa-building", "/admin#board-branch", 2),
                ("dashboard_shortcuts", "ทางลัดเมนูหลัก (Shortcuts)", "DashboardBoard", "fas fa-th-large", "/admin#board-shortcuts", 3),
                ("dashboard_license_expiry", "แจ้งเตือนใบอนุญาตใกล้หมดอายุ (30/60/90 วัน)", "DashboardBoard", "fas fa-exclamation-triangle", "/admin#board-license-expiry", 4),
                ("dashboard_trainee_inspector", "ค้นหาและตรวจสอบรายละเอียดรายบุคคล", "DashboardBoard", "fas fa-user-check", "/admin#board-inspector", 5),
                ("dashboard_kpi_cards", "การ์ดตัวเลขสรุป KPI (4 ช่อง)", "DashboardBoard", "fas fa-tachometer-alt", "/admin#board-kpi", 6),
                ("dashboard_trend_chart", "กราฟแนวโน้มการสมัครรายวัน", "DashboardBoard", "fas fa-chart-bar", "/admin#board-trend", 7),
                ("dashboard_course_distribution", "กราฟสัดส่วนแยกตามวิชา / หลักสูตร", "DashboardBoard", "fas fa-chart-pie", "/admin#board-course-dist", 8),
                ("dashboard_course_analytics", "สถิติวิเคราะห์รายวิชา & การเปิดรอบอบรม", "DashboardBoard", "fas fa-layer-group", "/admin#board-course-analytics", 9),
                ("dashboard_recent_registrations", "ตารางผู้สมัครล่าสุด (Recent Registrations)", "DashboardBoard", "fas fa-users", "/admin#board-recent", 10),
                ("profile", "ข้อมูลส่วนตัว (My Profile)", "Admin", "fas fa-id-card", "/admin/profile", 11),
                ("trainees", "ข้อมูลผู้สมัคร/ผู้อบรม", "Admin", "fas fa-users", "/admin/trainees", 12),
                ("training_import", "นำเข้าผลการอบรม (Stamp ผล)", "Admin", "fas fa-file-import", "/admin/training-import", 13),
                ("attendance", "ใบลงชื่อ & QR Check-in", "Admin", "fas fa-qrcode", "/admin/attendance", 14),
                ("document_queue", "คิวตรวจเอกสารแนบ", "Admin", "fas fa-file-signature", "/admin/documents", 15),
                ("branch_radar", "ตรวจสอบใบอนุญาต & ปฏิทินอบรม", "Admin", "fas fa-calendar-check", "/admin/branch-radar", 16),
                ("data_tools", "เคลียร์ผล 1/2 & ข้อมูลซ้ำ", "Admin", "fas fa-tools", "/admin/data-tools", 17),
                ("oic_batch", "ส่งออก & เทียบผล คปภ. (OIC)", "Admin", "fas fa-file-export", "/admin/reports/oic-batch", 18),
                ("reports", "รายงาน (Reports)", "Admin", "fas fa-file-excel", "/admin/reports", 19),
                ("config", "ตั้งค่าระบบ (System Config)", "Admin", "fas fa-cogs", "/admin/config", 20),
                ("users", "จัดการผู้ใช้งาน & กำหนดสิทธิ์", "Admin", "fas fa-user-cog", "/admin/users", 21),
                ("master_data", "จัดการข้อมูล (Master Data)", "Admin", "fas fa-database", "/admin/master-data", 22),
                ("audit_logs", "ประวัติการแก้ไข (Audit Logs)", "Admin", "fas fa-history", "/admin/audit-logs", 23),
                ("system_logs", "บันทึกระบบ (System Logs)", "Admin", "fas fa-terminal", "/admin/system-logs", 24),
                ("registration_form", "แบบฟอร์มลงทะเบียน", "Applicant", "fas fa-edit", "/", 25),
                ("my_registrations", "ประวัติการสมัครของผู้เข้าอบรม", "Applicant", "fas fa-id-card", "/my-registrations", 26)
            };

            bool hasAnyMenuHierarchy = context.Menus.Any(x => !string.IsNullOrEmpty(x.ParentMenuKey));

            foreach (var m in defaultMenus)
            {
                var existing = context.Menus.FirstOrDefault(x => x.MenuKey == m.Key);
                if (existing == null)
                {
                    context.Menus.Add(new backend.Models.Menu
                    {
                        MenuKey = m.Key,
                        MenuName = m.Name,
                        Category = m.Cat,
                        Icon = m.Icon,
                        Path = m.Path,
                        SortOrder = m.Sort
                    });
                }
                else
                {
                    existing.Category = m.Cat;
                    existing.Icon = m.Icon;
                    existing.Path = m.Path;
                    if (!hasAnyMenuHierarchy)
                    {
                        existing.MenuName = m.Name;
                        existing.SortOrder = m.Sort;
                    }
                }
            }
            context.SaveChanges();

            // One-time default hierarchy seed (only when no menu hierarchy has been configured yet)
            if (!hasAnyMenuHierarchy)
            {
                var configMenu = context.Menus.FirstOrDefault(m => m.MenuKey == "config");
                if (configMenu != null)
                {
                    var defaultConfigChildren = new[] { "users", "master_data", "audit_logs", "system_logs" };
                    foreach (var childKey in defaultConfigChildren)
                    {
                        var child = context.Menus.FirstOrDefault(m => m.MenuKey == childKey);
                        if (child != null)
                        {
                            child.ParentMenuKey = "config";
                        }
                    }
                    context.SaveChanges();
                }
            }

            var roles = context.Roles.ToList();
            var menus = context.Menus.ToList();
            foreach (var role in roles)
            {
                var dashPerm = context.RolePermissions.FirstOrDefault(p => p.RoleId == role.Id && p.MenuKey == "dashboard");
                foreach (var menu in menus)
                {
                    var hasPerm = context.RolePermissions.Any(p => p.RoleId == role.Id && p.MenuKey == menu.MenuKey);
                    if (!hasPerm)
                    {
                        bool canView = false;
                        bool canEdit = false;
                        if (role.RoleCode.Equals("Superadmin", StringComparison.OrdinalIgnoreCase))
                        {
                            canView = true;
                            canEdit = true;
                        }
                        else if (role.RoleCode.Equals("Admin", StringComparison.OrdinalIgnoreCase))
                        {
                            canView = menu.Category == "Admin" || menu.Category == "DashboardBoard" || menu.MenuKey == "profile";
                            canEdit = menu.Category == "Admin" || menu.Category == "DashboardBoard" || menu.MenuKey == "profile";
                        }
                        else if (role.RoleCode.Equals("Viewer", StringComparison.OrdinalIgnoreCase))
                        {
                            canView = (menu.Category == "DashboardBoard" && (dashPerm?.CanView ?? true))
                                || new[] { "dashboard", "trainees", "reports", "profile", "attendance", "document_queue", "branch_radar", "oic_batch" }.Contains(menu.MenuKey);
                            canEdit = menu.MenuKey == "profile";
                        }
                        else if (role.RoleCode.Equals("branch.manager", StringComparison.OrdinalIgnoreCase))
                        {
                            canView = (menu.Category == "DashboardBoard" && (dashPerm?.CanView ?? true))
                                || new[] { "dashboard", "trainees", "reports", "profile", "attendance", "document_queue", "branch_radar" }.Contains(menu.MenuKey);
                            canEdit = menu.MenuKey == "profile" || menu.MenuKey == "attendance";
                        }
                        else if (role.RoleCode.Equals("Applicant", StringComparison.OrdinalIgnoreCase))
                        {
                            canView = new[] { "registration_form", "my_registrations", "profile" }.Contains(menu.MenuKey);
                            canEdit = new[] { "registration_form", "my_registrations", "profile" }.Contains(menu.MenuKey);
                        }
                        else
                        {
                            canView = menu.Category == "Admin" || (menu.Category == "DashboardBoard" && (dashPerm?.CanView ?? true));
                            canEdit = menu.Category == "Admin" || (menu.Category == "DashboardBoard" && (dashPerm?.CanEdit ?? false));
                        }

                        context.RolePermissions.Add(new backend.Models.RolePermission
                        {
                            RoleId = role.Id,
                            MenuKey = menu.MenuKey,
                            CanView = canView,
                            CanEdit = canEdit
                        });
                    }
                }
            }
            context.SaveChanges();

            // Sync default password (last 5 digits of NationId) for never-logged-in Applicants
            // and backfill any Person records that do not yet have an admin_users account
            try
            {
                var existingUsers = context.Users.ToList();
                var usedUsernames = existingUsers
                    .Where(u => !string.IsNullOrWhiteSpace(u.Username))
                    .Select(u => u.Username.Trim().ToLower())
                    .ToHashSet();
                var usedEmails = existingUsers
                    .Where(u => !string.IsNullOrWhiteSpace(u.Email))
                    .Select(u => u.Email!.Trim().ToLower())
                    .ToHashSet();
                var usedNationIds = existingUsers
                    .Where(u => !string.IsNullOrWhiteSpace(u.NationId))
                    .Select(u => u.NationId!.Trim())
                    .ToHashSet();

                int updatedPwdCount = 0;
                var toHashList = new List<(backend.Models.User User, string Plain)>();
                foreach (var u in existingUsers)
                {
                    if (string.Equals(u.Role, "Applicant", StringComparison.OrdinalIgnoreCase) && u.LastLoginAt == null)
                    {
                        var defaultPwd = backend.Common.RoleHierarchy.GetDefaultPasswordFromNationId(u.NationId);
                        if (!string.IsNullOrEmpty(defaultPwd) && !backend.Common.PasswordSecurityHelper.IsHashed(u.PasswordHash))
                        {
                            toHashList.Add((u, defaultPwd));
                            continue;
                        }
                    }

                    if (!string.IsNullOrEmpty(u.PasswordHash) && !backend.Common.PasswordSecurityHelper.IsHashed(u.PasswordHash))
                    {
                        toHashList.Add((u, u.PasswordHash));
                    }
                }

                if (toHashList.Count > 0)
                {
                    var hashedResults = new string[toHashList.Count];
                    Parallel.For(0, toHashList.Count, i =>
                    {
                        hashedResults[i] = backend.Common.PasswordSecurityHelper.HashPassword(toHashList[i].Plain);
                    });
                    for (int i = 0; i < toHashList.Count; i++)
                    {
                        toHashList[i].User.PasswordHash = hashedResults[i];
                        updatedPwdCount++;
                    }
                }

                int createdUsersCount = 0;
                var allPersons = context.Persons.AsNoTracking().ToList();
                foreach (var p in allPersons)
                {
                    var cleanNid = p.NationId?.Trim();
                    if (string.IsNullOrWhiteSpace(cleanNid) || usedNationIds.Contains(cleanNid)) continue;
                    var defaultPwd = backend.Common.RoleHierarchy.GetDefaultPasswordFromNationId(cleanNid);
                    if (string.IsNullOrEmpty(defaultPwd)) continue;

                    var cleanEmail = p.EmailAlt?.Trim().ToLower();
                    bool canUseEmail = !string.IsNullOrWhiteSpace(cleanEmail)
                        && cleanEmail != "-"
                        && !usedEmails.Contains(cleanEmail)
                        && !usedUsernames.Contains(cleanEmail);

                    var username = canUseEmail ? cleanEmail! : cleanNid;
                    if (usedUsernames.Contains(username.ToLower())) continue;

                    context.Users.Add(new backend.Models.User
                    {
                        Username = username,
                        Email = canUseEmail ? cleanEmail : null,
                        NationId = cleanNid,
                        PasswordHash = backend.Common.PasswordSecurityHelper.HashPassword(defaultPwd),
                        Role = "Applicant",
                        FullName = $"{p.TitleTh}{p.FirstNameTh} {p.LastNameTh}".Trim(),
                        Phone = p.PhoneOtp?.Trim(),
                        IsActive = true,
                        IsEmailVerified = true,
                        LastLoginAt = null,
                        CreatedAt = DateTime.UtcNow
                    });

                    usedNationIds.Add(cleanNid);
                    usedUsernames.Add(username.ToLower());
                    if (canUseEmail) usedEmails.Add(cleanEmail!);
                    createdUsersCount++;
                }

                if (updatedPwdCount > 0 || createdUsersCount > 0)
                {
                    context.SaveChanges();
                    Serilog.Log.Information("Applicant user sync completed: updated {UpdatedCount} default passwords, backfilled {CreatedCount} accounts from person table", updatedPwdCount, createdUsersCount);
                }
            }
            catch (Exception syncEx)
            {
                Serilog.Log.Warning(syncEx, "Failed to sync default Applicant passwords/accounts: {Message}", syncEx.Message);
            }

            // Sync all passed Renew 4+ stamped training results into persontraining5y & register.past_training_5y
            try
            {
                var stampSync = backend.Services.TrainingImportService
                    .SyncAllPassedStampsToPersonTraining5yAsync(context)
                    .GetAwaiter()
                    .GetResult();
                if (stampSync.Inserted5y > 0 || stampSync.UpdatedRegisters > 0)
                {
                    Serilog.Log.Information(
                        "Training 5y stamp sync completed: inserted {Inserted5y} persontraining5y rows, updated {UpdatedRegisters} register rows across {AffectedPersons} persons",
                        stampSync.Inserted5y, stampSync.UpdatedRegisters, stampSync.AffectedPersons);
                }
            }
            catch (Exception stampSyncEx)
            {
                Serilog.Log.Warning(stampSyncEx, "Failed to sync passed training stamps into persontraining5y: {Message}", stampSyncEx.Message);
            }
        }
        catch (Exception ex)
        {
            Serilog.Log.Warning(ex, "Failed to seed default admin menus and permissions: {Message}", ex.Message);
        }
    }
}
catch (Exception ex)
{
    Serilog.Log.Warning(ex, "Database auto-migration skipped during startup: {Message}", ex.Message);
}

app.UseSerilogRequestLogging();

// Enable Swagger ONLY in Development or when explicitly enabled via EnableSwagger=true (disabled on UAT & Production)
var enableSwagger = app.Environment.IsDevelopment() || builder.Configuration.GetValue<bool>("EnableSwagger", false);
if (enableSwagger)
{
    app.UseSwagger();
    app.UseSwaggerUI(c =>
    {
        c.SwaggerEndpoint("/swagger/v1/swagger.json", "Viriyah Registration API v1");
        c.RoutePrefix = "swagger";
    });
}

// app.UseHttpsRedirection();

app.UseForwardedHeaders();
app.UseCors("AllowFrontend");
app.UseRateLimiter();
app.UseResponseCompression();

var localDataPath = Path.Combine(app.Environment.ContentRootPath, "LocalData");
if (!Directory.Exists(localDataPath)) Directory.CreateDirectory(localDataPath);
app.UseStaticFiles(new StaticFileOptions
{
    FileProvider = new PhysicalFileProvider(localDataPath),
    RequestPath = "/LocalData"
});

app.UseAuthentication();
app.UseAuthorization();

if (enableSwagger)
{
    app.MapGet("/", () => Results.Redirect("/swagger"));
}
else
{
    app.MapGet("/", () => Results.Ok(new { service = "Viriyah Registration API", status = "Running" }));
}
app.MapGet("/health", () => Results.Ok(new { status = "Healthy", time = DateTime.UtcNow }));

app.MapControllers();

app.MapPost("/api/migrate-db", async (MySqlDbContext mysqlDb, AppDbContext sqlDb) =>
{
    // Ensure SQL Server database is created
    await sqlDb.Database.MigrateAsync();
    
    // Ensure new columns exist
    try
    {
        await sqlDb.Database.ExecuteSqlRawAsync("IF COL_LENGTH('personregistration', 'DeductionPrivilege') IS NULL BEGIN ALTER TABLE personregistration ADD DeductionPrivilege NVARCHAR(MAX) NULL; END");
        await sqlDb.Database.ExecuteSqlRawAsync("IF COL_LENGTH('personregistration', 'MasterDegreeStatus') IS NULL BEGIN ALTER TABLE personregistration ADD MasterDegreeStatus NVARCHAR(MAX) NULL; END");
        await sqlDb.Database.ExecuteSqlRawAsync("IF COL_LENGTH('registrations', 'master_degree_status') IS NULL BEGIN ALTER TABLE registrations ADD master_degree_status NVARCHAR(MAX) NULL; END");
    }
    catch (Exception ex)
    {
        Console.WriteLine("Warning: Could not add columns: " + ex.Message);
    }

    // Note: To insert explicit IDs, we need to enable IDENTITY_INSERT.
    // Since it's getting complicated with IDENTITY_INSERT, let's just insert them via EF but we have to manually run SET IDENTITY_INSERT ON
    using var transaction = await sqlDb.Database.BeginTransactionAsync();
    try
    {
        // For Master Data, we can just allow EF Core to generate NEW IDs, but wait, the IDs are used as Foreign Keys!
        // We MUST preserve the IDs!
        // Let's use raw SQL for Identity Insert.
        var tables = new[] { "Provinces", "Districts", "SubDistricts", "Genders", "Titles", "BloodTypes", "Religions", "Territories", "Expertises", "Companies" };
        foreach (var t in tables) 
        {
            await sqlDb.Database.ExecuteSqlRawAsync(string.Format("IF OBJECT_ID('{0}', 'U') IS NOT NULL SET IDENTITY_INSERT {0} ON;", t));
        }
        
        var provinces = await mysqlDb.Provinces.AsNoTracking().ToListAsync();
        foreach (var p in provinces) {
            if (!await sqlDb.Provinces.AnyAsync(x => x.Id == p.Id)) { sqlDb.Provinces.Add(p); }
        }
        await sqlDb.SaveChangesAsync();

        var districts = await mysqlDb.Districts.AsNoTracking().ToListAsync();
        foreach (var d in districts) {
            if (!await sqlDb.Districts.AnyAsync(x => x.Id == d.Id)) { sqlDb.Districts.Add(d); }
        }
        await sqlDb.SaveChangesAsync();

        var subDistricts = await mysqlDb.SubDistricts.AsNoTracking().ToListAsync();
        foreach (var s in subDistricts) {
            if (!await sqlDb.SubDistricts.AnyAsync(x => x.Id == s.Id)) { sqlDb.SubDistricts.Add(s); }
        }
        await sqlDb.SaveChangesAsync();

        var genders = await mysqlDb.Genders.AsNoTracking().ToListAsync();
        foreach (var g in genders) {
            if (!await sqlDb.Genders.AnyAsync(x => x.Id == g.Id)) { sqlDb.Genders.Add(g); }
        }
        await sqlDb.SaveChangesAsync();

        var titles = await mysqlDb.Titles.AsNoTracking().ToListAsync();
        foreach (var t in titles) {
            if (!await sqlDb.Titles.AnyAsync(x => x.Id == t.Id)) { sqlDb.Titles.Add(t); }
        }
        await sqlDb.SaveChangesAsync();

        var bloods = await mysqlDb.BloodTypes.AsNoTracking().ToListAsync();
        foreach (var b in bloods) {
            if (!await sqlDb.BloodTypes.AnyAsync(x => x.Id == b.Id)) { sqlDb.BloodTypes.Add(b); }
        }
        await sqlDb.SaveChangesAsync();

        var religions = await mysqlDb.Religions.AsNoTracking().ToListAsync();
        foreach (var r in religions) {
            if (!await sqlDb.Religions.AnyAsync(x => x.Id == r.Id)) { sqlDb.Religions.Add(r); }
        }
        await sqlDb.SaveChangesAsync();

        var territories = await mysqlDb.Territories.AsNoTracking().ToListAsync();
        foreach (var t in territories) {
            if (!await sqlDb.Territories.AnyAsync(x => x.Id == t.Id)) { sqlDb.Territories.Add(t); }
        }
        await sqlDb.SaveChangesAsync();

        var expertises = await mysqlDb.Expertises.AsNoTracking().ToListAsync();
        foreach (var e in expertises) {
            if (!await sqlDb.Expertises.AnyAsync(x => x.Id == e.Id)) { sqlDb.Expertises.Add(e); }
        }
        await sqlDb.SaveChangesAsync();

        var companies = await mysqlDb.Companies.AsNoTracking().ToListAsync();
        foreach (var c in companies) {
            if (!await sqlDb.Companies.AnyAsync(x => x.Id == c.Id)) { sqlDb.Companies.Add(c); }
        }
        await sqlDb.SaveChangesAsync();

        var users = await mysqlDb.Users.AsNoTracking().ToListAsync();
        foreach (var u in users) {
            if (!await sqlDb.Users.AnyAsync(x => x.Id == u.Id)) { sqlDb.Users.Add(u); }
        }
        await sqlDb.SaveChangesAsync();

        foreach (var t in tables) 
        {
            await sqlDb.Database.ExecuteSqlRawAsync(string.Format("IF OBJECT_ID('{0}', 'U') IS NOT NULL SET IDENTITY_INSERT {0} OFF;", t));
        }
        
        await transaction.CommitAsync();
    }
    catch
    {
        await transaction.RollbackAsync();
        throw;
    }

    return Results.Ok(new { message = "Data migration completed successfully" });
});

app.Run();
}
catch (Exception ex)
{
    Log.Fatal(ex, "Application terminated unexpectedly");
}
finally
{
    Log.CloseAndFlush();
}
