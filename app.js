'use strict';

/* ============================================================
   TaskFlow — logique de l'application
   ============================================================ */

const TASKS_KEY = 'taskflow.tasks.v1';
const THEME_KEY = 'taskflow.theme.v1';

const PRIORITIES = {
  high: 'Haute',
  normal: 'Normale',
  low: 'Basse',
};

const ICONS = {
  edit: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
  trash:
    '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/><path d="M10 11v5"/><path d="M14 11v5"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
};

const dom = {
  form: document.getElementById('addForm'),
  input: document.getElementById('newTask'),
  priority: document.getElementById('newPriority'),
  due: document.getElementById('newDue'),
  composer: document.querySelector('.composer'),
  list: document.getElementById('taskList'),
  empty: document.getElementById('emptyState'),
  emptyText: document.getElementById('emptyText'),
  search: document.getElementById('search'),
  chips: Array.from(document.querySelectorAll('[data-filter]')),
  counts: Array.from(document.querySelectorAll('[data-count]')),
  remaining: document.getElementById('remaining'),
  clearCompleted: document.getElementById('clearCompleted'),
  statsText: document.getElementById('statsText'),
  statsPct: document.getElementById('statsPct'),
  barFill: document.getElementById('barFill'),
  bar: document.querySelector('.bar'),
  themeToggle: document.getElementById('themeToggle'),
  toast: document.getElementById('toast'),
};

const state = {
  tasks: loadTasks(),
  filter: 'all',
  query: '',
  editingId: null,
};

let dragId = null;
let pendingUndo = null; // { task, index }
let toastTimer = null;

/* ============================================================
   Utilitaires
   ============================================================ */

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value == null || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child == null || child === false) continue;
    node.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return node;
}

function uid() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function pad(n) {
  return String(n).padStart(2, '0');
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function parseISODate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || '');
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function describeDue(value) {
  const date = parseISODate(value);
  if (!date) return { label: value, late: false, soon: false };

  const today = parseISODate(todayISO());
  const diff = Math.round((date - today) / 86_400_000);
  const sameYear = date.getFullYear() === today.getFullYear();

  let label;
  if (diff === 0) label = "Aujourd'hui";
  else if (diff === 1) label = 'Demain';
  else if (diff === -1) label = 'Hier';
  else {
    label = new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'short',
      year: sameYear ? undefined : 'numeric',
    }).format(date);
  }

  return { label, late: diff < 0, soon: diff >= 0 && diff <= 2 };
}

/* ============================================================
   Persistance
   ============================================================ */

function loadTasks() {
  try {
    const raw = localStorage.getItem(TASKS_KEY);
    if (!raw) return [];
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data
      .filter((task) => task && typeof task.id === 'string' && typeof task.title === 'string')
      .map((task) => ({
        id: task.id,
        title: String(task.title).slice(0, 200),
        done: Boolean(task.done),
        priority: Object.prototype.hasOwnProperty.call(PRIORITIES, task.priority) ? task.priority : 'normal',
        due: /^\d{4}-\d{2}-\d{2}$/.test(task.due) ? task.due : null,
        createdAt: Number(task.createdAt) || Date.now(),
      }));
  } catch (error) {
    console.warn('Impossible de lire les tâches :', error);
    return [];
  }
}

function saveTasks() {
  try {
    localStorage.setItem(TASKS_KEY, JSON.stringify(state.tasks));
  } catch (error) {
    console.warn("Impossible d'enregistrer les tâches :", error);
  }
}

/* ============================================================
   Actions
   ============================================================ */

function findTask(id) {
  return state.tasks.find((task) => task.id === id) || null;
}

function addTask(title, priority, due) {
  const task = {
    id: uid(),
    title: title.slice(0, 200),
    done: false,
    priority: Object.prototype.hasOwnProperty.call(PRIORITIES, priority) ? priority : 'normal',
    due: due || null,
    createdAt: Date.now(),
  };
  state.tasks.unshift(task);
  saveTasks();
  return task;
}

function toggleTask(id) {
  const task = findTask(id);
  if (!task) return;
  task.done = !task.done;
  saveTasks();
  render();
}

function startEdit(id) {
  state.editingId = id;
  render();
}

function cancelEdit() {
  if (state.editingId === null) return;
  state.editingId = null;
  render();
}

function commitEdit(id, value) {
  if (state.editingId !== id) return;
  const title = value.trim();
  const task = findTask(id);
  if (task && title) task.title = title.slice(0, 200);
  state.editingId = null;
  saveTasks();
  render();
}

function deleteTask(id) {
  const index = state.tasks.findIndex((task) => task.id === id);
  if (index === -1) return;

  const [task] = state.tasks.splice(index, 1);
  if (state.editingId === id) state.editingId = null;
  saveTasks();
  render();

  pendingUndo = { task, index };
  showToast(`« ${truncate(task.title, 38)} » supprimée`, 'Annuler', undoDelete);
}

function undoDelete() {
  if (!pendingUndo) return;
  const { task, index } = pendingUndo;
  state.tasks.splice(Math.min(index, state.tasks.length), 0, task);
  pendingUndo = null;
  saveTasks();
  render();
  hideToast();
}

function clearCompleted() {
  const completed = state.tasks.filter((task) => task.done).length;
  if (completed === 0) return;
  state.tasks = state.tasks.filter((task) => !task.done);
  saveTasks();
  render();
  showToast(
    `${completed} tâche${completed > 1 ? 's' : ''} terminée${completed > 1 ? 's' : ''} supprimée${completed > 1 ? 's' : ''}`
  );
}

function setFilter(filter) {
  state.filter = filter;
  render();
}

function reorderTasks(orderedIds) {
  const byId = new Map(state.tasks.map((task) => [task.id, task]));
  const reordered = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  // Conserve les tâches qui ne sont pas affichées (recherche / filtre).
  for (const task of state.tasks) {
    if (!orderedIds.includes(task.id)) reordered.push(task);
  }
  state.tasks = reordered;
  saveTasks();
}

/* ============================================================
   Rendu
   ============================================================ */

function getVisibleTasks() {
  const query = state.query;
  return state.tasks.filter((task) => {
    if (state.filter === 'active' && task.done) return false;
    if (state.filter === 'completed' && !task.done) return false;
    if (query && !task.title.toLowerCase().includes(query)) return false;
    return true;
  });
}

function renderTask(task, dragEnabled) {
  const editing = state.editingId === task.id;
  const li = el('li', {
    class: `task${task.done ? ' is-done' : ''}`,
    dataset: { id: task.id },
  });
  if (dragEnabled && !editing) li.draggable = true;

  li.append(
    el(
      'button',
      {
        class: 'check',
        type: 'button',
        'aria-label': task.done ? 'Marquer comme à faire' : 'Marquer comme terminée',
        'aria-pressed': String(task.done),
        onclick: () => toggleTask(task.id),
      },
      task.done ? '✓' : ''
    )
  );

  const body = el('div', { class: 'task-body' });

  if (editing) {
    const input = el('input', {
      class: 'edit-input',
      type: 'text',
      value: task.title,
      maxlength: '200',
      'aria-label': 'Modifier la tâche',
    });
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        commitEdit(task.id, input.value);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        cancelEdit();
      }
    });
    input.addEventListener('blur', () => {
      if (state.editingId === task.id) commitEdit(task.id, input.value);
    });
    body.append(input);
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  } else {
    body.append(el('p', { class: 'task-title', text: task.title }));

    const meta = el('div', { class: 'task-meta' });
    meta.append(
      el('span', {
        class: `badge priority-${task.priority}`,
        text: PRIORITIES[task.priority],
      })
    );

    if (task.due) {
      const due = describeDue(task.due);
      const classes = ['due'];
      if (!task.done && due.late) classes.push('is-late');
      else if (!task.done && due.soon) classes.push('is-soon');
      meta.append(
        el('span', {
          class: classes.join(' '),
          text: `Échéance : ${due.label}`,
        })
      );
    }
    body.append(meta);
  }

  li.append(body);

  const actions = el('div', { class: 'task-actions' });
  const editBtn = el('button', {
    class: 'icon-btn',
    type: 'button',
    'aria-label': 'Modifier la tâche',
    title: 'Modifier',
    onclick: () => startEdit(task.id),
  });
  editBtn.innerHTML = ICONS.edit;

  const deleteBtn = el('button', {
    class: 'icon-btn danger',
    type: 'button',
    'aria-label': 'Supprimer la tâche',
    title: 'Supprimer',
    onclick: () => deleteTask(task.id),
  });
  deleteBtn.innerHTML = ICONS.trash;

  actions.append(editBtn, deleteBtn);
  li.append(actions);

  return li;
}

function emptyMessage() {
  if (state.query) return `Aucun résultat pour « ${truncate(state.query, 30)} ».`;
  if (state.filter === 'active') return 'Bravo, plus rien à faire ici !';
  if (state.filter === 'completed') return 'Aucune tâche terminée pour le moment.';
  return 'Aucune tâche pour le moment. Ajoutez-en une ci-dessus.';
}

function render() {
  const visible = getVisibleTasks();
  const dragEnabled = state.filter === 'all' && !state.query;

  const fragment = document.createDocumentFragment();
  for (const task of visible) fragment.append(renderTask(task, dragEnabled));
  dom.list.replaceChildren(fragment);

  dom.list.hidden = visible.length === 0;
  dom.empty.hidden = visible.length > 0;
  dom.emptyText.textContent = emptyMessage();

  for (const chip of dom.chips) {
    const active = chip.dataset.filter === state.filter;
    chip.classList.toggle('is-active', active);
    chip.setAttribute('aria-pressed', String(active));
  }

  const total = state.tasks.length;
  const completed = state.tasks.filter((task) => task.done).length;
  const activeCount = total - completed;

  const countValues = { all: total, active: activeCount, completed };
  for (const node of dom.counts) {
    node.textContent = String(countValues[node.dataset.count] ?? 0);
  }

  dom.remaining.textContent = `${activeCount} tâche${activeCount > 1 ? 's' : ''} restante${activeCount > 1 ? 's' : ''}`;
  dom.clearCompleted.disabled = completed === 0;

  const percent = total === 0 ? 0 : Math.round((completed / total) * 100);
  dom.statsText.textContent =
    total === 0 ? 'Aucune tâche' : `${completed} sur ${total} terminée${completed === 1 ? '' : 's'}`;
  dom.statsPct.textContent = `${percent} %`;
  dom.barFill.style.width = `${percent}%`;
  dom.bar.setAttribute('aria-valuenow', String(percent));
}

/* ============================================================
   Toast
   ============================================================ */

function showToast(message, actionLabel, action) {
  clearTimeout(toastTimer);
  dom.toast.replaceChildren(el('span', { text: message }));

  if (actionLabel && typeof action === 'function') {
    dom.toast.append(
      el('button', {
        type: 'button',
        text: actionLabel,
        onclick: () => {
          action();
          hideToast();
        },
      })
    );
  }

  dom.toast.classList.add('is-visible');
  toastTimer = setTimeout(hideToast, actionLabel ? 6000 : 3000);
}

function hideToast() {
  clearTimeout(toastTimer);
  dom.toast.classList.remove('is-visible');
}

/* ============================================================
   Thème
   ============================================================ */

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const dark = theme === 'dark';
  dom.themeToggle.innerHTML = dark ? ICONS.sun : ICONS.moon;
  dom.themeToggle.setAttribute('aria-label', dark ? 'Activer le thème clair' : 'Activer le thème sombre');
  dom.themeToggle.title = dark ? 'Thème clair' : 'Thème sombre';
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch (error) {
    /* stockage indisponible : on ignore */
  }
}

/* ============================================================
   Événements
   ============================================================ */

dom.form.addEventListener('submit', (event) => {
  event.preventDefault();
  const title = dom.input.value.trim();

  if (!title) {
    dom.composer.classList.remove('is-invalid');
    void dom.composer.offsetWidth; // relance l'animation
    dom.composer.classList.add('is-invalid');
    dom.input.focus();
    return;
  }

  // Si la tâche ajoutée ne correspondrait pas au filtre/recherche courant,
  // on revient à la vue « Toutes » pour la rendre visible.
  if (state.filter === 'completed' || state.query) {
    state.filter = 'all';
    state.query = '';
    dom.search.value = '';
  }

  const task = addTask(title, dom.priority.value, dom.due.value || null);
  dom.input.value = '';
  dom.due.value = '';
  render();
  dom.input.focus();

  const row = dom.list.querySelector(`[data-id="${CSS.escape(task.id)}"]`);
  if (row) row.classList.add('is-new');
});

dom.composer.addEventListener('animationend', () => {
  dom.composer.classList.remove('is-invalid');
});

dom.search.addEventListener('input', () => {
  state.query = dom.search.value.trim().toLowerCase();
  render();
});

for (const chip of dom.chips) {
  chip.addEventListener('click', () => setFilter(chip.dataset.filter));
}

dom.clearCompleted.addEventListener('click', clearCompleted);

dom.themeToggle.addEventListener('click', () => {
  const current = document.documentElement.dataset.theme;
  applyTheme(current === 'dark' ? 'light' : 'dark');
});

/* --- Glisser-déposer --- */

dom.list.addEventListener('dragstart', (event) => {
  const row = event.target.closest('.task');
  if (!row || state.editingId) {
    event.preventDefault();
    return;
  }
  dragId = row.dataset.id;
  row.classList.add('dragging');
  event.dataTransfer.effectAllowed = 'move';
  try {
    event.dataTransfer.setData('text/plain', dragId);
  } catch (error) {
    /* certains navigateurs l'interdisent */
  }
});

dom.list.addEventListener('dragover', (event) => {
  if (!dragId) return;
  event.preventDefault();
  const dragging = dom.list.querySelector('.task.dragging');
  const target = event.target.closest('.task');
  if (!dragging || !target || target === dragging) return;

  const rect = target.getBoundingClientRect();
  const after = event.clientY > rect.top + rect.height / 2;
  dom.list.insertBefore(dragging, after ? target.nextSibling : target);
});

dom.list.addEventListener('drop', (event) => {
  if (dragId) event.preventDefault();
});

dom.list.addEventListener('dragend', () => {
  const dragging = dom.list.querySelector('.task.dragging');
  if (dragging) dragging.classList.remove('dragging');
  if (!dragId) return;

  const order = Array.from(dom.list.children).map((node) => node.dataset.id);
  dragId = null;
  reorderTasks(order);
  render();
});

/* --- Raccourcis clavier --- */

function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !isTypingTarget(event.target)) {
    event.preventDefault();
    dom.search.focus();
    return;
  }

  if (event.key === 'Escape') {
    if (state.editingId !== null) {
      cancelEdit();
    } else if (dom.search.value) {
      dom.search.value = '';
      state.query = '';
      render();
    }
    return;
  }

  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z' && !isTypingTarget(event.target)) {
    if (pendingUndo) {
      event.preventDefault();
      undoDelete();
    }
  }
});

/* ============================================================
   Démarrage
   ============================================================ */

applyTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
render();
