if (!window.__myExtInjected) {
  window.__myExtInjected = true;
  start();
}

const ANSWER_IDS = ["odpa", "odpb", "odpc", "odpd"];
const TOKEN_KEY = "extToken";
const SECOND_SITE = location.hostname.includes("egzamin-informatyk");
const THEME = SECOND_SITE
  ? {
      minWidth: "260px",
      fontSize: "22px",
      accent: "#FA6C65",
      defaultColor: "#FA6C65",
      activeColor: "#1E90FF",
    }
  : {
      minWidth: "220px",
      fontSize: null,
      accent: "#498C22",
      defaultColor: "#70D934",
      activeColor: "#D93434",
    };
const fetchedAnswers = new Set();
let enabled = false;

function start() {
  const style = document.createElement("style");
  style.textContent = "header h1 span { cursor: pointer; }";
  document.head.appendChild(style);

  document.addEventListener(
    "click",
    (e) => {
      if (!(e.target instanceof Element)) return;
      const span = e.target.closest("header h1 span");
      if (!span) return;
      enabled = !enabled;
      syncSpanColor(span);
      if (enabled) {
        ensureButton();
      } else {
        document
          .querySelectorAll("button[data-ext-answer]")
          .forEach((b) => b.remove());
      }
    },
    true,
  );

  const observer = new MutationObserver(() => {
    ensureButton();
    document.querySelectorAll("header h1 span").forEach(syncSpanColor);
    const answered = document.querySelector("#odpa:not(.odpowiedz)");
    const btn = document.querySelector("button[data-ext-answer]");
    if (answered && btn) btn.disabled = true;
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["class"],
  });
}

function syncSpanColor(span) {
  span.style.color = enabled ? THEME.activeColor : THEME.defaultColor;
}

function ensureButton() {
  if (!enabled) return;
  const container = document.querySelector("div#jednopytanie div");
  if (!container) return;
  if (container.querySelector("button[data-ext-answer]")) return;

  const btn = document.createElement("button");
  btn.textContent = "Pokaż Odpowiedź";
  btn.className = "btn btn-large";
  btn.style.backgroundColor = "#2f3237";
  btn.style.border = `2px solid ${THEME.accent}`;
  btn.style.color = THEME.accent;
  btn.style.minWidth = THEME.minWidth;
  if (THEME.fontSize) btn.style.fontSize = THEME.fontSize;
  btn.dataset.extAnswer = "";

  btn.addEventListener("click", async (e) => {
    e.preventDefault();
    btn.disabled = true;
    try {
      await main();
    } finally {
      btn.disabled = false;
    }
  });

  container.appendChild(btn);
}

async function main() {
  const params = getParams();
  if (!params) {
    console.error("ERROR: Could not find question parameters");
    return;
  }
  const { idp, ord } = params;
  const key = `${idp}:${ord}`;
  if (fetchedAnswers.has(key)) return;

  let token = getToken();
  if (!token) {
    console.error("ERROR: Could not find token");
    return;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    let tokenError = false;
    let found = false;

    for (let odp = 1; odp <= 4; odp++) {
      try {
        const res = await checkAnswer({ token, idp, odp, ord });
        if (res === "Tak") {
          fetchedAnswers.add(key);
          displayAnswer(odp);
          found = true;
          break;
        }
      } catch (e) {
        if (e && e.tokenError) {
          tokenError = true;
          break;
        }
        console.error(e);
      }
    }

    if (found || !tokenError) {
      if (tokenError) console.error("ERROR: Token rejected by server");
      return;
    }

    token = await refreshToken();
    if (!token) {
      console.error("ERROR: Could not refresh token");
      return;
    }
  }

  console.error("ERROR: Token rejected after refresh");
}

function getParams() {
  const scripts = document.querySelectorAll("div#jednopytanie script");
  for (const script of scripts) {
    const code = script.textContent || "";
    const m = code.match(
      /loadanswer\s*\(\s*(\d+)\s*,\s*\d+\s*,\s*["']([^"']*)["']\s*\)/i,
    );
    if (m) {
      return { idp: m[1], ord: m[2] };
    }
  }
}

function getToken() {
  const cached = localStorage.getItem(TOKEN_KEY);
  if (cached) return cached;

  const scripts = document.querySelectorAll("script");
  for (const script of scripts) {
    const m = (script.textContent || "").match(/token\s*:\s*["']([^"']+)["']/i);
    if (m) {
      localStorage.setItem(TOKEN_KEY, m[1]);
      return m[1];
    }
  }
  return null;
}

async function refreshToken() {
  localStorage.removeItem(TOKEN_KEY);
  try {
    const response = await fetch(location.href);
    if (!response.ok) throw new Error("HTTP " + response.status);
    const html = await response.text();
    const m = html.match(/token\s*:\s*["']([^"']+)["']/i);
    if (!m) return null;
    localStorage.setItem(TOKEN_KEY, m[1]);
    return m[1];
  } catch (e) {
    console.error(e);
    return null;
  }
}

function displayAnswer(i) {
  const id = ANSWER_IDS[i - 1];
  if (!id) {
    console.error("ERROR: Answer index out of bounds");
    return;
  }
  const correct = document.querySelector(`div#${id}`);
  if (!correct) {
    console.error("ERROR: Correct answer div not found");
    return;
  }
  correct.style.border = `2px solid ${THEME.accent}`;
}

async function checkAnswer({ token, idp, odp, ord }) {
  const body = new URLSearchParams({ token, idp, odp, ord });
  const response = await fetch(`${location.origin}/src/loadanswer2.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
    },
    body,
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  const text = await response.text();
  const idx = text.search(/onequestion/i);
  if (idx === -1 || /wygas/i.test(text)) {
    const err = new Error("Token rejected or unexpected response");
    err.tokenError = true;
    throw err;
  }
  return text.slice(idx + 13, idx + 16);
}
