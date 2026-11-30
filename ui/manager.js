// 관리 창: 보관함(펫 커스터마이징), 할 일, 타이머·알람, 휴식 알림, 설정
(function () {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const { PET_OPTIONS, DEFAULT_LOOK, petSvg } = window.PetArt;
  const C = window.Common;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  let state = null;
  let editing = null; // 편집 중인 펫 (복사본)

  function apply(s) {
    state = s;
    renderAll();
  }

  // ───── 탭 ─────
  let currentTab = "pets";
  try { currentTab = localStorage.getItem("tab") || "pets"; } catch (_) {}
  function showTab(name) {
    currentTab = name;
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === name));
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("on", t.id === "tab-" + name));
    try { localStorage.setItem("tab", name); } catch (_) {}
    updateTicker();
  }
  $("tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-tab]");
    if (b) showTab(b.dataset.tab);
  });

  function renderAll() {
    renderBrand();
    renderPets();
    renderTodos();
    renderTimer();
    renderAlarms();
    renderReminders();
    renderSettings();
  }

  function renderBrand() {
    const pet = state.pets.find((p) => p.id === state.activePet) || state.pets[0];
    $("brandPet").innerHTML = petSvg(pet ? pet.look : DEFAULT_LOOK);
  }

  // ───── 보관함 ─────
  function renderPets() {
    $("petGrid").innerHTML = state.pets
      .map((p) => `<div class="pet-card ${editing && editing.id === p.id ? "sel" : ""}" data-id="${esc(p.id)}">
          ${p.id === state.activePet ? '<span class="badge">산책 중</span>' : ""}
          <div class="art">${petSvg(p.look)}</div>
          <div class="name">${esc(p.name)}</div>
        </div>`)
      .join("") || '<p class="muted">보관함이 비어 있어요. 새 펫을 만들어 보세요!</p>';
    if (editing) {
      const fresh = state.pets.find((p) => p.id === editing.id);
      $("walkPet").textContent = editing.id === state.activePet ? "산책 중 (보관하기)" : "산책 보내기";
      $("walkPet").disabled = !fresh;
      $("delPet").disabled = !fresh;
    }
  }

  $("petGrid").addEventListener("click", (e) => {
    const card = e.target.closest(".pet-card");
    if (!card) return;
    const p = state.pets.find((x) => x.id === card.dataset.id);
    if (p) openEditor(JSON.parse(JSON.stringify(p)));
  });

  $("newPet").addEventListener("click", () => {
    const shapes = PET_OPTIONS.shape.map((s) => s[0]);
    openEditor({
      id: "pet-" + C.uid(),
      name: "새 친구",
      look: Object.assign({}, DEFAULT_LOOK, {
        shape: shapes[Math.floor(Math.random() * shapes.length)],
        color: PET_OPTIONS.colors[Math.floor(Math.random() * PET_OPTIONS.colors.length)],
      }),
      stats: { affection: 0, fullness: 0 },
      createdAt: 0,
    });
  });

  function chipGroup(el, options, key) {
    el.innerHTML = options.map(([v, label]) => `<button class="chip ${editing.look[key] === v ? "on" : ""}" data-v="${v}">${label}</button>`).join("");
    el.onclick = (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      editing.look[key] = b.dataset.v;
      drawEditor();
    };
  }

  function swatchGroup(el, colors, key) {
    const cur = editing.look[key];
    el.innerHTML = colors.map((c) => `<button class="sw ${c === cur ? "on" : ""}" style="background:${c}" data-v="${c}" title="${c}"></button>`).join("") +
      `<input type="color" value="${esc(cur)}" title="직접 고르기" />`;
    el.onclick = (e) => {
      const b = e.target.closest("button[data-v]");
      if (!b) return;
      editing.look[key] = b.dataset.v;
      drawEditor();
    };
    el.querySelector("input").oninput = (e) => {
      editing.look[key] = e.target.value;
      $("preview").innerHTML = petSvg(editing.look);
    };
  }

  function drawEditor() {
    $("preview").innerHTML = petSvg(editing.look);
    chipGroup($("optShape"), PET_OPTIONS.shape, "shape");
    chipGroup($("optEyes"), PET_OPTIONS.eyes, "eyes");
    chipGroup($("optAcc"), PET_OPTIONS.accessory, "accessory");
    swatchGroup($("optColor"), PET_OPTIONS.colors, "color");
    swatchGroup($("optAccent"), PET_OPTIONS.accents, "accent");
  }

  function openEditor(pet) {
    editing = pet;
    editing.look = Object.assign({}, DEFAULT_LOOK, editing.look);
    $("editor").hidden = false;
    $("petName").value = editing.name;
    drawEditor();
    renderPets();
  }

  $("petName").addEventListener("input", (e) => (editing.name = e.target.value));

  $("savePet").addEventListener("click", async () => {
    editing.name = editing.name.trim() || "이름 없음";
    apply(await invoke("save_pet", { pet: editing }));
  });

  $("walkPet").addEventListener("click", async () => {
    const id = editing.id === state.activePet ? null : editing.id;
    apply(await invoke("set_active_pet", { id }));
  });

  $("delPet").addEventListener("click", async () => {
    const id = editing.id;
    editing = null;
    $("editor").hidden = true;
    apply(await invoke("delete_pet", { id }));
  });

  // ───── 할 일 ─────
  function todoItem(t) {
    const n = C.daysLeft(t.due);
    const cls = n === null ? "" : n < 0 ? "late" : n === 0 ? "today" : "";
    return `<div class="item ${t.done ? "done" : ""}" data-id="${esc(t.id)}">
      <input type="checkbox" ${t.done ? "checked" : ""} aria-label="완료" />
      <span class="text">${esc(t.text)}</span>
      ${t.due && !t.done ? `<span class="due ${cls}">${C.dueLabel(t.due)}</span>` : ""}
      <button class="x" title="삭제">×</button>
    </div>`;
  }

  function renderTodos() {
    $("todoSummary").textContent = C.todoSummary(state.todos);
    const open = state.todos.filter((t) => !t.done);
    const groups = [
      ["마감 지남", open.filter((t) => (C.daysLeft(t.due) ?? 1) < 0)],
      ["오늘", open.filter((t) => C.daysLeft(t.due) === 0)],
      ["예정", open.filter((t) => (C.daysLeft(t.due) ?? -1) > 0)],
      ["마감 없음", open.filter((t) => !t.due)],
      ["완료", state.todos.filter((t) => t.done)],
    ];
    $("todoList").innerHTML = groups
      .filter(([, list]) => list.length)
      .map(([title, list]) => `<div class="group-title">${title} · ${list.length}</div>` +
        list.slice().sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999")).map(todoItem).join(""))
      .join("");
  }

  const saveTodos = async (todos) => apply(await invoke("save_todos", { todos }));

  $("todoForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const text = $("todoText").value.trim();
    if (!text) return;
    const due = $("todoDue").value || null;
    $("todoText").value = "";
    saveTodos([...state.todos, { id: C.uid(), text, done: false, due, createdAt: Date.now() }]);
  });

  $("todoList").addEventListener("click", (e) => {
    const item = e.target.closest(".item");
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.matches("input[type=checkbox]")) {
      saveTodos(state.todos.map((t) => (t.id === id ? { ...t, done: e.target.checked } : t)));
    } else if (e.target.closest(".x")) {
      saveTodos(state.todos.filter((t) => t.id !== id));
    }
  });

  // ───── 타이머 ─────
  // 남은 시간 표시는 타이머 탭이 보일 때만 1초마다 갱신한다
  let ticker = 0;
  function updateTicker() {
    clearInterval(ticker);
    ticker = 0;
    if (state && state.timer && currentTab === "time" && !document.hidden) {
      ticker = setInterval(drawTimeLeft, 1000);
      drawTimeLeft();
    }
  }
  function drawTimeLeft() {
    if (state.timer) $("timerLeft").textContent = C.formatRemain(state.timer.endAt - Date.now());
  }
  document.addEventListener("visibilitychange", updateTicker);

  function renderTimer() {
    const t = state.timer;
    $("timerRun").hidden = !t;
    $("timerSet").hidden = !!t;
    if (t) $("timerLabel").textContent = t.label || `${Math.round(t.durationS / 60)}분 타이머`;
    updateTicker();
  }

  async function startTimer(min, label) {
    apply(await invoke("start_timer", { seconds: Math.round(min * 60), label }));
  }
  $("timerPresets").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-min]");
    if (b) startTimer(Number(b.dataset.min), $("timerName").value.trim());
  });
  $("timerForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const m = Number($("timerMin").value);
    if (m > 0) startTimer(m, $("timerName").value.trim());
  });
  $("timerCancel").addEventListener("click", async () => apply(await invoke("cancel_timer")));

  // ───── 알람 (한 번 울림) ─────
  function nextOccurrence(hhmm) {
    const [h, m] = hhmm.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    if (d <= new Date()) d.setDate(d.getDate() + 1);
    return d.getTime();
  }
  const hhmmOf = (ms) => { const d = new Date(ms); return `${C.pad(d.getHours())}:${C.pad(d.getMinutes())}`; };
  function whenText(ms) {
    const d = new Date(ms);
    const today = C.dateKey();
    const tomorrow = C.dateKey(new Date(Date.now() + 86400000));
    const day = C.dateKey(d) === today ? "오늘" : C.dateKey(d) === tomorrow ? "내일" : `${d.getMonth() + 1}/${d.getDate()}`;
    return `${day} ${hhmmOf(ms)}`;
  }

  function renderAlarms() {
    const list = state.alarms.slice().sort((a, b) => hhmmOf(a.at).localeCompare(hhmmOf(b.at)));
    $("alarmList").innerHTML = list.map((a) => `<div class="item ${a.enabled ? "" : "done"}" data-id="${esc(a.id)}">
        <b>${hhmmOf(a.at)}</b>
        <span class="text">${esc(a.label || "알람")} <span class="muted">${a.enabled ? "· " + whenText(a.at) : "· 꺼짐"}</span></span>
        <input type="checkbox" class="switch" ${a.enabled ? "checked" : ""} aria-label="켜기" />
        <button class="x" title="삭제">×</button>
      </div>`).join("") || '<p class="muted">등록된 알람이 없어요.</p>';
  }

  const saveAlarms = async (alarms) => apply(await invoke("save_alarms", { alarms }));

  $("alarmForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const t = $("alarmTime").value;
    if (!t) return;
    saveAlarms([...state.alarms, { id: C.uid(), label: $("alarmLabel").value.trim(), at: nextOccurrence(t), enabled: true }]);
    $("alarmLabel").value = "";
  });

  $("alarmList").addEventListener("click", (e) => {
    const item = e.target.closest(".item");
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.matches("input[type=checkbox]")) {
      const on = e.target.checked;
      saveAlarms(state.alarms.map((a) => (a.id === id ? { ...a, enabled: on, at: on ? nextOccurrence(hhmmOf(a.at)) : a.at } : a)));
    } else if (e.target.closest(".x")) {
      saveAlarms(state.alarms.filter((a) => a.id !== id));
    }
  });

  // ───── 휴식 알림 ─────
  function renderReminders() {
    $("remindList").innerHTML = state.reminders.map((r) => `<div class="item remind" data-id="${esc(r.id)}">
        <div class="text"><b>${esc(r.label)}</b><div class="meta">${esc(r.message)}${r.enabled && r.nextAt > 0 ? ` · 다음 알림 ${hhmmOf(r.nextAt)}` : ""}</div></div>
        <input type="number" min="5" max="240" value="${r.intervalMin}" aria-label="간격(분)" /> <span class="muted">분마다</span>
        <input type="checkbox" class="switch" ${r.enabled ? "checked" : ""} aria-label="켜기" />
      </div>`).join("");
  }

  const saveReminders = async (reminders) => apply(await invoke("save_reminders", { reminders }));

  $("remindList").addEventListener("change", (e) => {
    const item = e.target.closest(".item");
    if (!item) return;
    const id = item.dataset.id;
    if (e.target.matches("input[type=checkbox]")) {
      // nextAt 을 0으로 두면 Rust 스케줄러가 지금부터 간격을 다시 계산한다
      saveReminders(state.reminders.map((r) => (r.id === id ? { ...r, enabled: e.target.checked, nextAt: 0 } : r)));
    } else if (e.target.matches("input[type=number]")) {
      const v = Math.min(240, Math.max(5, Math.round(Number(e.target.value) || 30)));
      saveReminders(state.reminders.map((r) => (r.id === id ? { ...r, intervalMin: v, nextAt: 0 } : r)));
    }
  });

  // ───── 설정 ─────
  const sel = $("setSummary");
  sel.innerHTML = '<option value="-1">끄기</option>' + Array.from({ length: 24 }, (_, h) => `<option value="${h}">${h}시</option>`).join("");

  function renderSettings() {
    const s = state.settings;
    $("setVisible").checked = !s.petHidden && !!state.activePet;
    $("setSpeed").value = s.speed;
    $("setScale").value = s.scale;
    $("setNotify").checked = s.systemNotify;
    sel.value = String(s.summaryHour);
  }

  async function saveSettings(patch) {
    apply(await invoke("save_settings", { settings: { ...state.settings, ...patch } }));
  }
  $("setVisible").addEventListener("change", async (e) => {
    if (e.target.checked && !state.activePet && state.pets[0]) {
      apply(await invoke("set_active_pet", { id: state.pets[0].id }));
    } else {
      saveSettings({ petHidden: !e.target.checked });
    }
  });
  $("setSpeed").addEventListener("change", (e) => saveSettings({ speed: Number(e.target.value) }));
  $("setScale").addEventListener("change", (e) => saveSettings({ scale: Number(e.target.value) }));
  $("setNotify").addEventListener("change", (e) => saveSettings({ systemNotify: e.target.checked }));
  sel.addEventListener("change", (e) => saveSettings({ summaryHour: Number(e.target.value) }));
  $("setAuto").addEventListener("change", async (e) => {
    try { e.target.checked = await invoke("set_autostart", { enabled: e.target.checked }); }
    catch (_) { e.target.checked = !e.target.checked; }
  });

  // ───── 시작 ─────
  listen("state-changed", (e) => apply(e.payload));
  invoke("get_autostart").then((v) => ($("setAuto").checked = v)).catch(() => {});
  invoke("get_state").then((s) => {
    apply(s);
    showTab(currentTab);
  });
})();
