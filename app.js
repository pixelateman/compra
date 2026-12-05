/* ==========================================================================
   Configuración
   ========================================================================== */
const ITEMS_STORAGE_KEY = 'shopping-list-items-v1';
const STORES_STORAGE_KEY = 'shopping-list-stores-v1';
const HISTORY_STORAGE_KEY = 'shopping-history';
const FILTER_ALL = 'all';
const MAX_AUTOCOMPLETE_RESULTS = 7;

const DEFAULT_STORES = [
  { id: 'store-supermercado', name: 'Supermercado' },
  { id: 'store-fruteria', name: 'Frutería' },
  { id: 'store-farmacia', name: 'Farmacia' },
];

/* ==========================================================================
   Utilidades
   ========================================================================== */
function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeText(text) {
  return text
    .trim()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es');
}

function cleanDisplayText(rawText) {
  return rawText.trim().replace(/\s+/g, ' ');
}

function compareBySpanishText(a, b) {
  return a.text.localeCompare(b.text, 'es', { sensitivity: 'base' });
}

function normalizeStore(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : generateId();
  const name = typeof entry.name === 'string' ? entry.name.trim() : '';
  if (!name) return null;
  return { id, name };
}

function normalizeItem(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : generateId();
  const text = typeof entry.text === 'string' ? entry.text.trim() : '';
  if (!text) return null;

  const storeIds = Array.isArray(entry.storeIds)
    ? [...new Set(entry.storeIds.filter((storeId) => typeof storeId === 'string'))]
    : [];

  return {
    id,
    text,
    checked: Boolean(entry.checked),
    storeIds,
  };
}

function normalizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = typeof entry.id === 'string' && entry.id.trim() ? entry.id : generateId();
  const text = typeof entry.text === 'string' ? cleanDisplayText(entry.text) : '';
  if (!text) return null;

  const defaultStoreIds = Array.isArray(entry.defaultStoreIds)
    ? [...new Set(entry.defaultStoreIds.filter((storeId) => typeof storeId === 'string'))]
    : [];

  return {
    id,
    text,
    defaultStoreIds,
  };
}

/* ==========================================================================
   Almacenamiento (localStorage)
   ========================================================================== */
const storage = {
  loadItems() {
    try {
      const raw = localStorage.getItem(ITEMS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeItem).filter(Boolean);
    } catch (error) {
      console.error('Error al cargar los productos de localStorage:', error);
      return [];
    }
  },

  saveItems(itemsList) {
    try {
      localStorage.setItem(ITEMS_STORAGE_KEY, JSON.stringify(itemsList));
    } catch (error) {
      console.error('Error al guardar los productos en localStorage:', error);
    }
  },

  loadStores() {
    try {
      const raw = localStorage.getItem(STORES_STORAGE_KEY);
      if (raw === null) {
        const seeded = DEFAULT_STORES.map((store) => ({ ...store }));
        this.saveStores(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeStore).filter(Boolean);
    } catch (error) {
      console.error('Error al cargar las tiendas de localStorage:', error);
      return DEFAULT_STORES.map((store) => ({ ...store }));
    }
  },

  saveStores(storesList) {
    try {
      localStorage.setItem(STORES_STORAGE_KEY, JSON.stringify(storesList));
    } catch (error) {
      console.error('Error al guardar las tiendas en localStorage:', error);
    }
  },

  loadHistory(seedItems = []) {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (raw === null) {
        const seeded = [];
        const seen = new Set();
        for (const item of seedItems) {
          const norm = normalizeText(item.text);
          if (!norm || seen.has(norm)) continue;
          seen.add(norm);
          seeded.push({
            id: generateId(),
            text: cleanDisplayText(item.text),
            defaultStoreIds: [...item.storeIds],
          });
        }
        this.saveHistory(seeded);
        return seeded;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeHistoryEntry).filter(Boolean);
    } catch (error) {
      console.error('Error al cargar el historial de localStorage:', error);
      return [];
    }
  },

  saveHistory(historyList) {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(historyList));
    } catch (error) {
      console.error('Error al guardar el historial en localStorage:', error);
    }
  },
};

/* ==========================================================================
   Estado de la aplicación
   ========================================================================== */
let stores = [];
let items = [];
let history = [];
let activeTab = 'list';
let selectedFilterStoreIds = new Set();
let selectedFormStoreIds = new Set();
let editingTarget = null;
let selectedEditStoreIds = new Set();

function getStoreById(storeId) {
  return stores.find((store) => store.id === storeId) || null;
}

function filterValidStoreIds(storeIds) {
  return [...new Set(storeIds)].filter((storeId) =>
    stores.some((store) => store.id === storeId)
  );
}

function upsertHistory(rawText, storeIds) {
  const text = cleanDisplayText(rawText);
  if (!text) return;

  const validStoreIds = filterValidStoreIds(storeIds);
  const norm = normalizeText(text);
  const existing = history.find((entry) => normalizeText(entry.text) === norm);

  if (existing) {
    existing.text = text;
    existing.defaultStoreIds = validStoreIds;
  } else {
    history.push({
      id: generateId(),
      text,
      defaultStoreIds: validStoreIds,
    });
  }

  storage.saveHistory(history);
  renderHistoryList();
}

function updateHistoryEntry(historyId, rawText, storeIds) {
  const text = cleanDisplayText(rawText);
  if (!text) {
    return { ok: false, error: 'Introduce un nombre para el producto.' };
  }

  const entry = history.find((item) => item.id === historyId);
  if (!entry) {
    return { ok: false, error: 'No se encontró el producto en el historial.' };
  }

  const norm = normalizeText(text);
  const duplicate = history.some(
    (other) => other.id !== historyId && normalizeText(other.text) === norm
  );
  if (duplicate) {
    return { ok: false, error: 'Ya existe otro producto con ese nombre en el historial.' };
  }

  entry.text = text;
  entry.defaultStoreIds = filterValidStoreIds(storeIds);
  storage.saveHistory(history);
  renderHistoryList();
  return { ok: true };
}

function deleteHistoryEntry(historyId) {
  const previousCount = history.length;
  history = history.filter((entry) => entry.id !== historyId);
  if (history.length === previousCount) return;

  storage.saveHistory(history);
  renderHistoryList();
  renderAutocomplete();
}

function addItem(rawText, storeIds) {
  const text = cleanDisplayText(rawText);
  if (!text) return;

  const validStoreIds = filterValidStoreIds(storeIds);

  items.push({
    id: generateId(),
    text,
    checked: false,
    storeIds: validStoreIds,
  });

  storage.saveItems(items);
  upsertHistory(text, validStoreIds);
  renderList();
}

function toggleItem(itemId) {
  const item = items.find((entry) => entry.id === itemId);
  if (!item) return;

  item.checked = !item.checked;
  storage.saveItems(items);
  renderList();
}

function deleteItem(itemId) {
  const previousCount = items.length;
  items = items.filter((entry) => entry.id !== itemId);
  if (items.length === previousCount) return;

  storage.saveItems(items);
  renderList();
}

function updateItem(itemId, rawText, storeIds) {
  const text = cleanDisplayText(rawText);
  if (!text) {
    return { ok: false, error: 'Introduce un nombre para el producto.' };
  }

  const item = items.find((entry) => entry.id === itemId);
  if (!item) {
    return { ok: false, error: 'No se encontró el producto.' };
  }

  const validStoreIds = filterValidStoreIds(storeIds);
  item.text = text;
  item.storeIds = validStoreIds;

  storage.saveItems(items);
  upsertHistory(text, validStoreIds);
  renderList();
  return { ok: true };
}

function clearCheckedItems() {
  const remaining = items.filter((entry) => !entry.checked);
  if (remaining.length === items.length) return;

  items = remaining;
  storage.saveItems(items);
  renderList();
}

function addStore(rawName) {
  const name = rawName.trim();
  if (!name) {
    return { ok: false, error: 'Introduce un nombre para la tienda.' };
  }

  const normalized = name.toLocaleLowerCase('es');
  const exists = stores.some(
    (store) => store.name.toLocaleLowerCase('es') === normalized
  );
  if (exists) {
    return { ok: false, error: 'Ya existe una tienda con ese nombre.' };
  }

  stores.push({
    id: generateId(),
    name,
  });

  storage.saveStores(stores);
  renderAll();
  return { ok: true };
}

function deleteStore(storeId) {
  const previousCount = stores.length;
  stores = stores.filter((store) => store.id !== storeId);
  if (stores.length === previousCount) return;

  let itemsUpdated = false;
  for (const item of items) {
    if (item.storeIds.includes(storeId)) {
      item.storeIds = item.storeIds.filter((id) => id !== storeId);
      itemsUpdated = true;
    }
  }

  let historyUpdated = false;
  for (const entry of history) {
    if (entry.defaultStoreIds.includes(storeId)) {
      entry.defaultStoreIds = entry.defaultStoreIds.filter((id) => id !== storeId);
      historyUpdated = true;
    }
  }

  selectedFormStoreIds.delete(storeId);
  selectedEditStoreIds.delete(storeId);
  selectedFilterStoreIds.delete(storeId);

  storage.saveStores(stores);
  if (itemsUpdated) {
    storage.saveItems(items);
  }
  if (historyUpdated) {
    storage.saveHistory(history);
  }

  renderAll();
}

function toggleFilterStore(filterId) {
  if (filterId === FILTER_ALL) {
    selectedFilterStoreIds.clear();
  } else if (getStoreById(filterId)) {
    if (selectedFilterStoreIds.has(filterId)) {
      selectedFilterStoreIds.delete(filterId);
    } else {
      selectedFilterStoreIds.add(filterId);
    }
  }
  renderFilterBar();
  renderList();
}

function toggleSetSelection(storeSet, storeId, onUpdate) {
  if (storeSet.has(storeId)) {
    storeSet.delete(storeId);
  } else {
    storeSet.add(storeId);
  }
  onUpdate();
}

/* ==========================================================================
   Referencias del DOM
   ========================================================================== */
const addCardEl = document.getElementById('add-card');
const addDividerEl = document.getElementById('add-divider');
const listSectionEl = document.getElementById('list-section');
const historyViewEl = document.getElementById('history-view');
const storesViewEl = document.getElementById('stores-view');
const bottomNavEl = document.querySelector('.bottom-nav');

const formEl = document.getElementById('item-form');
const autocompleteWrapperEl = document.getElementById('autocomplete-wrapper');
const inputEl = document.getElementById('item-input');
const autocompleteListEl = document.getElementById('autocomplete-list');
const formStoreSelectorEl = document.getElementById('form-store-selector');
const formStoreChipsEl = document.getElementById('form-store-chips');

const filterChipsEl = document.getElementById('store-filter-chips');
const listCountEl = document.getElementById('list-count');
const clearCheckedBtn = document.getElementById('clear-checked-btn');
const listEl = document.getElementById('shopping-list');
const emptyStateEl = document.getElementById('empty-state');

const storeFormEl = document.getElementById('store-form');
const storeInputEl = document.getElementById('store-input');
const storeFormErrorEl = document.getElementById('store-form-error');
const storesListEl = document.getElementById('stores-list');
const storesEmptyStateEl = document.getElementById('stores-empty-state');

const historySearchInputEl = document.getElementById('history-search-input');
const historyListEl = document.getElementById('history-list');
const historyEmptyStateEl = document.getElementById('history-empty-state');

const editItemDialog = document.getElementById('edit-item-dialog');
const editDialogTitleEl = document.getElementById('edit-dialog-title');
const closeEditBtn = document.getElementById('close-edit-btn');
const cancelEditBtn = document.getElementById('cancel-edit-btn');
const editItemFormEl = document.getElementById('edit-item-form');
const editItemInputEl = document.getElementById('edit-item-input');
const editItemErrorEl = document.getElementById('edit-item-error');
const editStoreSelectorEl = document.getElementById('edit-store-selector');
const editStoreChipsEl = document.getElementById('edit-store-chips');

/* ==========================================================================
   Renderizado de la interfaz
   ========================================================================== */
function renderStoreChipGroup(containerEl, selectorEl, selectedIds) {
  containerEl.innerHTML = '';

  if (stores.length === 0) {
    selectorEl.hidden = true;
    return;
  }

  selectorEl.hidden = false;
  const fragment = document.createDocumentFragment();

  for (const store of stores) {
    const isSelected = selectedIds.has(store.id);
    const button = document.createElement('button');
    button.type = 'button';
    button.className = isSelected ? 'chip chip--selected' : 'chip';
    button.dataset.storeId = store.id;
    button.setAttribute('aria-pressed', String(isSelected));
    button.textContent = store.name;
    fragment.append(button);
  }

  containerEl.append(fragment);
}

function renderFormStoreChips() {
  renderStoreChipGroup(formStoreChipsEl, formStoreSelectorEl, selectedFormStoreIds);
}

function renderEditStoreChips() {
  renderStoreChipGroup(editStoreChipsEl, editStoreSelectorEl, selectedEditStoreIds);
}

function renderFilterBar() {
  filterChipsEl.innerHTML = '';
  const fragment = document.createDocumentFragment();

  const options = [{ id: FILTER_ALL, name: 'Todas' }, ...stores];

  for (const option of options) {
    const isActive =
      option.id === FILTER_ALL
        ? selectedFilterStoreIds.size === 0
        : selectedFilterStoreIds.has(option.id);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = isActive ? 'chip chip--filter-active' : 'chip';
    button.dataset.filterId = option.id;
    button.setAttribute('aria-pressed', String(isActive));
    button.textContent = option.name;
    fragment.append(button);
  }

  filterChipsEl.append(fragment);
}

const ADD_ICON_PATHS = [
  'M12 5v14',
  'M5 12h14',
];

const EDIT_ICON_PATHS = [
  'M12 20h9',
  'M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z',
];

const DELETE_ICON_PATHS = [
  'M3 6h18',
  'M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2',
  'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
  'M10 11v6',
  'M14 11v6',
];

function createSvgIcon(paths) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'shopping-item__action-icon');

  for (const d of paths) {
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }

  return svg;
}

function createItemActionButton({ className, label, iconPaths, onClick }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `shopping-item__action ${className}`;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  button.append(createSvgIcon(iconPaths));
  return button;
}

function createStoreTagsElement(storeIds) {
  const assignedStores = storeIds
    .map((storeId) => getStoreById(storeId))
    .filter(Boolean);

  if (assignedStores.length === 0) return null;

  const tagsContainer = document.createElement('div');
  tagsContainer.className = 'shopping-item__stores';

  for (const store of assignedStores) {
    const tag = document.createElement('span');
    tag.className = 'store-tag';
    tag.textContent = store.name;
    tagsContainer.append(tag);
  }

  return tagsContainer;
}

function createItemElement(item) {
  const li = document.createElement('li');
  li.className = item.checked
    ? 'shopping-item shopping-item--checked'
    : 'shopping-item';

  const label = document.createElement('label');
  label.className = 'shopping-item__label';

  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'shopping-item__checkbox';
  checkbox.checked = item.checked;
  checkbox.dataset.id = item.id;

  const content = document.createElement('div');
  content.className = 'shopping-item__content';

  const textSpan = document.createElement('span');
  textSpan.className = 'shopping-item__text';
  textSpan.textContent = item.text;
  content.append(textSpan);

  const tagsContainer = createStoreTagsElement(item.storeIds);
  if (tagsContainer) {
    content.append(tagsContainer);
  }

  label.append(checkbox, content);

  const actions = document.createElement('div');
  actions.className = 'shopping-item__actions';

  const editBtn = createItemActionButton({
    className: 'shopping-item__edit',
    label: `Editar ${item.text}`,
    iconPaths: EDIT_ICON_PATHS,
    onClick: () => openEditModal({ type: 'item', id: item.id }),
  });

  const deleteBtn = createItemActionButton({
    className: 'shopping-item__delete',
    label: `Eliminar ${item.text}`,
    iconPaths: DELETE_ICON_PATHS,
    onClick: () => deleteItem(item.id),
  });

  actions.append(editBtn, deleteBtn);
  li.append(label, actions);
  return li;
}

function getVisibleItems() {
  const filtered =
    selectedFilterStoreIds.size === 0
      ? [...items]
      : items.filter((item) =>
          item.storeIds.some((storeId) => selectedFilterStoreIds.has(storeId))
        );

  return filtered.sort(compareBySpanishText);
}

function renderList() {
  listEl.innerHTML = '';

  const visibleItems = getVisibleItems();
  listCountEl.textContent =
    visibleItems.length === 1
      ? '1 producto'
      : `${visibleItems.length} productos`;

  clearCheckedBtn.hidden = !items.some((item) => item.checked);

  const fragment = document.createDocumentFragment();

  for (const item of visibleItems) {
    fragment.append(createItemElement(item));
  }

  listEl.append(fragment);

  if (visibleItems.length > 0) {
    emptyStateEl.hidden = true;
    return;
  }

  emptyStateEl.hidden = false;
  if (selectedFilterStoreIds.size === 0 || items.length === 0) {
    emptyStateEl.textContent = 'Tu lista está vacía. Añade tu primer producto.';
  } else if (selectedFilterStoreIds.size === 1) {
    const [onlyStoreId] = selectedFilterStoreIds;
    const store = getStoreById(onlyStoreId);
    emptyStateEl.textContent = store
      ? `No hay productos asignados a «${store.name}».`
      : 'No hay productos en esta vista.';
  } else {
    emptyStateEl.textContent =
      'No hay productos asignados a las tiendas seleccionadas.';
  }
}

function renderStoresList() {
  storesListEl.innerHTML = '';
  const fragment = document.createDocumentFragment();

  for (const store of stores) {
    const li = document.createElement('li');
    li.className = 'stores-list__item';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'stores-list__name';
    nameSpan.textContent = store.name;

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'stores-list__delete';
    deleteBtn.dataset.deleteStoreId = store.id;
    deleteBtn.setAttribute('aria-label', `Eliminar tienda ${store.name}`);
    deleteBtn.textContent = 'Eliminar';

    li.append(nameSpan, deleteBtn);
    fragment.append(li);
  }

  storesListEl.append(fragment);
  storesEmptyStateEl.hidden = stores.length > 0;
}

function filterHistoryEntries(rawQuery) {
  const query = normalizeText(rawQuery);
  const matching = query
    ? history.filter((entry) => normalizeText(entry.text).includes(query))
    : [...history];

  return matching.sort(compareBySpanishText);
}

function closeAutocomplete() {
  autocompleteListEl.innerHTML = '';
  autocompleteListEl.hidden = true;
  inputEl.setAttribute('aria-expanded', 'false');
}

function renderAutocomplete() {
  if (inputEl.value.trim().length < 1) {
    closeAutocomplete();
    return;
  }

  const matches = filterHistoryEntries(inputEl.value).slice(
    0,
    MAX_AUTOCOMPLETE_RESULTS
  );

  if (matches.length === 0) {
    closeAutocomplete();
    return;
  }

  autocompleteListEl.innerHTML = '';
  const fragment = document.createDocumentFragment();

  for (const entry of matches) {
    const li = document.createElement('li');
    li.className = 'autocomplete-item';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'autocomplete-item__btn';
    btn.setAttribute('role', 'option');
    btn.dataset.historyId = entry.id;

    const nameSpan = document.createElement('span');
    nameSpan.className = 'autocomplete-item__name';
    nameSpan.textContent = entry.text;
    btn.append(nameSpan);

    const tags = createStoreTagsElement(entry.defaultStoreIds);
    if (tags) {
      btn.append(tags);
    }

    li.append(btn);
    fragment.append(li);
  }

  autocompleteListEl.append(fragment);
  autocompleteListEl.hidden = false;
  inputEl.setAttribute('aria-expanded', 'true');
}

function renderHistoryList() {
  historyListEl.innerHTML = '';

  const filtered = filterHistoryEntries(historySearchInputEl.value);

  const fragment = document.createDocumentFragment();

  for (const entry of filtered) {
    const li = document.createElement('li');
    li.className = 'history-list__item';

    const info = document.createElement('div');
    info.className = 'history-list__info';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'history-list__name';
    nameSpan.textContent = entry.text;
    info.append(nameSpan);

    const tags = createStoreTagsElement(entry.defaultStoreIds);
    if (tags) {
      info.append(tags);
    }

    const actions = document.createElement('div');
    actions.className = 'history-list__actions';

    const addBtn = createItemActionButton({
      className: 'history-list__add',
      label: `Añadir ${entry.text} a la lista`,
      iconPaths: ADD_ICON_PATHS,
      onClick: () => {
        addItem(entry.text, entry.defaultStoreIds);
        addBtn.classList.add('history-list__add--done');
        setTimeout(() => addBtn.classList.remove('history-list__add--done'), 500);
      },
    });

    const editBtn = createItemActionButton({
      className: 'shopping-item__edit',
      label: `Editar ${entry.text} en el historial`,
      iconPaths: EDIT_ICON_PATHS,
      onClick: () => openEditModal({ type: 'history', id: entry.id }),
    });

    const deleteBtn = createItemActionButton({
      className: 'shopping-item__delete',
      label: `Eliminar ${entry.text} del historial`,
      iconPaths: DELETE_ICON_PATHS,
      onClick: () => deleteHistoryEntry(entry.id),
    });

    actions.append(addBtn, editBtn, deleteBtn);
    li.append(info, actions);
    fragment.append(li);
  }

  historyListEl.append(fragment);

  if (filtered.length > 0) {
    historyEmptyStateEl.hidden = true;
    return;
  }

  historyEmptyStateEl.hidden = false;
  historyEmptyStateEl.textContent =
    history.length === 0
      ? 'Todavía no hay productos en el historial.'
      : 'No hay productos que coincidan con la búsqueda.';
}

function renderActiveTab() {
  const showAdd = activeTab === 'add';
  const showList = activeTab === 'list' || activeTab === 'add';

  addCardEl.hidden = !showAdd;
  addDividerEl.hidden = !showAdd;
  listSectionEl.hidden = !showList;
  historyViewEl.hidden = activeTab !== 'history';
  storesViewEl.hidden = activeTab !== 'stores';

  const tabButtons = bottomNavEl.querySelectorAll('button[data-tab]');
  for (const button of tabButtons) {
    const isActive = button.dataset.tab === activeTab;
    button.classList.toggle('bottom-nav__item--active', isActive);
    if (isActive) {
      button.setAttribute('aria-current', 'page');
    } else {
      button.removeAttribute('aria-current');
    }
  }
}

function setActiveTab(tabName) {
  if (!['list', 'add', 'history', 'stores'].includes(tabName)) return;
  if (activeTab === tabName) return;

  activeTab = tabName;
  closeAutocomplete();
  clearFormError(storeFormErrorEl);
  renderActiveTab();
  window.scrollTo(0, 0);
}

function renderAll() {
  renderFormStoreChips();
  renderFilterBar();
  renderList();
  renderStoresList();
  renderHistoryList();
  renderActiveTab();
}

/* ==========================================================================
   Eventos
   ========================================================================== */
function handleFormSubmit(event) {
  event.preventDefault();
  addItem(inputEl.value, selectedFormStoreIds);
  inputEl.value = '';
  selectedFormStoreIds.clear();
  renderFormStoreChips();
  closeAutocomplete();
  inputEl.focus();
}

function selectAutocompleteOption(historyId) {
  const entry = history.find((item) => item.id === historyId);
  if (!entry) return;

  inputEl.value = entry.text;
  selectedFormStoreIds = new Set(filterValidStoreIds(entry.defaultStoreIds));
  renderFormStoreChips();
  closeAutocomplete();
  inputEl.focus();
}

function handleAutocompleteMouseDown(event) {
  if (event.target.closest('button[data-history-id]')) {
    event.preventDefault();
  }
}

function handleAutocompleteClick(event) {
  const optionBtn = event.target.closest('button[data-history-id]');
  if (!optionBtn) return;

  selectAutocompleteOption(optionBtn.dataset.historyId);
}

function handleDocumentClick(event) {
  if (!autocompleteWrapperEl.contains(event.target)) {
    closeAutocomplete();
  }
}

function handleInputKeydown(event) {
  if (event.key === 'Escape' && !autocompleteListEl.hidden) {
    event.stopPropagation();
    closeAutocomplete();
  }
}

function handleFormStoreClick(event) {
  const chip = event.target.closest('button[data-store-id]');
  if (!chip) return;

  const { storeId } = chip.dataset;
  if (storeId) {
    toggleSetSelection(selectedFormStoreIds, storeId, renderFormStoreChips);
  }
}

function handleEditStoreClick(event) {
  const chip = event.target.closest('button[data-store-id]');
  if (!chip) return;

  const { storeId } = chip.dataset;
  if (storeId) {
    toggleSetSelection(selectedEditStoreIds, storeId, renderEditStoreChips);
  }
}

function handleClearCheckedClick() {
  if (!items.some((item) => item.checked)) return;
  if (!window.confirm('¿Eliminar todos los productos tachados?')) return;
  clearCheckedItems();
}

function handleFilterClick(event) {
  const chip = event.target.closest('button[data-filter-id]');
  if (!chip) return;

  const { filterId } = chip.dataset;
  if (filterId) {
    toggleFilterStore(filterId);
  }
}

function handleListChange(event) {
  const target = event.target;
  if (!target.matches('.shopping-item__checkbox')) return;

  const { id } = target.dataset;
  if (id) {
    toggleItem(id);
  }
}

function clearFormError(errorEl) {
  errorEl.textContent = '';
  errorEl.hidden = true;
}

function handleTabClick(event) {
  const tabBtn = event.target.closest('button[data-tab]');
  if (!tabBtn) return;

  const { tab } = tabBtn.dataset;
  if (tab) {
    setActiveTab(tab);
  }
}

function openEditModal(target) {
  let currentText = '';
  let currentStoreIds = [];

  if (target.type === 'item') {
    const item = items.find((entry) => entry.id === target.id);
    if (!item) return;
    currentText = item.text;
    currentStoreIds = item.storeIds;
    editDialogTitleEl.textContent = 'Editar producto';
  } else if (target.type === 'history') {
    const entry = history.find((item) => item.id === target.id);
    if (!entry) return;
    currentText = entry.text;
    currentStoreIds = entry.defaultStoreIds;
    editDialogTitleEl.textContent = 'Editar del historial';
  } else {
    return;
  }

  editingTarget = target;
  selectedEditStoreIds = new Set(filterValidStoreIds(currentStoreIds));

  clearFormError(editItemErrorEl);
  editItemInputEl.value = currentText;
  renderEditStoreChips();
  editItemDialog.showModal();
  editItemInputEl.focus();
}

function closeEditModal() {
  editingTarget = null;
  selectedEditStoreIds.clear();
  editItemDialog.close();
}

function handleDialogBackdropClick(event) {
  if (event.target === editItemDialog) {
    closeEditModal();
  }
}

function handleEditFormSubmit(event) {
  event.preventDefault();
  if (!editingTarget) return;

  const result =
    editingTarget.type === 'history'
      ? updateHistoryEntry(
          editingTarget.id,
          editItemInputEl.value,
          selectedEditStoreIds
        )
      : updateItem(
          editingTarget.id,
          editItemInputEl.value,
          selectedEditStoreIds
        );

  if (!result.ok) {
    editItemErrorEl.textContent = result.error;
    editItemErrorEl.hidden = false;
    editItemInputEl.focus();
    return;
  }

  closeEditModal();
}

function handleStoreFormSubmit(event) {
  event.preventDefault();
  const result = addStore(storeInputEl.value);

  if (!result.ok) {
    storeFormErrorEl.textContent = result.error;
    storeFormErrorEl.hidden = false;
    storeInputEl.focus();
    return;
  }

  clearFormError(storeFormErrorEl);
  storeInputEl.value = '';
  storeInputEl.focus();
}

function handleStoresListClick(event) {
  const deleteBtn = event.target.closest('button[data-delete-store-id]');
  if (!deleteBtn) return;

  const { deleteStoreId } = deleteBtn.dataset;
  if (deleteStoreId) {
    deleteStore(deleteStoreId);
  }
}

/* ==========================================================================
   Registro del Service Worker (PWA)
   ========================================================================== */
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .catch((error) => {
        console.error('Error al registrar el Service Worker:', error);
      });
  });
}

/* ==========================================================================
   Inicialización
   ========================================================================== */
function init() {
  stores = storage.loadStores();
  items = storage.loadItems();
  history = storage.loadHistory(items);
  renderAll();

  bottomNavEl.addEventListener('click', handleTabClick);

  formEl.addEventListener('submit', handleFormSubmit);
  inputEl.addEventListener('input', renderAutocomplete);
  inputEl.addEventListener('focus', renderAutocomplete);
  inputEl.addEventListener('keydown', handleInputKeydown);
  autocompleteListEl.addEventListener('mousedown', handleAutocompleteMouseDown);
  autocompleteListEl.addEventListener('click', handleAutocompleteClick);
  document.addEventListener('click', handleDocumentClick);
  formStoreChipsEl.addEventListener('click', handleFormStoreClick);
  filterChipsEl.addEventListener('click', handleFilterClick);
  clearCheckedBtn.addEventListener('click', handleClearCheckedClick);
  listEl.addEventListener('change', handleListChange);

  storeFormEl.addEventListener('submit', handleStoreFormSubmit);
  storeInputEl.addEventListener('input', () => clearFormError(storeFormErrorEl));
  storesListEl.addEventListener('click', handleStoresListClick);

  historySearchInputEl.addEventListener('input', renderHistoryList);

  closeEditBtn.addEventListener('click', closeEditModal);
  cancelEditBtn.addEventListener('click', closeEditModal);
  editItemDialog.addEventListener('click', handleDialogBackdropClick);
  editItemDialog.addEventListener('cancel', closeEditModal);
  editStoreChipsEl.addEventListener('click', handleEditStoreClick);
  editItemFormEl.addEventListener('submit', handleEditFormSubmit);
  editItemInputEl.addEventListener('input', () => clearFormError(editItemErrorEl));

  registerServiceWorker();
}

init();
