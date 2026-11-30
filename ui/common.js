// 펫 창과 관리 창이 함께 쓰는 도우미 (날짜 계산, 할 일 요약)
(function () {
  const pad = (n) => String(n).padStart(2, "0");

  /** 로컬 날짜를 "YYYY-MM-DD"로 */
  function dateKey(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  /** 오늘 기준 마감까지 남은 일수. 마감 없음이면 null, 지났으면 음수 */
  function daysLeft(due) {
    if (!due) return null;
    const [y, m, d] = due.split("-").map(Number);
    const target = new Date(y, m - 1, d);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.round((target - today) / 86400000);
  }

  function dueLabel(due) {
    const n = daysLeft(due);
    if (n === null) return "";
    if (n < 0) return `${-n}일 지남`;
    if (n === 0) return "오늘 마감";
    if (n === 1) return "내일 마감";
    return `D-${n}`;
  }

  /** 할 일 요약: 펫 말풍선과 관리 창 머리말에 함께 사용 */
  function todoSummary(todos) {
    const open = (todos || []).filter((t) => !t.done);
    if (!open.length) {
      return (todos || []).length ? "할 일을 전부 끝냈어요! 대단해요 🎉" : "등록된 할 일이 없어요. 여유로운 하루예요 ☕";
    }
    const overdue = open.filter((t) => (daysLeft(t.due) ?? 1) < 0);
    const today = open.filter((t) => daysLeft(t.due) === 0);
    const parts = [];
    if (overdue.length) parts.push(`마감 지난 일 ${overdue.length}개`);
    if (today.length) parts.push(`오늘 마감 ${today.length}개`);
    let msg = parts.length ? parts.join(", ") + "가 있어요!" : `남은 할 일 ${open.length}개! 천천히 해요 💪`;
    const urgent = open
      .filter((t) => t.due)
      .sort((a, b) => a.due.localeCompare(b.due))[0];
    if (urgent && parts.length) msg += `\n가장 급한 일: ${urgent.text}`;
    return msg;
  }

  function formatRemain(ms) {
    const s = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

  window.Common = { dateKey, daysLeft, dueLabel, todoSummary, formatRemain, uid, pad };
})();
