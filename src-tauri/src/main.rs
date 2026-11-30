// 배포 빌드에서는 콘솔 창을 띄우지 않는다
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod pet;
mod scheduler;
mod store;

use pet::PetCtl;
use serde::Serialize;
use std::sync::{Arc, Condvar, Mutex};
use store::{Alarm, AppData, Pet, Reminder, Settings, Store, Todo};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, RunEvent, WebviewUrl, WebviewWindowBuilder,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

pub struct AppState {
    pub data: Mutex<AppData>,
    /// 스케줄러 깨우기용 (data 뮤텍스와 짝)
    pub cv: Condvar,
    pub store: Store,
    pub pet: Arc<PetCtl>,
}

fn sync_pet(pet: &PetCtl, d: &AppData) {
    let visible = d.active_pet().is_some() && !d.settings.pet_hidden;
    let (speed, scale) = (d.settings.speed.clamp(10.0, 300.0), d.settings.scale.clamp(0.5, 2.0));
    pet.update(|c| {
        c.visible = visible;
        c.speed = speed;
        c.scale = scale;
    });
}

/// 데이터를 바꾸고 저장한 뒤, 스케줄러/펫/모든 창에 알린다.
fn mutate(app: &AppHandle, f: impl FnOnce(&mut AppData)) -> AppData {
    let st = app.state::<AppState>();
    let snapshot = {
        let mut d = st.data.lock().unwrap();
        f(&mut d);
        st.store.save(&d);
        d.clone()
    };
    st.cv.notify_all();
    sync_pet(&st.pet, &snapshot);
    let _ = app.emit("state-changed", &snapshot);
    snapshot
}

#[derive(Serialize, Clone)]
struct SayEvent<'a> {
    text: &'a str,
    ms: u64,
}

pub fn pet_say_inner(app: &AppHandle, text: &str, ms: u64) {
    let ms = ms.clamp(1000, 30_000);
    app.state::<AppState>().pet.show_bubble(ms);
    let _ = app.emit_to("pet", "pet-say", SayEvent { text, ms });
}

fn open_manager(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("manager") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
        return;
    }
    // 관리 창은 닫으면 완전히 해제되어 메모리를 돌려준다. 필요할 때만 새로 만든다.
    // Windows(WebView2)에서는 동기 명령이나 트레이/메뉴 이벤트 핸들러 안에서 창을 만들면
    // 교착 상태가 되어 하얀 빈 창만 뜬다. 그래서 별도 스레드에서 만든다.
    let app = app.clone();
    std::thread::spawn(move || {
        let _ = WebviewWindowBuilder::new(&app, "manager", WebviewUrl::App("manager.html".into()))
            .title("쓰다미")
            .inner_size(820.0, 600.0)
            .min_inner_size(560.0, 440.0)
            .center()
            .build();
    });
}

// ───────────── 명령 (화면 → Rust) ─────────────

#[tauri::command]
fn get_state(state: tauri::State<AppState>) -> AppData {
    state.data.lock().unwrap().clone()
}

#[tauri::command]
fn save_pet(app: AppHandle, pet: Pet) -> AppData {
    mutate(&app, |d| match d.pets.iter_mut().find(|p| p.id == pet.id) {
        Some(p) => {
            p.name = pet.name;
            p.look = pet.look;
        }
        None => {
            let mut pet = pet;
            pet.created_at = store::now_ms();
            d.pets.push(pet);
        }
    })
}

#[tauri::command]
fn delete_pet(app: AppHandle, id: String) -> AppData {
    mutate(&app, |d| {
        d.pets.retain(|p| p.id != id);
        if d.active_pet.as_deref() == Some(id.as_str()) {
            d.active_pet = None;
        }
    })
}

#[tauri::command]
fn set_active_pet(app: AppHandle, id: Option<String>) -> AppData {
    mutate(&app, |d| {
        d.active_pet = id.filter(|id| d.pets.iter().any(|p| &p.id == id));
        if d.active_pet.is_some() {
            d.settings.pet_hidden = false;
        }
    })
}

#[tauri::command]
fn save_todos(app: AppHandle, todos: Vec<Todo>) -> AppData {
    mutate(&app, |d| d.todos = todos)
}

#[tauri::command]
fn save_alarms(app: AppHandle, alarms: Vec<Alarm>) -> AppData {
    mutate(&app, |d| d.alarms = alarms)
}

#[tauri::command]
fn save_reminders(app: AppHandle, reminders: Vec<Reminder>) -> AppData {
    mutate(&app, |d| d.reminders = reminders)
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: Settings) -> AppData {
    mutate(&app, |d| d.settings = settings)
}

#[tauri::command]
fn start_timer(app: AppHandle, seconds: u32, label: String) -> AppData {
    let seconds = seconds.clamp(1, 24 * 3600);
    mutate(&app, |d| {
        d.timer = Some(store::Timer { label, duration_s: seconds, end_at: store::now_ms() + seconds as i64 * 1000 })
    })
}

#[tauri::command]
fn cancel_timer(app: AppHandle) -> AppData {
    mutate(&app, |d| d.timer = None)
}

#[tauri::command]
fn pet_say(app: AppHandle, text: String, ms: u64) {
    pet_say_inner(&app, &text, ms);
}

#[tauri::command]
fn pet_poke(state: tauri::State<AppState>) {
    state.pet.poke();
}

#[tauri::command]
async fn show_manager(app: AppHandle) {
    open_manager(&app);
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart(app: AppHandle, enabled: bool) -> Result<bool, String> {
    let al = app.autolaunch();
    let r = if enabled { al.enable() } else { al.disable() };
    r.map_err(|e| e.to_string())?;
    Ok(al.is_enabled().unwrap_or(false))
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "보관함 열기", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "펫 숨기기 / 보이기", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "종료", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &toggle, &quit])?;
    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip("쓰다미")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, ev| match ev.id().as_ref() {
            "open" => open_manager(app),
            "toggle" => {
                mutate(app, |d| d.settings.pet_hidden = !d.settings.pet_hidden);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, ev| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = ev {
                open_manager(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn main() {
    tauri::Builder::default()
        // 두 번 실행하면 새로 띄우지 않고 기존 관리 창을 연다
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| open_manager(app)))
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![
            get_state,
            save_pet,
            delete_pet,
            set_active_pet,
            save_todos,
            save_alarms,
            save_reminders,
            save_settings,
            start_timer,
            cancel_timer,
            pet_say,
            pet_poke,
            show_manager,
            get_autostart,
            set_autostart,
        ])
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let store = Store::new(&dir);
            let data = store.load();
            let first_run = !dir.join("ssudami.json").exists();
            store.save(&data);

            let pet = PetCtl::new();
            sync_pet(&pet, &data);
            app.manage(AppState { data: Mutex::new(data), cv: Condvar::new(), store, pet: pet.clone() });

            build_tray(app.handle())?;
            pet::spawn(app.handle().clone(), pet);
            scheduler::spawn(app.handle().clone());
            if first_run {
                open_manager(app.handle());
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("쓰다미 실행 실패")
        .run(|_app, ev| {
            // 관리 창을 닫아도 트레이에 남아 계속 실행
            if let RunEvent::ExitRequested { code: None, api, .. } = ev {
                api.prevent_exit();
            }
        });
}
