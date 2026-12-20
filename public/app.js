const state = {
  student: null,      // { id, name }
  courses: [],        // every course, with a live "enrolled" count
  mine: [],           // courses this student is enrolled in
  maxCredits: 18,
  query: "",
  hideFull: false,
};

const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const $ = (selector) => document.querySelector(selector);

/* ---------- Helpers ---------- */

// Build DOM nodes without innerHTML, so names and titles are always escaped.
function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (value !== false && value != null) node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...kids.flat().filter((k) => k != null && k !== false));
  return node;
}

async function api(path, options = {}) {
  const res = await fetch("/api" + path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

let toastTimer;
function toast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.className = "toast show" + (isError ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 4500);
}

const timeLabel = (c) => `${c.days.join(", ")} ${c.start}–${c.end}`;

/* ---------- Data loading ---------- */

async function loadCourses() {
  const data = await api("/courses");
  state.courses = data.courses;
  state.maxCredits = data.max_credits;
}

async function loadMine() {
  if (!state.student) {
    state.mine = [];
    return;
  }
  const data = await api(`/students/${encodeURIComponent(state.student.id)}/enrolments`);
  state.mine = data.enrolments;
}

async function refresh() {
  try {
    await Promise.all([loadCourses(), loadMine()]);
  } catch (err) {
    toast(err.message, true);
  }
  render();
}

/* ---------- Actions ---------- */

async function runAction(button, request) {
  if (!state.student) {
    toast("Sign in first to enrol.", true);
    $("#student-id")?.focus();
    return;
  }
  button.disabled = true;
  try {
    const result = await request();
    toast(result.message);
  } catch (err) {
    toast(err.message, true);
  }
  await refresh();
}

const enrol = (course, button) =>
  runAction(button, () =>
    api("/enrolments", {
      method: "POST",
      body: JSON.stringify({ student_id: state.student.id, course_id: course.id }),
    })
  );

const drop = (course, button) =>
  runAction(button, () =>
    api(`/enrolments/${encodeURIComponent(state.student.id)}/${course.id}`, { method: "DELETE" })
  );

async function signIn(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const body = {
    student_id: form.elements.student_id.value,
    name: form.elements.name.value,
  };
  try {
    const data = await api("/login", { method: "POST", body: JSON.stringify(body) });
    state.student = data.student;
    localStorage.setItem("student", JSON.stringify(data.student));
    toast(`Signed in as ${data.student.name}.`);
    await refresh();
  } catch (err) {
    toast(err.message, true);
  }
}

function signOut() {
  state.student = null;
  state.mine = [];
  localStorage.removeItem("student");
  render();
}

/* ---------- Rendering ---------- */

function render() {
  renderCatalog();
  renderPanel();
}

function renderCatalog() {
  const query = state.query.trim().toLowerCase();
  const mineIds = new Set(state.mine.map((c) => c.id));

  const rows = state.courses.filter((c) => {
    const matches = `${c.code} ${c.title} ${c.instructor}`.toLowerCase().includes(query);
    const isFull = c.enrolled >= c.capacity;
    const hidden = state.hideFull && isFull && !mineIds.has(c.id);
    return matches && !hidden;
  });

  $("#course-list").replaceChildren(...rows.map((c) => courseRow(c, mineIds.has(c.id))));
  $("#empty").hidden = rows.length > 0;
}

function courseRow(course, isEnrolled) {
  const left = course.capacity - course.enrolled;
  const status = left <= 0 ? "full" : left <= 5 ? "low" : "open";
  const note = left <= 0 ? "Full" : left === 1 ? "1 seat left" : `${left} seats left`;

  const seats = h(
    "div",
    { class: `seats ${status}`, role: "img", "aria-label": `${left} of ${course.capacity} seats left` },
    Array.from({ length: course.capacity }, (_, i) => {
      if (i >= course.enrolled) return h("span");
      // Your own seat is the last filled square, drawn darker.
      return h("span", { class: isEnrolled && i === course.enrolled - 1 ? "on mine" : "on" });
    })
  );

  let button;
  if (isEnrolled) {
    button = h("button", { class: "btn secondary", "aria-label": `Drop ${course.code}`, onclick: (e) => drop(course, e.currentTarget) }, "Drop");
  } else if (left <= 0) {
    button = h("button", { class: "btn", disabled: true, "aria-label": `${course.code} is full` }, "Full");
  } else {
    button = h("button", { class: "btn", "aria-label": `Enrol in ${course.code}`, onclick: (e) => enrol(course, e.currentTarget) }, "Enrol");
  }

  return h(
    "li",
    { class: "course" + (isEnrolled ? " is-enrolled" : "") },
    h(
      "div",
      {},
      h("div", { class: "course-head" }, h("span", { class: "code" }, course.code), h("span", { class: "credits" }, `${course.credits} credits`)),
      h("h3", {}, course.title),
      h("p", { class: "meta" }, course.instructor),
      h("p", { class: "meta" }, `${timeLabel(course)}, ${course.room}`)
    ),
    h("div", {}, seats, h("p", { class: `seat-note ${status}` }, note)),
    button
  );
}

function renderPanel() {
  const panel = $("#panel");
  if (!state.student) {
    panel.replaceChildren(signInForm());
    return;
  }

  const credits = state.mine.reduce((sum, c) => sum + c.credits, 0);
  const percent = Math.min(100, (credits / state.maxCredits) * 100);

  const sorted = [...state.mine].sort(
    (a, b) =>
      DAY_ORDER.indexOf(a.days[0]) - DAY_ORDER.indexOf(b.days[0]) || a.start.localeCompare(b.start)
  );

  const list = sorted.length
    ? h(
        "ul",
        { class: "mine-list" },
        sorted.map((c) =>
          h(
            "li",
            {},
            h("div", {}, h("p", { class: "t" }, `${c.code} ${c.title}`), h("p", { class: "s" }, timeLabel(c))),
            h("button", { class: "btn secondary small", "aria-label": `Drop ${c.code}`, onclick: (e) => drop(c, e.currentTarget) }, "Drop")
          )
        )
      )
    : h("p", { class: "panel-empty" }, "No courses yet. Choose one from the list to get started.");

  panel.replaceChildren(
    h("h2", {}, "Your enrolment"),
    h("p", { class: "who" }, `${state.student.name} (${state.student.id})`),
    h(
      "div",
      { class: "credit-meter" },
      h("p", {}, h("span", {}, "Credits"), h("strong", {}, `${credits} of ${state.maxCredits}`)),
      h("div", { class: "bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": state.maxCredits, "aria-valuenow": credits, "aria-label": "Credits enrolled" }, h("div", { style: `width:${percent}%` }))
    ),
    list,
    h("p", { class: "panel-actions" }, h("button", { class: "btn link", onclick: signOut }, "Sign out"))
  );
}

function signInForm() {
  return h(
    "form",
    { onsubmit: signIn },
    h("h2", {}, "Sign in to enrol"),
    h("p", { class: "hint" }, "First time here? Enter your details and we’ll create your record."),
    h("label", { class: "field" }, h("span", {}, "Student ID"), h("input", { id: "student-id", name: "student_id", type: "text", required: true, minlength: 4, maxlength: 12, autocomplete: "username", placeholder: "For example, S2041" })),
    h("label", { class: "field" }, h("span", {}, "Full name"), h("input", { name: "name", type: "text", required: true, maxlength: 80, autocomplete: "name" })),
    h("button", { class: "btn", type: "submit" }, "Sign in")
  );
}

/* ---------- Start ---------- */

$("#search").addEventListener("input", (e) => {
  state.query = e.target.value;
  renderCatalog();
});
$("#hide-full").addEventListener("change", (e) => {
  state.hideFull = e.target.checked;
  renderCatalog();
});

(async function init() {
  try {
    const saved = JSON.parse(localStorage.getItem("student") || "null");
    if (saved?.id && saved?.name) {
      const data = await api("/login", {
        method: "POST",
        body: JSON.stringify({ student_id: saved.id, name: saved.name }),
      });
      state.student = data.student;
    }
  } catch {
    localStorage.removeItem("student");
  }
  await refresh();
})();
