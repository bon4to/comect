// Command connect relays commands between a web remote and the iPhone app
// that drives the Music app, and serves the web remote itself.
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/skip2/go-qrcode"
)

// web holds the web remote, built from ../web into one index.html. "all:" keeps the folder's committed
// .gitignore, so a fresh clone builds without Node and serves notBuilt instead.
//
//go:embed all:web
var webFS embed.FS

const notBuilt = `<!doctype html><title>Comect</title><p>The web remote isn't built. Run <code>npm ci &amp;&amp; npm run build</code> in <code>web/</code>, then rebuild the server.`

func main() {
	addr := os.Getenv("CONNECT_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	country := os.Getenv("CONNECT_COUNTRY")
	if country == "" {
		country = "us"
	}
	token := os.Getenv("CONNECT_TOKEN")
	if token == "" {
		dir, err := os.UserConfigDir()
		if err != nil {
			log.Fatalf("no config directory for the token (%v); set CONNECT_TOKEN", err)
		}
		path := filepath.Join(dir, "comect", "token")
		if token, err = loadToken(path); err != nil {
			log.Fatal(err)
		}
		printPairing(addr, token, path)
	}
	log.Printf("listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, newServer(token, country)))
}

// loadToken returns the token saved by an earlier run, or creates and saves one.
func loadToken(path string) (string, error) {
	b, err := os.ReadFile(path)
	if t := strings.TrimSpace(string(b)); t != "" {
		return t, nil
	}
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	token := rand.Text()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return "", err
	}
	return token, os.WriteFile(path, []byte(token+"\n"), 0o600)
}

// printPairing shows how to open the remote here and pair the iPhone by QR code.
func printPairing(addr, token, path string) {
	_, port, _ := net.SplitHostPort(addr)
	lan := pairLink("http://"+net.JoinHostPort(lanIP(), port), token)
	fmt.Printf("\nOpen the remote on this computer:\n  %s\n\n", pairLink("http://localhost:"+port, token))
	fmt.Printf("Pair your iPhone: in the Comect app, tap Scan QR code.\n")
	if qr, err := qrcode.New(lan, qrcode.Low); err == nil {
		fmt.Print(qr.ToSmallString(false))
	}
	fmt.Printf("  %s\n\nThe token is saved in %s. Delete that file to unpair every device.\n\n", lan, path)
}

// pairLink puts the token in the fragment, which browsers never send to a server.
func pairLink(origin, token string) string {
	return origin + "/#" + url.Values{"token": {token}}.Encode()
}

// lanIP returns this machine's address on the default route. Dialing UDP sends nothing.
func lanIP() string {
	c, err := net.Dial("udp", "192.0.2.1:9")
	if err != nil {
		return "localhost"
	}
	defer c.Close()
	return c.LocalAddr().(*net.UDPAddr).IP.String()
}

func newServer(token, country string) http.Handler {
	h := &hub{remotes: map[*websocket.Conn]bool{}, last: map[string][]byte{}}
	auth := func(r *http.Request) bool {
		got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if got == "" {
			got = r.URL.Query().Get("token") // browsers can't set headers on WebSockets
		}
		return subtle.ConstantTimeCompare([]byte(got), []byte(token)) == 1
	}

	page, err := webFS.ReadFile("web/index.html")
	if err != nil {
		page = []byte(notBuilt)
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		_, _ = w.Write(page)
	})
	mux.HandleFunc("/ws", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		h.serve(w, r)
	})
	mux.HandleFunc("/api/search", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		search(w, r, country)
	})
	mux.HandleFunc("/api/pair", func(w http.ResponseWriter, r *http.Request) {
		if !auth(r) {
			http.Error(w, "unauthorized", http.StatusUnauthorized)
			return
		}
		pair(w, r, token)
	})
	return mux
}

// pair returns the pairing link for the remote's origin, and a QR code of it.
func pair(w http.ResponseWriter, r *http.Request, token string) {
	u, err := url.Parse(r.URL.Query().Get("origin"))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		http.Error(w, "origin must be an http(s) origin", http.StatusBadRequest)
		return
	}
	// a phone can't reach this machine as localhost
	if h := u.Hostname(); h == "localhost" || net.ParseIP(h).IsLoopback() {
		host := lanIP()
		if p := u.Port(); p != "" {
			host = net.JoinHostPort(host, p)
		}
		u.Host = host
	}
	link := pairLink(u.Scheme+"://"+u.Host, token)
	png, err := qrcode.Encode(link, qrcode.Medium, 320)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store") // the body holds the token
	if err := json.NewEncoder(w).Encode(map[string]string{
		"link": link,
		"qr":   "data:image/png;base64," + base64.StdEncoding.EncodeToString(png),
	}); err != nil {
		log.Printf("pair: write response: %v", err)
	}
}

// search proxies the iTunes Search API. Its trackId is the Apple Music store ID.
func search(w http.ResponseWriter, r *http.Request, country string) {
	q := url.Values{
		"term":    {r.URL.Query().Get("q")},
		"media":   {"music"},
		"entity":  {"song"},
		"limit":   {"25"},
		"country": {country},
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "https://itunes.apple.com/search?"+q.Encode(), nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	defer res.Body.Close()
	var body struct {
		Results []struct {
			TrackID    int64  `json:"trackId"`
			TrackName  string `json:"trackName"`
			ArtistName string `json:"artistName"`
			Collection string `json:"collectionName"`
			Artwork    string `json:"artworkUrl100"`
		} `json:"results"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		http.Error(w, "bad response from iTunes", http.StatusBadGateway)
		return
	}
	type song struct {
		ID      string `json:"id"`
		Title   string `json:"title"`
		Artist  string `json:"artist"`
		Album   string `json:"album"`
		Artwork string `json:"artwork"`
	}
	out := []song{}
	for _, s := range body.Results {
		out = append(out, song{
			ID:      strconv.FormatInt(s.TrackID, 10),
			Title:   s.TrackName,
			Artist:  s.ArtistName,
			Album:   s.Collection,
			Artwork: s.Artwork,
		})
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(out); err != nil {
		log.Printf("search: write response: %v", err)
	}
}

// replayed lists the phone messages a remote that connects later still needs: they describe the phone as it is
// now. Answers to one remote's request (a page of a list, an artwork) and errors are relayed but not kept, so a
// late remote never receives half a list or an answer it didn't ask for.
var replayed = map[string]bool{"state": true, "playlists": true}

// hub links one phone to any number of web remotes.
type hub struct {
	mu      sync.Mutex
	phone   *websocket.Conn
	remotes map[*websocket.Conn]bool
	last    map[string][]byte // latest phone message per type, replayed to new remotes
}

func (h *hub) serve(w http.ResponseWriter, r *http.Request) {
	c, err := websocket.Accept(w, r, nil) // default Accept rejects cross-origin browsers
	if err != nil {
		return
	}
	c.SetReadLimit(1 << 20) // state messages carry artwork; the phone sends long lists in pages below this
	ctx := r.Context()

	isPhone := r.URL.Query().Get("role") == "phone"
	h.mu.Lock()
	if isPhone {
		if h.phone != nil {
			h.phone.Close(websocket.StatusPolicyViolation, "replaced by a newer phone connection")
		}
		h.phone = c
	} else {
		h.remotes[c] = true
	}
	replay := [][]byte{}
	if !isPhone {
		for _, m := range h.last {
			replay = append(replay, m)
		}
	}
	h.mu.Unlock()

	if isPhone {
		h.broadcast([]byte(`{"type":"phone","online":true}`))
		go keepAlive(ctx, c)
	} else {
		online := `{"type":"phone","online":false}`
		if h.phoneConn() != nil {
			online = `{"type":"phone","online":true}`
		}
		write(ctx, c, []byte(online))
		for _, m := range replay {
			write(ctx, c, m)
		}
	}

	for {
		_, msg, err := c.Read(ctx)
		if err != nil {
			break
		}
		if isPhone {
			var m struct{ Type string }
			if json.Unmarshal(msg, &m) != nil || m.Type == "" {
				continue
			}
			if replayed[m.Type] {
				h.mu.Lock()
				h.last[m.Type] = msg
				h.mu.Unlock()
			}
			h.broadcast(msg)
		} else if p := h.phoneConn(); p != nil {
			write(ctx, p, msg)
		} else {
			write(ctx, c, []byte(`{"type":"error","message":"phone is offline"}`))
		}
	}

	h.mu.Lock()
	wasPhone := h.phone == c
	if wasPhone {
		h.phone = nil
	}
	delete(h.remotes, c)
	h.mu.Unlock()
	c.CloseNow()
	if wasPhone {
		h.broadcast([]byte(`{"type":"phone","online":false}`))
	}
}

func (h *hub) phoneConn() *websocket.Conn {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.phone
}

func (h *hub) broadcast(msg []byte) {
	h.mu.Lock()
	conns := make([]*websocket.Conn, 0, len(h.remotes))
	for c := range h.remotes {
		conns = append(conns, c)
	}
	h.mu.Unlock()
	for _, c := range conns {
		write(context.Background(), c, msg)
	}
}

func write(ctx context.Context, c *websocket.Conn, msg []byte) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	// a failed write means a dead client; its read loop notices and cleans up
	_ = c.Write(ctx, websocket.MessageText, msg)
}

// keepAlive drops a phone whose connection died silently, so remotes see it offline.
func keepAlive(ctx context.Context, c *websocket.Conn) {
	t := time.NewTicker(30 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := c.Ping(pctx)
			cancel()
			if err != nil {
				c.Close(websocket.StatusGoingAway, "ping timeout")
				return
			}
		}
	}
}
