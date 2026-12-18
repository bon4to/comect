package main

import (
	"context"
	"net/http"
	"net/http/httptest"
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
