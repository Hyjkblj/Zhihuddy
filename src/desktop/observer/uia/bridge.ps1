# Reads the focused UI Automation element and prints one JSON line.
# Every failure path still prints JSON so the caller never has to parse an error.
$ErrorActionPreference = "Stop"
try {
  Add-Type -AssemblyName UIAutomationClient
  $element = [System.Windows.Automation.AutomationElement]::FocusedElement
  if ($null -eq $element) {
    [pscustomobject]@{ ok = $false; error = "no focused element" } | ConvertTo-Json -Compress
    exit 0
  }
  $current = $element.Current
  $controlType = $current.ControlType.ProgrammaticName -replace "^ControlType\.", ""
  [pscustomobject]@{
    ok = $true
    controlType = $controlType
    name = [string]$current.Name
    automationId = [string]$current.AutomationId
  } | ConvertTo-Json -Compress
} catch {
  [pscustomobject]@{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
}
