// ====== أبلكيشن متابعة العملاء ======
// البيانات متخزنة على Supabase، فبتظهر على الموبايل والكمبيوتر مع بعض.
// التنبيهات بتيجي على Telegram من Supabase نفسه (setup.sql).

const SETTINGS_KEY = "rx_settings_v1";
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
let session = null;
let loading = true;

const DEFAULT_SETTINGS = {
  msgDaily: "أهلاً {name} 👋\nمتابعة اليوم {day}: عامل إيه النهارده؟ التمرين والأكل مشيوا إزاي؟ ابعتلي وزنك وأي حاجة حصلت 💪",
  msgSpecial: "أهلاً {name} 👋\nالنهارده اليوم {day}، ميعاد {label}. ابعتلي وزنك وصور التقدم علشان نبدأ 🔥",
};

let clients = [];
let settings = { ...DEFAULT_SETTINGS, ...load(SETTINGS_KEY, {}) };
let tab = "today";
let editingId = null;
let search = "";

function load(k, def) { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } }
function save() { render(); }

// ---------- قاعدة البيانات ----------
async function loadAll(quiet = false) {
  const { data: cs, error } = await sb.from("clients").select("*").order("created_at");
  if (error) { console.error(error); toast("⚠️ مشكلة في التحميل، اتأكد من النت"); return; }
  const { data: ds, error: e2 } = await sb.from("checkins").select("client_id,key,done_at").not("done_at", "is", null);
  if (e2) console.error(e2);
  const map = {};
  (ds || []).forEach(d => { (map[d.client_id] ||= {})[d.key] = Date.parse(d.done_at); });
  clients = cs.map(c => ({ ...c, start: c.start_date, created: Date.parse(c.created_at), done: map[c.id] || {} }));
  loading = false;
  // التحديث التلقائي ميرسمش الصفحة من الأول وانت بتكتب في فورم (عميل جديد / الإعدادات)
  if (quiet && (tab === "add" || tab === "settings")) { renderStats(); return; }
  render();
}

function checkinRows(c) {
  return PACKAGES[c.pkg].schedule.map(it => ({
    client_id: c.id, key: `${it.day}|${it.time}`, day: it.day, label: it.label,
    special: !!it.special, due_at: dueOf(c, it).toISOString(),
  }));
}

function clientRow(fd) {
  return { name: fd.name.trim(), phone: cleanPhone(fd.phone), pkg: fd.pkg, start_date: fd.start, notes: fd.notes?.trim() || null };
}

async function dbAdd(fd, extra = {}) {
  const { data, error } = await sb.from("clients").insert({ ...clientRow(fd), ...extra }).select().single();
  if (error) throw error;
  const { error: e2 } = await sb.from("checkins").insert(checkinRows({ id: data.id, pkg: data.pkg, start: data.start_date }));
  if (e2) throw e2;
  return data;
}

async function dbEdit(id, fd) {
  const { error } = await sb.from("clients").update(clientRow(fd)).eq("id", id);
  if (error) throw error;
  // المواعيد اللي لسه ما خلصتش تتحسب من جديد، واللي خلصت تفضل زي ما هي
  const { error: e2 } = await sb.from("checkins").delete().eq("client_id", id).is("done_at", null);
  if (e2) throw e2;
  const { error: e3 } = await sb.from("checkins")
    .upsert(checkinRows({ id, pkg: fd.pkg, start: fd.start }), { onConflict: "client_id,key", ignoreDuplicates: true });
  if (e3) throw e3;
}

// يعلّم كل المتابعات اللي ميعادها فات إنها اتعملت ✓
async function dbMarkPast(clientId) {
  const now = new Date().toISOString();
  const { error } = await sb.from("checkins").update({ done_at: now })
    .eq("client_id", clientId).is("done_at", null).lt("due_at", now);
  if (error) throw error;
}

async function run(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); }
  catch (err) { console.error(err); toast("⚠️ ما اتحفظش، جرّب تاني"); }
  await loadAll();
}

// ---------- حسابات التواريخ ----------
function parseDate(s) { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); }
function ymd(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
function todayStr() { return ymd(new Date()); }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

function dueOf(client, item) {
  const d = addDays(parseDate(client.start), item.day - 1);
  const [h, m] = item.time.split(":").map(Number);
  d.setHours(h, m, 0, 0);
  return d;
}

function itemsOf(client) {
  const pkg = PACKAGES[client.pkg];
  if (!pkg) return [];
  return pkg.schedule.map(it => {
    const key = `${it.day}|${it.time}`;
    return { ...it, key, client, due: dueOf(client, it), done: !!client.done?.[key] };
  }).sort((a, b) => a.due - b.due);
}

function allItems() {
  return clients.filter(c => c.status !== "paused").flatMap(itemsOf);
}

function currentDay(client) {
  const diff = Math.floor((startOfDay(new Date()) - parseDate(client.start)) / 86400000) + 1;
  return diff;
}

const DAYS_AR = ["الأحد", "الاتنين", "التلات", "الأربع", "الخميس", "الجمعة", "السبت"];
function fmtTime(t) {
  let [h, m] = t.split(":").map(Number);
  const p = h >= 12 ? "م" : "ص";
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, "0")} ${p}`;
}
function fmtDate(d) { return `${DAYS_AR[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; }
function lateText(due) {
  const min = Math.round((Date.now() - due) / 60000);
  if (min < 60) return `متأخر ${min} دقيقة`;
  const h = Math.floor(min / 60);
  if (h < 24) return `متأخر ${h} ساعة`;
  return `متأخر ${Math.floor(h / 24)} يوم`;
}

// ---------- واتساب ----------
// ينضّف الرقم الملصوق: يحوّل الأرقام العربي (٠١٢) لإنجليزي، ويشيل المسافات والعلامات المخفية
function cleanPhone(p) {
  const s = String(p || "")
    .replace(/[\u0660-\u0669]/g, ch => ch.charCodeAt(0) - 0x0660)
    .replace(/[\u06F0-\u06F9]/g, ch => ch.charCodeAt(0) - 0x06F0)
    .replace(/[^\d+]/g, "");
  return (s.startsWith("+") ? "+" : "") + s.replace(/\+/g, "");
}
function waPhone(p) {
  let d = cleanPhone(p).replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("0")) d = "20" + d.slice(1);
  return d;
}
function waLink(item) {
  const c = item.client;
  const tpl = item.special ? settings.msgSpecial : settings.msgDaily;
  const first = c.name.trim().split(/\s+/)[0];
  const text = tpl.replace(/{name}/g, first).replace(/{day}/g, item.day).replace(/{label}/g, item.label);
  return `https://wa.me/${waPhone(c.phone)}?text=${encodeURIComponent(text)}`;
}

// ---------- أفعال ----------
async function toggleDone(clientId, key) {
  const c = clients.find(x => x.id === clientId);
  const on = !c.done[key];
  if (on) c.done[key] = Date.now(); else delete c.done[key];
  render();
  const { error } = await sb.from("checkins").update({ done_at: on ? new Date().toISOString() : null })
    .eq("client_id", clientId).eq("key", key);
  if (error) { console.error(error); toast("⚠️ ما اتحفظش، جرّب تاني"); loadAll(); }
}
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.style.display = "block";
  clearTimeout(t._h); t._h = setTimeout(() => t.style.display = "none", 2200);
}
const initial = n => esc(String(n || "?").trim().charAt(0));
const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

// ---------- العرض ----------
function itemRow(it, showDate = false) {
  const now = new Date();
  const late = !it.done && it.due < now;
  const pkg = PACKAGES[it.client.pkg];
  return `
  <div class="item ${late ? "late" : ""} ${it.done ? "done" : ""}">
    <div class="time">${fmtTime(it.time)}${showDate ? `<small>${fmtDate(it.due)}</small>` : ""}</div>
    <div class="info">
      <div class="name">${esc(it.client.name)}</div>
      <div class="meta">
        اليوم ${it.day} من ${pkg.days}
        <span class="tag">${pkg.short}</span>
        ${it.special ? `<span class="tag special">${esc(it.label)}</span>` : ""}
        ${late ? `<div class="lateTxt">${ic("alert")} ${lateText(it.due)}</div>` : ""}
      </div>
    </div>
    <div class="actions">
      <a class="btn wa" href="${waLink(it)}" target="_blank" rel="noopener" title="ابعت واتساب">${ic("chat")}</a>
      <button class="ok ${it.done ? "on" : ""}" data-done="${it.client.id}" data-key="${it.key}" title="تمّت المتابعة">${ic("check")}</button>
    </div>
  </div>`;
}

function renderStats() {
  const now = new Date();
  const items = allItems();
  const todayS = startOfDay(now), tomorrow = addDays(todayS, 1);
  const todays = items.filter(i => i.due >= todayS && i.due < tomorrow);
  const late = items.filter(i => !i.done && i.due < now);
  const active = clients.filter(c => c.status !== "paused" && currentDay(c) <= PACKAGES[c.pkg].days).length;
  document.getElementById("stats").innerHTML = `
    <div class="stat acc">${ic("today")}<b>${todays.filter(i => i.done).length}/${todays.length}</b>النهارده</div>
    <div class="stat red">${ic("alert")}<b>${late.length}</b>متأخرين</div>
    <div class="stat">${ic("users")}<b>${active}</b>عملاء شغالين</div>`;
}

function viewToday() {
  const now = new Date();
  const todayS = startOfDay(now), tomorrow = addDays(todayS, 1);
  const items = allItems();
  const overdue = items.filter(i => !i.done && i.due < todayS);
  const today = items.filter(i => i.due >= todayS && i.due < tomorrow);
  if (!clients.length) {
    return `<div class="empty">${ic("users")}لسه مفيش عملاء.<br><br><button class="primary" data-go="add">${ic("userPlus")} سجّل أول عميل</button></div>`;
  }
  let html = "";
  if (overdue.length) {
    html += `<h2 class="warn">${ic("alert")} متابعات فاتت من أيام قبل كده (${overdue.length})</h2>` + overdue.map(i => itemRow(i, true)).join("");
  }
  html += `<h2>${ic("today")} متابعات النهارده · ${fmtDate(now)}</h2>`;
  html += today.length ? today.map(i => itemRow(i)).join("") : `<div class="empty">${ic("done")}مفيش متابعات النهارده</div>`;
  return html;
}

function viewUpcoming() {
  const todayS = startOfDay(new Date());
  const from = addDays(todayS, 1), to = addDays(todayS, 8);
  const items = allItems().filter(i => i.due >= from && i.due < to);
  if (!items.length) return `<div class="empty">${ic("upcoming")}مفيش متابعات في الـ 7 أيام الجايين.</div>`;
  let html = `<h2>${ic("upcoming")} الـ 7 أيام الجايين</h2>`, last = "";
  for (const it of items) {
    const d = ymd(it.due);
    if (d !== last) { html += `<div class="daysep">${fmtDate(it.due)} · ${items.filter(x => ymd(x.due) === d).length} متابعة</div>`; last = d; }
    html += itemRow(it);
  }
  return html;
}

function viewClients() {
  const now = new Date();
  const list = clients
    .filter(c => !search || c.name.includes(search) || (c.phone || "").includes(search))
    .sort((a, b) => b.created - a.created);
  let html = `<div class="toolbar"><div class="searchBox">${ic("search")}<input class="search" id="search" placeholder="دوّر باسم أو رقم" value="${esc(search)}"></div></div>`;
  if (!list.length) return html + `<div class="empty">${ic("search")}مفيش عملاء.</div>`;
  for (const c of list) {
    const pkg = PACKAGES[c.pkg];
    const its = itemsOf(c);
    const day = currentDay(c);
    const finished = day > pkg.days;
    const notStarted = day < 1;
    const doneCount = its.filter(i => i.done).length;
    const next = its.find(i => !i.done && i.due >= now);
    const lateN = its.filter(i => !i.done && i.due < now).length;
    const pct = Math.min(100, Math.max(0, Math.round((day / pkg.days) * 100)));
    const status = c.status === "paused" ? "متوقف" : finished ? "خلّص الباقة" : notStarted ? `هيبدأ ${fmtDate(parseDate(c.start))}` : `اليوم ${day} من ${pkg.days}`;
    html += `
    <div class="client">
      <div class="top">
        <div class="avatar">${initial(c.name)}</div>
        <div class="info">
          <div class="name">${esc(c.name)} <span class="tag">${pkg.short}</span></div>
          <div class="meta">${status} · <span dir="ltr">${esc(c.phone)}</span></div>
        </div>
        <a class="btn wa" href="https://wa.me/${waPhone(c.phone)}" target="_blank" rel="noopener" title="ابعت واتساب">${ic("chat")}</a>
      </div>
      <div class="bar"><i style="width:${pct}%"></i></div>
      <div class="meta" style="color:var(--muted);font-size:13px">
        خلّصت ${doneCount} من ${its.length} متابعة
        ${lateN ? ` · <b style="color:var(--red)">${lateN} متأخرة</b>` : ""}
        ${next ? `<br>الجاية: ${fmtDate(next.due)} الساعة ${fmtTime(next.time)}` : ""}
      </div>
      ${c.notes ? `<div class="hint" style="margin-top:6px;display:flex;gap:6px">${ic("note")}<span>${esc(c.notes)}</span></div>` : ""}
      <div class="toolbar">
        <button class="ghost" data-sched="${c.id}">${ic("list")} الجدول</button>
        <button class="ghost" data-edit="${c.id}">${ic("edit")} تعديل</button>
        <button class="ghost" data-pause="${c.id}">${c.status === "paused" ? `${ic("play")} كمّل` : `${ic("pause")} وقّف`}</button>
        <button class="danger" data-del="${c.id}">${ic("trash")} مسح</button>
      </div>
      <div class="sched" id="sched-${c.id}">
        ${its.map(i => `<div class="${i.done ? "d" : i.due < now ? "l" : ""}"><span>يوم ${i.day} · ${fmtDate(i.due)} · ${fmtTime(i.time)}</span><span>${i.done ? ic("check") + " " : ""}${esc(i.label)}</span></div>`).join("")}
      </div>
    </div>`;
  }
  return html;
}

function viewAdd() {
  const c = editingId ? clients.find(x => x.id === editingId) : null;
  const pkgSel = c?.pkg || "prime1";
  return `
  <h2>${c ? `${ic("edit")} تعديل عميل` : `${ic("userPlus")} تسجيل عميل جديد`}</h2>
  <form id="form">
    <div class="row"><label>اسم العميل</label><input name="name" required value="${esc(c?.name)}" placeholder="مثلاً: أحمد محمد"></div>
    <div class="row"><label>رقم الواتساب</label><input name="phone" required inputmode="tel" dir="ltr" style="text-align:right" value="${esc(c?.phone)}" placeholder="01xxxxxxxxx"></div>
    <div class="row"><label>الباقة</label>
      <div class="pkgs">
        ${Object.entries(PACKAGES).map(([k, p]) => `
          <div class="pkg ${k === pkgSel ? "sel" : ""}" data-pkg="${k}"><b>${p.name}</b><span>${p.price.toLocaleString()} جنيه · ${p.schedule.length} متابعة</span></div>`).join("")}
      </div>
      <input type="hidden" name="pkg" value="${pkgSel}">
    </div>
    <div class="row"><label>يوم البداية (اليوم 1)</label><input type="date" name="start" required value="${c?.start || todayStr()}"></div>
    <div class="row"><label>ملاحظات (اختياري)</label><textarea name="notes" rows="2" placeholder="هدفه، إصابات، أي حاجة">${esc(c?.notes)}</textarea></div>
    <div class="toolbar">
      <button class="primary" type="submit">${c ? `${ic("save")} احفظ التعديل` : `${ic("check")} سجّل العميل`}</button>
      ${c ? `<button class="ghost" type="button" data-cancel>إلغاء</button>` : ""}
    </div>
    <p class="hint">مواعيد المتابعة هتتحسب لوحدها من يوم البداية على حسب الباقة.</p>
  </form>`;
}

function viewSettings() {
  return `
  <h2>${ic("bell")} التنبيهات</h2>
  <p class="hint">التنبيهات بتيجيلك على <b>Telegram</b> حتى لو الأبلكيشن مقفول:<br>
  • في ميعاد المتابعة · وبعده بساعة · وبعده بساعتين، لو ما علّمتش «تمّت»<br>
  • وكل يوم الساعة 9 الصبح بيجيلك ملخص بمتابعات اليوم.</p>

  <h2>${ic("chat")} رسالة الواتساب الجاهزة</h2>
  <p class="hint">استخدم {name} للاسم، و {day} لرقم اليوم، و {label} لنوع المتابعة.</p>
  <div class="row"><label>رسالة المتابعة العادية</label><textarea id="msgDaily" rows="4">${esc(settings.msgDaily)}</textarea></div>
  <div class="row"><label>رسالة التقرير / المراجعة النهائية</label><textarea id="msgSpecial" rows="4">${esc(settings.msgSpecial)}</textarea></div>
  <button class="primary" id="saveMsgs">${ic("save")} احفظ الرسايل</button>

  <h2>${ic("save")} نسخة احتياطية</h2>
  <p class="hint">البيانات متخزنة على Supabase. نزّل نسخة على جهازك كل فترة للاحتياط.</p>
  <div class="toolbar">
    <button class="ghost" id="export">${ic("download")} نزّل نسخة</button>
    <label class="btn ghost" style="margin:0">${ic("upload")} ضيف من نسخة<input type="file" id="import" accept=".json" hidden></label>
  </div>

  <h2>${ic("user")} الحساب</h2>
  <p class="hint">${esc(session?.user?.email)}</p>
  <button class="danger" id="logout">${ic("logout")} تسجيل خروج</button>`;
}

function viewLogin() {
  return `
  <h2>${ic("lock")} تسجيل الدخول</h2>
  <form id="login">
    <div class="row"><label>الإيميل</label><input name="email" type="email" required autocomplete="username"></div>
    <div class="row"><label>الباسورد</label><input name="password" type="password" required autocomplete="current-password"></div>
    <button class="primary" type="submit">دخول</button>
  </form>`;
}

function render() {
  const nav = document.getElementById("nav");
  if (!session) {
    nav.style.display = "none";
    document.getElementById("stats").innerHTML = "";
    document.getElementById("view").innerHTML = viewLogin();
    return;
  }
  nav.style.display = "";
  if (loading) { document.getElementById("view").innerHTML = `<div class="empty">${ic("hourglass")}بيحمّل...</div>`; return; }
  renderStats();
  const v = { today: viewToday, upcoming: viewUpcoming, clients: viewClients, add: viewAdd, settings: viewSettings }[tab]();
  document.getElementById("view").innerHTML = v;
  document.querySelectorAll("nav button").forEach(b => b.classList.toggle("active", b.dataset.tab === tab));
  const s = document.getElementById("search");
  if (s) { s.oninput = e => { search = e.target.value; const pos = e.target.selectionStart; render(); const n = document.getElementById("search"); n.focus(); n.setSelectionRange(pos, pos); }; }
}

document.addEventListener("input", e => {
  if (e.target.name !== "phone") return;
  const v = cleanPhone(e.target.value);
  if (v !== e.target.value) e.target.value = v;
});

function go(t) { tab = t; if (t !== "add") editingId = null; render(); window.scrollTo(0, 0); }

// ---------- الأحداث ----------
document.getElementById("nav").addEventListener("click", e => {
  const b = e.target.closest("button[data-tab]"); if (b) go(b.dataset.tab);
});

document.getElementById("view").addEventListener("click", e => {
  const t = e.target.closest("[data-done],[data-go],[data-pkg],[data-sched],[data-edit],[data-pause],[data-del],[data-cancel],#logout,#saveMsgs,#export");
  if (!t) return;
  if (t.dataset.done) { toggleDone(t.dataset.done, t.dataset.key); }
  else if (t.dataset.go) go(t.dataset.go);
  else if (t.dataset.pkg) {
    document.querySelectorAll(".pkg").forEach(p => p.classList.toggle("sel", p === t));
    document.querySelector("input[name=pkg]").value = t.dataset.pkg;
  }
  else if (t.dataset.sched) document.getElementById("sched-" + t.dataset.sched).classList.toggle("open");
  else if (t.dataset.edit) { editingId = t.dataset.edit; tab = "add"; render(); window.scrollTo(0, 0); }
  else if (t.dataset.pause) {
    const c = clients.find(x => x.id === t.dataset.pause);
    run(async () => { const { error } = await sb.from("clients").update({ status: c.status === "paused" ? "active" : "paused" }).eq("id", c.id); if (error) throw error; });
  }
  else if (t.dataset.del) {
    const c = clients.find(x => x.id === t.dataset.del);
    if (confirm(`متأكد إنك عايز تمسح ${c.name}؟ مش هتقدر ترجّعه.`))
      run(async () => { const { error } = await sb.from("clients").delete().eq("id", c.id); if (error) throw error; }, "اتمسح");
  }
  else if ("cancel" in t.dataset) go("clients");
  else if (t.id === "logout") sb.auth.signOut();
  else if (t.id === "saveMsgs") {
    settings.msgDaily = document.getElementById("msgDaily").value;
    settings.msgSpecial = document.getElementById("msgSpecial").value;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); toast("اتحفظت ✅");
  }
  else if (t.id === "export") {
    const blob = new Blob([JSON.stringify({ clients, settings }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob);
    a.download = `rx-backup-${todayStr()}.json`; a.click();
  }
});

document.getElementById("view").addEventListener("change", e => {
  if (e.target.id !== "import") return;
  const f = e.target.files[0]; if (!f) return;
  f.text().then(txt => {
    try {
      const d = JSON.parse(txt);
      if (!Array.isArray(d.clients)) throw 0;
      if (!confirm(`هتضيف ${d.clients.length} عميل من النسخة دي. متأكد؟`)) return;
      if (d.settings) { settings = { ...DEFAULT_SETTINGS, ...d.settings }; localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }
      run(async () => {
        for (const c of d.clients) {
          const row = await dbAdd({ name: c.name, phone: c.phone, pkg: c.pkg, start: c.start || c.start_date, notes: c.notes }, { status: c.status || "active" });
          const keys = Object.keys(c.done || {});
          if (keys.length) await sb.from("checkins").update({ done_at: new Date().toISOString(), notified: 3 }).eq("client_id", row.id).in("key", keys);
        }
      }, "اتضافت ✅");
    } catch { alert("الملف ده مش نسخة صحيحة."); }
  });
});

document.getElementById("view").addEventListener("submit", e => {
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(e.target));
  const btn = e.target.querySelector("button[type=submit]"); if (btn) btn.disabled = true;
  if (e.target.id === "login") {
    sb.auth.signInWithPassword({ email: fd.email, password: fd.password }).then(({ error }) => {
      if (btn) btn.disabled = false;
      if (error) toast("⚠️ الإيميل أو الباسورد غلط");
    });
    return;
  }
  const id = editingId;
  editingId = null; tab = "clients";
  // لو تاريخ البداية قديم: نسأل هل المتابعات اللي فاتت اتعملت
  const markPast = fd.start < todayStr() &&
    confirm(`تاريخ البداية قديم، يعني فيه متابعات ميعادها فات.\n\nانت تابعت ${fd.name.trim()} في الأيام اللي فاتت؟\n\n«OK» = علّمها كلها ✓\n«Cancel» = سيبها متأخرة`);
  if (id) run(async () => { await dbEdit(id, fd); if (markPast) await dbMarkPast(id); }, "اتعدّل ✅");
  else run(async () => { const c = await dbAdd(fd); if (markPast) await dbMarkPast(c.id); }, `اتسجّل ${fd.name} ✅`);
});

// ---------- المزامنة ----------
// كل دقيقة، ولما ترجع للأبلكيشن، يجيب آخر حاجة (علشان اللي عملته على الموبايل يبان على الكمبيوتر)
setInterval(() => { if (session && document.visibilityState === "visible") loadAll(true); }, 60000);
document.addEventListener("visibilitychange", () => { if (session && document.visibilityState === "visible") loadAll(true); });

sb.auth.onAuthStateChange((_ev, s) => {
  const was = !!session;
  session = s;
  if (s && !was) { loading = true; render(); loadAll(); }
  if (!s) { clients = []; render(); }
});

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

sb.auth.getSession().then(({ data }) => {
  session = data.session;
  render();
  if (session) loadAll();
});
