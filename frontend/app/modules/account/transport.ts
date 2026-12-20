export function needsHttpsWarning(): boolean {
  const { hostname, protocol } = window.location
  return (
    protocol === 'http:' &&
    hostname !== 'localhost' &&
    hostname !== '[::1]' &&
    !/^127(?:\.\d+){3}$/.test(hostname)
  )
}
