import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { artwork, playlistArt, seedOf, starTile } from './lib/art'
import { image } from './lib/image'

// The protocol, kept in step with ios/Connect/Bridge.swift and server/main.go:
// - to the phone: {"cmd": ...}, sent through `send` below and handled in Bridge.handle;
// - from the phone: {"type": "state" | "playlists" | "error"}, handled in `handle` below. The server adds
//   {"type": "phone", "online"} and replays the latest message of each type when a browser connects.
// IDs travel as strings: a persistentID is a UInt64, too big for a JavaScript number.

/** A catalog song from /api/search. Its `id` is the Apple Music store ID that playNow and friends take. */
export type Song = { id: string; title: string; artist: string; album: string; artwork: string }
export type Playlist = { id: string; name: string }
/** The phone's `state`. `favorite` is null when nothing plays, and missing from an iPhone app older than the star. */
export type NowPlaying = {
  title: string
  artist: string
  album: string
  duration: number
  position: number
  playing: boolean
  artwork: string
  favorite?: boolean | null
}

export type View = 'search' | 'playlists' | 'queue' | 'device'
/** A page: a view, or with `playlist` set, one playlist. */
export type Route = { view: View; playlist?: string }
export type Sort = 'default' | 'title'
/** The server link and the phone behind it: offline when either is down. */
export type Link = 'connecting' | 'connected' | 'offline'

const nothing: NowPlaying = { title: '', artist: '', album: '', duration: 0, position: 0, playing: false, artwork: '', favorite: null }

// The phone reports the song playing without its store ID, so a song is matched by title and artist.
// shortcut: two songs with one title and artist look alike; compare store IDs if the phone ever sends one (#9).
const key = (s: { title: string; artist: string }) => `${s.title}\u0000${s.artist}`.toLowerCase()

/** The Music app's own Favorite Songs playlist: it gets the star cover and goes first, as in the Music app. */
export const isFavorites = (p: Playlist) => /^favou?rite songs$/i.test(p.name)
export const coverOf = (p: Playlist) => (isFavorites(p) ? starTile() : playlistArt(p.id))


/** An iTunes artwork URL at another size; they end in /100x100bb.jpg. */
const sized = (url: string, px: number) => url.replace(/\/\d+x\d+bb\./, `/${px}x${px}bb.`)

// A pairing link carries the token in the fragment, which never reaches the server.
function savedToken() {
  const paired = new URLSearchParams(location.hash.slice(1)).get('token')
  if (paired) {
    localStorage.setItem('connectToken', paired)
    history.replaceState(null, '', location.pathname + location.search)
  }
  return localStorage.getItem('connectToken') ?? ''
}

const headers = (token: string) => ({ Authorization: `Bearer ${token}` })

/** A browser can't read why a WebSocket was refused, so an API route behind the same check tells a wrong token apart. */
async function rejected(token: string) {
  const res = await fetch(`/api/pair?origin=${encodeURIComponent(location.origin)}`, { headers: headers(token) }).catch(() => null)
  return res?.status === 401
}

// One remote per page, so the socket and the favorite's timer live at module level, outside React's render.
let socket: WebSocket | null = null
let favoriteTimer: ReturnType<typeof setTimeout> | undefined

function send(cmd: string, args: Record<string, unknown> = {}) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ cmd, ...args }))
}

/** Playlist IDs most recently added to, newest first; menus offer these before the rest. */
function savedRecentLists(): string[] {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem('recentPlaylists') ?? '[]')
    return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

/** How many playlists a menu lists before "More Playlists…". */
const menuLists = 5

function useStore() {
  const [token, setToken] = useState(savedToken)
  const [tokenOpen, setTokenOpen] = useState(!token)
  const [tokenRejected, setTokenRejected] = useState(false)
  /** The song whose "More Playlists…" picker is open. */
  const [picking, setPicking] = useState<Song | null>(null)
  const [recentLists, setRecentLists] = useState<string[]>(savedRecentLists)
  const [attempt, setAttempt] = useState(0)
  const [server, setServer] = useState<'connecting' | 'open' | 'closed'>('connecting')
  const [phone, setPhone] = useState<boolean | null>(null)
  const [now, setNow] = useState(nothing)
  const [stateAt, setStateAt] = useState(0)
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null)
  const [favoritePending, setFavoritePending] = useState<boolean | null>(null)
  const [queue, setQueue] = useState<Song[]>([])
  const [context, setContext] = useState<Playlist | null>(null)
  const [route, setRoute] = useState<Route>({ view: 'search' })
  const [history, setHistory] = useState<Route[]>([])
  const [query, setQuery] = useState('')
  /** The last answer from /api/search, and the query it answers. */
  const [found, setFound] = useState<{ q: string; songs: Song[] }>({ q: '', songs: [] })
  /** Songs met in search results, to find the store ID and iTunes artwork of the song playing. */
  const [seen, setSeen] = useState(new Map<string, Song>())
  const [find, setFind] = useState('')
  const [sort, setSort] = useState<Sort>('default')
  const [panel, setPanel] = useState(false)
  useEffect(() => {
    if (!token) return
    let ws: WebSocket
    let retry: ReturnType<typeof setTimeout>
    let stopped = false
    const handle = (msg: { type: string } & Record<string, unknown>) => {
      if (msg.type === 'phone') {
        setPhone(msg.online as boolean)
        if (msg.online) ws.send(JSON.stringify({ cmd: 'playlists' }))
      } else if (msg.type === 'state') {
        const s = { ...(msg as unknown as NowPlaying), artwork: image(msg.artwork) }
        setNow(s)
        setStateAt(Date.now())
        setFavoritePending((p) => (s.favorite === p ? null : p))
        // Comect's songs leave Up Next as they start; one found further down means the ones before it played.
        setQueue((q) => {
          const i = q.findIndex((x) => key(x) === key(s))
          return i < 0 ? q : q.slice(i + 1)
        })
      } else if (msg.type === 'playlists') {
        const items = msg.items as Playlist[]
        setPlaylists([...items.filter(isFavorites), ...items.filter((p) => !isFavorites(p))])
      } else if (msg.type === 'error') {
        setFavoritePending(null) // a failed favorite falls back to the phone's real state
        toast.error(msg.message as string)
      }
    }
    const open = () => {
      let opened = false
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?token=${encodeURIComponent(token)}`)
      socket = ws
      setServer('connecting')
      ws.onopen = () => {
        opened = true
        setServer('open')
      }
      ws.onmessage = (e) => handle(JSON.parse(e.data))
      ws.onclose = async () => {
        if (stopped) return
        setServer('closed')
        setPhone(null)
        if (!opened && (await rejected(token))) {
          setTokenRejected(true)
          setTokenOpen(true)
          return
        }
        retry = setTimeout(open, 2000)
      }
    }
    open()
    return () => {
      stopped = true
      clearTimeout(retry)
      ws.close()
    }
  }, [token, attempt])

  // Search as the user types, a moment after the last key.
  const q = query.trim()
  useEffect(() => {
    if (!q || !token) return
    const ctl = new AbortController()
    const t = setTimeout(async () => {
      let songs: Song[] = []
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { headers: headers(token), signal: ctl.signal })
        if (!res.ok) throw new Error(`The server answered ${res.status}.`)
        songs = ((await res.json()) as Song[]).map((s) => ({ ...s, artwork: image(s.artwork) }))
      } catch (e) {
        if (ctl.signal.aborted) return
        toast.error('Search failed', { description: e instanceof Error ? e.message : String(e) })
      }
      setFound({ q, songs })
      setSeen((m) => new Map([...m, ...songs.map((s) => [key(s), s] as const)]))
    }, 250)
    return () => {
      clearTimeout(t)
      ctl.abort()
    }
  }, [q, token])

  /** Why commands can't reach the phone, if they can't. */
  const down: 'unpaired' | 'server' | 'phone' | null = !token || tokenRejected ? 'unpaired' : server === 'closed' ? 'server' : phone === false ? 'phone' : null
  const link: Link = down ? 'offline' : server === 'open' && phone ? 'connected' : 'connecting'
  const offline = link !== 'connected'
  /** Whether a command can reach the phone; says why not when it can't. */
  const live = () => {
    if (offline)
      toast.error(down === 'phone' ? 'iPhone offline' : down === 'server' ? 'Server unreachable' : 'Not connected', {
        description:
          down === 'phone' ? 'Open Comect on your iPhone, then try again.' : down === 'server' ? 'Comect is retrying the connection.' : 'Enter the server’s token first.',
      })
    return !offline
  }

  const playing = now.title ? now : null
  const known = playing ? seen.get(key(playing)) : undefined
  // null hides the star: nothing plays, or the iPhone app predates it
  const favorite = now.favorite == null ? null : (favoritePending ?? now.favorite)

  return {
    link,
    down,
    offline,
    server,
    retry: () => setAttempt((n) => n + 1),
    token,
    tokenOpen,
    setTokenOpen,
    tokenRejected,
    connect: (t: string) => {
      localStorage.setItem('connectToken', t)
      setTokenRejected(false)
      setTokenOpen(false)
      setToken(t)
      setAttempt((n) => n + 1)
    },

    /** What plays on the iPhone, or null when nothing does. */
    playing,
    stateAt,
    /** The song playing as search found it: its store ID lets it go to a playlist. */
    known,
    /** The playing song's cover: the phone's, else iTunes', else a drawn one. */
    art: image(now.artwork) || image(known?.artwork && sized(known.artwork, 600)) || artwork(seedOf(now.album || now.title)),
    /** Shown optimistically from a click until the phone confirms; null hides the star. */
    favorite,
    isCurrent: (s: Song) => !!playing && key(s) === key(playing),
    context,
    playlists,
    queue,

    route,
    go: (r: Route) => {
      setFind('')
      setHistory([...history, route].slice(-30))
      setRoute(r)
    },
    back: () => {
      setFind('')
      setRoute(history.at(-1) ?? { view: route.view })
      setHistory(history.slice(0, -1))
    },
    query,
    setQuery,
    results: found.songs,
    /** A search waits for its answer: the one shown is for another query. */
    searching: q !== found.q,
    find,
    setFind,
    sort,
    setSort,
    panel,
    setPanel,

    toggle: () => live() && send(now.playing ? 'pause' : 'play'),
    next: () => live() && send('next'),
    previous: () => live() && send('previous'),
    seek: (position: number) => {
      if (!live()) return
      send('seek', { position })
      // hold the new position until the phone's next state confirms it
      setNow((n) => ({ ...n, position }))
      setStateAt(Date.now())
    },
    toggleFavorite: () => {
      if (!live()) return
      const value = !favorite
      send('favorite', { value })
      setFavoritePending(value)
      clearTimeout(favoriteTimer)
      // states sent before the phone finishes still carry the old value; give up waiting after 5 s
      favoriteTimer = setTimeout(() => setFavoritePending(null), 5000)
      if (value) toast('Added to Favorites', { duration: 2500 })
    },
    // Playing something new replaces the Music app's queue, Comect's songs in it included.
    play: (song: Song) => {
      if (!live()) return
      send('playNow', { id: song.id })
      setQueue([])
      setContext(null)
    },
    playPlaylist: (p: Playlist) => {
      if (!live()) return
      send('playPlaylist', { id: p.id })
      setQueue([])
      setContext(p)
    },
    playNext: (song: Song) => {
      if (!live()) return
      send('playNext', { id: song.id })
      setQueue((q) => [song, ...q])
      toast(`“${song.title}” plays next`)
    },
    playLater: (song: Song) => {
      if (!live()) return
      send('playLater', { id: song.id })
      setQueue((q) => [...q, song])
      toast(`“${song.title}” added to Up Next`)
    },
    addToPlaylist: (song: Song, p: Playlist) => {
      if (!live()) return
      send('addToPlaylist', { id: song.id, playlist: p.id })
      toast(`Added “${song.title}” to ${p.name}`)
      const ids = [p.id, ...recentLists.filter((id) => id !== p.id)].slice(0, menuLists)
      setRecentLists(ids)
      localStorage.setItem('recentPlaylists', JSON.stringify(ids))
    },
    /** Up to five playlists for a menu: the ones added to last, then the phone's order. */
    menuPlaylists: (() => {
      const all = playlists ?? []
      const recent = recentLists.flatMap((id) => all.filter((p) => p.id === id))
      return [...recent, ...all.filter((p) => !recentLists.includes(p.id))].slice(0, menuLists)
    })(),
    picking,
    pickPlaylist: setPicking,
  }
}

export type Store = ReturnType<typeof useStore>
const Ctx = createContext<Store | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const store = useStore()
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>
}

export const useApp = () => useContext(Ctx)!

export function useMedia(query: string) {
  const mq = useMemo(() => matchMedia(query), [query])
  const [on, setOn] = useState(mq.matches)
  useEffect(() => {
    const f = () => setOn(mq.matches)
    mq.addEventListener('change', f)
    return () => mq.removeEventListener('change', f)
  }, [mq])
  return on
}

/** Where the song is now: the phone reports it now and then, so it runs on locally while playing. */
export function usePosition() {
  const app = useApp()
  const [clock, setClock] = useState(0)
  const p = app.playing
  useEffect(() => {
    if (!p?.playing) return
    const t = setInterval(() => setClock(Date.now()), 500)
    return () => clearInterval(t)
  }, [p?.playing])
  if (!p) return 0
  // the clock lags a state that just arrived by up to one tick; until then it holds the reported position
  return Math.min(p.duration, p.position + (p.playing ? Math.max(0, clock - app.stateAt) / 1000 : 0))
}
