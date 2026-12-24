// A new tab learns the current generation from its peers. The random part
// distinguishes concurrent logins even if both saw the same counter.
type Generation = { sequence: number; id: string }
type Message = Generation & { type: 'join' | 'current' | 'login' | 'logout'; expired?: boolean }

export function coordinateSession(
  recheck: (changed: boolean) => void,
  ended: (expired: boolean) => void,
) {
  const channel = new BroadcastChannel('duorabbit-session')
  let current: Generation = { sequence: 0, id: '' }
  function send(type: Message['type'], expired = false) {
    channel.postMessage({ ...current, type, expired })
  }
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (data.type === 'join') {
      send('current')
      return
    }
    if (data.sequence < current.sequence) return
    if (data.sequence === current.sequence && data.id === current.id) {
      if (data.type === 'logout') ended(!!data.expired)
      return
    }
    // Concurrent transitions have no known order. Converge on a common
    // label and let a fresh access check decide what may be shown.
    if (data.sequence > current.sequence || data.id > current.id)
      current = { sequence: data.sequence, id: data.id }
    // A new tab learning the current generation must keep the shared choice.
    recheck(data.type !== 'current')
  }
  send('join')
  return {
    login() {
      current = {
        sequence: current.sequence + 1,
        id: crypto.getRandomValues(new Uint32Array(4)).join('-'),
      }
      send('login')
    },
    logout(expired: boolean) {
      send('logout', expired)
    },
    close() {
      channel.close()
    },
  }
}
