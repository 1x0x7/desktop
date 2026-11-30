//! 타이머, 알람, 휴식 리마인더를 처리하는 스케줄러.
//!
//! 1초마다 확인하는 방식이 아니라, 가장 가까운 예정 시각까지 잠들었다가 깨어난다.
//! 데이터가 바뀌면 Condvar로 즉시 깨워서 다시 계산한다.
//! (절전/시계 변경에 대비해 최대 60초마다 한 번은 깨어난다.)

use crate::{store::now_ms, AppState};
use std::{thread, time::Duration};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

const MAX_SLEEP_MS: i64 = 60_000;

pub fn spawn(app: AppHandle) {
    thread::Builder::new()
        .name("scheduler".into())
        .spawn(move || run(app))
        .expect("scheduler thread");
}

fn run(app: AppHandle) {
    let state = app.state::<AppState>();
    let mut data = state.data.lock().unwrap();
    loop {
        let now = now_ms();
        let mut fired: Vec<(String, String)> = Vec::new();
        let mut changed = false;

        if let Some(t) = &data.timer {
            if t.end_at <= now {
                let body = if t.label.is_empty() { "시간이 다 됐어요! ⏰".to_string() } else { format!("{} 끝! ⏰", t.label) };
                fired.push(("타이머".into(), body));
                data.timer = None;
                changed = true;
            }
        }
        for a in data.alarms.iter_mut().filter(|a| a.enabled && a.at <= now) {
            let body = if a.label.is_empty() { "알람 시간이에요! 🔔".to_string() } else { format!("{} 🔔", a.label) };
            fired.push(("알람".into(), body));
            a.enabled = false;
            changed = true;
        }
        for r in data.reminders.iter_mut().filter(|r| r.enabled) {
            let interval = r.interval_min.max(1) as i64 * 60_000;
            if r.next_at <= 0 {
                r.next_at = now + interval;
                changed = true;
            } else if r.next_at <= now {
                fired.push((r.label.clone(), r.message.clone()));
                // 절전 후 깨어나도 한 번만 알리고 지금부터 다시 계산
                r.next_at = now + interval;
                changed = true;
            }
        }

        if changed {
            state.store.save(&data);
            let snapshot = data.clone();
            let notify = data.settings.system_notify;
            drop(data);
            let _ = app.emit("state-changed", &snapshot);
            for (title, body) in fired {
                crate::pet_say_inner(&app, &body, 8000);
                if notify {
                    let _ = app.notification().builder().title(title).body(body).show();
                }
            }
            data = state.data.lock().unwrap();
            continue;
        }

        let next = data
            .timer
            .iter()
            .map(|t| t.end_at)
            .chain(data.alarms.iter().filter(|a| a.enabled).map(|a| a.at))
            .chain(data.reminders.iter().filter(|r| r.enabled).map(|r| r.next_at))
            .min();
        let wait = next.map_or(MAX_SLEEP_MS, |n| (n - now).clamp(0, MAX_SLEEP_MS));
        data = state
            .cv
            .wait_timeout(data, Duration::from_millis(wait as u64 + 5))
            .unwrap()
            .0;
    }
}
