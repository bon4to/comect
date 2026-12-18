import { Button, SegmentedControl, type MenuEntry } from 'glisse'
import { ArrowDown, Copy, KeyRound, Play, Shuffle, Smartphone, Star } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import { playlistArt } from './lib/art'
import { complete } from './lib/paged'
import { coverOf, isFavorites, request, useApp, useMedia, type Collection, type Song, type Store, type View } from './store'
import { Cover, Empty, grid, OfflineBanner, PageTitle, SkeletonGrid, SkeletonRows, SongTable, Tile, Tip, useGrow } from './ui'

/** What the toolbar calls each page, and what its find field searches. */
export const titles: Partial<Record<View, string>> = {
  artists: 'Artists',
  albums: 'Albums',
  playlists: 'All Playlists',
}

/** The lists the phone's Library tab switches between. */
export const libraryViews: View[] = ['playlists', 'albums', 'artists']

export function Page() {
  const app = useApp()
  const d = app.route.detail
  const views: Record<View, ReactNode> = {
    search: <SearchView />,
    playlists: <PlaylistGrid />,
    albums: <AlbumGrid />,
    artists: <ArtistGrid />,
    queue: <QueueView />,
    device: <DeviceView />,
  }
  return (
    <>
      <OfflineBanner />
      {d ? <Detail c={d} key={`${d.kind}:${d.id}`} /> : views[app.route.view]}
    </>
  )
}

const matches = (q: string, ...fields: string[]) => fields.join(' ').toLowerCase().includes(q.trim().toLowerCase())
const byName = <T,>(list: T[], name: (x: T) => string) => [...list].sort((a, b) => name(a).localeCompare(name(b)))

/** Asks the phone for a list or a collection's songs when the page opens, and again when the phone comes back. */
function useRequest(ask: boolean, cmd: 'albums' | 'artists' | 'songs', c?: Collection) {
  const live = useApp().link === 'connected'
  useEffect(() => {
    if (live && ask) request(cmd, c)
  }, [live, ask, cmd, c])
}

const collectionMenu = (app: Store, c: Collection, name: string): MenuEntry[] => [
  { label: 'Play', icon: <Play />, onSelect: () => app.playCollection(c, name) },
  { label: 'Shuffle', icon: <Shuffle />, onSelect: () => app.playCollection(c, name, { shuffle: true }) },
]

const minutes = (songs: Song[]) => Math.round(songs.reduce((t, s) => t + (s.duration ?? 0), 0) / 60)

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

// ---------------------------------------------------------------- Library

/** The phone has no sidebar: Library is a page with a segmented control over its lists. */
function LibraryHead() {
  const app = useApp()
  const phone = useMedia('(max-width: 600px)')
  if (!phone) return null
  return (
    <>
      <PageTitle title="Library" />
      <SegmentedControl
        // Glisse sizes its segments at 84px each; these fill the page's width, less its 1rem margins
        className="mb-5 w-full [--lg-tab-width:calc((100vw_-_2rem)/3)]"
        aria-label="Library"
        items={libraryViews.map((v) => ({ value: v, label: v === 'playlists' ? 'Playlists' : titles[v]! }))}
        value={app.route.view}
        onValueChange={(v) => app.go({ view: v as View })}
      />
    </>
  )
}

/** A grid that grows as it scrolls, so thousands of albums don't render at once. */
function Grid<T>({ items, children }: { items: T[]; children: (x: T) => ReactNode }) {
  const [count, more] = useGrow(items.length, 60)
  return (
    <>
      <div className={grid}>{items.slice(0, count).map(children)}</div>
      {more}
    </>
  )
}

function AlbumGrid() {
  const app = useApp()
  useRequest(!app.albums, 'albums')
  const all = app.albums?.items ?? []
  const list = (app.sort === 'title' ? byName(all, (a) => a.title) : all).filter((a) => matches(app.find, a.title, a.artist))
  return (
    <>
      <LibraryHead />
      {!app.albums ? (
        app.link === 'offline' ? <Empty>Your albums show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <Grid items={list}>
          {(a) => {
            const c: Collection = { kind: 'album', id: a.id }
            return (
              <Tile
                key={a.id}
                title={a.title}
                sub={a.artist}
                album={a.id}
                onOpen={() => app.open(c)}
                onPlay={() => app.playCollection(c, a.title)}
                menu={collectionMenu(app, c, a.title)}
              />
            )
          }}
        </Grid>
      ) : app.find ? (
        <Empty>No albums match “{app.find}”.</Empty>
      ) : complete(app.albums) ? (
        <Empty>No albums on your iPhone.</Empty>
      ) : (
        <SkeletonGrid />
      )}
    </>
  )
}

function ArtistGrid() {
  const app = useApp()
  useRequest(!app.artists, 'artists')
  const all = app.artists?.items ?? []
  const list = (app.sort === 'title' ? byName(all, (a) => a.name) : all).filter((a) => matches(app.find, a.name))
  return (
    <>
      <LibraryHead />
      {!app.artists ? (
        app.link === 'offline' ? <Empty>Your artists show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <Grid items={list}>
          {(a) => <Tile key={a.id} round title={a.name} sub={a.genre} album={a.album} onOpen={() => app.open({ kind: 'artist', id: a.id })} />}
        </Grid>
      ) : app.find ? (
        <Empty>No artists match “{app.find}”.</Empty>
      ) : complete(app.artists) ? (
        <Empty>No artists on your iPhone.</Empty>
      ) : (
        <SkeletonGrid />
      )}
    </>
  )
}

function PlaylistGrid() {
  const app = useApp()
  const all = app.playlists ?? []
  const list = (app.sort === 'title' ? byName(all, (p) => p.name) : all).filter((p) => matches(app.find, p.name))
  return (
    <>
      <LibraryHead />
      {!app.playlists ? (
        app.link === 'offline' ? <Empty>Your playlists show here once the iPhone connects.</Empty> : <SkeletonGrid />
      ) : list.length ? (
        <div className={grid}>
          {list.map((p) => {
            const c: Collection = { kind: 'playlist', id: p.id }
            return (
              <Tile
                key={p.id}
                title={p.name}
                src={coverOf(p)}
                onOpen={() => app.open(c)}
                onPlay={() => app.playCollection(c, p.name)}
                menu={collectionMenu(app, c, p.name)}
              />
            )
          })}
        </div>
      ) : app.find ? (
        <Empty>No playlists match “{app.find}”.</Empty>
      ) : (
        <Empty>No playlists on your iPhone.</Empty>
      )}
    </>
  )
}

// ---------------------------------------------------------------- Playlist, album, artist

/** Shuffle and Play, as the Music app puts them under a title; its Download shows disabled where it has one. */
function PlayButtons({ c, name, download }: { c: Collection; name: string; download?: boolean }) {
  const app = useApp()
  const phone = useMedia('(max-width: 600px)')
  return (
    <div className="flex items-center gap-3">
      <Tip label="Shuffle">
        <Button size="lg" icon={<Shuffle />} tint="var(--brand-text)" aria-label={`Shuffle ${name}`} onClick={() => app.playCollection(c, name, { shuffle: true })} />
      </Tip>
      <Button
        size="lg"
        icon={<Play fill="currentColor" />}
        tint="var(--brand-text)"
        className={cn('font-semibold', phone ? 'min-w-[140px]' : 'min-w-[168px]')}
        onClick={() => app.playCollection(c, name)}
      >
        Play
      </Button>
      {/* Comect can't download songs to the iPhone, so the Music app's Download shows disabled. */}
      {download && <Button size="lg" icon={<ArrowDown />} tint="var(--brand-text)" aria-label="Download (not available in Comect)" disabled />}
    </div>
  )
}

/** A playlist, album or artist page. Its songs come from the phone when it opens. */
function Detail({ c }: { c: Collection }) {
  const app = useApp()
  useRequest(true, 'songs', c)
  const page = app.songsOf(c)
  const songs = page?.items ?? []
  const list = songs.filter((s) => matches(app.find, s.title, s.artist, s.album))
  const name =
    page?.name ||
    (c.kind === 'playlist'
      ? app.playlists?.find((p) => p.id === c.id)?.name
      : c.kind === 'album'
        ? app.albums?.items.find((a) => a.id === c.id)?.title
        : app.artists?.items.find((a) => a.id === c.id)?.name) ||
    ''
  const body = !page ? (
    app.link === 'offline' ? <Empty>The songs show here once the iPhone connects.</Empty> : <SkeletonRows />
  ) : list.length ? (
    <SongTable songs={list} from={{ ...c, name, artist: page.artist }} album={c.kind === 'album'} />
  ) : app.find ? (
    <Empty>No songs match “{app.find}”.</Empty>
  ) : complete(page) ? (
    <Empty>No songs here yet.</Empty>
  ) : (
    <SkeletonRows />
  )
  if (c.kind === 'artist') return <ArtistPage c={c} name={name} songs={songs} body={body} />

  const album = c.kind === 'album' ? app.albums?.items.find((a) => a.id === c.id) : undefined
  const artist = page?.artist ?? album?.artist
  const artistId = page ? page.artistId : album?.artistId
  const playlist = c.kind === 'playlist' ? app.playlists?.find((p) => p.id === c.id) : undefined
  const meta =
    c.kind === 'album'
      ? [page?.genre, page?.year].filter(Boolean).join(' · ')
      : page && complete(page) && `${songs.length} ${songs.length === 1 ? 'song' : 'songs'}, ${minutes(songs)} min`
  const art = 'size-60 shrink-0 rounded-lg shadow-[0_12px_32px_rgb(0_0_0/0.32),0_2px_6px_rgb(0_0_0/0.18)] max-[600px]:size-64'
  return (
    <div>
      <header className="flex items-stretch gap-8 pt-2 pb-8 max-[600px]:flex-col max-[600px]:items-center max-[600px]:gap-5 max-[600px]:text-center">
        {c.kind === 'album' ? (
          <Cover album={c.id} seed={name} backdrop className={art} />
        ) : (
          <img data-glisse-backdrop="" src={playlist ? coverOf(playlist) : playlistArt(c.id)} alt="" className={art} />
        )}
        <div className="flex min-w-0 flex-1 flex-col max-[600px]:items-center">
          <div className="flex flex-1 flex-col justify-center py-2">
            <h1 className="text-[30px] leading-tight font-bold tracking-tight">
              {name}
              {playlist && isFavorites(playlist) && (
                <Star className="ml-2 inline size-6 -translate-y-0.5 text-brand" fill="currentColor" strokeWidth={0} aria-label="Favorites" />
              )}
            </h1>
            {artist &&
              (artistId ? (
                <button
                  type="button"
                  className="mt-0.5 self-start text-[22px] font-medium text-brand hover:underline max-[600px]:self-center"
                  onClick={() => app.open({ kind: 'artist', id: artistId })}
                >
                  {artist}
                </button>
              ) : (
                <div className="mt-0.5 text-[22px] font-medium text-brand">{artist}</div>
              ))}
            {meta && <div className="mt-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase">{meta}</div>}
          </div>
          <PlayButtons c={c} name={name} download />
        </div>
      </header>
      {body}
      {c.kind === 'album' && page && complete(page) && songs.length > 0 && (
        <p className="mt-6 px-2 text-xs text-muted-foreground">
          {songs.length} {songs.length === 1 ? 'song' : 'songs'}, {minutes(songs)} minutes
        </p>
      )}
    </div>
  )
}

/** An artist, as the Music app on the Mac shows one: the name, the albums, then the songs. */
function ArtistPage({ c, name, songs, body }: { c: Collection; name: string; songs: Song[]; body: ReactNode }) {
  const app = useApp()
  // the phone sends an artist's songs; its albums are the albums they are on
  const albums = [...new Map(songs.filter((s) => s.albumId).map((s) => [s.albumId!, s.album])).entries()].filter(([, title]) => matches(app.find, title))
  return (
    <div>
      <PageTitle title={name} sub={songs.length ? `${albums.length} ${albums.length === 1 ? 'album' : 'albums'}, ${songs.length} songs` : undefined}>
        <PlayButtons c={c} name={name} />
      </PageTitle>
      {albums.length > 0 && (
        <section className="mb-10">
          <h2 className="mb-3 text-[17px] font-bold">Albums</h2>
          <Grid items={albums}>
            {([id, title]) => {
              const album: Collection = { kind: 'album', id }
              return (
                <Tile
                  key={id}
                  title={title}
                  album={id}
                  onOpen={() => app.open(album)}
                  onPlay={() => app.playCollection(album, title)}
                  menu={collectionMenu(app, album, title)}
                />
              )
            }}
          </Grid>
        </section>
      )}
      <h2 className="mb-1 text-[17px] font-bold">Songs</h2>
      {body}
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
              <Cover src={s.artwork} album={s.albumId} seed={s.album || s.title} className="size-9 rounded-[5px]" />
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
