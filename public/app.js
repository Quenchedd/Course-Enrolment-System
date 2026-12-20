const state = { student: null, courses: [], mine: [], maxCredits: 18, query: "", hideFull: false };
const DAY_ORDER = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const $ = (s) => document.querySelector(s);
const timeLabel = (c) => `${c.days.join(", ")} ${c.start}–${c.end}`;
const json = (o) => JSON.stringify(o);

// Build DOM nodes without innerHTML so text is always escaped.
function h(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...kids.flat().filter((k) => k != null && k !== false));
  return node;
}

async function api(path, options = {}) {
  const res = await fetch("/api" + path, { headers: { "Content-Type": "application/json" }, ...options });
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

async function refresh() {
  try {
    const [c, m] = await Promise.all([
      api("/courses"),
      state.student ? api(`/students/${encodeURIComponent(state.student.id)}/enrolments`) : { enrolments: [] },
    ]);
    Object.assign(state, { courses: c.courses, maxCredits: c.max_credits, mine: m.enrolments });
  } catch (err) {
    toast(err.message, true);
  }
  render();
}

async function runAction(button, request) {
  if (!state.student) return toast("Sign in first to enrol.", true), $("#student-id")?.focus();
  button.disabled = true;
  try {
    toast((await request()).message);
  } catch (err) {
    toast(err.message, true);
  }
  await refresh();
}

const enrol = (c, b) =>
  runAction(b, () => api("/enrolments", { method: "POST", body: json({ student_id: state.student.id, course_id: c.id }) }));
const drop = (c, b) =>
  runAction(b, () => api(`/enrolments/${encodeURIComponent(state.student.id)}/${c.id}`, { method: "DELETE" }));

async function signIn(e) {
  e.preventDefault();
  const f = e.currentTarget.elements;
  try {
    const { student } = await api("/login", { method: "POST", body: json({ student_id: f.student_id.value, name: f.name.value }) });
    state.student = student;
    localStorage.setItem("student", json(student));
    toast(`Signed in as ${student.name}.`);
    await refresh();
  } catch (err) {
    toast(err.message, true);
  }
}

function signOut() {
  Object.assign(state, { student: null, mine: [] });
  localStorage.removeItem("student");
  render();
}

const render = () => (renderCatalog(), renderPanel());

function renderCatalog() {
  const q = state.query.trim().toLowerCase();
  const mineIds = new Set(state.mine.map((c) => c.id));
  const rows = state.courses.filter(
    (c) =>
      `${c.code} ${c.title} ${c.instructor}`.toLowerCase().includes(q) &&
      !(state.hideFull && c.enrolled >= c.capacity && !mineIds.has(c.id))
  );
  $("#course-list").replaceChildren(...rows.map((c) => courseRow(c, mineIds.has(c.id))));
  $("#empty").hidden = rows.length > 0;
}

function courseRow(c, isEnrolled) {
  const left = c.capacity - c.enrolled;
  const status = left <= 0 ? "full" : left <= 5 ? "low" : "open";
  const note = left <= 0 ? "Full" : left === 1 ? "1 seat left" : `${left} seats left`;
  const seats = h(
    "div",
    { class: `seats ${status}`, role: "img", "aria-label": `${left} of ${c.capacity} seats left` },
    Array.from({ length: c.capacity }, (_, i) =>
      i >= c.enrolled ? h("span") : h("span", { class: isEnrolled && i === c.enrolled - 1 ? "on mine" : "on" })
    )
  );
  const button = isEnrolled
    ? h("button", { class: "btn secondary", "aria-label": `Drop ${c.code}`, onclick: (e) => drop(c, e.currentTarget) }, "Drop")
    : h("button", { class: "btn", disabled: left <= 0, "aria-label": left <= 0 ? `${c.code} is full` : `Enrol in ${c.code}`, onclick: (e) => enrol(c, e.currentTarget) }, left <= 0 ? "Full" : "Enrol");

  return h(
    "li",
    { class: "course" + (isEnrolled ? " is-enrolled" : "") },
    h("div", {},
      h("div", { class: "course-head" }, h("span", { class: "code" }, c.code), h("span", { class: "credits" }, `${c.credits} credits`)),
      h("h3", {}, c.title),
      h("p", { class: "meta" }, c.instructor),
      h("p", { class: "meta" }, `${timeLabel(c)}, ${c.room}`)),
    h("div", {}, seats, h("p", { class: `seat-note ${status}` }, note)),
    button
  );
}

function renderPanel() {
  const { student, mine, maxCredits } = state;
  if (!student) return $("#panel").replaceChildren(signInForm());

  const credits = mine.reduce((sum, c) => sum + c.credits, 0);
  const sorted = [...mine].sort((a, b) => DAY_ORDER.indexOf(a.days[0]) - DAY_ORDER.indexOf(b.days[0]) || a.start.localeCompare(b.start));
  const list = sorted.length
    ? h("ul", { class: "mine-list" }, sorted.map((c) =>
        h("li", {},
          h("div", {}, h("p", { class: "t" }, `${c.code} ${c.title}`), h("p", { class: "s" }, timeLabel(c))),
          h("button", { class: "btn secondary small", "aria-label": `Drop ${c.code}`, onclick: (e) => drop(c, e.currentTarget) }, "Drop"))))
    : h("p", { class: "panel-empty" }, "No courses yet. Choose one from the list to get started.");

  $("#panel").replaceChildren(
    h("h2", {}, "Your enrolment"),
    h("p", { class: "who" }, `${student.name} (${student.id})`),
    h("div", { class: "credit-meter" },
      h("p", {}, h("span", {}, "Credits"), h("strong", {}, `${credits} of ${maxCredits}`)),
      h("div", { class: "bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": maxCredits, "aria-valuenow": credits, "aria-label": "Credits enrolled" },
        h("div", { style: `width:${Math.min(100, (credits / maxCredits) * 100)}%` }))),
    list,
    h("p", { class: "panel-actions" }, h("button", { class: "btn link", onclick: signOut }, "Sign out"))
  );
}

const field = (label, attrs) => h("label", { class: "field" }, h("span", {}, label), h("input", { type: "text", required: true, ...attrs }));

const signInForm = () =>
  h("form", { onsubmit: signIn },
    h("h2", {}, "Sign in to enrol"),
    h("p", { class: "hint" }, "First time here? Enter your details and we’ll create your record."),
    field("Student ID", { id: "student-id", name: "student_id", minlength: 4, maxlength: 12, autocomplete: "username", placeholder: "For example, S2041" }),
    field("Full name", { name: "name", maxlength: 80, autocomplete: "name" }),
    h("button", { class: "btn", type: "submit" }, "Sign in"));

$("#search").addEventListener("input", (e) => ((state.query = e.target.value), renderCatalog()));
$("#hide-full").addEventListener("change", (e) => ((state.hideFull = e.target.checked), renderCatalog()));

(async () => {
  try {
    const saved = JSON.parse(localStorage.getItem("student") || "null");
    if (saved?.id && saved?.name) state.student = (await api("/login", { method: "POST", body: json({ student_id: saved.id, name: saved.name }) })).student;
  } catch {
    localStorage.removeItem("student");
  }
  await refresh();
})();