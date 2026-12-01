$desktop = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktop 'VirtualDoc.lnk'
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = 'D:\Projects\VirtualDoc\node_modules\electron\dist\electron.exe'
$shortcut.Arguments = 'D:\Projects\VirtualDoc'
$shortcut.WorkingDirectory = 'D:\Projects\VirtualDoc'
$shortcut.Description = 'VirtualDoc'
$shortcut.Save()
Write-Output $shortcutPath
