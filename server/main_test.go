package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestRelay(t *testing.T) {
	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws"

	if _, res, err := websocket.Dial(ctx, ws+"?token=wrong", nil); err == nil || res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("wrong token: want 401, got %v", err)
	}

	phone, _, err := websocket.Dial(ctx, ws+"?role=phone", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer secret"}},
	})
	if err != nil {
		t.Fatal(err)
	}
	write := func(c *websocket.Conn, msg string) {
		if err := c.Write(ctx, websocket.MessageText, []byte(msg)); err != nil {
			t.Fatal(err)
		}
	}
	write(phone, `{"type":"state","title":"A"}`)
	time.Sleep(50 * time.Millisecond) // let the hub store it before the remote joins

	remote, _, err := websocket.Dial(ctx, ws+"?token=secret", nil)
	if err != nil {
		t.Fatal(err)
	}
	read := func(c *websocket.Conn) string {
		_, b, err := c.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}
	if got := read(remote); got != `{"type":"phone","online":true}` {
		t.Fatalf("remote first message: %s", got)
	}
	if got := read(remote); got != `{"type":"state","title":"A"}` {
		t.Fatalf("remote replay: %s", got)
	}

	write(remote, `{"cmd":"next"}`)
	if got := read(phone); got != `{"cmd":"next"}` {
		t.Fatalf("phone got: %s", got)
	}

	phone.Close(websocket.StatusNormalClosure, "")
	if got := read(remote); got != `{"type":"phone","online":false}` {
		t.Fatalf("remote after phone left: %s", got)
	}
}

func TestPair(t *testing.T) {
	srv := httptest.NewServer(newServer("se cret+", "us"))
	defer srv.Close()
	get := func(origin, token string) (*http.Response, map[string]string) {
		req, _ := http.NewRequest(http.MethodGet, srv.URL+"/api/pair?origin="+url.QueryEscape(origin), nil)
		req.Header.Set("Authorization", "Bearer "+token)
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		defer res.Body.Close()
		var body map[string]string
		_ = json.NewDecoder(res.Body).Decode(&body)
		return res, body
	}

	if res, _ := get("http://192.168.1.5:8080", "wrong"); res.StatusCode != http.StatusUnauthorized {
		t.Fatalf("wrong token: want 401, got %d", res.StatusCode)
	}
	if res, _ := get("javascript:alert(1)", "se cret+"); res.StatusCode != http.StatusBadRequest {
		t.Fatalf("bad origin: want 400, got %d", res.StatusCode)
	}
	for origin, want := range map[string]string{
		"https://comect.example.com": "https://comect.example.com/#token=se+cret%2B",
		"http://localhost:8080":      "http://" + lanIP() + ":8080/#token=se+cret%2B",
		"http://[::1]:9000":          "http://" + lanIP() + ":9000/#token=se+cret%2B",
	} {
		res, body := get(origin, "se cret+")
		if res.StatusCode != http.StatusOK || body["link"] != want {
			t.Errorf("origin %s: got %d %q, want %q", origin, res.StatusCode, body["link"], want)
		}
		if !strings.HasPrefix(body["qr"], "data:image/png;base64,") {
			t.Errorf("origin %s: qr is not a PNG data URL", origin)
		}
	}
}

func TestLoadToken(t *testing.T) {
	path := filepath.Join(t.TempDir(), "comect", "token")
	first, err := loadToken(path)
	if err != nil || len(first) < 26 {
		t.Fatalf("new token: %q, %v", first, err)
	}
	if again, _ := loadToken(path); again != first {
		t.Fatalf("token changed between runs: %q then %q", first, again)
	}
	if info, _ := os.Stat(path); info.Mode().Perm() != 0o600 {
		t.Fatalf("token file mode %v, want 0600", info.Mode().Perm())
	}
	if err := os.WriteFile(path, []byte("\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if blank, _ := loadToken(path); blank == "" {
		t.Fatal("an empty token file must not give an empty token") // an empty token would open every route
	}
}

func TestIndex(t *testing.T) {
	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	res, err := http.Get(srv.URL + "/")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	// the page itself is public; it asks for the token
	if res.StatusCode != http.StatusOK || !strings.HasPrefix(res.Header.Get("Content-Type"), "text/html") {
		t.Fatalf("GET /: %d %s", res.StatusCode, res.Header.Get("Content-Type"))
	}
	if res, err = http.Get(srv.URL + "/.gitignore"); err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusNotFound {
		t.Fatalf("GET /.gitignore: want 404, got %d", res.StatusCode)
	}
}

// A remote that joins late gets the phone's state and playlists, never a page of a list or an artwork that
// answered another remote's request.
func TestReplayOnlyState(t *testing.T) {
	srv := httptest.NewServer(newServer("secret", "us"))
	defer srv.Close()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	ws := "ws" + strings.TrimPrefix(srv.URL, "http") + "/ws?token=secret"

	phone, _, err := websocket.Dial(ctx, ws+"&role=phone", nil)
	if err != nil {
		t.Fatal(err)
	}
	defer phone.CloseNow()
	for _, m := range []string{
		`{"type":"state","title":"A"}`,
		`{"type":"playlists","items":[]}`,
		`{"type":"songs","kind":"album","id":"1","items":[],"offset":250,"total":300}`,
		`{"type":"albums","items":[],"offset":0,"total":0}`,
		`{"type":"artwork","id":"1","artwork":""}`,
		`{"type":"error","message":"x"}`,
	} {
		if err := phone.Write(ctx, websocket.MessageText, []byte(m)); err != nil {
			t.Fatal(err)
		}
	}
	time.Sleep(50 * time.Millisecond) // let the hub store them before the remote joins

	remote, _, err := websocket.Dial(ctx, ws, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer remote.CloseNow()
	got := map[string]bool{}
	for range 3 { // phone online, then the replay in any order
		_, b, err := remote.Read(ctx)
		if err != nil {
			t.Fatal(err)
		}
		got[string(b)] = true
	}
	for _, want := range []string{`{"type":"phone","online":true}`, `{"type":"state","title":"A"}`, `{"type":"playlists","items":[]}`} {
		if !got[want] {
			t.Errorf("missing %s; got %v", want, got)
		}
	}
	// nothing else was replayed: the next message is the next one the phone sends
	if err := phone.Write(ctx, websocket.MessageText, []byte(`{"type":"state","title":"B"}`)); err != nil {
		t.Fatal(err)
	}
	if _, b, err := remote.Read(ctx); err != nil || string(b) != `{"type":"state","title":"B"}` {
		t.Fatalf("after the replay: %s, %v", b, err)
	}
}
