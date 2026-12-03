using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Net.NetworkInformation;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace GuardiansScanner
{
    /// <summary>
    /// GUARDIANS Native Windows OS Hardening Scanner v1.1 (100% Read-Only).
    /// Reads live security posture + network-exposed listening TCP ports directly from
    /// Windows Registry and Win32 APIs, saves snapshot to Desktop, and copies to Clipboard.
    /// </summary>
    internal static class Program
    {
        private static object ReadReg(RegistryHive hive, string subKey, string valueName)
        {
            try
            {
                using (var baseKey = RegistryKey.OpenBaseKey(hive, RegistryView.Registry64))
                using (var key = baseKey.OpenSubKey(subKey, false))
                {
                    return key != null ? key.GetValue(valueName) : null;
                }
            }
            catch
            {
                return null;
            }
        }

        private static string RunReadOnlyTool(string fileName, string arguments, int timeoutMs = 3500)
        {
            try
            {
                var psi = new ProcessStartInfo
                {
                    FileName = fileName,
                    Arguments = arguments,
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = true
                };
                using (var proc = Process.Start(psi))
                {
                    if (proc == null) return "";
                    string output = proc.StandardOutput.ReadToEnd();
                    proc.WaitForExit(timeoutMs);
                    return output ?? "";
                }
            }
            catch
            {
                return "";
            }
        }

        private static string DetectOsVersion()
        {
            string prod = Convert.ToString(ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "ProductName")) ?? "Windows";
            string disp = Convert.ToString(ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "DisplayVersion")) ?? "";
            string buildStr = Convert.ToString(ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows NT\CurrentVersion", "CurrentBuild")) ?? "0";
            int buildNum;
            if (int.TryParse(buildStr, out buildNum) && buildNum >= 22000 && prod.IndexOf("Windows 10", StringComparison.OrdinalIgnoreCase) >= 0)
            {
                prod = prod.Replace("Windows 10", "Windows 11");
            }
            return (prod + " " + disp + " (Build " + buildStr + ")").Trim();
        }

        private static List<int> CollectExposedListeningTcpPorts()
        {
            var ports = new SortedSet<int>();
            try
            {
                var props = IPGlobalProperties.GetIPGlobalProperties();
                IPEndPoint[] endpoints = props.GetActiveTcpListeners();
                foreach (IPEndPoint ep in endpoints)
                {
                    // Only report ports exposed on all interfaces / LAN (ignore loopback 127.0.0.1 and ::1)
                    if (!IPAddress.IsLoopback(ep.Address))
                    {
                        ports.Add(ep.Port);
                    }
                }
            }
            catch
            {
                // Ignore if network stack query is restricted.
            }
            return new List<int>(ports);
        }

        private static string SanitizeField(string input, int maxLen)
        {
            if (string.IsNullOrEmpty(input)) return "";
            string cleaned = input.Replace("\r", " ").Replace("\n", " ").Replace("|", "/").Trim();
            return cleaned.Length > maxLen ? cleaned.Substring(0, maxLen) : cleaned;
        }

        private static List<string> CollectStartupPersistenceEntries()
        {
            var entries = new List<string>();
            var regTargets = new[]
            {
                Tuple.Create(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "HKLM\\Run"),
                Tuple.Create(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce", "HKLM\\RunOnce"),
                Tuple.Create(RegistryHive.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Run", "HKCU\\Run"),
                Tuple.Create(RegistryHive.CurrentUser, @"SOFTWARE\Microsoft\Windows\CurrentVersion\RunOnce", "HKCU\\RunOnce")
            };

            foreach (var target in regTargets)
            {
                if (entries.Count >= 25) break;
                try
                {
                    using (var baseKey = RegistryKey.OpenBaseKey(target.Item1, RegistryView.Registry64))
                    using (var key = baseKey.OpenSubKey(target.Item2, false))
                    {
                        if (key == null) continue;
                        foreach (string valueName in key.GetValueNames())
                        {
                            if (entries.Count >= 25) break;
                            string cmd = Convert.ToString(key.GetValue(valueName)) ?? "";
                            if (string.IsNullOrWhiteSpace(cmd)) continue;
                            entries.Add(target.Item3 + "|" + SanitizeField(valueName, 60) + "|" + SanitizeField(cmd, 180));
                        }
                    }
                }
                catch
                {
                    // Ignore restricted hives.
                }
            }

            try
            {
                string startupDir = Environment.GetFolderPath(Environment.SpecialFolder.Startup);
                if (!string.IsNullOrEmpty(startupDir) && Directory.Exists(startupDir))
                {
                    foreach (string file in Directory.GetFiles(startupDir))
                    {
                        if (entries.Count >= 25) break;
                        string name = Path.GetFileName(file);
                        if (string.Equals(name, "desktop.ini", StringComparison.OrdinalIgnoreCase)) continue;
                        entries.Add("StartupFolder|" + SanitizeField(name, 60) + "|" + SanitizeField(file, 180));
                    }
                }
            }
            catch
            {
                // Ignore folder access errors.
            }

            return entries;
        }

        private static List<string> CollectLocalAdminAccounts()
        {
            var admins = new List<string>();
            string outText = RunReadOnlyTool("net.exe", "localgroup Administrators", 3000);
            if (string.IsNullOrWhiteSpace(outText)) return admins;

            bool inMembers = false;
            foreach (string rawLine in outText.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                string trimmed = rawLine.Trim();
                if (trimmed.StartsWith("---"))
                {
                    inMembers = true;
                    continue;
                }
                if (!inMembers) continue;
                if (trimmed.IndexOf("command completed", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    trimmed.IndexOf("perintah selesai", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    break;
                }
                if (!string.IsNullOrWhiteSpace(trimmed))
                {
                    admins.Add(SanitizeField(trimmed, 80));
                }
            }
            return admins;
        }

        private static List<string> CollectEstablishedTcpRemotes()
        {
            var remotes = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var ordered = new List<string>();
            try
            {
                var props = IPGlobalProperties.GetIPGlobalProperties();
                TcpConnectionInformation[] conns = props.GetActiveTcpConnections();
                foreach (TcpConnectionInformation c in conns)
                {
                    if (c.State != TcpState.Established) continue;
                    if (IPAddress.IsLoopback(c.RemoteEndPoint.Address)) continue;
                    string ep = c.RemoteEndPoint.Address.ToString() + ":" + c.RemoteEndPoint.Port;
                    if (remotes.Add(ep))
                    {
                        ordered.Add(ep);
                        if (ordered.Count >= 20) break;
                    }
                }
            }
            catch
            {
                // Ignore network stack query restriction.
            }
            return ordered;
        }

        private static string CollectSecurityEventTriage()
        {
            try
            {
                int failedLogins = 0;
                int newAccounts = 0;
                int logCleared = 0;
                DateTime cutoff = DateTime.Now.AddHours(-24);

                using (var log = new EventLog("Security"))
                {
                    int total = log.Entries.Count;
                    int scanned = 0;
                    for (int i = total - 1; i >= 0 && scanned < 400; i--, scanned++)
                    {
                        EventLogEntry entry = log.Entries[i];
                        if (entry.TimeGenerated < cutoff) break;
                        long id = entry.InstanceId & 0xFFFF;
                        if (id == 4625) failedLogins++;
                        else if (id == 4720) newAccounts++;
                        else if (id == 1102) logCleared++;
                    }
                }
                return "FailedLogins:" + failedLogins + ";NewAccounts:" + newAccounts + ";LogCleared:" + logCleared + ";Status:OK";
            }
            catch
            {
                return "FailedLogins:0;NewAccounts:0;LogCleared:0;Status:Admin_Required";
            }
        }

        private static string ComputeSha256Hex(string content)
        {
            using (var sha = SHA256.Create())
            {
                byte[] bytes = Encoding.UTF8.GetBytes(content);
                byte[] hash = sha.ComputeHash(bytes);
                var sb = new StringBuilder(hash.Length * 2);
                foreach (byte b in hash) sb.Append(b.ToString("x2"));
                return sb.ToString();
            }
        }

        private static bool TryCopyClipboard(string text)
        {
            bool copied = false;
            try
            {
                var staThread = new Thread(() =>
                {
                    try
                    {
                        Clipboard.SetText(text);
                        copied = true;
                    }
                    catch
                    {
                        copied = false;
                    }
                });
                staThread.SetApartmentState(ApartmentState.STA);
                staThread.Start();
                staThread.Join(1500);
            }
            catch
            {
                copied = false;
            }
            return copied;
        }

        private static List<string> CollectSnapshotLines(out List<Tuple<string, string, string>> summaryRows)
        {
            var lines = new List<string>();
            summaryRows = new List<Tuple<string, string, string>>();

            string hostname = Environment.MachineName;
            string osVersion = DetectOsVersion();

            lines.Add("# GUARDIANS Native Windows OS Hardening Snapshot v1.1 (100% Read-Only)");
            lines.Add("# CollectedAt: " + DateTime.UtcNow.ToString("o"));
            lines.Add("Hostname: " + hostname);
            lines.Add("OSVersion: " + osVersion);

            // 1. SMBv1 Protocol (Anti-Ransomware EternalBlue)
            object smbObj = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Services\LanmanServer\Parameters", "SMB1");
            bool smb1Enabled = smbObj != null && Convert.ToInt32(smbObj) == 1;
            lines.Add("SMB1Protocol: " + (smb1Enabled ? "True" : "False"));
            summaryRows.Add(Tuple.Create("Protokol SMBv1 (Anti-Ransomware)", smb1Enabled ? "FAIL" : "PASS", smb1Enabled ? "Aktif (berisiko)" : "Nonaktif (Aman)"));

            // 2. Microsoft Defender Real-Time Protection
            object wdStartObj = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Services\WinDefend", "Start");
            object wdDisableObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows Defender\Real-Time Protection", "DisableRealtimeMonitoring");
            object wdDisablePolObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Policies\Microsoft\Windows Defender\Real-Time Protection", "DisableRealtimeMonitoring");
            int wdStart = wdStartObj != null ? Convert.ToInt32(wdStartObj) : -1;
            bool wdDisabled = (wdDisableObj != null && Convert.ToInt32(wdDisableObj) == 1) ||
                              (wdDisablePolObj != null && Convert.ToInt32(wdDisablePolObj) == 1) ||
                              wdStart == 4;
            bool wdActive = !wdDisabled && (wdStart == 2 || wdStart == 3);
            lines.Add("WinDefendStart = " + wdStart);
            lines.Add("DisableRealtimeMonitoring = " + (wdDisabled ? "1" : "0"));
            lines.Add("RealTimeProtectionEnabled: " + (wdActive ? "True" : (wdDisabled ? "False" : "Unknown")));
            summaryRows.Add(Tuple.Create("Virus & Threat Protection (Defender)", wdActive ? "PASS" : (wdDisabled ? "FAIL" : "WARN"), wdActive ? "Aktif" : "Perlu verifikasi"));

            // 3. Windows Defender Firewall (Domain, Private, Public)
            object fwD = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\DomainProfile", "EnableFirewall");
            object fwP = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\StandardProfile", "EnableFirewall");
            object fwPub = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\PublicProfile", "EnableFirewall");
            string sFwD = fwD != null ? Convert.ToString(fwD) : "0";
            string sFwP = fwP != null ? Convert.ToString(fwP) : "0";
            string sFwPub = fwPub != null ? Convert.ToString(fwPub) : "0";
            lines.Add("FirewallDomain = " + sFwD);
            lines.Add("FirewallPrivate = " + sFwP);
            lines.Add("FirewallPublic = " + sFwPub);
            bool fwAllOn = sFwD == "1" && sFwP == "1" && sFwPub == "1";
            summaryRows.Add(Tuple.Create("Firewall & Network Protection", fwAllOn ? "PASS" : "FAIL", fwAllOn ? "Semua 3 profil aktif" : "Ada profil nonaktif"));

            // 4. App & Browser Control: PUA Protection
            object puaObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows Defender", "PUAProtection");
            object puaPolObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Policies\Microsoft\Windows Defender", "PUAProtection");
            int puaVal = puaPolObj != null ? Convert.ToInt32(puaPolObj) : (puaObj != null ? Convert.ToInt32(puaObj) : 0);
            lines.Add("PUAProtection = " + puaVal);
            summaryRows.Add(Tuple.Create("App & Browser Control (PUA)", puaVal == 1 ? "PASS" : "FAIL", puaVal == 1 ? "Blokir PUA aktif" : "PUA Protection nonaktif"));

            // 5. Device Security: Memory Integrity / Core Isolation (HVCI)
            object hvciObj = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Control\DeviceGuard\Scenarios\HypervisorEnforcedCodeIntegrity", "Enabled");
            int hvciVal = hvciObj != null ? Convert.ToInt32(hvciObj) : 0;
            lines.Add("MemoryIntegrity = " + hvciVal);
            summaryRows.Add(Tuple.Create("Device Security (Memory Integrity)", hvciVal == 1 ? "PASS" : "FAIL", hvciVal == 1 ? "Core Isolation HVCI aktif" : "Memory Integrity nonaktif"));

            // 6. BitLocker / Device Encryption (Drive C:)
            string bdeOut = RunReadOnlyTool("manage-bde.exe", "-status C:", 3500);
            string bitlockerLine = "BitLockerProtectionStatus: Admin_Required";
            string blStatus = "WARN";
            string blDetail = "Jalankan Run as Administrator untuk cek BitLocker";
            if (!string.IsNullOrWhiteSpace(bdeOut))
            {
                if (bdeOut.IndexOf("Protection On", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    bitlockerLine = "BitLockerProtectionStatus: On";
                    blStatus = "PASS";
                    blDetail = "Drive C: terenkripsi";
                }
                else if (bdeOut.IndexOf("Protection Off", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    bitlockerLine = "BitLockerProtectionStatus: Off";
                    blStatus = "FAIL";
                    blDetail = "Drive C: belum terenkripsi";
                }
            }
            lines.Add(bitlockerLine);
            summaryRows.Add(Tuple.Create("Enkripsi Disk BitLocker (C:)", blStatus, blDetail));

            // 7. Remote Desktop (RDP) & NLA
            object rdpDeny = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Control\Terminal Server", "fDenyTSConnections");
            object nlaObj = ReadReg(RegistryHive.LocalMachine, @"SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp", "UserAuthentication");
            string sRdp = rdpDeny != null ? Convert.ToString(rdpDeny) : "1";
            string sNla = nlaObj != null ? Convert.ToString(nlaObj) : "1";
            lines.Add("fDenyTSConnections = " + sRdp);
            lines.Add("UserAuthentication = " + sNla);
            bool rdpSafe = sRdp == "1" || sNla == "1";
            summaryRows.Add(Tuple.Create("Remote Desktop (RDP & NLA)", rdpSafe ? "PASS" : "FAIL", sRdp == "1" ? "RDP nonaktif (Aman)" : (sNla == "1" ? "NLA aktif" : "NLA nonaktif")));

            // 8. User Account Control (UAC)
            object uacObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System", "EnableLUA");
            int uacVal = uacObj != null ? Convert.ToInt32(uacObj) : 0;
            lines.Add("EnableLUA = " + uacVal);
            summaryRows.Add(Tuple.Create("User Account Control (UAC)", uacVal == 1 ? "PASS" : "FAIL", uacVal == 1 ? "Aktif (EnableLUA = 1)" : "Nonaktif"));

            // 9. Password Policy (net accounts)
            string netAccOut = RunReadOnlyTool("net.exe", "accounts", 3000);
            string minPwLine = "";
            foreach (string rawLine in netAccOut.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (rawLine.IndexOf("Minimum password length", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    minPwLine = rawLine.Trim();
                    break;
                }
            }
            if (!string.IsNullOrEmpty(minPwLine))
            {
                lines.Add(minPwLine);
                summaryRows.Add(Tuple.Create("Kebijakan Panjang Kata Sandi", "INFO", minPwLine));
            }
            else
            {
                lines.Add("MinimumPasswordLength_Status: Admin_Or_HelloPIN");
                summaryRows.Add(Tuple.Create("Kebijakan Panjang Kata Sandi", "WARN", "Jalankan Run as Admin untuk baca net accounts"));
            }

            // 10. Guest Account Status (net user Guest)
            string guestOut = RunReadOnlyTool("net.exe", "user Guest", 3000);
            string guestLine = "";
            foreach (string rawLine in guestOut.Split(new[] { '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (rawLine.IndexOf("Account active", StringComparison.OrdinalIgnoreCase) >= 0)
                {
                    guestLine = rawLine.Trim();
                    break;
                }
            }
            if (!string.IsNullOrEmpty(guestLine))
            {
                lines.Add(guestLine);
                bool guestOff = guestLine.IndexOf("No", StringComparison.OrdinalIgnoreCase) >= 0;
                summaryRows.Add(Tuple.Create("Akun Guest Lokal", guestOff ? "PASS" : "FAIL", guestOff ? "Nonaktif (Aman)" : "Aktif"));
            }
            else
            {
                lines.Add("GuestAccount_Status: Admin_Required");
            }

            // 11. LLMNR Multicast Policy
            object llmnrObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Policies\Microsoft\Windows NT\DNSClient", "EnableMulticast");
            int llmnrVal = llmnrObj != null ? Convert.ToInt32(llmnrObj) : 1;
            lines.Add("EnableMulticast = " + llmnrVal);
            summaryRows.Add(Tuple.Create("Protokol LLMNR (Anti-NTLM Spoof)", llmnrVal == 0 ? "PASS" : "FAIL", llmnrVal == 0 ? "Dinonaktifkan" : "Aktif (bawaan Windows)"));

            // 12. PowerShell ScriptBlock Logging
            object psLogObj = ReadReg(RegistryHive.LocalMachine, @"SOFTWARE\Policies\Microsoft\Windows\PowerShell\ScriptBlockLogging", "EnableScriptBlockLogging");
            int psLogVal = psLogObj != null ? Convert.ToInt32(psLogObj) : 0;
            lines.Add("EnableScriptBlockLogging = " + psLogVal);
            summaryRows.Add(Tuple.Create("PowerShell ScriptBlock Logging", psLogVal == 1 ? "PASS" : "FAIL", psLogVal == 1 ? "Aktif" : "Belum diaktifkan"));

            // 13. Exposed Listening TCP Ports (Non-Loopback)
            List<int> exposedPorts = CollectExposedListeningTcpPorts();
            string portsCsv = exposedPorts.Count > 0 ? string.Join(",", exposedPorts) : "none";
            lines.Add("ExposedTcpPorts = " + portsCsv);
            summaryRows.Add(Tuple.Create("Port TCP Terbuka ke Jaringan", "INFO", portsCsv));

            // 14. DFIR Live Triage: Startup Persistence Entries
            List<string> startupEntries = CollectStartupPersistenceEntries();
            lines.Add("ForensicStartupCount = " + startupEntries.Count);
            foreach (string entry in startupEntries)
            {
                lines.Add("ForensicStartup: " + entry);
            }
            summaryRows.Add(Tuple.Create("Forensik Autostart / Persistence", "INFO", startupEntries.Count + " entri terdeteksi"));

            // 15. DFIR Live Triage: Local Administrators Group
            List<string> localAdmins = CollectLocalAdminAccounts();
            string adminsCsv = localAdmins.Count > 0 ? string.Join(", ", localAdmins) : "Unknown";
            lines.Add("ForensicLocalAdmins = " + adminsCsv);
            summaryRows.Add(Tuple.Create("Forensik Grup Administrators", "INFO", adminsCsv));

            // 16. DFIR Live Triage: Active Established Outbound TCP Connections
            List<string> establishedTcp = CollectEstablishedTcpRemotes();
            string establishedCsv = establishedTcp.Count > 0 ? string.Join(", ", establishedTcp) : "none";
            lines.Add("ForensicEstablishedTcp = " + establishedCsv);
            summaryRows.Add(Tuple.Create("Forensik Koneksi TCP Aktif", "INFO", establishedTcp.Count + " koneksi luar"));

            // 17. DFIR Live Triage: Security Event Log (24h)
            string secEvents = CollectSecurityEventTriage();
            lines.Add("ForensicSecurityEvents = " + secEvents);

            // 18. Forensic Chain-of-Custody Integrity Seal (SHA-256)
            string bodyBeforeSeal = string.Join("\n", lines);
            string sealHash = ComputeSha256Hex(bodyBeforeSeal);
            lines.Add("ForensicSnapshotSha256 = " + sealHash);

            return lines;
        }

        [STAThread]
        private static int Main(string[] args)
        {
            bool stdoutOnly = false;
            foreach (string arg in args)
            {
                if (string.Equals(arg, "--stdout", StringComparison.OrdinalIgnoreCase))
                {
                    stdoutOnly = true;
                }
            }

            List<Tuple<string, string, string>> summaryRows;
            List<string> lines = CollectSnapshotLines(out summaryRows);
            string fullText = string.Join(Environment.NewLine, lines);

            if (stdoutOnly)
            {
                Console.OutputEncoding = Encoding.UTF8;
                Console.WriteLine(fullText);
                return 0;
            }

            Console.OutputEncoding = Encoding.UTF8;
            Console.Title = "GUARDIANS OS Hardening & DFIR Scanner v1.2 (100% Read-Only)";
            Console.ForegroundColor = ConsoleColor.Cyan;
            Console.WriteLine("=====================================================================");
            Console.WriteLine("  GUARDIANS OS HARDENING & DFIR SCANNER v1.2 (100% READ-ONLY)");
            Console.WriteLine("  Audit Keamanan + Forensik Cepat Perangkat Pegawai & Server Instansi");
            Console.WriteLine("=====================================================================");
            Console.ResetColor();
            Console.WriteLine("Perangkat : " + Environment.MachineName);
            Console.WriteLine("Sistem OS : " + DetectOsVersion());
            Console.WriteLine("Waktu     : " + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
            Console.WriteLine();

            foreach (var row in summaryRows)
            {
                if (row.Item2 == "PASS") Console.ForegroundColor = ConsoleColor.Green;
                else if (row.Item2 == "FAIL") Console.ForegroundColor = ConsoleColor.Red;
                else if (row.Item2 == "INFO") Console.ForegroundColor = ConsoleColor.Cyan;
                else Console.ForegroundColor = ConsoleColor.Yellow;
                Console.Write("  [" + row.Item2.PadRight(4) + "] ");
                Console.ResetColor();
                Console.WriteLine(row.Item1.PadRight(38) + " : " + row.Item3);
            }

            bool clipboardOk = TryCopyClipboard(fullText);

            string fileName = "guardians-snapshot-" + Environment.MachineName + ".txt";
            string desktopDir = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
            string outPath = !string.IsNullOrEmpty(desktopDir) && Directory.Exists(desktopDir)
                ? Path.Combine(desktopDir, fileName)
                : Path.Combine(AppDomain.CurrentDomain.BaseDirectory, fileName);

            try
            {
                File.WriteAllText(outPath, fullText, Encoding.UTF8);
                Console.WriteLine();
                Console.ForegroundColor = ConsoleColor.Green;
                if (clipboardOk)
                {
                    Console.WriteLine("[OTOMATIS] Hasil sudah disalin ke CLIPBOARD Windows Anda!");
                }
                Console.WriteLine("[BERHASIL] File cadangan juga disimpan di Desktop:");
                Console.WriteLine("  " + outPath);
                Console.ResetColor();
                Console.WriteLine();
                Console.WriteLine("Langkah selanjutnya (Pilih paling mudah):");
                Console.WriteLine("  -> Buka web GUARDIANS, lalu klik tombol 'Tempel Hasil dari Clipboard (1-Klik)'!");
                Console.WriteLine("  -> Atau tarik file dari Desktop ke kotak Upload.");
            }
            catch (Exception ex)
            {
                Console.ForegroundColor = ConsoleColor.Red;
                Console.WriteLine("[PERINGATAN] Gagal menyimpan ke Desktop: " + ex.Message);
                Console.ResetColor();
            }

            Console.WriteLine();
            Console.Write("Tekan tombol ENTER untuk menutup jendela ini...");
            Console.ReadLine();
            return 0;
        }
    }
}
