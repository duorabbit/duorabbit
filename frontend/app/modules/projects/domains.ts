export function domainHost(address: string) {
  // URL drops explicit default ports and can turn abbreviated numbers into IPv4.
  const raw = address.replace(/^https?:\/\//i, '').split(/[/?#]/, 1)[0]
  if (!raw || /[:@%*\\]/.test(raw)) return
  try {
    const host = new URL('https://' + raw).hostname
    if (/^\d+(\.\d+){3}$/.test(host) && host !== raw) return
    if (
      host.length <= 253 &&
      host.split('.').every((label) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    )
      return host
  } catch {
    return
  }
}
