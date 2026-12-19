import {
  Button,
  Input,
  Menu,
  Modal,
  ScrollArea,
  SearchField,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  TabBar,
  Toolbar,
  ToolbarTitle,
  type ToolbarEntry,
} from 'glisse'
import { Check, ChevronLeft, House, LayoutGrid, ListFilter, ListMusic, MicVocal, Search, Smartphone, SquareLibrary, SquareStack, SquareStar } from 'lucide-react'
import { createRef, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react'
import { Kbd } from '@/components/ui/kbd'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { coverOf, isFavorites, StoreProvider, useApp, useMedia, type Route, type Sort, type Store, type View } from './store'
import { Capsule, FullPlayer, MiniPlayer, mod, NowPlayingPanel, NowPlayingSheet } from './player'
import { Logo, Resizer, useWidth } from './ui'
import { libraryViews, Page, titles } from './views'

const searchRef = createRef<HTMLInputElement>()

export default function App() {
  return (
    <StoreProvider>
      <TooltipProvider delayDuration={400}>
        <Shell />
      </TooltipProvider>
    </StoreProvider>
  )
}

function Shell() {
  const phone = useMedia('(max-width: 600px)')
  const theme = useMedia('(prefers-color-scheme: dark)') ? 'dark' : 'light'

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    document.documentElement.style.colorScheme = theme
  }, [theme])

  useKeyboard()

  return (
    <>
      {phone ? <PhoneShell /> : <DesktopShell />}
      <TokenModal />
      <PlaylistPicker />
      <Toaster theme={theme} position={phone ? 'top-center' : 'bottom-right'} offset={phone ? undefined : { bottom: 92, right: 24 }} />
    </>
  )
}

const kindNames = { playlist: 'Playlist', album: 'Album', artist: 'Artist' }

/** Where the toolbar's field finds within the page ("Find in Playlists"), or undefined where it searches the catalog. */
function findScope(r: Route) {
  return r.detail ? kindNames[r.detail.kind] : titles[r.view]?.replace('All ', '')
}

function useKeyboard() {
  const app = useApp()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.matches('input:not([type=range]), textarea, [contenteditable], [role=slider]')
      const cmd = e.metaKey || e.ctrlKey
      if (cmd && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        if (!findScope(app.route) && app.route.view !== 'search') app.go({ view: 'search' })
        requestAnimationFrame(() => searchRef.current?.focus())
      } else if (typing || app.tokenOpen) return
      else if (e.key === ' ' && !e.repeat) {
        e.preventDefault()
        app.toggle()
      } else if (cmd && e.key === 'ArrowRight') {
        e.preventDefault()
        app.next()
      } else if (cmd && e.key === 'ArrowLeft') {
        e.preventDefault()
        app.previous()
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  })
}

/** On a list it finds within the list; elsewhere it searches the catalog, as the Music app's field does. */
function SearchBox({ className }: { className?: string }) {
  const app = useApp()
  const scope = findScope(app.route)
  return scope ? (
    <SearchField ref={searchRef} aria-label={`Find in ${scope}`} placeholder={`Find in ${scope}`} value={app.find} onValueChange={app.setFind} className={className} />
  ) : (
    <SearchField
      ref={searchRef}
      aria-label="Search"
      placeholder={app.route.view === 'search' ? 'Artists, Songs, Albums' : 'Search'}
      value={app.query}
      onValueChange={(v) => {
        app.setQuery(v)
        if (app.route.view !== 'search' || app.route.detail) app.go({ view: 'search' })
      }}
      trailing={<Kbd>{mod}F</Kbd>}
      className={className}
    />
  )
}

const sorts: { value: Sort; label: string }[] = [
  { value: 'default', label: 'iPhone Order' },
  { value: 'title', label: 'Title' },
]

/** The sort button at the toolbar's end. ToolbarItem has no menus, so it is a Glisse Menu sized to the bar. */
function SortMenu({ app }: { app: Store }) {
  return (
    <div className="flex items-center gap-2 [--lg-control-size:36px]">
      <Menu
        aria-label="Sort"
        align="end"
        icon={<ListFilter />}
        items={sorts.map((s) => ({ label: s.label, icon: app.sort === s.value ? <Check /> : <span />, onSelect: () => app.setSort(s.value) }))}
      />
    </div>
  )
}

function selectedKey(r: Route) {
  return r.detail?.kind === 'playlist' ? `playlist:${r.detail.id}` : r.view
}

function Item({ value, icon, label, badge }: { value: string; icon: ReactNode; label: string; badge?: ReactNode }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton value={value}>
        {icon}
        <span>{label}</span>
      </SidebarMenuButton>
      {badge && <SidebarMenuBadge>{badge}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )
}

// shortcut: --lg-sidebar-inset, --lg-sidebar-radius and --lg-sidebar-glass are Glisse internals. They turn its floating
// glass sidebar into the Music app's flat, full-height one; replace them if Glisse gets a flat variant.
const flat = {
  '--lg-sidebar-inset': '0px',
  '--lg-sidebar-radius': '0px',
  '--lg-sidebar-glass': 'var(--sidebar)',
} as CSSProperties

/** Why the iPhone isn't driving the remote. Shown only then: like the Music app, a working connection says nothing. */
function DeviceStatus() {
  const app = useApp()
  return app.link === 'offline' ? <span className="text-brand">Offline</span> : <span className="text-muted-foreground">Connecting…</span>
}

// The Library's Recently Added and Songs wait for the phone to send that data (#8), so the sidebar has only what works
// today: home, search, artists, albums, playlists and the iPhone.
/** How many playlists the sidebar lists before "See More", and how many more each press shows. */
const sidebarLists = 6

function DesktopShell() {
  const app = useApp()
  const [lists, setLists] = useState(sidebarLists)
  const [open, setOpen] = useState(true)
  const size = useWidth('comektSidebar', 236, 180, 360)
  const [resizing, setResizing] = useState(false)
  const [full, setFull] = useState(false)
  const total = app.playlists?.length ?? 0
  const title = !app.route.detail && titles[app.route.view]
  const items: ToolbarEntry[] = []
  if (app.route.detail) items.push([{ label: 'Back', icon: <ChevronLeft />, onSelect: app.back }])
  if (title) items.push(<ToolbarTitle title={title} />)
  items.push('spacer')
  if (title) items.push(<SortMenu app={app} />)
  items.push(<SearchBox className="w-[250px]" />)

  const go = (v: string) => (v.startsWith('playlist:') ? app.open({ kind: 'playlist', id: v.slice(9) }) : app.go({ view: v as View }))

  return (
    <>
      <SidebarProvider
        // behind the full screen player, out of reach of Tab and screen readers
        inert={full}
        breakpoint={601}
        shortcut={false}
        open={open}
        onOpenChange={setOpen}
        // data-resizing is Glisse's own switch that stops the sidebar's slide, so it follows the drag
        data-resizing={resizing ? '' : undefined}
        style={{ ...flat, '--lg-sidebar-width': `${size.width}px` } as CSSProperties}
      >
        {/* Glisse paints a glass rim on every side; the Music app's sidebar has only the line facing the content */}
        <Sidebar
          aria-label="Comekt"
          collapsible="offcanvas"
          value={selectedKey(app.route)}
          onValueChange={go}
          className="border-e bg-none shadow-none"
        >
          <SidebarHeader>
            <div className="flex items-center justify-between pl-1">
              <Logo className="size-10" />
              <SidebarTrigger aria-label={open ? 'Hide Sidebar' : 'Show Sidebar'} />
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Item value="home" icon={<House />} label="Home" />
                  <Item value="search" icon={<Search />} label="Search" />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            <SidebarGroup collapsible defaultOpen>
              <SidebarGroupLabel>Library</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Item value="artists" icon={<MicVocal />} label="Artists" />
                  <Item value="albums" icon={<SquareStack />} label="Albums" />
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
            <SidebarGroup collapsible defaultOpen>
              <SidebarGroupLabel>Playlists</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  <Item value="playlists" icon={<LayoutGrid />} label="All Playlists" />
                  {app.playlists?.slice(0, lists).map((p) => (
                    <Item
                      key={p.id}
                      value={`playlist:${p.id}`}
                      icon={isFavorites(p) ? <SquareStar /> : <img src={coverOf(p)} alt="" className="size-5 shrink-0 rounded-[4px]" />}
                      label={p.name}
                    />
                  ))}
                  {total > sidebarLists && (
                    <SidebarMenuItem>
                      <SidebarMenuButton className="text-[13px] font-medium text-brand" onClick={() => setLists(lists < total ? lists + sidebarLists : sidebarLists)}>
                        {lists < total ? 'See More' : 'See Less'}
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
          <SidebarFooter>
            <SidebarMenu>
              <Item value="device" icon={<Smartphone />} label="iPhone" badge={app.link !== 'connected' && <DeviceStatus />} />
            </SidebarMenu>
          </SidebarFooter>
        </Sidebar>
        <SidebarInset>
          <div className="flex h-svh">
            <div className="relative flex min-w-0 flex-1 flex-col">
              {open && <Resizer label="Sidebar width" edge="end" size={size} onResizing={setResizing} />}
              {/* --lg-sidebar-trigger-room keeps it clear of the sidebar button once the sidebar is hidden */}
              <Toolbar aria-label="Window" className="absolute top-3 right-4 left-[calc(1rem+var(--lg-sidebar-trigger-room))] z-10" items={items} />
              {/* Not marked data-glisse-backdrop: glass over a marked scroll view garbles rows near the top in Chrome.
                  Chromium bends the live page here; other browsers frost it. */}
              {/* a div: SidebarInset is the page's <main> already */}
              <ScrollArea bar={64} foot={80} className="min-h-0 flex-1">
                <div className="px-8 pt-1 pb-10">
                  <Page />
                </div>
              </ScrollArea>
              <Capsule onFullScreen={() => setFull(true)} />
            </div>
            <NowPlayingPanel />
          </div>
        </SidebarInset>
      </SidebarProvider>
      {full && <FullPlayer onClose={() => setFull(false)} />}
    </>
  )
}

const tabs = [
  { value: 'home', label: 'Home', icon: <House /> },
  { value: 'library', label: 'Library', icon: <SquareLibrary /> },
  { value: 'queue', label: 'Queue', icon: <ListMusic /> },
  { value: 'search', label: 'Search', icon: <Search /> },
]

function PhoneShell() {
  const app = useApp()
  // The sheet belongs to the page it opened over: anything in it that opens a page closes it.
  const [sheetOver, setSheetOver] = useState<Route | null>(null)
  const v = app.route.view
  // the Library tab reopens the list it showed last
  const [shelf, setShelf] = useState<View>('playlists')
  if (libraryViews.includes(v) && v !== shelf) setShelf(v)
  const items: ToolbarEntry[] = []
  if (app.route.detail) items.push([{ label: 'Back', icon: <ChevronLeft />, onSelect: app.back }])
  items.push(v === 'search' && !app.route.detail ? <SearchBox className="min-w-0 flex-1" /> : 'spacer')
  items.push([{ label: 'iPhone', icon: <Smartphone />, pressed: v === 'device', onSelect: () => app.go({ view: 'device' }) }])

  return (
    <div className="relative h-svh">
      <Toolbar aria-label="Window" className="absolute inset-x-3 top-2 z-10" items={items} />
      <ScrollArea bar={56} foot={150} className="h-full">
        <main className="px-4 pb-6">
          <Page />
        </main>
      </ScrollArea>
      <MiniPlayer onOpen={() => setSheetOver(app.route)} />
      <div className="absolute inset-x-0 bottom-3 z-10 flex justify-center">
        <TabBar
          aria-label="Sections"
          items={tabs}
          value={libraryViews.includes(v) ? 'library' : v === 'device' ? '' : v}
          onValueChange={(t) => app.go({ view: t === 'library' ? shelf : (t as View) })}
        />
      </div>
      <NowPlayingSheet open={sheetOver === app.route} onOpenChange={(o) => setSheetOver(o ? app.route : null)} />
    </div>
  )
}

/** Every playlist, filterable: what "More Playlists…" opens when a menu's five aren't enough. */
function PlaylistPicker() {
  const app = useApp()
  const [q, setQ] = useState('')
  const song = app.picking
  const lists = (app.playlists ?? []).filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()))
  const close = () => {
    app.pickPlaylist(null)
    setQ('')
  }
  return (
    <Modal open={song !== null} onOpenChange={(open) => !open && close()} title="Add to Playlist" size="sm">
      <div className="flex w-full flex-col gap-3 text-[13px]">
        {song && <p className="truncate text-muted-foreground">“{song.title}” — {song.artist}</p>}
        <SearchField aria-label="Find a playlist" placeholder="Find a playlist" value={q} onValueChange={setQ} autoFocus className="max-w-none" />
        <ul aria-label="Playlists" className="-mx-1 max-h-[min(50vh,360px)] overflow-y-auto">
          {lists.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className="w-full truncate rounded-md px-3 py-2 text-left hover:bg-foreground/[0.06] focus-visible:bg-foreground/[0.06] focus-visible:outline-none"
                onClick={() => {
                  if (song) app.addToPlaylist(song, p)
                  close()
                }}
              >
                {p.name}
              </button>
            </li>
          ))}
          {lists.length === 0 && <li className="px-3 py-6 text-center text-muted-foreground">No playlist matches “{q.trim()}”</li>}
        </ul>
      </div>
    </Modal>
  )
}

function TokenModal() {
  const app = useApp()
  const [token, setToken] = useState('')
  const submit = (e?: FormEvent) => {
    e?.preventDefault()
    if (token.trim()) app.connect(token.trim())
  }
  return (
    <Modal
      open={app.tokenOpen}
      onOpenChange={app.setTokenOpen}
      title="Connect to Comekt"
      footer={
        <>
          <Modal.Close>Cancel</Modal.Close>
          <Button variant="filled" disabled={!token.trim()} onClick={() => submit()}>
            Connect
          </Button>
        </>
      }
    >
      <form className="flex max-w-sm flex-col gap-3 text-[13px]" onSubmit={submit}>
        <Logo className="size-14 self-center" />
        <p className="text-muted-foreground">
          {app.tokenRejected ? (
            <span className="text-brand">The server didn’t accept that token. </span>
          ) : (
            'This browser isn’t paired yet. '
          )}
          Paste the token the server printed when it started, or open a pairing link from it.
        </p>
        <Input aria-label="Token" type="password" placeholder="Token" value={token} onValueChange={setToken} autoFocus />
      </form>
    </Modal>
  )
}
