' Runs watchdog.ps1 with no console window.
' Task Scheduler + powershell.exe -WindowStyle Hidden still flashes a conhost window on
' PowerShell 5.1 because Windows creates the console before PowerShell hides it.
' wscript.exe is a GUI-subsystem host, so no console is created at all.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & dir & "\watchdog.ps1"""
CreateObject("WScript.Shell").Run cmd, 0, False
