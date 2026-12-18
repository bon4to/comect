import { Button } from 'glisse'
import { ArrowDown, Copy, KeyRound, Play, Shuffle, Smartphone, Star } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { artwork, seedOf } from './lib/art'
import { coverOf, isFavorites, useApp, useMedia, type Playlist, type View } from './store'
import { Empty, grid, OfflineBanner, PageTitle, SkeletonGrid, SkeletonRows, SongTable, Tile, Tip } from './ui'

/** What the toolbar calls each page, and what its find field searches. */
export const titles: Partial<Record<View, string>> = {
  playlists: 'All Playlists',
}

export function Page() {
  const app = useApp()
  const id = app.route.playlist
  const playlist = id && app.playlists?.find((p) => p.id === id)
  const views: Record<View, ReactNode> = {
    search: <SearchView />,
    playlists: <PlaylistGrid />,
    queue: <QueueView />,
    device: <DeviceView />,
  }
  return (
    <>
      <OfflineBanner />
      {playlist ? <PlaylistPage p={playlist} key={playlist.id} /> : views[app.route.view]}
    </>
  )
}

const matches = (q: string, ...fields: string[]) => fields.join(' ').toLowerCase().includes(q.trim().toLowerCase())

// ---------------------------------------------------------------- Search

function SearchView() {
  const app = useApp()
  const q = app.query.trim()
  return (
    <>
      <PageTitle title="Search" sub={q ? `Results for “${q}” in the catalog` : undefined} />
      {!q ? (
        <Empty>Search the catalog for songs to play on your iPhone.</Empty>
      ) : app.searching ? (
        <SkeletonRows />
      ) : app.results.length ? (
        <SongTable songs={app.results} />
      ) : (
        <Empty>Nothing in the catalog matches “{q}”.</Empty>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Playlists

function PlaylistGrid() {
  const app = useApp()
  const phone = useMedia('(max-width: 600px)')
  const all = app.playlists ?? []
  const list = (app.sort === 'title' ? [...all].sort((a, b) => a.name.localeCompare(b.name)) : all).filter((p) => matches(app.find, p.name))
  return (
    <>
      {phone && <PageTitle title="Playlists" />}
      {!app.playlists ? (
        app.link === 'offline' ? <Empty>Your playlists show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <div className={grid}>
          {list.map((p) => (
            <Tile
              key={p.id}
              title={p.name}
              src={coverOf(p)}
              onOpen={() => app.go({ view: 'playlists', playlist: p.id })}
              onPlay={() => app.playPlaylist(p)}
            />
          ))}
        </div>
      ) : app.find ? (
        <Empty>No playlists match “{app.find}”.</Empty>
      ) : (
        <Empty>No playlists on your iPhone.</Empty>
      )}
    </>
  )
}

/** One playlist. The phone sends playlists by name only, so the page plays it but can't list its songs (#8). */
function PlaylistPage({ p }: { p: Playlist }) {
  const app = useApp()
  const phone = useMedia('(max-width: 600px)')
  const missing = 'not available in Comect'
  return (
    <div>
      <header className="flex items-stretch gap-8 pt-2 pb-8 max-[600px]:flex-col max-[600px]:items-center max-[600px]:gap-5 max-[600px]:text-center">
        <img
          data-glisse-backdrop=""
          src={coverOf(p)}
          alt=""
          className="size-60 shrink-0 rounded-lg shadow-[0_12px_32px_rgb(0_0_0/0.32),0_2px_6px_rgb(0_0_0/0.18)] max-[600px]:size-64"
        />
        <div className="flex min-w-0 flex-1 flex-col max-[600px]:items-center">
          <div className="flex flex-1 flex-col justify-center py-2">
            <h1 className="text-[30px] leading-tight font-bold tracking-tight">
              {p.name}
              {isFavorites(p) && <Star className="ml-2 inline size-6 -translate-y-0.5 text-brand" fill="currentColor" strokeWidth={0} aria-label="Favorites" />}
            </h1>
            <div className="mt-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">Playlist on your iPhone</div>
          </div>
          <div className="flex items-center gap-3">
            {/* The Music app's shuffle and download buttons: Comect can't set shuffle or download songs, so they show disabled. */}
            <Button size="lg" icon={<Shuffle />} tint="var(--brand-text)" aria-label={`Shuffle (${missing})`} disabled />
            <Button
              size="lg"
              icon={<Play fill="currentColor" />}
              tint="var(--brand-text)"
              className={cn('font-semibold', phone ? 'min-w-[140px]' : 'min-w-[168px]')}
              onClick={() => app.playPlaylist(p)}
            >
              Play
            </Button>
            <Button size="lg" icon={<ArrowDown />} tint="var(--brand-text)" aria-label={`Download (${missing})`} disabled />
          </div>
        </div>
      </header>
      <p className="px-2 text-[13px] text-muted-foreground">
        Comect can’t list this playlist’s songs yet: the iPhone app sends playlists by name only. Play starts it in the Music app.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- Queue

function QueueView() {
  const app = useApp()
  const c = app.playing
  return (
    <>
      <PageTitle title="Queue" />
      <h2 className="mb-2 text-[13px] font-semibold text-muted-foreground">Now Playing</h2>
      {c ? (
        <div className="flex items-center gap-4 rounded-xl bg-foreground/[0.045] p-3">
          <img src={app.art} alt="" className="size-14 rounded-md shadow-md" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-semibold">{c.title}</div>
            <div className="truncate text-[13px] text-muted-foreground">{[c.artist, c.album].filter(Boolean).join(' — ')}</div>
          </div>
          <Badge variant="outline">{c.playing ? 'Playing on iPhone' : 'Paused'}</Badge>
        </div>
      ) : (
        <p className="rounded-xl bg-foreground/[0.045] p-4 text-[13px] text-muted-foreground">Nothing is playing on the iPhone.</p>
      )}

      <h2 className="mt-8 mb-2 text-[13px] font-semibold text-muted-foreground">
        Up Next <span className="font-normal">(from Comect)</span>
      </h2>
      {app.queue.length ? (
        <ol>
          {app.queue.map((s, i) => (
            <li key={`${s.id}-${i}`} className="flex h-14 items-center gap-3 border-b border-border px-2">
              <img src={s.artwork || artwork(seedOf(s.album || s.title))} alt="" className="size-9 rounded-[5px]" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13px]">{s.title}</div>
                <div className="truncate text-xs text-muted-foreground">{s.artist}</div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <Empty>Nothing queued from Comect yet. Use Play Next or Play Later on a song.</Empty>
      )}
      <p className="mt-4 px-2 text-xs text-muted-foreground">
        Songs queued in the Music app itself aren’t shown: iOS doesn’t share its Up Next list. Play Later adds after what the Music app already has queued.
      </p>
    </>
  )
}

// ---------------------------------------------------------------- Device

/** Copies text, also over plain HTTP on a home network, where the Clipboard API is missing. */
async function copy(text: string) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text)
  const field = Object.assign(document.createElement('textarea'), { value: text })
  document.body.append(field)
  field.select()
  document.execCommand('copy')
  field.remove()
}

function Pairing() {
  const app = useApp()
  const [pair, setPair] = useState<{ link: string; qr: string } | null>(null)
  useEffect(() => {
    if (!app.token) return
    const ctl = new AbortController()
    fetch(`/api/pair?origin=${encodeURIComponent(location.origin)}`, { headers: { Authorization: `Bearer ${app.token}` }, signal: ctl.signal })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`The server answered ${res.status}.`))))
      .then(setPair)
      .catch((e: Error) => ctl.signal.aborted || toast.error('Pairing failed', { description: e.message }))
    return () => ctl.abort()
  }, [app.token])
  return (
    <section className="flex items-center gap-6 rounded-xl bg-foreground/[0.045] p-5 max-[600px]:flex-col max-[600px]:text-center">
      {pair ? (
        <img src={pair.qr} alt="Pairing QR code" className="size-40 shrink-0 rounded-lg bg-white p-2 [image-rendering:pixelated]" />
      ) : (
        <span className="size-40 shrink-0 rounded-lg bg-foreground/[0.06]" aria-hidden />
      )}
      <div className="min-w-0 flex-1 text-[13px]">
        <h2 className="text-[15px] font-semibold">Pair a device</h2>
        <p className="mt-1.5 text-muted-foreground">
          On the iPhone, open Comect, tap <strong className="text-foreground">Scan QR Code</strong> and point it here. To pair another browser, open this
          link in it.
        </p>
        <div className="mt-3 flex items-center gap-2">
          {/* the link holds the token: it shows masked, and Copy takes the real one */}
          <code className="min-w-0 flex-1 truncate rounded-lg bg-foreground/[0.06] px-3 py-1.5 text-left text-xs">
            {pair ? pair.link.replace(/token=.*/, 'token=••••••••') : '…'}
          </code>
          <Button
            size="sm"
            icon={<Copy />}
            disabled={!pair}
            onClick={() =>
              pair &&
              copy(pair.link).then(
                () => toast('Link copied'),
                () => toast.error('Couldn’t copy the link'),
              )
            }
          >
            Copy
          </Button>
        </div>
      </div>
    </section>
  )
}

function DeviceView() {
  const app = useApp()
  const off = app.link === 'offline'
  const row = 'flex items-center justify-between gap-4 border-b border-border py-2.5 text-[13px] last:border-0'
  return (
    <>
      <PageTitle title="iPhone" />
      <div className="grid max-w-3xl gap-5">
        <section className="flex items-start gap-5 rounded-xl bg-foreground/[0.045] p-5">
          <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-foreground/[0.06]">
            <Smartphone className="size-7 text-brand" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <div className={cn('flex items-center gap-2 text-[15px] font-semibold', off && 'text-brand')}>
              <span className={cn('size-2 rounded-full', off ? 'ring-2 ring-brand ring-inset' : 'bg-foreground/70')} aria-hidden />
              {off ? 'Offline' : app.link === 'connected' ? 'Connected' : 'Connecting…'}
            </div>
            <div className="mt-3">
              <div className={row}>
                <span className="text-muted-foreground">Player</span>
                <span>{off ? 'Unreachable' : !app.playing ? 'Nothing playing' : app.playing.playing ? 'Playing in the Music app' : 'Paused in the Music app'}</span>
              </div>
              <div className={row}>
                <span className="text-muted-foreground">Comect on iPhone</span>
                <span>{app.server === 'closed' ? 'Unknown' : off ? 'Closed or asleep' : 'Running in the background'}</span>
              </div>
              <div className={row}>
                <span className="text-muted-foreground">Server</span>
                <span className="font-mono text-xs">{location.host}</span>
              </div>
            </div>
            <div className="mt-3 flex gap-2">
              {app.server === 'closed' && (
                <Button size="sm" onClick={app.retry}>
                  Retry
                </Button>
              )}
              <Tip label="Use another token in this browser">
                <Button size="sm" icon={<KeyRound />} onClick={() => app.setTokenOpen(true)}>
                  Change Token
                </Button>
              </Tip>
            </div>
          </div>
        </section>
        <Pairing />
      </div>
    </>
  )
}
