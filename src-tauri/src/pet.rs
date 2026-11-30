//! 펫 이동 엔진.
//!
//! 성능 메모
//! - 화면 전체를 덮는 투명 창 대신, 펫 크기만 한 작은 창을 움직인다.
//!   그래서 클릭 통과 처리나 큰 투명 영역 합성 비용이 없다.
//! - 걷는 동안에만 약 30fps로 창 위치를 갱신하고, 가만히 있거나 앉거나 잘 때는
//!   다음 상태 전환까지 스레드가 완전히 잠든다 (CPU 사용 거의 0).
//! - 화면(웹뷰)에는 상태가 바뀔 때만 이벤트를 보낸다. 애니메이션은 CSS가 처리한다.
//!
//! 놀이 기능 확장 지점
//! - `Mode`에 새 상태(예: Eat, Happy, Dragged)를 추가하고 `next_mode`/`Control`에
//!   트리거를 더하면 된다. 화면 쪽은 ui/pet.css 에 `[data-mode="eat"]` 같은 스타일을 추가.
//! - 타자 속도 반응은 별도 입력 감지 스레드에서 `PetCtl::update`로 모드를 바꾸면 된다.

use serde::Serialize;
use std::{
    sync::{Arc, Condvar, Mutex},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

#[derive(Clone, Copy, PartialEq, Eq, Serialize, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Idle,
    Walk,
    Sit,
    Sleep,
}

/// 펫 창 기본 크기(논리 픽셀). 말풍선이 뜨는 동안만 창을 키운다.
const BASE: f64 = 128.0;
const BUBBLE_W: f64 = 260.0;
const BUBBLE_H: f64 = 120.0;
/// 걷는 중 프레임 간격 (약 30fps)
const WALK_FRAME: Duration = Duration::from_millis(33);
/// 이 시간 동안 상호작용이 없으면 잠든다
const SLEEP_AFTER: Duration = Duration::from_secs(15 * 60);

pub struct Control {
    pub visible: bool,
    pub speed: f64,
    pub scale: f64,
    pub bubble_until: Option<Instant>,
    poke: bool,
    dirty: bool,
}

pub struct PetCtl {
    ctl: Mutex<Control>,
    cv: Condvar,
}

impl PetCtl {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            ctl: Mutex::new(Control {
                visible: false,
                speed: 60.0,
                scale: 1.0,
                bubble_until: None,
                poke: false,
                dirty: true,
            }),
            cv: Condvar::new(),
        })
    }

    /// 제어 값을 바꾸고 이동 스레드를 깨운다.
    pub fn update(&self, f: impl FnOnce(&mut Control)) {
        let mut c = self.ctl.lock().unwrap();
        f(&mut c);
        c.dirty = true;
        self.cv.notify_all();
    }

    /// 클릭 등 상호작용: 걷기를 멈추고 잠에서 깨운다.
    pub fn poke(&self) {
        self.update(|c| c.poke = true);
    }

    pub fn show_bubble(&self, ms: u64) {
        self.update(|c| c.bubble_until = Some(Instant::now() + Duration::from_millis(ms)));
    }
}

#[derive(Serialize, Clone)]
struct ModeEvent {
    mode: Mode,
    dir: i8,
}

struct Area {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    sf: f64,
}

fn work_area(win: &WebviewWindow) -> Option<Area> {
    let m = win.current_monitor().ok().flatten().or_else(|| win.primary_monitor().ok().flatten())?;
    let wa = m.work_area();
    Some(Area {
        x: wa.position.x as f64,
        y: wa.position.y as f64,
        w: wa.size.width as f64,
        h: wa.size.height as f64,
        sf: m.scale_factor(),
    })
}

fn rand_secs(lo: u64, hi: u64) -> Duration {
    Duration::from_millis(fastrand::u64(lo * 1000..=hi * 1000))
}

fn next_mode(idle_for: Duration) -> (Mode, Duration) {
    if idle_for >= SLEEP_AFTER {
        // 깨울 때까지 잔다 (poke가 오면 즉시 깨어남)
        return (Mode::Sleep, Duration::from_secs(3600));
    }
    match fastrand::u8(0..100) {
        0..=44 => (Mode::Walk, rand_secs(2, 6)),
        45..=79 => (Mode::Idle, rand_secs(2, 5)),
        _ => (Mode::Sit, rand_secs(4, 9)),
    }
}

pub fn spawn(app: AppHandle, ctl: Arc<PetCtl>) {
    thread::Builder::new()
        .name("pet-motion".into())
        .spawn(move || run(app, ctl))
        .expect("pet thread");
}

fn run(app: AppHandle, ctl: Arc<PetCtl>) {
    let Some(win) = app.get_webview_window("pet") else { return };

    let mut mode = Mode::Idle;
    let mut dir: i8 = 1;
    let mut mode_until = Instant::now() + Duration::from_secs(2);
    let mut last_interaction = Instant::now();
    let mut last_tick = Instant::now();
    let mut emitted: Option<(Mode, i8)> = None;

    let mut area: Option<Area> = None;
    let mut x: Option<f64> = None; // 펫 중심 x (물리 픽셀)
    let mut shown = false;
    let mut cur_size = (0u32, 0u32);
    let mut cur_pos = (i32::MIN, i32::MIN);

    loop {
        // ── 제어 값 읽기 ──
        let (visible, speed, scale, bubble_until, poke, dirty) = {
            let mut c = ctl.ctl.lock().unwrap();
            let r = (c.visible, c.speed, c.scale, c.bubble_until, c.poke, c.dirty);
            c.poke = false;
            c.dirty = false;
            r
        };

        if !visible {
            if shown {
                let _ = win.hide();
                shown = false;
            }
            // 다시 보이게 될 때까지 완전히 대기
            let mut c = ctl.ctl.lock().unwrap();
            while !c.dirty {
                c = ctl.cv.wait(c).unwrap();
            }
            continue;
        }

        let now = Instant::now();
        if poke {
            last_interaction = now;
            mode = Mode::Idle;
            mode_until = now + Duration::from_secs(4);
        }
        let mut refresh_area = dirty || area.is_none();
        if now >= mode_until {
            let (m, d) = next_mode(now.duration_since(last_interaction));
            if m == Mode::Walk {
                dir = if fastrand::bool() { 1 } else { -1 };
            }
            mode = m;
            mode_until = now + d;
            refresh_area = true;
        }
        if refresh_area {
            // 해상도/작업 표시줄 변화 반영 (설정 변경이나 상태 전환 시에만 조회)
            area = work_area(&win);
        }
        let Some(a) = area.as_ref() else {
            thread::sleep(Duration::from_secs(1));
            continue;
        };

        // ── 위치 계산 ──
        let small = (BASE * scale * a.sf).round();
        let half = small / 2.0;
        let min_x = a.x + half;
        let max_x = (a.x + a.w - half).max(min_x);
        let mut px = x.unwrap_or_else(|| a.x + a.w * (0.3 + fastrand::f64() * 0.4));
        if mode == Mode::Walk {
            let dt = now.duration_since(last_tick).as_secs_f64().min(0.1);
            px += dir as f64 * speed * a.sf * dt;
            if px <= min_x {
                px = min_x;
                dir = 1;
            } else if px >= max_x {
                px = max_x;
                dir = -1;
            }
        }
        px = px.clamp(min_x, max_x);
        x = Some(px);
        last_tick = now;

        if emitted != Some((mode, dir)) {
            let _ = win.emit_to("pet", "pet-mode", ModeEvent { mode, dir });
            emitted = Some((mode, dir));
        }

        let bubble = bubble_until.map_or(false, |b| b > now);
        let (w, h) = if bubble {
            ((BUBBLE_W * a.sf).round().max(small), small + (BUBBLE_H * a.sf).round())
        } else {
            (small, small)
        };
        let size = (w as u32, h as u32);
        let pos = ((px - w / 2.0).round() as i32, (a.y + a.h - h).round() as i32);
        if size != cur_size {
            let _ = win.set_size(PhysicalSize::new(size.0, size.1));
            cur_size = size;
        }
        if pos != cur_pos {
            let _ = win.set_position(PhysicalPosition::new(pos.0, pos.1));
            cur_pos = pos;
        }
        if !shown {
            let _ = win.show();
            let _ = win.set_always_on_top(true);
            shown = true;
        }

        // ── 다음 깨어날 시각까지 대기 ──
        let mut wait = if mode == Mode::Walk {
            WALK_FRAME.min(mode_until.saturating_duration_since(now))
        } else {
            mode_until.saturating_duration_since(now)
        };
        if let Some(b) = bubble_until.filter(|b| *b > now) {
            wait = wait.min(b - now);
        }
        let c = ctl.ctl.lock().unwrap();
        if !c.dirty {
            let _ = ctl.cv.wait_timeout(c, wait).unwrap();
        }
    }
}
