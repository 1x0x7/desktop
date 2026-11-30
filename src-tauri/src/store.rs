//! 앱 데이터(보관함, 할 일, 알람, 타이머, 리마인더, 설정)와 JSON 저장.
//!
//! 펫의 외형 정보(모양, 색, 눈, 액세서리 등)는 화면 쪽(ui/petsvg.js)이 정의하고
//! 여기서는 `look`에 그대로 보관만 한다. 외형 옵션을 늘려도 Rust 코드는 바뀌지 않는다.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// 놀이 기능(밥, 교감 등)용으로 미리 잡아 둔 수치. 지금은 저장만 된다.
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct PetStats {
    pub affection: u32,
    pub fullness: u32,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Pet {
    pub id: String,
    pub name: String,
    /// 외형 설정. 키 목록은 ui/petsvg.js 의 PET_OPTIONS 참고.
    pub look: Map<String, Value>,
    pub stats: PetStats,
    pub created_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Todo {
    pub id: String,
    pub text: String,
    pub done: bool,
    /// 마감일 "YYYY-MM-DD" (선택)
    pub due: Option<String>,
    pub created_at: i64,
}

/// 한 번 울리는 알람. `at`은 화면 쪽에서 계산한 절대 시각(ms).
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Alarm {
    pub id: String,
    pub label: String,
    pub at: i64,
    pub enabled: bool,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Timer {
    pub label: String,
    pub duration_s: u32,
    pub end_at: i64,
}

/// 일정 간격으로 반복되는 휴식 알림 (물 마시기, 스트레칭 등)
#[derive(Serialize, Deserialize, Clone, Default, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Reminder {
    pub id: String,
    pub label: String,
    pub message: String,
    pub interval_min: u32,
    pub enabled: bool,
    pub next_at: i64,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    /// 걷는 속도 (논리 픽셀/초)
    pub speed: f64,
    /// 펫 크기 배율
    pub scale: f64,
    /// 시스템 알림(토스트)도 함께 띄울지
    pub system_notify: bool,
    /// 매일 이 시각(시)에 오늘 할 일 요약을 말해 줌. -1이면 끔
    pub summary_hour: i32,
    /// 사용자가 펫을 숨겼는지
    pub pet_hidden: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { speed: 60.0, scale: 1.0, system_notify: true, summary_hour: 9, pet_hidden: false }
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(default, rename_all = "camelCase")]
pub struct AppData {
    pub version: u32,
    pub pets: Vec<Pet>,
    pub active_pet: Option<String>,
    pub todos: Vec<Todo>,
    pub alarms: Vec<Alarm>,
    pub timer: Option<Timer>,
    pub reminders: Vec<Reminder>,
    pub settings: Settings,
}

impl Default for AppData {
    fn default() -> Self {
        let mut look = Map::new();
        look.insert("shape".into(), "round".into());
        look.insert("color".into(), "#ffe2aa".into());
        look.insert("accent".into(), "#ffa0a0".into());
        look.insert("eyes".into(), "dot".into());
        look.insert("accessory".into(), "leaf".into());
        let first = Pet {
            id: "pet-default".into(),
            name: "쓰다미".into(),
            look,
            stats: PetStats::default(),
            created_at: now_ms(),
        };
        let reminder = |id: &str, label: &str, message: &str, min: u32| Reminder {
            id: id.into(),
            label: label.into(),
            message: message.into(),
            interval_min: min,
            enabled: false,
            next_at: 0,
        };
        Self {
            version: 1,
            active_pet: Some(first.id.clone()),
            pets: vec![first],
            todos: vec![],
            alarms: vec![],
            timer: None,
            reminders: vec![
                reminder("water", "물 마시기", "물 한 잔 마실 시간이에요 💧", 60),
                reminder("stretch", "스트레칭", "잠깐 일어나서 기지개 켜요 🙆", 50),
                reminder("eyes", "눈 쉬기", "20초 동안 먼 곳을 바라봐요 👀", 20),
            ],
            settings: Settings::default(),
        }
    }
}

impl AppData {
    pub fn active_pet(&self) -> Option<&Pet> {
        let id = self.active_pet.as_ref()?;
        self.pets.iter().find(|p| &p.id == id)
    }
}

pub struct Store {
    path: PathBuf,
}

impl Store {
    pub fn new(dir: &Path) -> Self {
        let _ = fs::create_dir_all(dir);
        Self { path: dir.join("ssudami.json") }
    }

    pub fn load(&self) -> AppData {
        fs::read(&self.path)
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }

    /// 임시 파일에 쓴 뒤 교체해서, 저장 중 꺼져도 데이터가 깨지지 않게 한다.
    pub fn save(&self, data: &AppData) {
        let Ok(bytes) = serde_json::to_vec_pretty(data) else { return };
        let tmp = self.path.with_extension("json.tmp");
        if fs::write(&tmp, bytes).is_ok() {
            let _ = fs::rename(&tmp, &self.path);
        }
    }
}
