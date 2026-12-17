$k = Get-Clipboard
if ($k -match '^swrelay\.') {
  $env_file = 'D:\solomon\trp2\week2\technical-challenge\.env'
  $content = Get-Content $env_file -Raw
  $content = $content -replace 'SIMHOURS_RELAY_KEY=\s*$', ('SIMHOURS_RELAY_KEY=' + $k.Trim())
  Set-Content $env_file $content -NoNewline
  Write-Output 'key-in-clipboard: yes, written to .env'
} else {
  $preview = if ($k) { $k.Substring(0, [Math]::Min(6, $k.Length)) + '...' } else { '(empty)' }
  Write-Output ('key-in-clipboard: NO (starts with: ' + $preview + ')')
}
