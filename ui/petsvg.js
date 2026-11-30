// 펫 외형을 SVG로 그린다. 이미지 파일 없이 설정값만으로 그려서 가볍고, 옵션을 쉽게 늘릴 수 있다.
// 새 외형 옵션을 추가하려면 PET_OPTIONS 에 항목을 넣고 아래 그리기 함수에 분기를 추가하면 된다.
(function () {
  const PET_OPTIONS = {
    shape: [
      ["round", "동글이"], ["cat", "고양이"], ["bunny", "토끼"], ["ghost", "유령"], ["slime", "젤리"],
    ],
    eyes: [
      ["dot", "똘망"], ["happy", "웃음"], ["sparkle", "반짝"], ["sleepy", "졸림"],
    ],
    accessory: [
      ["none", "없음"], ["leaf", "새싹"], ["ribbon", "리본"], ["hat", "모자"], ["glasses", "안경"], ["crown", "왕관"],
    ],
    colors: ["#ffe2aa", "#ffffff", "#ffc8d8", "#c9e8ff", "#cdeebc", "#e2d3ff", "#ffd6a8", "#bfbfbf", "#5d5d6b"],
    accents: ["#ffa0a0", "#ff8fb8", "#ffb36b", "#a0c4ff", "#b0e57c"],
  };

  const DEFAULT_LOOK = { shape: "round", color: "#ffe2aa", accent: "#ffa0a0", eyes: "dot", accessory: "leaf" };

  // 모양별 기준 위치: 눈 높이(eye), 머리 꼭대기(top)
  const GEO = {
    round: { eye: 60, top: 33 }, cat: { eye: 60, top: 33 }, bunny: { eye: 62, top: 37 },
    ghost: { eye: 54, top: 23 }, slime: { eye: 66, top: 36 },
  };

  function shade(hex, amt) {
    const n = parseInt(String(hex).replace("#", ""), 16);
    if (Number.isNaN(n)) return "#6b4b3a";
    const c = (v) => Math.max(0, Math.min(255, Math.round(v * (1 - amt))));
    const r = c((n >> 16) & 255), g = c((n >> 8) & 255), b = c(n & 255);
    return "#" + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
  }

  function body(shape, fill, line, accent) {
    const st = `fill="${fill}" stroke="${line}" stroke-width="3" stroke-linejoin="round"`;
    switch (shape) {
      case "cat":
        return `<path d="M20 50 L26 16 L46 36 Z M80 50 L74 16 L54 36 Z" ${st}/>
          <path d="M27 24 L29 36 L37 33 Z M73 24 L71 36 L63 33 Z" fill="${accent}" opacity=".6"/>
          <ellipse cx="50" cy="63" rx="36" ry="29" ${st}/>`;
      case "bunny":
        return `<ellipse cx="38" cy="24" rx="8" ry="21" ${st}/><ellipse cx="62" cy="24" rx="8" ry="21" ${st}/>
          <ellipse cx="38" cy="26" rx="3.5" ry="13" fill="${accent}" opacity=".6"/>
          <ellipse cx="62" cy="26" rx="3.5" ry="13" fill="${accent}" opacity=".6"/>
          <ellipse cx="50" cy="65" rx="34" ry="27" ${st}/>`;
      case "ghost":
        return `<path d="M18 90 V56 A32 32 0 0 1 82 56 V90 L74 84 L66 90 L58 84 L50 90 L42 84 L34 90 L26 84 Z" ${st}/>`;
      case "slime":
        return `<path d="M10 92 Q8 52 50 38 Q92 52 90 92 Z" ${st}/>
          <path d="M48 38 Q44 28 52 22 Q51 31 56 38" ${st}/>`;
      default:
        return `<ellipse cx="50" cy="63" rx="37" ry="30" ${st}/>`;
    }
  }

  function eyes(kind, y, ink) {
    const L = 38, R = 62;
    switch (kind) {
      case "happy":
        return [L, R].map((x) => `<path d="M${x - 5} ${y + 1} Q${x} ${y - 6} ${x + 5} ${y + 1}" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`).join("");
      case "sparkle":
        return [L, R].map((x) => `<circle cx="${x}" cy="${y}" r="5.5" fill="${ink}"/><circle cx="${x - 2}" cy="${y - 2.2}" r="2" fill="#fff"/><circle cx="${x + 2}" cy="${y + 2}" r="1" fill="#fff"/>`).join("");
      case "sleepy":
        return [L, R].map((x) => `<path d="M${x - 5} ${y} H${x + 5}" stroke="${ink}" stroke-width="3" stroke-linecap="round"/><path d="M${x - 4} ${y} Q${x} ${y + 4} ${x + 4} ${y}" fill="${ink}"/>`).join("");
      default:
        return [L, R].map((x) => `<circle cx="${x}" cy="${y}" r="4.2" fill="${ink}"/><circle cx="${x - 1.4}" cy="${y - 1.5}" r="1.4" fill="#fff"/>`).join("");
    }
  }

  function accessory(kind, top, line) {
    switch (kind) {
      case "leaf":
        return `<path d="M50 ${top} Q50 ${top - 8} 52 ${top - 12}" stroke="#4f8f3a" stroke-width="2.5" fill="none" stroke-linecap="round"/>
          <path d="M52 ${top - 12} Q62 ${top - 20} 68 ${top - 12} Q60 ${top - 6} 52 ${top - 12} Z" fill="#7cc35b" stroke="#4f8f3a" stroke-width="2"/>`;
      case "ribbon":
        return `<g transform="translate(68 ${top + 4}) rotate(18)"><path d="M0 0 L-11 -7 L-11 7 Z M0 0 L11 -7 L11 7 Z" fill="#ff6f91" stroke="${line}" stroke-width="1.6" stroke-linejoin="round"/><circle r="3.2" fill="#ff8fab" stroke="${line}" stroke-width="1.6"/></g>`;
      case "hat":
        return `<g transform="translate(50 ${top + 2})"><rect x="-20" y="-3" width="40" height="5" rx="2.5" fill="#3d3d4a"/><rect x="-12" y="-19" width="24" height="17" rx="3" fill="#3d3d4a"/><rect x="-12" y="-7" width="24" height="4" fill="#e85d75"/></g>`;
      case "crown":
        return `<path d="M36 ${top + 2} L38 ${top - 12} L44 ${top - 4} L50 ${top - 15} L56 ${top - 4} L62 ${top - 12} L64 ${top + 2} Z" fill="#ffd34d" stroke="#c9961a" stroke-width="2" stroke-linejoin="round"/>`;
      default:
        return "";
    }
  }

  function glasses(y) {
    return `<g fill="none" stroke="#33333d" stroke-width="2.2"><circle cx="38" cy="${y}" r="8.5"/><circle cx="62" cy="${y}" r="8.5"/><path d="M46.5 ${y} H53.5"/></g>`;
  }

  /** look 설정으로 SVG 문자열을 만든다. */
  function petSvg(look) {
    const l = Object.assign({}, DEFAULT_LOOK, look || {});
    const g = GEO[l.shape] || GEO.round;
    const line = shade(l.color, 0.45);
    const ink = "#3a2a24";
    const y = g.eye;
    return `<svg class="pet-svg" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <ellipse class="pet-shadow" cx="50" cy="95" rx="28" ry="3.5" fill="#000" opacity=".12"/>
      <g class="pet-body">
        ${body(l.shape, l.color, line, l.accent)}
        <ellipse cx="27" cy="${y + 8}" rx="6" ry="3.4" fill="${l.accent}" opacity=".6"/>
        <ellipse cx="73" cy="${y + 8}" rx="6" ry="3.4" fill="${l.accent}" opacity=".6"/>
        <g class="eyes-open">${eyes(l.eyes, y, ink)}</g>
        <g class="eyes-closed">${[38, 62].map((x) => `<path d="M${x - 5} ${y} Q${x} ${y + 4} ${x + 5} ${y}" fill="none" stroke="${ink}" stroke-width="2.6" stroke-linecap="round"/>`).join("")}</g>
        <path d="M45 ${y + 8} Q47.5 ${y + 11} 50 ${y + 8} Q52.5 ${y + 11} 55 ${y + 8}" fill="none" stroke="${ink}" stroke-width="2.2" stroke-linecap="round"/>
        ${l.accessory === "glasses" ? glasses(y) : accessory(l.accessory, g.top, line)}
      </g>
    </svg>`;
  }

  window.PetArt = { PET_OPTIONS, DEFAULT_LOOK, petSvg };
})();
