/* =========================================
   TOOLS TOKO - MENU OPNAME
   Kartu produk mengikuti Mode Kalkulasi APK Opname.
   Sumber item: input Data Expired dengan toggle Opname aktif.
========================================= */
(function () {
    "use strict";

    const STORAGE_KEY = "toolsToko.opname.products";
    const COPIED_KEY = "toolsToko.opname.copiedCodes";
    const RACK_LIMIT = 30;
    const LONG_PRESS_MS = 650;
    const UNDO_DURATION_MS = 3000;

    const state = {
        products: readProducts(),
        copiedCodes: readCopiedCodes(),
        racks: [],
        selectedRack: "",
        query: "",
        initialized: false,
        timerSearch: null,
        toastTimer: null,
        undoTimer: null,
        pendingDeletion: null,
        pointerGesture: null,
        lastTap: null,
        scanner: null,
        scannerStart: null,
        scannerActive: false,
        scannerClosing: false,
        torchOn: false,
        barcodeBusy: false
    };

    const el = id => document.getElementById(id);

    function normalize(value) {
        return String(value ?? "").trim().toLocaleLowerCase("id-ID");
    }

    function normalizeCode(value) {
        return String(value ?? "").trim().replace(/\s+/g, "");
    }

    function readProducts() {
        try {
            const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
            return Array.isArray(data) ? data : [];
        } catch (error) {
            console.warn("Data Opname tidak dapat dibaca:", error);
            return [];
        }
    }

    function readCopiedCodes() {
        try {
            const data = JSON.parse(localStorage.getItem(COPIED_KEY) || "[]");
            return new Set(Array.isArray(data) ? data.map(String) : []);
        } catch (error) {
            console.warn("Status Hidden Copy tidak dapat dibaca:", error);
            return new Set();
        }
    }

    function saveProducts() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(state.products));
            return true;
        } catch (error) {
            console.error("Data Opname gagal disimpan:", error);
            showToast("Penyimpanan Opname gagal. Ruang browser mungkin penuh.");
            return false;
        }
    }

    function saveCopiedCodes() {
        try {
            localStorage.setItem(COPIED_KEY, JSON.stringify(Array.from(state.copiedCodes)));
            return true;
        } catch (error) {
            console.warn("Status Hidden Copy gagal disimpan:", error);
            return false;
        }
    }

    function buildRackOptions() {
        state.racks = Array.from(new Set(
            state.products
                .map(item => String(item.rak ?? "").trim())
                .filter(rack => rack && rack !== "-")
        )).sort((a, b) => a.localeCompare(b, "id-ID", {
            numeric: true,
            sensitivity: "base"
        }));
    }

    function formatNumber(value) {
        if (value === "" || value === null || value === undefined) return "-";
        const number = Number(value);
        return Number.isFinite(number)
            ? number.toLocaleString("id-ID")
            : String(value);
    }

    function getFilteredProducts() {
        const query = normalize(state.query);
        return state.products
            .slice()
            .sort((a, b) => Number(b.addedAt || 0) - Number(a.addedAt || 0))
            .filter(product => {
                const matchesRack = !state.selectedRack ||
                    normalize(product.rak) === normalize(state.selectedRack);
                const matchesQuery = !query ||
                    normalize(product.barcode).includes(query) ||
                    normalize(product.nama).includes(query);
                return matchesRack && matchesQuery;
            });
    }

    function updateCount(filtered) {
        const info = el("opnameItemInfo");
        const count = el("opnameSavedCount");
        if (info) {
            info.textContent = "Showing " + filtered.toLocaleString("id-ID") +
                " of " + state.products.length.toLocaleString("id-ID") + " item";
        }
        if (count) count.textContent = state.products.length.toLocaleString("id-ID");
    }

    function createCopyButton(code) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "mk-copy-code-button";
        button.dataset.action = "copy-code";
        button.dataset.code = code;
        button.setAttribute("aria-label", "Salin barcode " + code);
        button.title = "Salin barcode";

        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 24 24");
        svg.setAttribute("aria-hidden", "true");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute(
            "d",
            "M19 5H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2Z M16 1H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h1"
        );
        svg.appendChild(path);
        button.appendChild(svg);
        return button;
    }

    function createProductCard(product) {
        const codeValue = String(product.barcode ?? "").trim();
        const card = document.createElement("article");
        card.className = "mk-product-result mk-saved-product-card";
        card.dataset.code = codeValue;

        if (state.copiedCodes.has(codeValue)) card.classList.add("is-copied");

        const top = document.createElement("div");
        top.className = "mk-product-top";

        const codeGroup = document.createElement("div");
        codeGroup.className = "mk-product-code-group";

        const code = document.createElement("strong");
        code.className = "mk-product-code";
        code.textContent = codeValue || "-";
        codeGroup.append(code, createCopyButton(codeValue));

        const rack = document.createElement("span");
        rack.className = "mk-product-rack";
        rack.textContent = String(product.rak || "-");
        top.append(codeGroup, rack);

        const divider = document.createElement("div");
        divider.className = "mk-product-divider";

        const bottom = document.createElement("div");
        bottom.className = "mk-product-bottom";

        const name = document.createElement("span");
        name.className = "mk-product-name";
        name.textContent = String(product.nama || "-");

        const stock = document.createElement("strong");
        stock.className = "mk-product-stock";
        stock.textContent = "Stok : " + formatNumber(product.stok);
        bottom.append(name, stock);

        card.append(top, divider, bottom);
        return card;
    }

    function renderProducts() {
        const list = el("opnameSavedResults");
        if (!list) return;

        const filtered = getFilteredProducts();
        const fragment = document.createDocumentFragment();
        filtered.forEach(product => fragment.appendChild(createProductCard(product)));

        if (!filtered.length) {
            const empty = document.createElement("div");
            empty.className = "opname-empty";
            empty.textContent = state.products.length
                ? "Produk tidak ditemukan."
                : "Belum ada produk. Aktifkan toggle Opname saat menyimpan Data Expired untuk menambahkan produk di sini.";
            fragment.appendChild(empty);
        }

        list.replaceChildren(fragment);
        updateCount(filtered.length);
    }

    function addProducts(products) {
        if (!Array.isArray(products) || !products.length) return 0;

        const existing = new Map(
            state.products.map(product => [normalizeCode(product.barcode), product])
        );
        const now = Date.now();
        let added = 0;

        products.forEach(item => {
            const barcode = normalizeCode(item.barcode ?? item.kode);
            if (!barcode) return;

            const current = existing.get(barcode);
            const product = {
                barcode,
                nama: String(item.nama ?? "").trim(),
                rak: String(item.rak ?? "").trim() || "-",
                stok: item.stok ?? "",
                addedAt: current?.addedAt || now
            };

            if (current) {
                Object.assign(current, product);
            } else {
                state.products.unshift(product);
                existing.set(barcode, product);
                added++;
            }
        });

        if (!saveProducts()) return false;
        buildRackOptions();
        if (state.initialized) renderProducts();
        return added;
    }

    // Dipanggil Data Expired hanya setelah proses simpan batch berhasil.
    window.addProductsToOpname = addProducts;

    function renderRackOptions(query = "") {
        const list = el("opnameRackList");
        const input = el("opnameRackInput");
        if (!list || !input) return;

        const key = normalize(query);
        const matches = state.racks.filter(rack => !key || normalize(rack).includes(key))
            .slice(0, RACK_LIMIT);
        list.replaceChildren();

        if (!matches.length) {
            const empty = document.createElement("div");
            empty.className = "opname-rack-empty";
            empty.textContent = "Rak tidak ditemukan.";
            list.appendChild(empty);
        } else {
            matches.forEach(rack => {
                const option = document.createElement("button");
                option.type = "button";
                option.className = "opname-rack-option";
                option.setAttribute("role", "option");
                option.textContent = rack;
                option.dataset.rack = rack;
                list.appendChild(option);
            });
        }

        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
    }

    function closeRackOptions() {
        const list = el("opnameRackList");
        const input = el("opnameRackInput");
        if (list) list.hidden = true;
        if (input) input.setAttribute("aria-expanded", "false");
    }

    function showToast(message) {
        const toast = el("opnameToast");
        if (!toast) return;
        clearTimeout(state.toastTimer);
        toast.textContent = message;
        toast.hidden = false;
        state.toastTimer = setTimeout(() => { toast.hidden = true; }, 2200);
    }

    async function copyCode(button) {
        const code = String(button.dataset.code || "").trim();
        if (!code) return;

        let copied = false;
        try {
            if (navigator.clipboard && window.isSecureContext) {
                await navigator.clipboard.writeText(code);
                copied = true;
            } else {
                const textarea = document.createElement("textarea");
                textarea.value = code;
                textarea.setAttribute("readonly", "");
                textarea.style.position = "fixed";
                textarea.style.opacity = "0";
                document.body.appendChild(textarea);
                textarea.select();
                copied = document.execCommand("copy");
                textarea.remove();
            }
        } catch (error) {
            copied = false;
        }

        if (!copied) {
            showToast("Barcode tidak dapat disalin.");
            return;
        }

        if (el("opnameHiddenCopy")?.checked) {
            state.copiedCodes.add(code);
            saveCopiedCodes();
            button.closest(".mk-saved-product-card")?.classList.add("is-copied");
        }
        showToast("Barcode berhasil disalin.");
    }

    function showUndo(message) {
        const toast = el("opnameUndoToast");
        const text = el("opnameUndoMessage");
        if (!toast || !text) return;
        text.textContent = message;
        toast.hidden = false;
    }

    function hideUndo() {
        clearTimeout(state.undoTimer);
        state.undoTimer = null;
        const toast = el("opnameUndoToast");
        if (toast) toast.hidden = true;
    }

    function finalizeDeletion() {
        if (!state.pendingDeletion) return;
        const pending = state.pendingDeletion;
        state.pendingDeletion = null;
        hideUndo();
        pending.removedCodes.forEach(code => state.copiedCodes.delete(code));
        saveProducts();
        saveCopiedCodes();
    }

    function startPendingDeletion(removedProducts, message) {
        if (!removedProducts.length) return;
        if (!state.pendingDeletion) {
            state.pendingDeletion = {
                before: state.products.slice(),
                copiedBefore: new Set(state.copiedCodes),
                removedCodes: new Set()
            };
        }
        removedProducts.forEach(item => state.pendingDeletion.removedCodes.add(String(item.barcode)));
        clearTimeout(state.undoTimer);
        showUndo(message);
        state.undoTimer = setTimeout(finalizeDeletion, UNDO_DURATION_MS);
    }

    function undoDeletion() {
        if (!state.pendingDeletion) return;
        clearTimeout(state.undoTimer);
        state.products = state.pendingDeletion.before;
        state.copiedCodes = state.pendingDeletion.copiedBefore;
        state.pendingDeletion = null;
        hideUndo();
        saveProducts();
        saveCopiedCodes();
        buildRackOptions();
        renderProducts();
    }

    function deleteOne(code, card) {
        const product = state.products.find(item => String(item.barcode) === String(code));
        if (!product) return;
        startPendingDeletion([product], "1 produk dihapus.");
        state.products = state.products.filter(item => String(item.barcode) !== String(code));
        card.classList.add("is-removing");
        setTimeout(() => {
            buildRackOptions();
            renderProducts();
        }, 180);
    }

    function openClearConfirm() {
        if (!state.products.length) return;
        const modal = el("opnameConfirmModal");
        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");
        document.body.classList.add("opname-modal-open");
    }

    function closeClearConfirm() {
        const modal = el("opnameConfirmModal");
        if (!modal) return;
        modal.hidden = true;
        modal.setAttribute("aria-hidden", "true");
        document.body.classList.remove("opname-modal-open");
    }

    function clearAllProducts() {
        const removed = state.products.slice();
        if (!removed.length) return;
        startPendingDeletion(removed, "Semua data dihapus.");
        state.products = [];
        state.copiedCodes.clear();
        closeClearConfirm();
        buildRackOptions();
        renderProducts();
    }

    function handleCardPointerDown(event) {
        const card = event.target.closest(".mk-saved-product-card");
        if (!card || event.target.closest("button")) return;
        if (event.pointerType === "mouse" && event.button !== 0) return;
        if (state.pointerGesture) return;

        const gesture = {
            code: card.dataset.code,
            card,
            x: event.clientX,
            y: event.clientY,
            longPress: false,
            timer: null
        };
        state.pointerGesture = gesture;
        gesture.timer = setTimeout(() => {
            if (state.pointerGesture !== gesture) return;
            gesture.longPress = true;
            openClearConfirm();
        }, LONG_PRESS_MS);
    }

    function handlePointerMove(event) {
        const gesture = state.pointerGesture;
        if (!gesture || gesture.longPress) return;
        if (
            Math.abs(event.clientX - gesture.x) > 12 ||
            Math.abs(event.clientY - gesture.y) > 12
        ) {
            clearTimeout(gesture.timer);
            gesture.timer = null;
        }
    }

    function handlePointerUp(event) {
        const gesture = state.pointerGesture;
        if (!gesture) return;
        state.pointerGesture = null;
        clearTimeout(gesture.timer);
        if (gesture.longPress) return;

        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (dx < -65 && Math.abs(dx) > Math.abs(dy) * 1.25) {
            state.lastTap = null;
            event.preventDefault();
            deleteOne(gesture.code, gesture.card);
            return;
        }
        if (Math.abs(dx) > 12 || Math.abs(dy) > 12) {
            state.lastTap = null;
            return;
        }

        const now = Date.now();
        const previous = state.lastTap;
        const isDoubleTap = previous && previous.code === gesture.code &&
            now - previous.time <= 420 &&
            Math.hypot(event.clientX - previous.x, event.clientY - previous.y) <= 36;

        if (isDoubleTap) {
            if (state.copiedCodes.has(gesture.code)) {
                state.copiedCodes.delete(gesture.code);
                gesture.card.classList.remove("is-copied");
            } else {
                state.copiedCodes.add(gesture.code);
                gesture.card.classList.add("is-copied");
            }
            saveCopiedCodes();
            state.lastTap = null;
            return;
        }

        state.lastTap = {
            code: gesture.code,
            time: now,
            x: event.clientX,
            y: event.clientY
        };
    }

    function resetTorch() {
        state.torchOn = false;
        el("opnameTorchButton")?.classList.remove("is-active");
        el("opnameTorchButton")?.setAttribute("aria-label", "Aktifkan senter");
    }

    async function closeScanner() {
        if (state.scannerClosing) return;
        state.scannerClosing = true;
        const scanner = state.scanner;
        state.scannerActive = false;
        el("opnameScannerArea").hidden = true;
        el("opnameScannerArea").setAttribute("aria-hidden", "true");
        resetTorch();

        try {
            if (state.scannerStart) {
                try { await state.scannerStart; } catch (_) {}
            }
            if (scanner?.isScanning) {
                try { await scanner.stop(); } catch (_) {}
            }
            if (scanner) {
                try { await scanner.clear(); } catch (_) {}
            }
        } finally {
            if (state.scanner === scanner) {
                state.scanner = null;
                state.scannerStart = null;
            }
            state.scannerClosing = false;
        }
    }

    function beep() {
        try {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            const context = new AudioContextClass();
            const oscillator = context.createOscillator();
            const gain = context.createGain();
            oscillator.frequency.value = 1000;
            oscillator.type = "sine";
            gain.gain.value = 0.15;
            oscillator.connect(gain);
            gain.connect(context.destination);
            oscillator.start();
            oscillator.stop(context.currentTime + 0.15);
        } catch (_) {}
    }

    async function processScannedCode(code) {
        if (!state.scannerActive || state.barcodeBusy) return;
        state.barcodeBusy = true;
        await closeScanner();
        beep();

        const barcode = normalizeCode(code);
        const product = state.products.find(item => normalizeCode(item.barcode) === barcode);
        if (!product) {
            showToast("Produk belum terdaftar di menu Opname.");
        } else {
            el("opnameSearch").value = barcode;
            state.query = barcode;
            renderProducts();
        }
        state.barcodeBusy = false;
    }

    async function startScanner() {
        if (typeof window.Html5Qrcode !== "function") {
            showToast("Fitur scan tidak dapat dimuat. Periksa koneksi internet.");
            return;
        }
        if (state.scannerActive || state.scannerClosing) return;

        state.scannerActive = true;
        state.barcodeBusy = false;
        resetTorch();
        const area = el("opnameScannerArea");
        area.hidden = false;
        area.setAttribute("aria-hidden", "false");
        state.scanner = new Html5Qrcode("opnameReader");
        state.scannerStart = state.scanner.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: 250 },
            processScannedCode,
            function () {}
        );

        try {
            await state.scannerStart;
        } catch (error) {
            const visible = !area.hidden;
            await closeScanner();
            if (visible) showToast("Kamera tidak dapat dibuka. Periksa izin kamera.");
        }
    }

    async function toggleTorch() {
        if (!state.scanner?.isScanning) return;
        try {
            const next = !state.torchOn;
            await state.scanner.applyVideoConstraints({ advanced: [{ torch: next }] });
            state.torchOn = next;
            el("opnameTorchButton").classList.toggle("is-active", next);
            el("opnameTorchButton").setAttribute(
                "aria-label",
                next ? "Matikan senter" : "Aktifkan senter"
            );
        } catch (error) {
            showToast("Senter tidak tersedia pada perangkat ini.");
        }
    }

    function setupEvents() {
        const search = el("opnameSearch");
        const rackInput = el("opnameRackInput");
        const rackList = el("opnameRackList");
        const results = el("opnameSavedResults");

        search.addEventListener("input", () => {
            state.query = search.value;
            clearTimeout(state.timerSearch);
            state.timerSearch = setTimeout(renderProducts, 100);
        });

        rackInput.addEventListener("focus", () => renderRackOptions(rackInput.value));
        rackInput.addEventListener("input", () => {
            state.selectedRack = "";
            renderRackOptions(rackInput.value);
            renderProducts();
        });
        rackList.addEventListener("click", event => {
            const option = event.target.closest(".opname-rack-option");
            if (!option) return;
            state.selectedRack = option.dataset.rack || "";
            rackInput.value = state.selectedRack;
            closeRackOptions();
            renderProducts();
        });
        rackInput.addEventListener("keydown", event => {
            if (event.key === "Escape") closeRackOptions();
            if (event.key === "Enter" && !rackList.hidden) {
                const first = rackList.querySelector(".opname-rack-option");
                if (first) {
                    event.preventDefault();
                    first.click();
                }
            }
        });
        document.addEventListener("pointerdown", event => {
            if (!el("opnameRackField")?.contains(event.target)) closeRackOptions();
        });

        results.addEventListener("click", event => {
            const copy = event.target.closest('[data-action="copy-code"]');
            if (!copy) return;
            event.preventDefault();
            event.stopPropagation();
            copyCode(copy);
        });
        results.addEventListener("pointerdown", handleCardPointerDown);
        document.addEventListener("pointermove", handlePointerMove);
        document.addEventListener("pointerup", handlePointerUp);
        document.addEventListener("pointercancel", () => {
            if (state.pointerGesture?.timer) clearTimeout(state.pointerGesture.timer);
            state.pointerGesture = null;
        });
        results.addEventListener("contextmenu", event => {
            if (event.target.closest(".mk-saved-product-card")) event.preventDefault();
        });

        el("opnameScanButton").addEventListener("click", startScanner);
        el("opnameScannerArea").addEventListener("click", event => {
            if (event.target === el("opnameScannerArea")) closeScanner();
        });
        el("opnameTorchButton").addEventListener("click", toggleTorch);
        el("opnameCancelClear").addEventListener("click", closeClearConfirm);
        el("opnameConfirmClear").addEventListener("click", clearAllProducts);
        el("opnameConfirmModal").addEventListener("click", event => {
            if (event.target === el("opnameConfirmModal")) closeClearConfirm();
        });
        el("opnameUndoAction").addEventListener("click", undoDeletion);

        document.addEventListener("keydown", event => {
            if (event.key === "Escape") {
                if (!el("opnameScannerArea").hidden) closeScanner();
                if (!el("opnameConfirmModal").hidden) closeClearConfirm();
            }
        });
    }

    async function initOpnamePage() {
        if (!el("opnameSavedResults")) return;
        if (state.pendingDeletion) finalizeDeletion();
        state.products = readProducts();
        state.copiedCodes = readCopiedCodes();
        buildRackOptions();

        if (!state.initialized) {
            setupEvents();
            state.initialized = true;
        }
        renderProducts();
    }

    window.initOpnamePage = initOpnamePage;
})();
