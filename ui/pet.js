// 펫 창 스크립트. 이동은 Rust(pet.rs)가 담당하고, 여기서는 그리기와 클릭 반응만 한다.
(function () {
  const { invoke } = window.__TAURI__.core;
  const { listen } = window.__TAURI__.event;
  const stage = document.getElementById("stage");
  const petEl = document.getElementById("pet");
  const bubble = document.getElementById("bubble");

  let state = null;
  let lastLookKey = "";
  let bubbleTimer = 0;

  // ── 놀이 기능 확장 지점 ──
  // 나중에 밥 주기, 교감, 끌어당기기 등을 추가할 때 여기에 핸들러를 등록한다.
  // 예) Interactions.register("feed", { onClick(ctx) { ... return true; } })
  // onClick 이 true 를 반환하면 기본 동작(할 일 요약)을 건너뛴다.
  const Interactions = {
    handlers: new Map(),
    register(name, h) { this.handlers.set(name, h); },
    run(hook, ctx) {
      for (const h of this.handlers.values()) if (h[hook] && h[hook](ctx)) return true;
      return false;
    },
  };
  window.Interactions = Interactions;

  function render() {
    if (!state) return;
    const pet = state.pets.find((p) => p.id === state.activePet);
    document.documentElement.style.setProperty("--size", `${128 * (state.settings.scale || 1)}px`);
    if (!pet) return;
    const key = JSON.stringify(pet.look);
    if (key !== lastLookKey) {
      petEl.innerHTML = window.PetArt.petSvg(pet.look);
      lastLookKey = key;
    }
  }

  function showBubble(text, ms) {
    bubble.textContent = text;
    bubble.classList.add("show");
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove("show"), ms);
  }

  function say(text, ms = 6000) {
    invoke("pet_say", { text, ms });
  }

  function summaryText() {
    let msg = window.Common.todoSummary(state.todos);
    if (state.timer) {
      msg += `\n⏳ 타이머 ${window.Common.formatRemain(state.timer.endAt - Date.now())} 남음`;
    }
    return msg;
  }

  // ── 매일 정해진 시각에 오늘 할 일 요약 ──
  let dailyTimer = 0;
  function scheduleDaily() {
    clearTimeout(dailyTimer);
    const hour = state?.settings?.summaryHour ?? 9;
    if (hour < 0) return;
    const now = new Date();
    const next = new Date(now);
    next.setHours(hour, 0, 0, 0);
    if (next <= now) next.setDate(next.getDate() + 1);
    dailyTimer = setTimeout(() => {
      say("좋은 아침이에요! ☀️\n" + window.Common.todoSummary(state.todos), 10000);
      scheduleDaily();
    }, next - now);
  }

  // ── 클릭: 한 번 = 할 일 요약, 두 번 = 관리 창 ──
  let clickTimer = 0;
  stage.addEventListener("click", () => {
    clearTimeout(clickTimer);
    clickTimer = setTimeout(() => {
      invoke("pet_poke");
      stage.classList.remove("poked");
      void stage.offsetWidth;
      stage.classList.add("poked");
      if (!Interactions.run("onClick", { state, say })) say(summaryText(), 7000);
    }, 230);
  });
  stage.addEventListener("dblclick", () => {
    clearTimeout(clickTimer);
    invoke("show_manager");
  });
  stage.addEventListener("animationend", (e) => {
    if (e.animationName === "boing") stage.classList.remove("poked");
  });
  document.addEventListener("contextmenu", (e) => e.preventDefault());

  listen("pet-mode", (e) => {
    stage.dataset.mode = e.payload.mode;
    stage.classList.toggle("left", e.payload.dir < 0);
    Interactions.run("onMode", { state, mode: e.payload.mode });
  });
  listen("pet-say", (e) => showBubble(e.payload.text, e.payload.ms));
  listen("state-changed", (e) => {
    const prevHour = state?.settings?.summaryHour;
    state = e.payload;
    render();
    if (prevHour !== state.settings.summaryHour) scheduleDaily();
  });

  invoke("get_state").then((s) => {
    state = s;
    render();
    scheduleDaily();
    // 시작 인사 + 오늘 요약
    setTimeout(() => say("안녕하세요! 🌱\n" + window.Common.todoSummary(state.todos), 8000), 1200);
  });
})();
