export function downloadBackup(workspace: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(workspace, null, 2)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'oculyr-studio-backup.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
