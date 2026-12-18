const $ = (id) => document.getElementById(id);

// a pairing link carries the token in the fragment, which never reaches the server
const paired = new URLSearchParams(location.hash.slice(1)).get("token");
if (paired) {
  localStorage.setItem("connectToken", paired);
  history.replaceState(null, "", location.pathname + location.search);
}

let token = localStorage.getItem("connectToken");
if (!token) {
  token = prompt("Comect token") || "";
  localStorage.setItem("connectToken", token);
}

let ws;
let state = { playing: false, position: 0, duration: 0 };
let stateAt = 0; // when the last state arrived, to advance the position locally
let seeking = false;

function connect() {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`);
  ws.onmessage = (e) => handle(JSON.parse(e.data));
  ws.onclose = () => {
    setStatus("server offline or wrong token (click to reset)", false);
    setTimeout(connect, 2000);
  };
}

function send(cmd, args = {}) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ cmd, ...args }));
}

function handle(msg) {
  if (msg.type === "phone") {
    setStatus(msg.online ? "iPhone online" : "iPhone offline", msg.online);
    if (msg.online) send("playlists");
  } else if (msg.type === "state") {
    state = msg;
    stateAt = Date.now();
    $("title").textContent = msg.title || "Nothing playing";
    $("artist").textContent = [msg.artist, msg.album].filter(Boolean).join(" — ");
    $("toggle").textContent = msg.playing ? "⏸" : "▶";
    $("seek").max = Math.floor(msg.duration);
    $("favorite").hidden = msg.favorite == null; // older iPhone app, or nothing playing
    $("favorite").textContent = msg.favorite ? "★" : "☆";
    $("favorite").setAttribute("aria-pressed", String(Boolean(msg.favorite)));
    if (msg.artwork) $("art").src = msg.artwork;
    else $("art").removeAttribute("src");
  } else if (msg.type === "playlists") {
    renderPlaylists(msg.items);
  } else if (msg.type === "error") {
    $("error").textContent = msg.message;
    $("error").hidden = false;
    setTimeout(() => ($("error").hidden = true), 5000);
  }
}

function setStatus(text, online) {
  $("status").textContent = text;
  $("status").classList.toggle("online", online);
}

const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

setInterval(() => {
  let pos = state.position;
  if (state.playing) pos += (Date.now() - stateAt) / 1000;
  pos = Math.min(pos, state.duration);
  if (!seeking) $("seek").value = pos;
  $("pos").textContent = fmt(seeking ? $("seek").value : pos);
  $("dur").textContent = fmt(state.duration);
}, 500);

$("status").onclick = () => {
  localStorage.removeItem("connectToken");
  location.reload();
};
$("pairButton").onclick = async () => {
  const panel = $("pair");
  if (!panel.hidden) {
    panel.hidden = true;
    $("pairButton").setAttribute("aria-expanded", "false");
    return;
  }
  const res = await fetch(`/api/pair?origin=${encodeURIComponent(location.origin)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return handle({ type: "error", message: `Pairing failed: ${res.status}` });
  const { link, qr } = await res.json();
  $("pairQR").src = qr;
  $("pairLink").textContent = link;
  panel.hidden = false;
  $("pairButton").setAttribute("aria-expanded", "true");
};
$("seek").oninput = () => (seeking = true);
$("seek").onchange = () => {
  seeking = false;
  send("seek", { position: Number($("seek").value) });
};
$("toggle").onclick = () => send(state.playing ? "pause" : "play");
$("previous").onclick = () => send("previous");
$("next").onclick = () => send("next");
$("favorite").onclick = () => send("favorite", { value: !state.favorite });

function row(img, title, sub, buttons) {
  const li = document.createElement("li");
  if (img) {
    const i = document.createElement("img");
    i.src = img;
    i.alt = "";
    li.append(i);
  }
  const info = document.createElement("div");
  info.className = "info";
  const t = document.createElement("div");
  t.textContent = title;
  const s = document.createElement("div");
  s.className = "sub";
  s.textContent = sub;
  info.append(t, s);
  li.append(info);
  for (const [label, fn] of buttons) {
    const b = document.createElement("button");
    b.textContent = label;
    b.onclick = fn;
    li.append(b);
  }
  return li;
}

function renderPlaylists(items) {
  $("playlists").replaceChildren(
    ...items.map((p) => row(null, p.name, "", [["Play", () => send("playPlaylist", { id: p.id })]])),
  );
  $("playlistSelect").replaceChildren(
    ...items.map((p) => {
      const o = document.createElement("option");
      o.value = p.id;
      o.textContent = p.name;
      return o;
    }),
  );
}

$("search").onsubmit = async (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (!q) return;
  const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return handle({ type: "error", message: `Search failed: ${res.status}` });
  const songs = await res.json();
  $("results").replaceChildren(
    ...songs.map((s) =>
      row(s.artwork, s.title, `${s.artist} — ${s.album}`, [
        ["Play", () => send("playNow", { id: s.id })],
        ["Next", () => send("playNext", { id: s.id })],
        ["Later", () => send("playLater", { id: s.id })],
        ["+ Playlist", () => send("addToPlaylist", { id: s.id, playlist: $("playlistSelect").value })],
      ]),
    ),
  );
};

connect();
