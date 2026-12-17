// One hub per deployment's BiEdgeAgent. The authenticated application gate
// checks ownership and Origin. Never broadcast records, credentials or URLs.
export class EngineEvents {
  private readonly peers = new Set<WebSocket>();

  connect(request: Request): Response {
    if (request.method !== "GET" || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("WebSocket required", { status: 426 });
    }
    const origin = request.headers.get("Origin");
    if (!origin || new URL(request.url).origin !== origin) return new Response(null, { status: 403 });
    if (this.peers.size >= 64) return new Response(null, { status: 503 });
    const [client, socket] = Object.values(new WebSocketPair());
    socket.accept();
    this.peers.add(socket);
    const remove = () => {
      this.peers.delete(socket);
      try { socket.close(1000); } catch { /* already gone */ }
    };
    socket.addEventListener("close", remove);
    socket.addEventListener("error", remove);
    socket.addEventListener("message", ({ data }) => {
      try {
        if (data === "subscribe") socket.send("ready");
        else if (data === "ping") socket.send("pong");
        else remove();
      } catch { remove(); }
    });
    return new Response(null, { status: 101, webSocket: client });
  }

  changed(): void {
    for (const peer of this.peers) {
      try { peer.send("changed"); }
      catch {
        this.peers.delete(peer);
        try { peer.close(1011); } catch { /* already gone */ }
      }
    }
  }
}
