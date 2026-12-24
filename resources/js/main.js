(function () {
    'use strict';

    const H = window.DiskHogHelpers;
    const Scanner = window.DiskHogScanner;
    const UI = window.DiskHogUI;
    const CacheModule = window.DiskHogCacheModule;
    const Render = window.DiskHogRender;
    const Treemap = window.DiskHogTreemap;

    const SCAN_CONCURRENCY = 3;
    const DU_TIMEOUT_SECONDS = 60;
    const PREWARM_TIMEOUT_SECONDS = 30;
    const PREWARM_TARGETS = [
        '.cache', '.local/share/Trash', 'Downloads', '.npm', '.gradle', '.bun', '.hermes'
    ];
    const CACHE_FRESH_MS = 10 * 60 * 1000;
    const CACHE_MAX_ENTRIES = 4000;
    const CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
    const MAP_MAX_TILES = 10;
    const STORAGE_KEYS = H.STORAGE_KEYS;

    const dom = {
        changeRoot: document.getElementById('change-root'),
        rescan: document.getElementById('rescan'),
        cancelScan: document.getElementById('cancel-scan'),
        back: document.getElementById('back'),
        up: document.getElementById('up'),
        breadcrumbs: document.getElementById('breadcrumbs'),
        diskCopy: document.getElementById('disk-copy'),
        diskBarFill: document.getElementById('disk-bar-fill'),
        folderName: document.getElementById('folder-name'),
        folderSummary: document.getElementById('folder-summary'),
        viewList: document.getElementById('view-list'),
        viewMap: document.getElementById('view-map'),
        sortSize: document.getElementById('sort-size'),
        sortName: document.getElementById('sort-name'),
        trashCount: document.getElementById('trash-count'),
        basketCount: document.getElementById('basket-count'),
        viewExplore: document.getElementById('view-explore'),
        viewCleanup: document.getElementById('view-cleanup'),
        viewTrash: document.getElementById('view-trash'),
        basketList: document.getElementById('basket-list'),
        basketReceipt: document.getElementById('basket-receipt'),
        trashHistoryList: document.getElementById('trash-history-list'),
        openTrashFolder: document.getElementById('open-trash-folder'),
        clearTrashHistory: document.getElementById('clear-trash-history'),
        navButtons: document.querySelectorAll('.nav-btn'),
        selectionBar: document.getElementById('selection-bar'),
        scanProgress: document.getElementById('scan-progress'),
        scanProgressFill: document.getElementById('scan-progress-fill'),
        table: document.querySelector('.entries-table'),
        tableWrap: document.getElementById('table-wrap'),
        entriesBody: document.getElementById('entries-body'),
        entriesMap: document.getElementById('entries-map'),
        statePanel: document.getElementById('state-panel'),
        jumpBar: document.getElementById('jump-bar'),
        jumpChips: document.getElementById('jump-chips')
    };

    const state = {
        root: '',
        homePath: '',
        currentPath: '',
        entries: [],
        rowElements: new Map(),
        forceRefresh: false,
        scanId: 0,
        scanning: false,
        sortMode: 'size',
        backStack: [],
        disk: null,
        selectedPath: '',
        renderQueued: false,
        prewarmToken: 0,
        viewMode: 'map',
        basket: new Map(),
        recentTrash: [],
        appView: 'explore',
        lastClickPath: '',
        lastClickAt: 0,
        jumpToken: 0,
        mapWidth: 0,
        mapHeight: 0
    };

    function basename(path) {
        if (!path || path === '/') {
            return '/';
        }
        const trimmed = H.normalizePath(path);
        const slash = trimmed.lastIndexOf('/');
        return slash === -1 ? trimmed : trimmed.slice(slash + 1);
    }

    async function readStorage(key, fallback) {
        try {
            const raw = await Neutralino.storage.getData(key);
            if (raw === undefined || raw === null || raw === '') {
                return fallback;
            }
            return JSON.parse(raw);
        }
        catch (error) {
            return fallback;
        }
    }

    async function writeStorage(key, value) {
        try {
            await Neutralino.storage.setData(key, JSON.stringify(value));
        }
        catch (error) {
            // Storage failures should not break browsing.
        }
    }

    const sizeCache = CacheModule.createCache({
        storageKey: STORAGE_KEYS.sizeCache,
        readStorage: readStorage,
        writeStorage: writeStorage,
        freshMs: CACHE_FRESH_MS,
        maxEntries: CACHE_MAX_ENTRIES,
        maxAgeMs: CACHE_MAX_AGE_MS
    });

    async function getHomePath() {
        try {
            const path = await Neutralino.os.getPath('home');
            if (path) {
                return H.normalizePath(path);
            }
        }
        catch (error) {
            // Fall through to HOME.
        }
        try {
            const envHome = await Neutralino.os.getEnv('HOME');
            if (envHome) {
                return H.normalizePath(envHome);
            }
        }
        catch (error) {
            // Fall through to root.
        }
        return '/';
    }

    function setWindowTitle(title) {
        try {
            Promise.resolve(Neutralino.window.setTitle(title)).catch(function () {});
        }
        catch (error) {
            // Window title is cosmetic.
        }
    }

    function applySortUi() {
        const buttons = [dom.sortSize, dom.sortName];
        for (let i = 0; i < buttons.length; i += 1) {
            const button = buttons[i];
            const active = button.dataset.sort === state.sortMode;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', active ? 'true' : 'false');
        }
    }

    function setScanningUi() {
        dom.cancelScan.hidden = !state.scanning;
        document.body.classList.toggle('is-scanning', state.scanning);
    }

    function updateNavButtons() {
        dom.back.disabled = state.backStack.length === 0;
        const parent = H.parentPath(state.currentPath);
        dom.up.disabled = !state.currentPath ||
            state.currentPath === state.root ||
            parent === state.currentPath ||
            !H.isWithinRoot(state.root, parent);
    }

    function renderBreadcrumbs() {
        dom.breadcrumbs.innerHTML = '';
        if (!state.root) {
            return;
        }
        const crumbs = H.getBreadcrumbs(state.root, state.currentPath);
        for (let i = 0; i < crumbs.length; i += 1) {
            const crumb = crumbs[i];
            if (i > 0) {
                const separator = UI.createElement('span', 'crumb-sep', '›');
                separator.setAttribute('aria-hidden', 'true');
                dom.breadcrumbs.appendChild(separator);
            }
            const button = UI.createElement('button', 'crumb', crumb.name);
            button.type = 'button';
            button.title = crumb.path;
            if (i === crumbs.length - 1) {
                button.classList.add('is-current');
                button.setAttribute('aria-current', 'page');
            }
            button.addEventListener('click', function () {
                navigateTo(crumb.path);
            });
            dom.breadcrumbs.appendChild(button);
        }
    }

    function renderDisk(disk) {
        if (!disk || !Number.isFinite(disk.total) || disk.total <= 0) {
            dom.diskCopy.textContent = 'Disk space unavailable';
            dom.diskBarFill.style.width = '0%';
            dom.diskBarFill.classList.remove('is-high');
            dom.diskBarFill.parentElement.title = '';
            return;
        }
        const usedPercent = Math.min(100, Math.max(0, (disk.used / disk.total) * 100));
        dom.diskCopy.textContent =
            H.formatBytes(disk.total) + ' total · ' +
            H.formatBytes(disk.used) + ' used · ' +
            H.formatBytes(disk.free) + ' free';
        dom.diskBarFill.style.width = usedPercent.toFixed(1) + '%';
        dom.diskBarFill.classList.toggle('is-high', usedPercent >= 90);
        dom.diskBarFill.parentElement.title = usedPercent.toFixed(1) + '% of disk used';
    }

    function renderSummary() {
        const total = state.entries.length;
        const resolved = state.entries.filter(function (entry) {
            if (state.scanning) {
                return entry.state !== 'measuring' && entry.state !== 'cached';
            }
            return entry.state !== 'measuring';
        }).length;
        const totalSize = H.sizeStats(state.entries).total;
        dom.folderName.textContent = basename(state.currentPath) || '/';
        if (total === 0) {
            dom.folderSummary.textContent = '';
            dom.scanProgress.hidden = true;
            return;
        }
        if (state.scanning) {
            dom.folderSummary.textContent =
                'measuring ' + resolved + '/' + total + ' · ' +
                H.formatBytes(totalSize) + ' measured';
            dom.scanProgress.hidden = false;
            dom.scanProgressFill.style.width = Math.round((resolved / total) * 100) + '%';
        }
        else {
            dom.folderSummary.textContent = total + (total === 1 ? ' entry' : ' entries') +
                ' · ' + H.formatBytes(totalSize);
            dom.scanProgress.hidden = true;
        }
    }

    function createRow(entry) {
        const row = document.createElement('tr');
        row.className = 'entry-row';
        row.dataset.path = entry.path;

        const nameCell = document.createElement('td');
        nameCell.className = 'col-name';
        const nameWrap = document.createElement('div');
        nameWrap.className = 'name-cell';

        const iconSpan = document.createElement('span');
        iconSpan.className = 'type-icon';
        iconSpan.dataset.kind = '';
        const nameButton = document.createElement('button');
        nameButton.type = 'button';
        nameButton.className = 'entry-name';
        nameButton.textContent = entry.name;
        nameButton.title = entry.path;

        const check = document.createElement('input');
        check.type = 'checkbox';
        check.className = 'basket-check row-check';
        check.title = 'Add to basket';

        const note = document.createElement('span');
        note.className = 'entry-note';
        nameWrap.appendChild(check);
        nameWrap.appendChild(iconSpan);
        nameWrap.appendChild(nameButton);
        nameWrap.appendChild(note);
        nameCell.appendChild(nameWrap);

        const sizeCell = document.createElement('td');
        sizeCell.className = 'col-size';
        const sizeValue = document.createElement('span');
        sizeValue.className = 'size-value';
        sizeCell.appendChild(sizeValue);

        const shareCell = document.createElement('td');
        shareCell.className = 'col-share';
        const shareWrap = document.createElement('div');
        shareWrap.className = 'share-cell';
        const track = document.createElement('div');
        track.className = 'share-track';
        const fill = document.createElement('div');
        fill.className = 'share-fill';
        track.appendChild(fill);
        const shareValue = document.createElement('span');
        shareValue.className = 'share-value';
        shareWrap.appendChild(track);
        shareWrap.appendChild(shareValue);
        shareCell.appendChild(shareWrap);

        row.appendChild(nameCell);
        row.appendChild(sizeCell);
        row.appendChild(shareCell);
        return row;
    }

    function updateRow(row, entry, metrics) {
        const kind = Render.iconNameFor(entry);
        const iconSpan = row.querySelector('.type-icon');
        if (iconSpan.dataset.kind !== kind) {
            iconSpan.dataset.kind = kind;
            iconSpan.innerHTML = UI.icon(kind);
        }
        const nameButton = row.querySelector('.entry-name');
        if (nameButton.textContent !== entry.name) {
            nameButton.textContent = entry.name;
        }
        nameButton.title = entry.path;
        const check = row.querySelector('.row-check');
        check.dataset.path = entry.path;
        check.checked = state.basket.has(entry.path);
        check.setAttribute('aria-label', 'Add ' + entry.name + ' to basket');

        row.classList.toggle('is-selected', state.selectedPath === entry.path);
        row.classList.toggle('is-protected', H.isProtectedPath(entry.path));
        row.className = 'entry-row type-' + entry.type + ' state-' + entry.state +
            (state.selectedPath === entry.path ? ' is-selected' : '') +
            (H.isProtectedPath(entry.path) ? ' is-protected' : '');

        const sizeValue = row.querySelector('.size-value');
        const shareFill = row.querySelector('.share-fill');
        const shareValue = row.querySelector('.share-value');
        const note = row.querySelector('.entry-note');
        const model = Render.rowModel(entry, metrics);

        shareFill.classList.toggle('is-skeleton', model.skeleton);
        sizeValue.textContent = model.sizeText;
        sizeValue.title = model.sizeTitle || entry.error || entry.warning || '';
        shareValue.textContent = model.shareText;
        shareFill.style.width = Math.min(100, model.fillPercent).toFixed(2) + '%';
        note.innerHTML = model.note ? UI.icon(model.note) : '';
        note.title = model.noteTitle;
        note.hidden = !model.note;
    }

    function renderMap() {
        const width = dom.entriesMap.clientWidth;
        const height = dom.entriesMap.clientHeight;
        state.mapWidth = width;
        state.mapHeight = height;
        if (state.appView !== 'explore' || dom.entriesMap.hidden || !(width > 0) || !(height > 0)) {
            dom.entriesMap.innerHTML = '';
            return;
        }
        const measured = state.entries.filter(function (entry) {
            return Number.isFinite(entry.size) && entry.size > 0;
        }).sort(function (a, b) {
            return b.size - a.size;
        });
        let items = measured;
        if (measured.length > MAP_MAX_TILES) {
            const rest = measured.slice(MAP_MAX_TILES - 1);
            items = measured.slice(0, MAP_MAX_TILES - 1).concat([{
                path: '',
                name: rest.length + ' smaller',
                type: 'other',
                size: rest.reduce(function (sum, entry) { return sum + entry.size; }, 0)
            }]);
        }
        const tiles = Treemap.layout(items, width, height);
        const byPath = new Map(items.map(function (item) {
            return [item.path, item];
        }));
        dom.entriesMap.innerHTML = '';
        for (let i = 0; i < tiles.length; i += 1) {
            const tile = tiles[i];
            const item = byPath.get(tile.path);
            const isGroup = Boolean(item && !item.path);
            const interactive = Boolean(item && item.path);
            const w = Math.max(0, Math.min(tile.w - 2, width - tile.x));
            const h = Math.max(0, Math.min(tile.h - 2, height - tile.y));
            if (w < 1 || h < 1) {
                continue;
            }
            const element = document.createElement('div');
            element.className = 'map-tile type-' + (item ? item.type : 'other') +
                (interactive && item.path === state.selectedPath ? ' is-selected' : '') +
                (isGroup ? ' is-group' : '') +
                (w < 28 || h < 24 ? ' is-compact' : '');
            if (interactive) {
                element.tabIndex = 0;
                element.setAttribute('role', 'button');
                element.setAttribute('aria-label', item.name + ', ' + H.formatBytes(item.size));
                element.title = item.path;
            }
            else if (isGroup) {
                element.tabIndex = 0;
                element.setAttribute('role', 'button');
                element.setAttribute('aria-label', item.name + ' items, show in list view');
                element.title = 'Double-click to show these entries in List view';
            }
            element.style.left = tile.x + 'px';
            element.style.top = tile.y + 'px';
            element.style.width = w + 'px';
            element.style.height = h + 'px';
            element.dataset.path = tile.path;
            if (tile.w > 56 && tile.h > 30 && item) {
                element.innerHTML = '<span class="map-tile-name"></span><span class="map-tile-size"></span>';
                element.querySelector('.map-tile-name').textContent = item.name;
                element.querySelector('.map-tile-size').textContent = H.formatBytes(item.size);
                if (isGroup && tile.w > 100 && tile.h > 58) {
                    const hint = document.createElement('span');
                    hint.className = 'map-tile-hint';
                    hint.textContent = 'Double-click for list';
                    element.appendChild(hint);
                }
            }
            if (interactive && tile.w > 84 && tile.h > 42) {
                const check = document.createElement('input');
                check.type = 'checkbox';
                check.className = 'basket-check tile-check';
                check.dataset.path = item.path;
                check.checked = state.basket.has(item.path);
                check.title = 'Add to basket';
                check.setAttribute('aria-label', 'Add ' + item.name + ' to basket');
                element.classList.add('has-check');
                element.appendChild(check);
            }
            dom.entriesMap.appendChild(element);
        }
    }

    function syncMapToLayout() {
        if (state.viewMode !== 'map' || state.appView !== 'explore' || dom.entriesMap.hidden) {
            return;
        }
        const width = dom.entriesMap.clientWidth;
        const height = dom.entriesMap.clientHeight;
        if (width > 0 && height > 0 && (width !== state.mapWidth || height !== state.mapHeight)) {
            renderMap();
        }
    }

    function setViewMode(mode) {
        if (mode !== 'list' && mode !== 'map') {
            return;
        }
        state.viewMode = mode;
        const isMap = mode === 'map';
        dom.viewList.classList.toggle('is-active', !isMap);
        dom.viewMap.classList.toggle('is-active', isMap);
        dom.viewList.setAttribute('aria-pressed', String(!isMap));
        dom.viewMap.setAttribute('aria-pressed', String(isMap));
        const panelHidden = dom.statePanel.hidden;
        dom.entriesMap.hidden = !isMap || !panelHidden;
        dom.table.hidden = isMap || !panelHidden;
        dom.tableWrap.scrollTop = 0;
        dom.tableWrap.scrollLeft = 0;
        if (isMap) {
            renderMap();
        }
    }

    function renderAll() {
        renderSummary();
        renderEntries();
    }

    function renderEntries() {
        const sorted = H.sortEntries(state.entries, state.sortMode);
        const stats = H.sizeStats(state.entries);
        const maxSize = stats.max;
        const totalSize = stats.total;
        const activePaths = new Set();
        let ref = dom.entriesBody.firstChild;
        for (let i = 0; i < sorted.length; i += 1) {
            const entry = sorted[i];
            activePaths.add(entry.path);
            let row = state.rowElements.get(entry.path);
            if (!row) {
                row = createRow(entry);
                state.rowElements.set(entry.path, row);
            }
            updateRow(row, entry, {maxSize: maxSize, totalSize: totalSize});
            if (ref !== row) {
                dom.entriesBody.insertBefore(row, ref);
            }
            else {
                ref = ref.nextSibling;
            }
        }
        const stalePaths = [];
        state.rowElements.forEach(function (row, path) {
            if (!activePaths.has(path)) {
                stalePaths.push(path);
            }
        });
        for (let i = 0; i < stalePaths.length; i += 1) {
            const row = state.rowElements.get(stalePaths[i]);
            if (row && row.parentNode) {
                row.parentNode.removeChild(row);
            }
            state.rowElements.delete(stalePaths[i]);
        }
        if (state.viewMode === 'map') {
            renderMap();
        }
    }

    function requestRender() {
        if (state.renderQueued) {
            return;
        }
        state.renderQueued = true;
        const schedule = window.requestAnimationFrame || function (callback) {
            return setTimeout(callback, 16);
        };
        schedule(function () {
            state.renderQueued = false;
            renderAll();
        });
    }

    function showStatePanel(options) {
        dom.table.hidden = true;
        dom.entriesMap.hidden = true;
        dom.statePanel.hidden = false;
        dom.statePanel.className = 'state-panel state-' + options.kind;
        dom.statePanel.innerHTML = '';
        dom.statePanel.setAttribute('role', options.kind === 'error' ? 'alert' : 'status');

        const art = UI.createElement('div', 'state-art');
        if (options.kind === 'loading') {
            art.innerHTML = '<span class="spinner spinner-large" aria-hidden="true"></span>';
        }
        else if (options.kind === 'error') {
            art.innerHTML = UI.icon('warning');
        }
        else {
            art.innerHTML = UI.icon('empty');
        }
        dom.statePanel.appendChild(art);

        dom.statePanel.appendChild(UI.createElement('div', 'state-title', options.title));
        if (options.message) {
            dom.statePanel.appendChild(UI.createElement('div', 'state-message', options.message));
        }
        if (options.kind === 'error') {
            const retry = UI.createElement('button', 'btn state-retry', 'Try again');
            retry.type = 'button';
            retry.addEventListener('click', function () {
                loadDirectory(state.currentPath);
            });
            dom.statePanel.appendChild(retry);
        }
    }

    function hideStatePanel() {
        dom.statePanel.hidden = true;
        dom.statePanel.innerHTML = '';
        dom.table.hidden = state.viewMode === 'map';
        dom.entriesMap.hidden = state.viewMode !== 'map';
    }

    function entryByPath(path) {
        return state.entries.find(function (item) {
            return item.path === path;
        });
    }

    function syncBasketChecks() {
        const boxes = document.querySelectorAll('.basket-check');
        for (let i = 0; i < boxes.length; i += 1) {
            boxes[i].checked = state.basket.has(boxes[i].dataset.path);
        }
    }

    function toggleBasket(entry) {
        if (state.basket.has(entry.path)) {
            state.basket.delete(entry.path);
        }
        else {
            state.basket.set(entry.path, {
                path: entry.path, name: entry.name, size: entry.size, type: entry.type
            });
            UI.toast('Added to basket', {type: 'success'});
        }
        updateBadges();
        syncBasketChecks();
        renderBasket();
        if (state.selectedPath === entry.path) {
            renderSelection();
        }
    }

    function renderSelection() {
        if (!state.selectedPath) {
            dom.selectionBar.hidden = true;
            dom.selectionBar.innerHTML = '';
            return;
        }
        const entry = entryByPath(state.selectedPath);
        if (!entry) {
            state.selectedPath = '';
            dom.selectionBar.hidden = true;
            dom.selectionBar.innerHTML = '';
            return;
        }
        dom.selectionBar.hidden = false;
        dom.selectionBar.innerHTML = '';
        const label = UI.createElement('span', 'selection-label', 'Selected');
        const name = UI.createElement('span', 'selection-name', entry.name);
        name.title = entry.path + (entry.type === 'directory' ? ' — double-click to open' : '');
        const inBasket = state.basket.has(entry.path);
        const basketButton = UI.createElement('button', 'btn btn-small',
            inBasket ? 'Remove from basket' : 'Add to basket');
        basketButton.type = 'button';
        basketButton.addEventListener('click', function () {
            toggleBasket(entry);
        });
        const trashButton = UI.createElement('button', 'btn btn-small btn-danger', 'Move to Trash');
        trashButton.type = 'button';
        trashButton.disabled = H.isProtectedPath(entry.path);
        trashButton.title = trashButton.disabled ? 'System paths cannot be trashed' : '';
        trashButton.addEventListener('click', function () {
            trashEntry(entry);
        });
        const clearButton = UI.createElement('button', 'icon-btn icon-btn-small', '');
        clearButton.type = 'button';
        clearButton.title = 'Clear selection';
        clearButton.setAttribute('aria-label', 'Clear selection');
        clearButton.innerHTML = UI.icon('close');
        clearButton.addEventListener('click', function () {
            state.selectedPath = '';
            applySelection();
            renderSelection();
        });
        dom.selectionBar.appendChild(label);
        dom.selectionBar.appendChild(name);
        dom.selectionBar.appendChild(basketButton);
        dom.selectionBar.appendChild(trashButton);
        dom.selectionBar.appendChild(clearButton);
    }

    function updateBadges() {
        dom.basketCount.hidden = state.basket.size === 0;
        dom.basketCount.textContent = String(state.basket.size);
        dom.trashCount.hidden = state.recentTrash.length === 0;
        dom.trashCount.textContent = String(state.recentTrash.length);
    }

    function confirmTypedName(entry) {
        return new Promise(function (resolve) {
            const dialog = UI.openModal(null, {});
            if (!dialog) {
                resolve(false);
                return;
            }
            let settled = false;
            let onKey = null;
            function settle(value) {
                if (settled) {
                    return;
                }
                settled = true;
                if (onKey) {
                    document.removeEventListener('keydown', onKey);
                    onKey = null;
                }
                UI.closeModal();
                resolve(value);
            }
            dialog.innerHTML = '<div class="modal-header"><div class="modal-title">Move folder to Trash?</div></div>' +
                '<div class="modal-body"><div>This folder and everything inside it goes to the Trash. Type its name exactly to confirm.</div>' +
                '<div class="modal-path"></div>' +
                '<label>Type <strong></strong><input class="modal-input" type="text" autocomplete="off" spellcheck="false"></label>' +
                '<div class="modal-note">Nothing is deleted forever. You can restore it from the Trash.</div></div>' +
                '<div class="modal-actions"><button class="btn btn-quiet modal-cancel" type="button">Cancel</button>' +
                '<button class="btn btn-accent modal-confirm" type="button" disabled>Move to Trash</button></div>';
            dialog.querySelector('.modal-path').textContent = entry.path;
            dialog.querySelector('.modal-body strong').textContent = entry.name;
            const input = dialog.querySelector('.modal-input');
            const confirmButton = dialog.querySelector('.modal-confirm');
            input.addEventListener('input', function () {
                confirmButton.disabled = input.value !== entry.name;
            });
            input.addEventListener('keydown', function (event) {
                if (event.key === 'Enter' && !confirmButton.disabled) {
                    settle(true);
                }
            });
            dialog.querySelector('.modal-cancel').addEventListener('click', function () {
                settle(false);
            });
            confirmButton.addEventListener('click', function () {
                settle(true);
            });
            dialog.parentNode.addEventListener('mousedown', function (event) {
                if (event.target === dialog.parentNode) {
                    settle(false);
                }
            });
            onKey = function (event) {
                if (event.key === 'Escape') {
                    settle(false);
                }
            };
            document.addEventListener('keydown', onKey);
            input.focus();
        });
    }

    async function confirmNative(title, content) {
        try {
            const answer = await Neutralino.os.showMessageBox(title, content, 'YES_NO', 'QUESTION');
            return answer === 'YES';
        }
        catch (error) {
            UI.toast('Could not show confirmation: ' + Scanner.errorText(error), {type: 'error'});
            return false;
        }
    }

    function removeEntryLocally(entry) {
        state.entries = state.entries.filter(function (item) {
            return item.path !== entry.path;
        });
        const row = state.rowElements.get(entry.path);
        if (row) {
            if (row.parentNode) {
                row.parentNode.removeChild(row);
            }
            state.rowElements.delete(entry.path);
        }
        sizeCache.removeSubtree(entry.path);
        state.basket.delete(entry.path);
        if (state.selectedPath === entry.path) {
            state.selectedPath = '';
            renderSelection();
        }
        syncBasketChecks();
    }

    function recordRecentTrash(entry) {
        state.recentTrash.unshift({
            name: entry.name,
            path: entry.path,
            size: entry.size,
            type: entry.type,
            at: Date.now()
        });
        state.recentTrash = state.recentTrash.slice(0, 50);
        writeStorage(STORAGE_KEYS.recentTrash, state.recentTrash);
        updateBadges();
        renderTrashHistory();
    }

    async function trashEntry(entry) {
        if (H.isProtectedPath(entry.path)) {
            UI.toast('System paths cannot be trashed.', {type: 'error'});
            return false;
        }
        const sizeText = Number.isFinite(entry.size) ? H.formatBytes(entry.size) : 'unknown size';
        if (entry.type === 'directory') {
            const count = await Scanner.countEntries(entry.path);
            const countText = count === null ? '' : count + ' items · ';
            const ok = await confirmNative(
                'Move to Trash?',
                entry.name + '\n' + countText + sizeText + '\n\nIt goes to the Trash. Nothing is deleted forever.'
            );
            if (!ok) {
                return false;
            }
            if (!(await confirmTypedName(entry))) {
                return false;
            }
        }
        else {
            const ok = await confirmNative(
                'Move to Trash?',
                entry.name + ' (' + sizeText + ')\n\nIt goes to the Trash. Nothing is deleted forever.'
            );
            if (!ok) {
                return false;
            }
        }
        const result = await Scanner.trashItem(entry.path);
        if (!result.ok) {
            UI.toast('Could not move to Trash: ' + result.error, {type: 'error'});
            return false;
        }
        removeEntryLocally(entry);
        recordRecentTrash(entry);
        updateBadges();
        renderBasket();
        Scanner.getDiskSpace(state.currentPath).then(function (disk) {
            state.disk = disk;
            renderDisk(disk);
        });
        requestRender();
        UI.toast('Moved to Trash: ' + entry.name, {type: 'success'});
        return true;
    }

    function basketItemSize(item) {
        const live = entryByPath(item.path);
        return live && Number.isFinite(live.size) ? live.size : item.size;
    }

    function renderBasket() {
        const list = dom.basketList;
        const receipt = dom.basketReceipt;
        const items = Array.from(state.basket.values());
        list.innerHTML = '';
        if (items.length === 0) {
            list.appendChild(UI.createElement('div', 'basket-empty',
                'Basket is empty. Select an item in Explore and choose "Add to basket".'));
        }
        for (let i = 0; i < items.length; i += 1) {
            const item = items[i];
            const row = UI.createElement('div', 'trash-item');
            row.innerHTML = '<span class="type-icon"></span><div class="trash-item-main">' +
                '<span class="trash-item-name"></span><span class="trash-item-path"></span></div>' +
                '<span class="trash-item-meta"></span>';
            const icon = row.querySelector('.type-icon');
            const kind = Render.iconNameFor(item);
            icon.dataset.kind = kind;
            icon.innerHTML = UI.icon(kind);
            row.querySelector('.trash-item-name').textContent = item.name;
            row.querySelector('.trash-item-path').textContent = item.path;
            const size = basketItemSize(item);
            row.querySelector('.trash-item-meta').textContent =
                Number.isFinite(size) ? H.formatBytes(size) : '—';
            const removeButton = UI.createElement('button', 'btn btn-small btn-quiet', 'Remove');
            removeButton.type = 'button';
            removeButton.addEventListener('click', function () {
                state.basket.delete(item.path);
                updateBadges();
                syncBasketChecks();
                renderBasket();
                if (state.selectedPath === item.path) {
                    renderSelection();
                }
            });
            row.appendChild(removeButton);
            list.appendChild(row);
        }
        const total = items.reduce(function (sum, item) {
            return sum + (Number.isFinite(basketItemSize(item)) ? basketItemSize(item) : 0);
        }, 0);
        receipt.innerHTML = '<div class="receipt-title">You get back</div>' +
            '<div class="receipt-row"><span>Items</span><span></span></div>' +
            '<div class="receipt-row receipt-total"><span>Total</span><span></span></div>' +
            '<div class="receipt-note">Where it goes: the Trash. Deleted forever: nothing. ' +
            'Space returns when you empty the Trash. Undo any time by restoring from the Trash.</div>';
        receipt.querySelectorAll('.receipt-row span')[1].textContent = String(items.length);
        receipt.querySelector('.receipt-total span:last-child').textContent = H.formatBytes(total);
        const moveButton = UI.createElement('button', 'btn btn-accent', 'Move to Trash');
        moveButton.type = 'button';
        moveButton.disabled = items.length === 0;
        moveButton.textContent = items.length === 0 ? 'Move to Trash' :
            'Move ' + items.length + (items.length === 1 ? ' item' : ' items') + ' to Trash';
        moveButton.addEventListener('click', moveBasketToTrash);
        receipt.appendChild(moveButton);
    }

    async function moveBasketToTrash() {
        const items = Array.from(state.basket.values());
        let moved = 0;
        for (let i = 0; i < items.length; i += 1) {
            if (await trashEntry(items[i])) {
                moved += 1;
            }
        }
        renderBasket();
        if (moved > 0) {
            UI.toast('Moved ' + moved + ' item' + (moved === 1 ? '' : 's') + ' to Trash.', {type: 'success'});
        }
    }

    function renderTrashHistory() {
        const list = dom.trashHistoryList;
        list.innerHTML = '';
        if (state.recentTrash.length === 0) {
            list.appendChild(UI.createElement('div', 'basket-empty', 'Nothing moved yet.'));
            return;
        }
        for (let i = 0; i < state.recentTrash.length; i += 1) {
            const item = state.recentTrash[i];
            const row = UI.createElement('div', 'trash-item');
            row.innerHTML = '<span class="type-icon"></span><div class="trash-item-main">' +
                '<span class="trash-item-name"></span><span class="trash-item-path"></span>' +
                '<span class="trash-item-meta"></span></div>';
            const icon = row.querySelector('.type-icon');
            const kind = Render.iconNameFor(item);
            icon.dataset.kind = kind;
            icon.innerHTML = UI.icon(kind);
            row.querySelector('.trash-item-name').textContent = item.name;
            row.querySelector('.trash-item-path').textContent = item.path;
            const when = item.at ? new Date(item.at).toLocaleString() : '';
            row.querySelector('.trash-item-meta').textContent =
                (Number.isFinite(item.size) ? H.formatBytes(item.size) : '—') + (when ? ' · ' + when : '');
            list.appendChild(row);
        }
    }

    function setAppView(name) {
        state.appView = name;
        dom.viewExplore.hidden = name !== 'explore';
        dom.viewCleanup.hidden = name !== 'cleanup';
        dom.viewTrash.hidden = name !== 'trash';
        for (let i = 0; i < dom.navButtons.length; i += 1) {
            const button = dom.navButtons[i];
            button.classList.toggle('is-active', button.dataset.view === name);
        }
        if (name === 'explore') {
            renderSelection();
            if (state.viewMode === 'map') {
                const schedule = window.requestAnimationFrame || function (callback) {
                    return setTimeout(callback, 16);
                };
                schedule(syncMapToLayout);
            }
        }
        else {
            dom.selectionBar.hidden = true;
        }
        if (name === 'cleanup') {
            renderBasket();
        }
        if (name === 'trash') {
            renderTrashHistory();
        }
    }

    async function renderJumpChips() {
        state.jumpToken += 1;
        const token = state.jumpToken;
        const rootAtStart = state.root;
        const fragment = document.createDocumentFragment();
        let found = 0;
        for (let i = 0; i < PREWARM_TARGETS.length; i += 1) {
            if (state.jumpToken !== token || state.root !== rootAtStart) {
                return;
            }
            const path = H.joinPath(rootAtStart, PREWARM_TARGETS[i]);
            if (!(await Scanner.pathIsDirectory(path))) {
                continue;
            }
            if (state.jumpToken !== token) {
                return;
            }
            const chip = UI.createElement('button', 'chip', '');
            chip.type = 'button';
            chip.innerHTML = UI.icon('folder') + '<span class="chip-label"></span>';
            chip.querySelector('.chip-label').textContent = PREWARM_TARGETS[i];
            const cached = sizeCache.get(path);
            if (cached) {
                const sizeSpan = UI.createElement('span', 'chip-size', H.formatBytes(cached.size));
                chip.appendChild(sizeSpan);
            }
            chip.addEventListener('click', function () {
                navigateTo(path);
            });
            fragment.appendChild(chip);
            found += 1;
        }
        if (state.jumpToken !== token) {
            return;
        }
        dom.jumpChips.innerHTML = '';
        dom.jumpChips.appendChild(fragment);
        dom.jumpBar.hidden = found === 0;
        syncMapToLayout();
    }

    function applySelection() {
        state.rowElements.forEach(function (row, path) {
            row.classList.toggle('is-selected', path === state.selectedPath);
        });
        const tiles = dom.entriesMap.querySelectorAll('.map-tile');
        for (let i = 0; i < tiles.length; i += 1) {
            tiles[i].classList.toggle('is-selected', tiles[i].dataset.path === state.selectedPath);
        }
    }

    function selectEntry(entry) {
        state.selectedPath = entry.path;
        applySelection();
        renderSelection();
    }

    // Warm the cache for common jump targets while idle, so drilling in is instant.
    // Sequential, cancellable via scanId/token; never runs during a user scan.
    function schedulePrewarm(scanId) {
        state.prewarmToken += 1;
        const token = state.prewarmToken;
        const run = function () {
            runPrewarm(scanId, token);
        };
        if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(run, {timeout: 4000});
        }
        else {
            setTimeout(run, 3000);
        }
    }

    async function runPrewarm(scanId, token) {
        for (let i = 0; i < PREWARM_TARGETS.length; i += 1) {
            if (state.prewarmToken !== token || state.scanId !== scanId || state.scanning) {
                return;
            }
            const path = H.joinPath(state.root, PREWARM_TARGETS[i]);
            if (sizeCache.isFresh(path)) {
                continue;
            }
            if (!(await Scanner.pathIsDirectory(path))) {
                continue;
            }
            if (state.prewarmToken !== token || state.scanId !== scanId || state.scanning) {
                return;
            }
            const outcome = await Scanner.measureChild(
                {path: path, type: 'directory'},
                {timeoutSeconds: PREWARM_TIMEOUT_SECONDS}
            );
            if (outcome.state === 'done' && Number.isFinite(outcome.size)) {
                const measuredAt = Date.now();
                sizeCache.set(path, outcome.size, measuredAt);
                const children = outcome.children || [];
                for (let j = 0; j < children.length; j += 1) {
                    sizeCache.set(children[j].path, children[j].size, measuredAt);
                }
                sizeCache.scheduleSave();
            }
        }
    }

    async function runScan(scanId, startedAt) {
        const now = Date.now();
        const queue = state.entries.filter(function (entry) {
            if (entry.state === 'measuring') {
                return true;
            }
            return entry.state === 'cached' &&
                (state.forceRefresh || now - entry.cachedAt > CACHE_FRESH_MS);
        });
        if (queue.length === 0) {
            state.scanning = false;
            setScanningUi();
            renderAll();
            schedulePrewarm(scanId);
            return;
        }
        state.scanning = true;
        setScanningUi();
        renderAll();
        async function worker() {
            while (queue.length > 0) {
                if (state.scanId !== scanId) {
                    return;
                }
                const entry = queue.shift();
                const outcome = await Scanner.measureChild(entry, {timeoutSeconds: DU_TIMEOUT_SECONDS});
                if (state.scanId !== scanId) {
                    return;
                }
                const measuredAt = Date.now();
                entry.size = outcome.size;
                entry.state = outcome.state;
                entry.error = outcome.error;
                entry.warning = outcome.warning;
                if (entry.state === 'done' && Number.isFinite(entry.size)) {
                    entry.cachedAt = measuredAt;
                    sizeCache.set(entry.path, entry.size, measuredAt);
                    const children = outcome.children || [];
                    for (let i = 0; i < children.length; i += 1) {
                        sizeCache.set(children[i].path, children[i].size, measuredAt);
                    }
                    sizeCache.scheduleSave();
                }
                requestRender();
            }
        }
        const workers = [];
        for (let i = 0; i < SCAN_CONCURRENCY; i += 1) {
            workers.push(worker());
        }
        await Promise.all(workers);
        if (state.scanId !== scanId) {
            return;
        }
        state.scanning = false;
        setScanningUi();
        renderAll();
        const elapsed = Date.now() - startedAt;
        if (elapsed >= 10000 && !document.hasFocus()) {
            try {
                await Neutralino.os.showNotification(
                    'disk-hog',
                    'Finished measuring ' + state.entries.length + ' items in ' + basename(state.currentPath)
                );
            }
            catch (error) {
                // Notifications are optional.
            }
        }
        schedulePrewarm(scanId);
    }

    function cancelScan() {
        if (!state.scanning) {
            return;
        }
        state.scanId += 1;
        state.scanning = false;
        for (let i = 0; i < state.entries.length; i += 1) {
            const entry = state.entries[i];
            if (entry.state === 'measuring') {
                entry.state = 'cancelled';
                entry.error = '';
                entry.warning = '';
            }
            else if (entry.state === 'cached') {
                entry.state = 'done';
            }
        }
        setScanningUi();
        renderAll();
        UI.toast('Scan cancelled. Showing results measured so far.', {type: 'info'});
    }

    async function loadDirectory(path, options) {
        const settings = options || {};
        const normalizedPath = H.normalizePath(path);
        state.scanId += 1;
        const scanId = state.scanId;
        state.forceRefresh = Boolean(settings.forceRefresh);
        state.scanning = false;
        state.currentPath = normalizedPath;
        state.selectedPath = '';
        state.lastClickPath = '';
        state.entries = [];
        state.rowElements.clear();
        dom.entriesBody.innerHTML = '';
        dom.tableWrap.scrollTop = 0;
        dom.tableWrap.scrollLeft = 0;
        renderSelection();
        renderBreadcrumbs();
        updateNavButtons();
        setScanningUi();
        dom.folderName.textContent = basename(normalizedPath);
        dom.folderSummary.textContent = '';
        dom.scanProgress.hidden = true;
        dom.diskCopy.textContent = 'Checking disk space…';
        dom.diskBarFill.style.width = '0%';
        dom.diskBarFill.classList.remove('is-high');
        showStatePanel({
            kind: 'loading',
            title: 'Reading folder…',
            message: 'Listing the immediate children first.'
        });
        setWindowTitle('disk-hog — ' + normalizedPath);
        renderJumpChips();

        const listPromise = Scanner.listDirectory(normalizedPath);
        const symlinkPromise = Scanner.detectSymlinks(normalizedPath).catch(function () {
            return new Map();
        });
        const diskPromise = Scanner.getDiskSpace(normalizedPath).catch(function () {
            return null;
        });

        let entries;
        try {
            entries = await listPromise;
        }
        catch (error) {
            const disk = await diskPromise;
            if (state.scanId !== scanId) {
                return;
            }
            state.disk = disk;
            renderDisk(disk);
            dom.folderSummary.textContent = '';
            showStatePanel({
                kind: 'error',
                title: "Can't read this folder",
                message: Scanner.errorText(error)
            });
            return;
        }

        const linkMap = await symlinkPromise;
        const disk = await diskPromise;
        if (state.scanId !== scanId) {
            return;
        }
        Scanner.applySymlinks(entries, linkMap);
        sizeCache.applyTo(entries, state.forceRefresh);
        state.entries = entries;
        state.disk = disk;
        renderDisk(disk);

        if (entries.length === 0) {
            dom.folderSummary.textContent = '0 entries';
            dom.scanProgress.hidden = true;
            showStatePanel({
                kind: 'empty',
                title: 'Nothing here',
                message: 'This folder is empty.'
            });
            updateNavButtons();
            return;
        }

        hideStatePanel();
        state.scanning = entries.some(function (entry) {
            return entry.state === 'measuring';
        });
        setScanningUi();
        renderAll();
        await runScan(scanId, Date.now());
    }

    async function navigateTo(path, options) {
        const settings = options || {};
        const normalized = H.normalizePath(path);
        if (!H.isWithinRoot(state.root, normalized)) {
            UI.toast('Navigation stays inside the chosen root folder.', {type: 'error'});
            return;
        }
        if (settings.pushHistory !== false && state.currentPath && normalized !== state.currentPath) {
            state.backStack.push(state.currentPath);
        }
        await loadDirectory(normalized);
    }

    async function goBack() {
        if (state.backStack.length === 0) {
            return;
        }
        const target = state.backStack.pop();
        await loadDirectory(target);
    }

    async function goUp() {
        if (state.currentPath === state.root) {
            return;
        }
        const parent = H.parentPath(state.currentPath);
        if (parent === state.currentPath || !H.isWithinRoot(state.root, parent)) {
            return;
        }
        state.backStack.push(state.currentPath);
        await loadDirectory(parent);
    }

    async function changeRoot() {
        try {
            const selected = await Scanner.chooseFolder(
                'Choose a folder to explore',
                state.currentPath || state.root
            );
            if (!selected) {
                return;
            }
            const normalized = H.normalizePath(selected);
            if (!(await Scanner.pathIsDirectory(normalized))) {
                UI.toast('That path is not a readable folder.', {type: 'error'});
                return;
            }
            state.root = normalized;
            state.backStack = [];
            await writeStorage(STORAGE_KEYS.lastRoot, state.root);
            await loadDirectory(state.root);
        }
        catch (error) {
            UI.toast('Could not choose a folder: ' + Scanner.errorText(error), {type: 'error'});
        }
    }

    function setSortMode(mode) {
        if (mode !== 'size' && mode !== 'name') {
            return;
        }
        if (state.sortMode === mode) {
            return;
        }
        state.sortMode = mode;
        applySortUi();
        writeStorage(STORAGE_KEYS.sortMode, state.sortMode);
        renderAll();
    }

    function handleBasketCheckChange(event) {
        const check = event.target.closest('.basket-check');
        if (!check) {
            return;
        }
        const entry = entryByPath(check.dataset.path);
        if (entry) {
            toggleBasket(entry);
        }
    }

    function handleEntryActivate(event, selector) {
        if (event.target.closest('.basket-check')) {
            return;
        }
        const target = event.target.closest(selector);
        if (!target) {
            return;
        }
        const now = Date.now();
        if (target.classList.contains('is-group')) {
            const isDouble = state.lastClickPath === '#group' && now - state.lastClickAt < 500;
            state.lastClickPath = isDouble ? '' : '#group';
            state.lastClickAt = now;
            if (isDouble) {
                setViewMode('list');
            }
            return;
        }
        if (!target.dataset.path) {
            return;
        }
        const entry = entryByPath(target.dataset.path);
        if (!entry) {
            return;
        }
        const isDouble = state.lastClickPath === entry.path && now - state.lastClickAt < 500;
        state.lastClickPath = isDouble ? '' : entry.path;
        state.lastClickAt = now;
        // Deferred open instead of relying on native dblclick: tiles/rows may be
        // rebuilt between clicks (scan progress, resize, jump chips).
        if (isDouble && entry.type === 'directory') {
            navigateTo(entry.path);
            return;
        }
        selectEntry(entry);
    }

    function bindEvents() {
        dom.changeRoot.addEventListener('click', changeRoot);
        dom.rescan.addEventListener('click', function () {
            if (state.currentPath) {
                loadDirectory(state.currentPath, {forceRefresh: true});
            }
        });
        dom.cancelScan.addEventListener('click', cancelScan);
        dom.back.addEventListener('click', goBack);
        dom.up.addEventListener('click', goUp);
        dom.sortSize.addEventListener('click', function () {
            setSortMode('size');
        });
        dom.sortName.addEventListener('click', function () {
            setSortMode('name');
        });
        dom.entriesBody.addEventListener('click', function (event) {
            handleEntryActivate(event, 'tr[data-path]');
        });
        dom.entriesBody.addEventListener('change', handleBasketCheckChange);
        dom.entriesBody.addEventListener('keydown', function (event) {
            if (event.key !== 'Enter') {
                return;
            }
            const row = event.target.closest('tr[data-path]');
            if (!row) {
                return;
            }
            const entry = entryByPath(row.dataset.path);
            if (entry && entry.type === 'directory') {
                event.preventDefault();
                navigateTo(entry.path);
            }
        });
        dom.entriesMap.addEventListener('change', handleBasketCheckChange);
        let mapResizeQueued = false;
        function queueMapLayout() {
            if (mapResizeQueued) {
                return;
            }
            mapResizeQueued = true;
            const schedule = window.requestAnimationFrame || function (callback) {
                return setTimeout(callback, 16);
            };
            schedule(function () {
                mapResizeQueued = false;
                syncMapToLayout();
            });
        }
        if (typeof ResizeObserver === 'function') {
            new ResizeObserver(queueMapLayout).observe(dom.entriesMap);
        }
        window.addEventListener('resize', queueMapLayout);
        for (let i = 0; i < dom.navButtons.length; i += 1) {
            const navButton = dom.navButtons[i];
            navButton.addEventListener('click', function () {
                setAppView(navButton.dataset.view);
            });
        }
        dom.openTrashFolder.addEventListener('click', async function () {
            const result = await Scanner.openFolder(H.joinPath(state.homePath, '.local/share/Trash'));
            if (!result.ok) {
                UI.toast('Could not open Trash folder: ' + result.error, {type: 'error'});
            }
        });
        dom.clearTrashHistory.addEventListener('click', function () {
            state.recentTrash = [];
            writeStorage(STORAGE_KEYS.recentTrash, state.recentTrash);
            updateBadges();
            renderTrashHistory();
        });
        dom.viewList.addEventListener('click', function () {
            setViewMode('list');
        });
        dom.viewMap.addEventListener('click', function () {
            setViewMode('map');
        });
        dom.entriesMap.addEventListener('click', function (event) {
            handleEntryActivate(event, '.map-tile');
        });
        dom.entriesMap.addEventListener('keydown', function (event) {
            if (event.key !== 'Enter' && event.key !== ' ') {
                return;
            }
            if (event.target.closest('.basket-check')) {
                return;
            }
            const tile = event.target.closest('.map-tile');
            if (!tile) {
                return;
            }
            event.preventDefault();
            if (tile.classList.contains('is-group')) {
                setViewMode('list');
                return;
            }
            if (!tile.dataset.path) {
                return;
            }
            const entry = entryByPath(tile.dataset.path);
            if (!entry) {
                return;
            }
            if (event.key === 'Enter' && entry.type === 'directory' && state.selectedPath === entry.path) {
                navigateTo(entry.path);
            }
            else {
                selectEntry(entry);
            }
        });
        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape' && !UI.isModalOpen() && state.selectedPath) {
                state.selectedPath = '';
                applySelection();
                renderSelection();
            }
        });
    }

    async function init() {
        Neutralino.init();
        bindEvents();
        state.homePath = await getHomePath();
        await sizeCache.load();
        const savedTrash = await readStorage(STORAGE_KEYS.recentTrash, []);
        state.recentTrash = Array.isArray(savedTrash) ? savedTrash : [];
        updateBadges();
        renderTrashHistory();
        const savedSort = await readStorage(STORAGE_KEYS.sortMode, 'size');
        state.sortMode = savedSort === 'name' ? 'name' : 'size';
        applySortUi();
        const savedRoot = await readStorage(STORAGE_KEYS.lastRoot, '');
        let root = state.homePath || '/';
        if (savedRoot && typeof savedRoot === 'string' && await Scanner.pathIsDirectory(savedRoot)) {
            root = H.normalizePath(savedRoot);
        }
        state.root = root;
        if (typeof NL_OS !== 'undefined' && NL_OS !== 'Linux') {
            UI.toast('disk-hog is tuned for Linux; scanning tools may behave differently here.', {
                type: 'error',
                duration: 7000
            });
        }
        setViewMode(state.viewMode);
        await loadDirectory(root);
    }

    document.addEventListener('DOMContentLoaded', init);
})();
