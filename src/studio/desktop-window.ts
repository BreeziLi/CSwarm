import { execFile } from "node:child_process";
import path from "node:path";

// Delay the *first* handoff if the Windows desktop host is minimized or
// hidden. Only check our own ancestor process. Never activate a window or
// read titles, tabs, application logs or user input.
const probe = String.raw`
$ErrorActionPreference = 'Stop'
$id = $PID
$desktop = $null
for ($i = 0; $i -lt 9 -and $id; $i++) {
  $p = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$id" -Property Name,ParentProcessId
  if (!$p) { break }
  if ($p.Name -in 'ChatGPT.exe','Codex.exe') {
    $desktop = Get-Process -Id $id
  } elseif ($desktop) { break }
  $id = $p.ParentProcessId
}
if (!$desktop) { exit 0 }
Add-Type -Namespace CSwarm -Name Window -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsIconic(System.IntPtr handle);
[System.Runtime.InteropServices.DllImport("user32.dll")]
public static extern bool IsWindowVisible(System.IntPtr handle);
'@
$timer = [System.Diagnostics.Stopwatch]::StartNew()
do {
  $desktop.Refresh()
  if ($desktop.HasExited) { break }
  $h = $desktop.MainWindowHandle
  if ($h -ne [IntPtr]::Zero -and [CSwarm.Window]::IsWindowVisible($h) -and ![CSwarm.Window]::IsIconic($h)) { break }
  Start-Sleep -Milliseconds 500
} while ($timer.Elapsed.TotalSeconds -lt 60)
`;

// Unsupported hosts, a blocked probe or the deadline fall back to the
// desktop's normal per-thread queue. This never issues a second request.
export async function waitForDesktop() {
  const root = process.env.SystemRoot;
  if (process.platform !== "win32" || !root || !/^[A-Za-z]:\\/.test(root)) return;
  const shell = path.join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  await new Promise<void>(resolve => {
    execFile(shell, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", probe],
      { windowsHide: true, timeout: 65_000 }, () => resolve());
  });
}
