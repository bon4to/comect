import { Button, ContextMenu, Glass, Menu, Sheet, Slider, type MenuEntry } from 'glisse'
import { Disc3, Ellipsis, ListMusic, MicVocal, ListPlus, MessageSquareQuote, Repeat, Shuffle, Star, Volume2, X } from 'lucide-react'
import { useRef, useState, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useApp, usePosition, type Store } from './store'
import { Back, Cover, fmt, Forward, Note, PauseFill, PlayFill, playlistItems, Tip } from './ui'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
export const mod = isMac ? '⌘' : 'Ctrl'

// Shuffle, repeat, lyrics and volume aren't in the protocol: the iPhone app can't set or share them yet. They stay
// in place, disabled, so the player keeps the Music app's shape.
const missing = ' (not available in Comect)'

/** What the player's "…" and a right-click on it offer. Glisse menus have no submenus, so playlists list under a heading. */
const playerMenu = (app: Store): MenuEntry[] => {
  const ctx = app.context?.kind === 'playlist' ? app.context : null
  // the phone names the album and artist only of a song in the library: a streamed one has no page to open
  const { albumId, artistId } = app.playing ?? {}
  const menu: MenuEntry[] = [
    // iOS doesn't say what the Music app plays from: only a playlist Comect started has a page, as in the Music app
    ...(ctx ? [{ label: 'Go to Playlist', icon: <ListMusic />, onSelect: () => app.open(ctx) }] : []),
    { label: 'Go to Album', icon: <Disc3 />, disabled: !albumId, onSelect: () => albumId && app.open({ kind: 'album', id: albumId }) },
    { label: 'Go to Artist', icon: <MicVocal />, disabled: !artistId, onSelect: () => artistId && app.open({ kind: 'artist', id: artistId }) },
  ]
  if (app.favorite !== null)
    menu.push('separator', { label: app.favorite ? 'Undo Favorite' : 'Favorite', icon: <Star />, onSelect: app.toggleFavorite })
  // A playlist takes a store ID: the phone's for a song from Apple Music, else a search match's.
  const lists = app.known ? playlistItems(app, app.known) : []
  return lists.length ? [...menu, 'separator', ...lists] : menu
}

// The capsule's buttons are flat icons on its one glass, as a toolbar group's are: they reuse Glisse's
// toolbar-item class, and size it with utilities (they win over Glisse's own sizes; see index.css).
function Flat(props: { label: string; keys?: string[]; onClick?: () => void; pressed?: boolean; disabled?: boolean; children: ReactNode; className?: string }) {
  const button = (
    <button
      type="button"
      className={cn('lg-toolbar-item h-8 min-w-8 p-0', props.pressed && 'text-brand', props.className)}
      aria-label={props.label}
      aria-pressed={props.pressed}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  )
  return props.disabled ? button : <Tip label={props.label} keys={props.keys}>{button}</Tip>
}

/** A hairline along the capsule's foot that seeks: click or drag it, or use the arrow keys. */
function ProgressLine() {
  const app = useApp()
  const position = usePosition()
  const [drag, setDrag] = useState<number | null>(null)
  const d = app.playing?.duration ?? 0
  const shown = drag ?? position
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d)
  }
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -5, ArrowRight: 5, Home: -d, End: d }[e.key]
    if (step === undefined) return
    e.preventDefault()
    e.stopPropagation()
    app.seek(Math.max(0, Math.min(d, position + step)))
  }
  const off = app.offline || !d
  return (
    <div
      role="slider"
      tabIndex={off ? -1 : 0}
      aria-label="Position"
      aria-valuemin={0}
      aria-valuemax={Math.floor(d)}
      aria-valuenow={Math.floor(shown)}
      aria-valuetext={`${fmt(shown)} of ${fmt(d)}`}
      aria-disabled={off}
      // the phone seeks once, where the drag ends
      onPointerDown={(e) => {
        if (off) return
        e.currentTarget.setPointerCapture(e.pointerId)
        setDrag(at(e))
      }}
      onPointerMove={(e) => drag !== null && setDrag(at(e))}
      onPointerUp={(e) => {
        if (drag === null) return
        app.seek(at(e))
        setDrag(null)
      }}
      onPointerCancel={() => setDrag(null)}
      onKeyDown={off ? undefined : keys}
      className="group absolute inset-x-0 bottom-0 flex h-2.5 cursor-default items-center rounded-full focus-visible:outline-2 focus-visible:outline-ring"
    >
      <div className="h-[3px] w-full overflow-hidden rounded-full bg-foreground/15 transition-[height] group-hover:h-[5px]">
        <div className="h-full rounded-full bg-foreground/60" style={{ width: `${d ? (shown / d) * 100 : 0}%` }} />
      </div>
    </div>
  )
}

/** The playing song's cover, or an empty tile with a note when nothing plays. */
function Art({ className }: { className: string }) {
  const app = useApp()
  if (!app.playing)
    return (
      <span className={cn('grid place-items-center bg-foreground/10 text-muted-foreground', className)}>
        <Note className="size-1/2" aria-hidden />
      </span>
    )
  return <img src={app.art} alt="" className={className} />
}

/** The floating glass capsule centred at the foot of the window, as in the Music app on macOS Tahoe. */
export function Capsule() {
  const app = useApp()
  const c = app.playing
  const off = app.offline
  const area = useRef<HTMLDivElement>(null)
  const menu = playerMenu(app)
  // shortcut: Glisse's Menu trigger is a glass button, which would sit as a bubble on this glass. The flat "…"
  // opens the capsule's own ContextMenu at its position instead; swap for a Menu once it can take a flat trigger.
  const openMenu = (e: ReactMouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    area.current?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top - 6, button: 2 }))
  }
  const panel = () => app.setPanel(!app.panel)
  return (
    <Glass className="absolute bottom-3.5 left-1/2 z-10 h-[58px] w-[min(800px,calc(100%-40px))] -translate-x-1/2 rounded-full">
      <ContextMenu ref={area} aria-label="Now Playing" items={menu} className="flex size-full items-center gap-4 px-3">
        <div className="flex shrink-0 items-center gap-0.5">
          <Flat label={`Shuffle${missing}`} disabled>
            <Shuffle className="size-4 opacity-60" />
          </Flat>
          <Flat label="Previous" keys={[mod, '←']} disabled={off} onClick={app.previous}>
            <Back className="size-[22px]" />
          </Flat>
          <Flat label={c?.playing ? 'Pause' : 'Play'} keys={['Space']} disabled={off} onClick={app.toggle} className="h-10 min-w-10 rounded-[20px]">
            {c?.playing ? <PauseFill className="size-[24px]" /> : <PlayFill className="size-[24px]" />}
          </Flat>
          <Flat label="Next" keys={[mod, '→']} disabled={off} onClick={app.next}>
            <Forward className="size-[22px]" />
          </Flat>
          <Flat label={`Repeat${missing}`} disabled>
            <Repeat className="size-4 opacity-60" />
          </Flat>
        </div>

        <div className="relative flex min-w-0 flex-1 items-center gap-3 self-stretch py-[9px]">
          <button
            type="button"
            onClick={panel}
            aria-label={app.panel ? 'Hide Now Playing' : 'Show Now Playing'}
            aria-expanded={app.panel}
            aria-controls="now-playing"
            className="shrink-0 rounded-md focus-visible:outline-2 focus-visible:outline-ring"
          >
            <Art className="size-10 rounded-md shadow-sm" />
          </button>
          <div className="min-w-0 flex-1 leading-tight">
            <div className="flex min-w-0 items-center gap-1.5">
              <button type="button" onClick={panel} tabIndex={-1} className={cn('min-w-0 truncate text-[13px] font-semibold', !c && 'text-muted-foreground')}>
                {c ? c.title : 'Not Playing'}
              </button>
              {app.favorite !== null && (
                <button
                  type="button"
                  onClick={app.toggleFavorite}
                  aria-label={app.favorite ? 'Undo favorite' : 'Favorite'}
                  aria-pressed={app.favorite}
                  disabled={off}
                  className={cn('shrink-0 rounded-full', app.favorite ? 'text-brand' : 'text-muted-foreground opacity-70 hover:opacity-100')}
                >
                  <Star className="size-3.5" fill={app.favorite ? 'currentColor' : 'none'} strokeWidth={app.favorite ? 0 : 2} />
                </button>
              )}
            </div>
            {c && (
              <button type="button" onClick={panel} tabIndex={-1} className="block max-w-full truncate text-xs text-muted-foreground">
                {[c.artist, c.album].filter(Boolean).join(' — ')}
              </button>
            )}
          </div>
          {c && <ProgressLine />}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          <button type="button" className="lg-toolbar-item h-8 min-w-8 p-0" aria-label="More" aria-haspopup="menu" onClick={openMenu}>
            <Ellipsis />
          </button>
          <Flat label={`Lyrics${missing}`} disabled>
            <MessageSquareQuote />
          </Flat>
          <Flat label="Queue" pressed={app.route.view === 'queue'} onClick={() => app.go({ view: 'queue' })}>
            <ListMusic />
          </Flat>
          <Flat label={`Volume${missing}`} disabled>
            <Volume2 />
          </Flat>
        </div>
      </ContextMenu>
    </Glass>
  )
}

/** Artwork, title, favorite and Comect's Up Next: the side panel's body, and the phone sheet's. */
function NowPlayingBody({ controls }: { controls?: ReactNode }) {
  const app = useApp()
  const c = app.playing
  const lists = app.known ? playlistItems(app, app.known) : []
  return (
    <div className="flex flex-col gap-4">
      {c ? (
        // iTunes artwork is cross-origin; CORS keeps it readable for Glisse's backdrop
        <img data-glisse-backdrop="" crossOrigin="anonymous" src={app.art} alt="" className="aspect-square w-full rounded-xl shadow-[0_12px_32px_rgb(0_0_0/0.3)]" />
      ) : (
        <Art className="aspect-square w-full rounded-xl" />
      )}
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xl font-bold tracking-tight">{c ? c.title : 'Not Playing'}</div>
          {c && <div className="truncate text-[15px] text-muted-foreground">{c.artist}</div>}
        </div>
        {app.favorite !== null && (
          <Tip label={app.favorite ? 'Undo Favorite' : 'Favorite'}>
            <Button
              icon={<Star fill={app.favorite ? 'currentColor' : 'none'} />}
              tint={app.favorite ? 'var(--brand-text)' : undefined}
              aria-label="Favorite"
              aria-pressed={app.favorite}
              disabled={app.offline}
              onClick={app.toggleFavorite}
            />
          </Tip>
        )}
        {lists.length > 0 && <Menu aria-label="Add to Playlist" icon={<ListPlus />} items={lists.slice(1)} align="end" />}
      </div>
      {controls}

      <section className="rounded-xl bg-foreground/[0.055] p-4" aria-labelledby="up-next">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <h3 id="up-next" className="text-[13px] font-bold">
            Up Next <span className="font-normal text-muted-foreground">(from Comect)</span>
          </h3>
          <button type="button" className="text-xs font-semibold text-brand hover:underline" onClick={() => app.go({ view: 'queue' })}>
            Open Queue
          </button>
        </div>
        {app.queue.length ? (
          <ol>
            {app.queue.slice(0, 3).map((s, i) => (
              <li key={`${s.id}-${i}`} className="flex items-center gap-3 py-1.5">
                <Cover src={s.artwork} album={s.albumId} seed={s.album || s.title} className="size-10 rounded-[5px]" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px]">{s.title}</div>
                  <div className="truncate text-xs text-muted-foreground">{s.artist}</div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="py-2 text-xs text-muted-foreground">Nothing queued from Comect. The Music app’s own Up Next isn’t visible to Comect.</p>
        )}
        {app.queue.length > 3 && <p className="pt-1 text-xs text-muted-foreground">and {app.queue.length - 3} more</p>}
      </section>
    </div>
  )
}

const PANEL = 340

/** The right-hand column the capsule's artwork or title opens, as Spotify's Now Playing view; the content narrows beside it. */
export function NowPlayingPanel() {
  const app = useApp()
  return (
    <aside
      id="now-playing"
      aria-label="Now Playing"
      inert={!app.panel}
      className={cn('h-svh shrink-0 overflow-hidden bg-sidebar transition-[width] duration-300 ease-out motion-reduce:transition-none', app.panel && 'border-l border-border')}
      style={{ width: app.panel ? PANEL : 0 }}
    >
      <div className="flex h-full flex-col" style={{ width: PANEL }}>
        <header className="flex h-[60px] shrink-0 items-center gap-2 pr-3 pl-5">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold">{app.context?.name ?? 'Now Playing'}</h2>
          <Tip label="Close">
            <Button size="sm" icon={<X />} aria-label="Close Now Playing" onClick={() => app.setPanel(false)} />
          </Tip>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
          <NowPlayingBody />
        </div>
      </div>
    </aside>
  )
}

/** The sheet's scrubber: neutral, as in the Music app, so red stays for actions. It seeks where the drag ends. */
function Scrubber() {
  const app = useApp()
  const position = usePosition()
  const [drag, setDrag] = useState<number | null>(null)
  const d = app.playing?.duration ?? 0
  const shown = drag ?? position
  const commit = () => {
    if (drag === null) return
    app.seek(drag)
    setDrag(null)
  }
  return (
    <div className="flex w-full items-center gap-2.5 text-[11px] tabular-nums text-muted-foreground [--lg-fill:color-mix(in_srgb,currentColor_70%,transparent)]">
      <span className="w-9 text-right">{fmt(shown)}</span>
      <Slider
        aria-label="Position"
        className="flex-1"
        min={0}
        max={d}
        value={shown}
        disabled={app.offline || !d}
        onValueChange={setDrag}
        onPointerUp={commit}
        onKeyUp={commit}
      />
      <span className="w-9">-{fmt(d - shown)}</span>
    </div>
  )
}

function Transport() {
  const app = useApp()
  const off = app.offline
  return (
    <div className="flex items-center justify-center gap-5">
      <Button icon={<Shuffle />} aria-label={`Shuffle${missing}`} disabled />
      <Button size="lg" icon={<Back />} aria-label="Previous" disabled={off} onClick={app.previous} />
      <Button
        size="lg"
        variant="filled"
        icon={app.playing?.playing ? <PauseFill /> : <PlayFill />}
        aria-label={app.playing?.playing ? 'Pause' : 'Play'}
        disabled={off}
        onClick={app.toggle}
      />
      <Button size="lg" icon={<Forward />} aria-label="Next" disabled={off} onClick={app.next} />
      <Button icon={<Repeat />} aria-label={`Repeat${missing}`} disabled />
    </div>
  )
}

/** The phone's compact bar above the tab bar; a tap opens the full player in a sheet. */
export function MiniPlayer({ onOpen }: { onOpen: () => void }) {
  const app = useApp()
  const c = app.playing
  // One glass, two controls side by side: the song opens the sheet, the transport plays. Nesting the buttons
  // inside a button-like glass would hide them from screen readers.
  return (
    <Glass interactive className="absolute inset-x-3 bottom-[84px] z-10 flex items-center gap-1 rounded-full py-1.5 pr-2 pl-1.5">
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${c ? `${c.title} ${c.artist}` : 'Not Playing'}, open player`}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-full text-left focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Art className="size-10 shrink-0 rounded-full" />
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-[13px] font-semibold', !c && 'text-muted-foreground')}>
            {c ? c.title : 'Not Playing'}
            {app.favorite && <Star className="ml-1 inline size-3 -translate-y-px text-brand" fill="currentColor" strokeWidth={0} aria-hidden />}
          </span>{' '}
          {c && <span className="block truncate text-xs text-muted-foreground">{c.artist}</span>}
        </span>
      </button>
      <Button icon={c?.playing ? <PauseFill /> : <PlayFill />} aria-label={c?.playing ? 'Pause' : 'Play'} disabled={app.offline} onClick={app.toggle} />
      <Button icon={<Forward />} aria-label="Next" disabled={app.offline} onClick={app.next} />
    </Glass>
  )
}

/** At phone width the side panel's content opens as a full-height sheet, with the transport in it. */
export function NowPlayingSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Sheet aria-label="Now Playing" open={open} onOpenChange={onOpenChange}>
      <div className="px-6 pt-2 pb-10">
        <NowPlayingBody
          controls={
            <div className="flex flex-col gap-4 pb-2">
              <Scrubber />
              <Transport />
            </div>
          }
        />
      </div>
    </Sheet>
  )
}
