using System;
using System.Security.Cryptography;
using System.Text;

namespace backend.Common
{
    /// <summary>
    /// PBKDF2-HMAC-SHA512 password hashing helper (OWASP-compliant, zero external dependencies).
    /// Supports zero-downtime transition from legacy plaintext passwords with automatic rehash on login.
    /// Format: $pbkdf2-sha512$&lt;iterations&gt;$&lt;base64-salt&gt;$&lt;base64-hash&gt;
    /// </summary>
    public static class PasswordSecurityHelper
    {
        private const string Prefix = "$pbkdf2-sha512$";
        private const int DefaultIterations = 100_000;
        private const int SaltSize = 16;
        private const int HashSize = 32;

        public static bool IsHashed(string? storedPassword)
        {
            return !string.IsNullOrEmpty(storedPassword) &&
                   storedPassword.StartsWith(Prefix, StringComparison.Ordinal);
        }

        public static string HashPassword(string plainPassword)
        {
            if (plainPassword == null) throw new ArgumentNullException(nameof(plainPassword));

            byte[] salt = RandomNumberGenerator.GetBytes(SaltSize);
            byte[] derivedKey = Rfc2898DeriveBytes.Pbkdf2(
                Encoding.UTF8.GetBytes(plainPassword),
                salt,
                DefaultIterations,
                HashAlgorithmName.SHA512,
                HashSize);

            return $"{Prefix}{DefaultIterations}${Convert.ToBase64String(salt)}${Convert.ToBase64String(derivedKey)}";
        }

        public static string EnsureHashed(string plainOrHashed)
        {
            if (string.IsNullOrEmpty(plainOrHashed)) return plainOrHashed;
            return IsHashed(plainOrHashed) ? plainOrHashed : HashPassword(plainOrHashed);
        }

        public static bool VerifyPassword(string? storedPassword, string? plainPassword)
        {
            return VerifyPassword(storedPassword, plainPassword, out _);
        }

        public static bool VerifyPassword(string? storedPassword, string? plainPassword, out bool needsRehash)
        {
            needsRehash = false;
            if (string.IsNullOrEmpty(storedPassword) || plainPassword == null)
            {
                return false;
            }

            if (IsHashed(storedPassword))
            {
                // Format: $pbkdf2-sha512$<iterations>$<salt>$<hash>
                var parts = storedPassword.Split('$', StringSplitOptions.RemoveEmptyEntries);
                if (parts.Length != 4 || !string.Equals(parts[0], "pbkdf2-sha512", StringComparison.Ordinal))
                {
                    return false;
                }

                if (!int.TryParse(parts[1], out int iterations) || iterations < 10_000)
                {
                    return false;
                }

                try
                {
                    byte[] salt = Convert.FromBase64String(parts[2]);
                    byte[] expectedHash = Convert.FromBase64String(parts[3]);
                    byte[] actualHash = Rfc2898DeriveBytes.Pbkdf2(
                        Encoding.UTF8.GetBytes(plainPassword),
                        salt,
                        iterations,
                        HashAlgorithmName.SHA512,
                        expectedHash.Length);

                    bool matched = CryptographicOperations.FixedTimeEquals(actualHash, expectedHash);
                    if (matched && iterations < DefaultIterations)
                    {
                        needsRehash = true;
                    }
                    return matched;
                }
                catch
                {
                    return false;
                }
            }

            // Legacy plaintext fallback for zero-downtime migration
            bool legacyMatch = string.Equals(storedPassword, plainPassword, StringComparison.Ordinal);
            if (legacyMatch)
            {
                needsRehash = true;
            }
            return legacyMatch;
        }
    }
}
