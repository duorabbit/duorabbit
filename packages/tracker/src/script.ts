// The script that sites embed: it sends each view of a page to the server it came from.
// Its licence comment is in the build command: the bundler would move one from here into its wrapper.
const script = document.currentScript as HTMLScriptElement | null
const project = script?.dataset.project

// Other parameters can hold an email or a token, and a long search could make the address too long to count.
const page = () => {
  const url = new URL(location.href)
  url.hash = ''
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith('utm_')) url.searchParams.delete(key)
  }
  return url.href
}

// The server keeps only the host and the path of the referrer, and a long search would make it too long to keep.
const referrer = () => {
  if (!document.referrer) return ''
  const { origin, pathname } = new URL(document.referrer)
  return origin + pathname
}

const ignored = () => {
  try {
    return localStorage.getItem('duorabbit_ignore') === 'true'
  } catch {
    // Some browsers throw when they keep storage from a page.
    return false
  }
}

// A browser can render a page in advance, and the visitor may never open it. TypeScript does not know the property yet.
const prerendering = () => (document as { prerendering?: boolean }).prerendering === true

if (script && project && !navigator.webdriver && !ignored()) {
  const endpoint = new URL('/api/event', script.src)
  let path: string | undefined
  // Only a new path is a view: a fragment or parameters change on the same page too.
  const view = (referrer?: string) => {
    if (prerendering() || location.pathname === path) return
    path = location.pathname
    fetch(endpoint, {
      method: 'POST',
      // A string goes as text/plain, and the browser sends it to another origin without asking first.
      body: JSON.stringify({ project, url: page(), referrer }),
      keepalive: true,
      credentials: 'omit',
      // The body has what the server may keep, and a Referer would carry the rest of the address to it and its proxies.
      referrerPolicy: 'no-referrer',
    }).catch(() => undefined)
  }

  if (prerendering()) {
    document.addEventListener('prerenderingchange', () => {
      view(referrer())
    })
  } else {
    view(referrer())
  }
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = history[name].bind(history)
    history[name] = (...args) => {
      original(...args)
      view()
    }
  }
  addEventListener('popstate', () => {
    view()
  })
  // Back to a page of another document can restore it from the cache of the browser, without running the script.
  addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    path = undefined
    view()
  })
}
