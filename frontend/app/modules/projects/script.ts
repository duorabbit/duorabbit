function localAddress(host: string) {
  if (host.startsWith('['))
    return (
      host === '[::1]' ||
      host === '[::]' ||
      (/^\[(fc|fd|fe[89ab])/.test(host) && host.indexOf(':') === 5)
    )
  if (/(^|\.)localhost\.?$/.test(host)) return true
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) return false
  const [first, second = 0] = host.split('.').map(Number)
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168) ||
    (first === 169 && second === 254)
  )
}

export function needsScriptWarning() {
  return location.protocol === 'http:' || localAddress(location.hostname)
}

export function trackingTag(id: string) {
  return `<script
  defer
  src="${location.origin}/script.js"
  data-project="${id}"
  referrerpolicy="no-referrer"
></script>`
}
