// ---------- Store ----------
const $ = (id) => document.getElementById(id);
const money = (n) => `$${n.toFixed(2)}`;
const cart = [];
let products = [];

function shoeSvg(color) {
  return `<svg viewBox="0 0 200 100" aria-hidden="true">
    <path d="M10 70 Q12 40 40 38 L80 30 Q95 28 105 40 L125 58 Q150 62 180 64 Q195 66 192 80 L190 84 L12 84 Z" fill="${color}" stroke="#16181d" stroke-width="2"/>
    <path d="M10 84 L190 84 L188 92 L14 92 Z" fill="#fff" stroke="#16181d" stroke-width="2"/>
    <path d="M70 36 L82 54 M84 33 L96 50 M98 36 L108 48" stroke="#fff" stroke-width="3" stroke-linecap="round"/>
  </svg>`;
}

function renderGrid(cat = "all") {
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  $("grid").innerHTML = products
    .filter((p) => cat === "all" || p.category === cat)
    .map(
      (p) => `<article class="card">
        <div class="shoe">${p.tag ? `<span class="tag">${esc(p.tag)}</span>` : ""}${shoeSvg(p.color)}</div>
        <div class="card-body">
          <h3>${esc(p.name)}</h3>
          <span class="muted small">${esc(p.category)}</span>
          <div class="card-row"><strong>${money(p.price)}</strong><button class="add" data-id="${p.id}">Add to cart</button></div>
        </div>
      </article>`
    )
    .join("");
}

function renderCart() {
  $("cartCount").textContent = cart.length;
  $("cartItems").innerHTML = cart.length
    ? cart.map((p, i) => `<li><span>${p.name}</span><span>${money(p.price)} <button data-i="${i}" aria-label="Remove">×</button></span></li>`).join("")
    : `<li class="muted">Your cart is empty.</li>`;
  $("cartTotal").textContent = money(cart.reduce((s, p) => s + p.price, 0));
}

document.querySelectorAll(".filter").forEach((b) =>
  b.addEventListener("click", () => {
    document.querySelectorAll(".filter").forEach((x) => x.classList.toggle("active", x === b));
    renderGrid(b.dataset.cat);
  })
);
$("grid").addEventListener("click", (e) => {
  const id = e.target.dataset?.id;
  if (!id) return;
  cart.push(products.find((p) => p.id === id));
  renderCart();
});
$("cartItems").addEventListener("click", (e) => {
  if (e.target.dataset?.i === undefined) return;
  cart.splice(Number(e.target.dataset.i), 1);
  renderCart();
});
const toggleCart = (open) => { $("cart").classList.toggle("open", open); $("cart").setAttribute("aria-hidden", String(!open)); };
$("cartBtn").onclick = () => toggleCart(true);
$("cartClose").onclick = () => toggleCart(false);

products = await (await fetch("/api/products")).json();
renderGrid();
renderCart();

// ---------- Chat ----------
let sessionId = null;
let busy = false;

// Minimal, safe markdown: escape first, then bold and bullet lists.
function md(text) {
  const esc = text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const blocks = esc.split(/\n{2,}/).map((block) => {
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*[-*] /.test(l))) return `<ul>${lines.map((l) => `<li>${l.replace(/^\s*[-*] /, "")}</li>`).join("")}</ul>`;
    return `<p>${lines.join("<br>")}</p>`;
  });
  return blocks.join("").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}

function addMsg(role, text, cls = "") {
  const el = document.createElement("div");
  el.className = `msg ${role} ${cls}`;
  if (role === "bot") el.innerHTML = md(text); else el.textContent = text;
  $("chatLog").appendChild(el);
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
  return el;
}

function addTrace(r) {
  if (!r.trace) return;
  const el = document.createElement("details");
  el.className = "trace";
  const route = r.trace.route;
  const switched = route.from && route.from !== r.topic ? ` (from ${route.from})` : "";
  const actions = r.trace.actions.length ? r.trace.actions.map((a) => a.name).join(", ") : "no actions";
  el.innerHTML = `<summary>Topic <span class="pill"></span>${switched} · ${actions}</summary>`;
  el.querySelector(".pill").textContent = r.topicLabel;
  const reason = document.createElement("div");
  reason.textContent = `Router: ${route.reason}`;
  el.appendChild(reason);
  for (const a of r.trace.actions) {
    const pre = document.createElement("pre");
    pre.textContent = `${a.name}\ninput: ${JSON.stringify(a.input, null, 1)}\noutput: ${JSON.stringify(a.output, null, 1)}`;
    el.appendChild(pre);
  }
  $("chatLog").appendChild(el);
}

async function startSession() {
  if (sessionId) fetch(`/api/session/${sessionId}`, { method: "DELETE" });
  $("chatLog").innerHTML = "";
  $("suggestions").style.display = "";
  sessionId = null;
  try {
    const res = await fetch("/api/session", { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    sessionId = data.sessionId;
    $("chatMode").textContent = data.mode === "agentforce" ? "Salesforce Agentforce" : "Local engine (Claude) · topics + RAG";
    addMsg("bot", data.welcome);
  } catch (err) {
    $("chatMode").textContent = "offline";
    addMsg("bot", `Couldn't connect: ${err.message}`, "error");
  }
}

async function send(text) {
  if (busy || !text.trim()) return;
  if (!sessionId) await startSession();
  if (!sessionId) return;
  busy = true;
  $("chatForm").querySelector("button").disabled = true;
  $("suggestions").style.display = "none";
  addMsg("user", text);
  const typing = addMsg("bot", "Pacer is typing…", "typing");
  try {
    const res = await fetch(`/api/session/${sessionId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    typing.remove();
    if (res.status === 404) { sessionId = null; }
    if (!res.ok) throw new Error(data.error);
    addTrace(data);
    addMsg("bot", data.reply);
  } catch (err) {
    typing.remove();
    addMsg("bot", err.message || "Something went wrong.", "error");
  } finally {
    busy = false;
    $("chatForm").querySelector("button").disabled = false;
    $("chatText").focus();
  }
}

const toggleChat = (open) => {
  $("chat").classList.toggle("open", open);
  $("chat").setAttribute("aria-hidden", String(!open));
  $("chatFab").style.display = open ? "none" : "";
  if (open) { if (!sessionId) startSession(); $("chatText").focus(); }
};
$("chatFab").onclick = () => toggleChat(true);
$("chatClose").onclick = () => toggleChat(false);
$("chatReset").onclick = () => startSession();
$("traceToggle").onchange = (e) => $("chat").classList.toggle("no-trace", !e.target.checked);
$("chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("chatText").value;
  $("chatText").value = "";
  send(text);
});
$("suggestions").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") send(e.target.textContent); });
