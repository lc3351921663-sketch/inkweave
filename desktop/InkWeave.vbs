Option Explicit
' InkWeave desktop launcher: start local server if needed, open a chromeless app window.
Dim fso, shell, scriptDir, root, url, profile, edge, cmd, i, ok

Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
root = fso.GetParentFolderName(scriptDir)
url = "http://127.0.0.1:8765"
profile = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\InkWeave\EdgeProfile"

If Not ServerUp() Then
  cmd = """" & FindPython() & """ """ & root & "\server.py"" --port 8765"
  shell.CurrentDirectory = root
  shell.Run cmd, 0, False
  ok = False
  For i = 1 To 80
    WScript.Sleep 250
    If ServerUp() Then
      ok = True
      Exit For
    End If
  Next
  If Not ok Then
    MsgBox "InkWeave failed to start: the local server did not respond within 20 seconds." & vbCrLf & _
           "Run start.cmd in the project folder to see the error.", 16, "InkWeave"
    WScript.Quit 1
  End If
End If

edge = FindEdge()
If edge <> "" Then
  cmd = """" & edge & """ --app=" & url & " --user-data-dir=""" & profile & _
        """ --no-first-run --no-default-browser-check --disable-features=msEdgeFirstRunExperience --window-size=1560,1000"
  shell.Run cmd, 1, False
Else
  shell.Run url, 1, False
End If

Function ServerUp()
  Dim http
  On Error Resume Next
  Set http = CreateObject("MSXML2.ServerXMLHTTP.3.0")
  http.setTimeouts 800, 800, 800, 800
  http.Open "GET", url & "/api/health", False
  http.Send
  ServerUp = (Err.Number = 0 And http.Status = 200)
  Err.Clear
  On Error GoTo 0
End Function

Function FindPython()
  Dim p
  p = FindOnPath("pythonw.exe")
  If p = "" Then p = FindOnPath("python.exe")
  If p = "" Then p = shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Programs\Python\Python314\pythonw.exe"
  FindPython = p
End Function

Function FindOnPath(exe)
  Dim exec
  On Error Resume Next
  Set exec = shell.Exec("where " & exe)
  If Err.Number <> 0 Then
    FindOnPath = ""
    Err.Clear
    On Error GoTo 0
    Exit Function
  End If
  FindOnPath = Trim(exec.StdOut.ReadLine)
  Err.Clear
  On Error GoTo 0
End Function

Function FindEdge()
  Dim candidates, i
  candidates = Array( _
    shell.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe", _
    shell.ExpandEnvironmentStrings("%ProgramFiles%") & "\Microsoft\Edge\Application\msedge.exe", _
    shell.ExpandEnvironmentStrings("%LOCALAPPDATA%") & "\Microsoft\Edge\Application\msedge.exe")
  For i = 0 To UBound(candidates)
    If fso.FileExists(candidates(i)) Then
      FindEdge = candidates(i)
      Exit Function
    End If
  Next
  FindEdge = ""
End Function
