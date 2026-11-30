# 쓰다미

바탕화면을 돌아다니는 데스크탑 펫 + 일상관리 도우미 (Windows)

## 기능

- **보관함**: 펫을 여러 마리 만들어 보관하고, 모양(동글이/고양이/토끼/유령/젤리), 몸 색, 볼 색, 눈, 꾸미기를 바꿀 수 있어요. **산책 보내기**를 누른 펫이 화면 아래쪽(작업 표시줄 위)을 돌아다녀요.
- **펫 반응**: 걷기, 쉬기, 앉기를 오가고, 15분 동안 건드리지 않으면 잠들어요.
  - 한 번 클릭: 오늘 할 일 요약을 말풍선으로 알려줌
  - 두 번 클릭: 관리 창 열기
- **할 일**: 마감일을 정할 수 있고, 마감 지남 / 오늘 / 예정 / 마감 없음 / 완료로 묶어서 보여줘요. 매일 정한 시각(기본 9시)과 켤 때 펫이 오늘 할 일을 요약해 줘요.
- **타이머**, **알람**(정한 시각에 한 번)
- **휴식 알림**: 물 마시기, 스트레칭, 눈 쉬기를 정한 간격마다 알려줘요.
- 알림은 펫 말풍선과 Windows 알림으로 함께 와요. 창을 닫아도 트레이에서 계속 실행되고, 자동 실행도 설정할 수 있어요.

## 설치

GitHub의 **Actions → Windows 빌드** 실행 결과에서 `ssudami-windows` 파일을 내려받아 설치 파일(`쓰다미_x.x.x_x64-setup.exe`)을 실행하면 돼요.

### 직접 빌드

[Rust](https://rustup.rs), [Node.js](https://nodejs.org), Visual Studio C++ 빌드 도구가 필요해요.

```bash
npm install
npm run dev     # 개발 실행
npm run build   # 설치 파일 만들기 (src-tauri/target/release/bundle/nsis)
```

## 구조

```
ui/                  화면 (빌드 도구 없는 순수 HTML/CSS/JS)
  pet.*              펫 창: 그리기, 말풍선, 클릭 반응
  manager.*          관리 창: 보관함, 할 일, 타이머·알람, 휴식 알림, 설정
  petsvg.js          펫 외형을 SVG로 그림 (외형 옵션은 여기서 추가)
  common.js          날짜 계산, 할 일 요약
src-tauri/src/
  main.rs            창, 트레이, 명령
  pet.rs             펫 이동 엔진
  scheduler.rs       타이머·알람·휴식 알림
  store.rs           데이터 저장 (%APPDATA%\com.ssudami.desktoppet\ssudami.json)
```

### 가볍게 돌아가도록 한 것

- Electron 대신 Tauri를 써서 Windows에 내장된 WebView2를 사용해요 (설치 파일 수 MB, 메모리 사용이 적음).
- 화면 전체를 덮는 투명 창 대신 펫 크기만 한 작은 창을 움직여요. 말풍선이 뜰 때만 창을 잠깐 키워요.
- 펫이 걸을 때만 약 30fps로 위치를 갱신하고, 쉬거나 잘 때는 다음 동작까지 스레드가 잠들어요.
- 알람 스케줄러는 1초마다 확인하지 않고 다음 예정 시각까지 잠들어요.
- 관리 창은 닫으면 완전히 해제되고, 필요할 때만 다시 만들어요. 타이머 남은 시간도 그 탭이 보일 때만 갱신해요.
- 애니메이션은 CSS transform만 써서 GPU가 처리해요.

### 놀이 기능 확장 (예정: 타자 반응, 밥, 교감, 끌어당기기)

- `src-tauri/src/pet.rs`의 `Mode`에 새 상태(예: `Eat`, `Happy`, `Dragged`)를 추가하고 `PetCtl::update`로 바꾸면 돼요.
- `store.rs`의 `PetStats`(애정도 `affection`, 포만감 `fullness`)가 펫마다 이미 저장되고 있어요.
- `ui/pet.js`의 `Interactions.register(name, { onClick, onMode })`로 클릭/상태 반응을 붙일 수 있어요.
- `ui/pet.css`에 `#stage[data-mode="eat"]` 같은 애니메이션을 추가하면 돼요.
