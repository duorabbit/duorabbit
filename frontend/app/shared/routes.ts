export function isPersonalSettings(name: unknown) {
  return name === 'settings-appearance' || name === 'settings-account'
}
