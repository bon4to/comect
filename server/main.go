// Command connect relays commands between a web remote and the iPhone app
// that drives the Music app, and serves the web remote itself.
package main

import (
	"context"
	"crypto/subtle"
	"embed"
	"encoding/json"
	"io/fs"
	"log"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

//go:embed web
var webFS embed.FS

func main() {
	token := os.Getenv("CONNECT_TOKEN")
	if token == "" {
		log.Fatal("CONNECT_TOKEN is required")
	}
	addr := os.Getenv("CONNECT_ADDR")
	if addr == "" {
		addr = ":8080"
	}
	country := os.Getenv("CONNECT_COUNTRY")
	if country == "" {
		country = "us"
	}
	log.Printf("listening on %s", addr)
	log.Fatal(http.ListenAndServe(addr, newServer(token, country)))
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

	web, _ := fs.Sub(webFS, "web")
	mux := http.NewServeMux()
	mux.Handle("/", http.FileServerFS(web))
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
	return mux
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
	c.SetReadLimit(1 << 20) // state messages carry artwork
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
			if m.Type != "error" {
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
