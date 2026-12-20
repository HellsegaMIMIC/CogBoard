Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
root = fso.GetParentFolderName(WScript.ScriptFullName)
nodeExe = root & "\runtime\node.exe"
If Not fso.FileExists(nodeExe) Then
  nodeExe = "node"
End If
scriptPath = root & "\launcher\portable-launch.mjs"
If Not fso.FileExists(scriptPath) Then
  scriptPath = root & "\portable-launch.mjs"
End If
sh.Run """" & nodeExe & """ """ & scriptPath & """", 0, False
