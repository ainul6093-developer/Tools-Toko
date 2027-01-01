/* =========================================
   TOOLS TOKO - DATA EXPIRED
   Autocomplete berindeks + rak dari Stok Toko
   Input multi-baris dengan satu kali simpan
========================================= */
(function () {
    "use strict";

    const EXPIRED_DB = "ToolsTokoExpiredDB";
    const EXPIRED_STORE = "dataExpired";
    const STOCK_DB = "ToolsTokoStockDB";
    const STOCK_STORE = "stokToko";
    const MONTHS = [
        "Januari", "Februari", "Maret", "April", "Mei", "Juni",
        "Juli", "Agustus", "September", "Oktober", "November", "Desember"
    ];
    const MAX_SUGGESTIONS = 8;
    const MAX_RACK_SUGGESTIONS = 30;
    const LAST_EXPIRY_YEAR_KEY = "toolsToko.expired.lastUsedYear";
    const DRAFT_HIGHLIGHT_DURATION_MS = 3800;
    const RECORD_HIGHLIGHT_DURATION_MS = 6800;

    const state = {
        db: null,
        records: [],
        products: [],
        stockRows: [],
        codeIndex: new Map(),
        firstCharIndex: new Map(),
        stockIndex: new Map(),
        rackOptions: [],
        selectedRackFilter: "",
        stockIndexLoaded: false,
        executionProducts: [],
        executionCodeIndex: new Map(),
        executionFirstCharIndex: new Map(),
        executionSelectedProduct: null,
        executionDrafts: [],
        executingBarcodes: new Set(),
        scanTarget: "add",
        lookupLoaded: false,
        lookupLoading: null,
        selectedProduct: null,
        selectedRack: "",
        existingProductConfirmationPending: false,
        editingRecord: null,
        drafts: [],
        highlightedDraftIds: new Set(),
        highlightedDraftStartedAt: new Map(),
        draftHighlightTimers: new Map(),
        highlightedRecordIds: new Set(),
        recordHighlightStartedAt: 0,
        recordHighlightTimer: null,
        additionalExpiryBarcode: null,
        activeDetailKey: null,
        detailReturnToAdd: null,
        statusFilterWarningTimer: null,
        recentActionTimer: null,
        lookupWarningBlinkTimer: null,
        currentPage: 1,
        pageSize: 100,
        filteredGroupCount: 0,
        scanMode: false,
        html5QrCode: null,
        cameraActive: false,
        cameraTorch: false,
        lastUsedYear: new Date().getFullYear()
    };

    const el = id => document.getElementById(id);
    const DUPLICATE_EXPIRY_MESSAGE =
        "data ter input sama. Silahkan input tgl, bulan ,atau tahun yg berbeda.";

    function confirmExistingProductAdd(productName) {
        return window.showAppConfirm("", {
            title: "Produk sudah Terdata",
            messageParts: [
                { text: "ingin menambah data expired " },
                { text: String(productName || "produk ini"), strong: true },
                { text: "?" }
            ],
            confirmText: "Ya, Tambah",
            cancelText: "Tidak",
            checkText: "Cek"
        });
    }

    // Samakan bunyi dengan Apk Opname: 1000 Hz, sine, gain 0,15, 150 ms.
    // AudioContext dibuat saat barcode selesai dipindai agar tidak bergantung
    // pada context yang dibuat sebelum kamera selesai dibuka.
    function playScanSound() {
        try {
            const audioCtx = new (
                window.AudioContext || window.webkitAudioContext
            )();
            const oscillator = audioCtx.createOscillator();
            const gain = audioCtx.createGain();

            oscillator.frequency.value = 1000;
            oscillator.type = "sine";
            gain.gain.value = 0.15;

            oscillator.connect(gain);
            gain.connect(audioCtx.destination);

            oscillator.start();
            oscillator.stop(audioCtx.currentTime + 0.15);
        } catch (error) {
            console.log("Beep tidak tersedia:", error);
        }
    }

    function showDuplicateExpiryWarning() {
        setLookupMessage(DUPLICATE_EXPIRY_MESSAGE, true);
        showSuccess(DUPLICATE_EXPIRY_MESSAGE, true);
    }

    function updateSearchClearButton(input) {
        if (!input) return;

        const clearButton = input.parentElement?.querySelector(
            ".expired-search-clear"
        );
        if (clearButton) {
            clearButton.hidden = !input.value.trim();
        }
    }

    function setupSearchClearButton(inputId, onClear = null) {
        const input = el(inputId);
        const clearButton = input?.parentElement?.querySelector(
            ".expired-search-clear"
        );
        if (!input || !clearButton) return;

        input.addEventListener("input", () => {
            updateSearchClearButton(input);
        });
        clearButton.addEventListener("click", () => {
            input.value = "";
            input.dispatchEvent(new Event("input", { bubbles: true }));
            if (typeof onClear === "function") onClear();
            input.focus();
        });
        updateSearchClearButton(input);
    }

    function renderScanButton(label = "Scan", target = "add") {
        const button = el(
            target === "execution"
                ? "scanExpiredExecutionBarcode"
                : "scanExpiredBarcode"
        );
        if (!button) return;
        button.innerHTML =
            '<svg class="expired-scan-icon" viewBox="0 0 24 24" ' +
            'aria-hidden="true" focusable="false">' +
            '<path d="' +
            'M4 8V5a1 1 0 0 1 1-1h3' +
            'M16 4h3a1 1 0 0 1 1 1v3' +
            'M20 16v3a1 1 0 0 1-1 1h-3' +
            'M8 20H5a1 1 0 0 1-1-1v-3' +
            '"/>' +
            '</svg>' +
            `<span class="expired-scan-label">${label}</span>`;
        button.setAttribute(
            "aria-label",
            label === "Scan" ? "Scan barcode" : label
        );
    }

    function normalizeCode(value) {
        return String(value ?? "").trim().replace(/\s+/g, "");
    }

    function normalizeText(value) {
        return String(value ?? "").toLocaleLowerCase("id-ID").trim();
    }

    function normalizeRack(value) {
        return String(value ?? "")
            .trim()
            .replace(/\s+/g, "")
            .toLocaleUpperCase("id-ID");
    }

    function getRackValidationMessage(productRack) {
        const expectedRack = normalizeRack(el("expiredRackValidation")?.value);
        if (!expectedRack) return "";

        const actualRack = normalizeRack(productRack);
        if (!actualRack || actualRack === "-") {
            return "Belum terdaftar Rak";
        }

        return actualRack === expectedRack ? "" : "Rak tidak sesuai";
    }

    function validateSelectedProductRack(productRack = state.selectedRack) {
        if (!state.selectedProduct || state.editingRecord) return true;

        const message = getRackValidationMessage(productRack);
        if (!message) return true;

        showSuccess(message, true);
        return false;
    }

    function getLastUsedYear() {
        try {
            const storedYear = Number(
                window.localStorage.getItem(LAST_EXPIRY_YEAR_KEY)
            );
            if (
                Number.isInteger(storedYear) &&
                storedYear >= 2000 &&
                storedYear <= 2100
            ) {
                state.lastUsedYear = storedYear;
            }
        } catch (_) {
            // Gunakan nilai sesi bila penyimpanan lokal tidak tersedia.
        }

        return state.lastUsedYear;
    }

    function rememberExpiryYear(value) {
        const year = Number(value);
        if (!Number.isInteger(year) || year < 2000 || year > 2100) return;

        state.lastUsedYear = year;
        try {
            window.localStorage.setItem(LAST_EXPIRY_YEAR_KEY, String(year));
        } catch (_) {
            // Nilai tetap dipertahankan selama halaman aktif.
        }
    }

    function openDatabase(name, version, setup) {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(name, version);
            request.onupgradeneeded = () => {
                if (typeof setup === "function") setup(request.result);
            };
            request.onsuccess = () => {
                const db = request.result;
                db.onversionchange = () => db.close();
                resolve(db);
            };
            request.onerror = () =>
                reject(request.error || new Error("Database tidak dapat dibuka."));
        });
    }

    function openStockDatabase() {
        return openDatabase(STOCK_DB, 1, db => {
            if (!db.objectStoreNames.contains("stokToko")) {
                db.createObjectStore("stokToko", { keyPath: "id", autoIncrement: true });
            }
            if (!db.objectStoreNames.contains("stokGudang")) {
                db.createObjectStore(
                    "stokGudang",
                    { keyPath: "id", autoIncrement: true }
                );
            }
        });
    }

    function openExpiredDatabase() {
        return openDatabase(EXPIRED_DB, 1, db => {
            if (!db.objectStoreNames.contains(EXPIRED_STORE)) {
                const store = db.createObjectStore(
                    EXPIRED_STORE,
                    { keyPath: "id", autoIncrement: true }
                );
                store.createIndex("barcode", "barcode", { unique: false });
                store.createIndex("tahunBulan", "tahunBulan", { unique: false });
            }
        });
    }

    function readAll(db, storeName) {
        return new Promise((resolve, reject) => {
            if (!db.objectStoreNames.contains(storeName)) {
                resolve([]);
                return;
            }
            const tx = db.transaction(storeName, "readonly");
            const request = tx.objectStore(storeName).getAll();
            request.onsuccess = () => resolve(request.result || []);
            request.onerror = () => reject(request.error || tx.error);
        });
    }

    function buildStockIndex(stockRows) {
        const stockIndex = new Map();
        state.stockRows = stockRows
            .map((row, index) => ({
                id: row.id ?? index,
                kode: normalizeCode(
                    row.KODE ?? row.kode ?? row.BARCODE ?? row.barcode
                ),
                nama: String(
                    row.NAMA ?? row.nama ?? row.NAME ?? row.name ?? ""
                ).trim(),
                rak: String(row.RAK ?? row.rak ?? "").trim(),
                stok: row.STOK ?? row.stok ?? ""
            }))
            .filter(row => row.kode || row.nama);

        for (const row of state.stockRows) {
            const code = row.kode;
            if (!code) continue;

            const existing = stockIndex.get(code);
            if (existing) {
                if (!existing.nama && row.nama) existing.nama = row.nama;
                if (!existing.rak && row.rak) existing.rak = row.rak;
                if (
                    (existing.stok === "" || existing.stok === undefined) &&
                    row.stok !== undefined
                ) {
                    existing.stok = row.stok;
                }
                continue;
            }

            stockIndex.set(code, row);
        }

        state.stockIndex = stockIndex;
        state.products = Array.from(stockIndex.values());
        state.rackOptions = [...new Set(
            state.stockRows
                .map(product => normalizeRack(product.rak))
                .filter(rack => rack && rack !== "-")
        )].sort((first, second) => first.localeCompare(
            second,
            "id-ID",
            { numeric: true, sensitivity: "base" }
        ));
        state.stockIndexLoaded = true;
    }

    async function loadStockIndex() {
        if (state.stockIndexLoaded) return;

        const stockDb = await openStockDatabase();
        try {
            const stockRows = await readAll(stockDb, STOCK_STORE);
            buildStockIndex(stockRows);
        } finally {
            stockDb.close();
        }
    }

    async function loadLookupIndexes(force = false) {
        if (force) {
            state.lookupLoaded = false;
            state.stockIndexLoaded = false;
        }
        if (state.lookupLoaded) return;
        if (state.lookupLoading) return state.lookupLoading;

        state.lookupLoading = (async () => {
            setLookupMessage("Menyiapkan indeks pencarian dari Stok Toko...");
            if (!state.stockIndexLoaded) await loadStockIndex();

            state.codeIndex = new Map();
            state.firstCharIndex = new Map();

            // Seluruh barcode dan nama produk Data Expired berasal dari Stok Toko.
            for (const product of state.products) {
                const code = normalizeCode(product.kode);
                if (code && !state.codeIndex.has(normalizeText(code))) {
                    state.codeIndex.set(normalizeText(code), product);
                }

                const name = normalizeText(product.nama);
                const keys = new Set();
                if (code) keys.add(code[0].toLocaleLowerCase("id-ID"));
                name
                    .split(/[^\p{L}\p{N}]+/u)
                    .filter(Boolean)
                    .forEach(token => keys.add(token[0]));

                keys.forEach(key => {
                    if (!state.firstCharIndex.has(key)) {
                        state.firstCharIndex.set(key, []);
                    }
                    state.firstCharIndex.get(key).push(product);
                });
            }

            state.lookupLoaded = true;
            if (!state.products.length) {
                setLookupMessage(
                    "Data Stok Toko belum tersedia. Unggah data Stok Toko terlebih dahulu.",
                    true
                );
            } else {
                setLookupMessage(
                    `${state.products.length.toLocaleString("id-ID")} barang Stok Toko ` +
                    "siap dicari."
                );
            }

            document.querySelectorAll("[data-rack-autocomplete]").forEach(input => {
                if (document.activeElement === input) {
                    renderRackAutocomplete(input);
                }
            });

            const productSearch = el("expiredProductSearch");
            if (productSearch?.value.trim()) renderAutocomplete();
        })().catch(error => {
            state.lookupLoaded = false;
            setLookupMessage(
                "Data Stok Toko belum dapat dibaca: " +
                (error.message || "kesalahan database."),
                true
            );
            throw error;
        }).finally(() => {
            state.lookupLoading = null;
        });

        return state.lookupLoading;
    }

    window.invalidateExpiredLookups = function () {
        state.lookupLoaded = false;
        state.lookupLoading = null;
        state.stockIndexLoaded = false;
        state.stockIndex.clear();
        state.products = [];
        state.stockRows = [];
        state.codeIndex.clear();
        state.firstCharIndex.clear();
        state.rackOptions = [];
    };

    function setLookupMessage(message, isError = false) {
        const node = el("expiredLookupStatus");
        if (!node) return;
        node.textContent = message;
        node.classList.toggle("is-error", !!isError);
    }

    function openRackAutocomplete(input) {
        const list = input.closest(
            ".expired-rack-autocomplete-control"
        )?.querySelector(".expired-rack-autocomplete");
        if (!list) return;

        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
    }

    function closeRackAutocomplete(input) {
        const list = input.closest(
            ".expired-rack-autocomplete-control"
        )?.querySelector(".expired-rack-autocomplete");
        if (!list) return;

        list.hidden = true;
        input.setAttribute("aria-expanded", "false");
    }

    function renderRackAutocomplete(input) {
        if (!input) return;

        const wrap = input.closest(".expired-rack-autocomplete-control");
        const list = wrap?.querySelector(".expired-rack-autocomplete");
        if (!list) return;

        const query = normalizeRack(input.value);
        const matches = state.rackOptions
            .filter(rack => !query || normalizeRack(rack).includes(query))
            .slice(0, MAX_RACK_SUGGESTIONS);

        list.replaceChildren();

        if (!state.stockIndexLoaded) {
            closeRackAutocomplete(input);
            return;
        }

        if (!matches.length) {
            const empty = document.createElement("div");
            empty.className = "expired-rack-autocomplete-empty";
            empty.textContent = state.products.length
                ? "Rak tidak ditemukan."
                : "Data Stok Toko belum tersedia.";
            list.appendChild(empty);
            openRackAutocomplete(input);
            return;
        }

        matches.forEach(rack => {
            const option = document.createElement("button");
            option.type = "button";
            option.className = "expired-rack-autocomplete-option";
            option.textContent = rack;
            option.dataset.rack = rack;
            option.setAttribute("role", "option");
            list.appendChild(option);
        });

        openRackAutocomplete(input);
    }

    function setupRackAutocomplete() {
        const rackInputs = document.querySelectorAll("[data-rack-autocomplete]");

        rackInputs.forEach(input => {
            if (input.dataset.rackAutocompleteReady === "true") return;
            input.dataset.rackAutocompleteReady = "true";
            input.setAttribute("aria-haspopup", "listbox");
            input.setAttribute("aria-expanded", "false");

            const list = input.closest(
                ".expired-rack-autocomplete-control"
            )?.querySelector(".expired-rack-autocomplete");

            if (list) {
                list.setAttribute("role", "listbox");
                list.addEventListener("pointerdown", event => {
                    if (event.target.closest(".expired-rack-autocomplete-option")) {
                        event.preventDefault();
                    }
                });

                list.addEventListener("click", event => {
                    const option = event.target.closest(
                        ".expired-rack-autocomplete-option"
                    );
                    if (!option || !list.contains(option)) return;

                    const rack = option.dataset.rack || option.textContent.trim();
                    if (!rack) return;

                    input.value = rack;
                    if (input.id === "expiredRackFilter") {
                        input.dataset.rackSelectionCommitted = "true";
                    }
                    input.dispatchEvent(new Event("input", { bubbles: true }));
                    input.dispatchEvent(new Event("change", { bubbles: true }));
                    closeRackAutocomplete(input);
                });
            }

            const showSuggestions = () => {
                if (state.stockIndexLoaded) {
                    renderRackAutocomplete(input);
                    return;
                }

                loadStockIndex()
                    .then(() => renderRackAutocomplete(input))
                    .catch(error => {
                        console.warn("Daftar rak belum dapat dibaca:", error);
                    });
            };

            input.addEventListener("input", () => {
                input.value = input.value.toLocaleUpperCase("id-ID");
                showSuggestions();
            });

            input.addEventListener("focus", showSuggestions);

            input.addEventListener("keydown", event => {
                if (event.key === "Escape") {
                    closeRackAutocomplete(input);
                    return;
                }

                if (event.key !== "Enter" || !list || list.hidden) return;

                const firstOption = list.querySelector(
                    ".expired-rack-autocomplete-option"
                );
                if (!firstOption) return;

                event.preventDefault();
                firstOption.click();
            });
        });

        document.addEventListener("click", event => {
            rackInputs.forEach(input => {
                const wrap = input.closest(".expired-rack-autocomplete-control");
                if (wrap && !wrap.contains(event.target)) {
                    closeRackAutocomplete(input);
                }
            });
        });
    }

    function findProducts(query) {
        const q = normalizeText(query);
        if (!q) return [];
        const exactCode = state.codeIndex.get(normalizeText(normalizeCode(query)));
        if (exactCode) return [exactCode];

        const bucket = state.firstCharIndex.get(q[0]) || [];
        const results = [];
        for (const product of bucket) {
            const code = normalizeCode(product.kode);
            const name = normalizeText(product.nama);
            const tokenMatch = name
                .split(/[^\p{L}\p{N}]+/u)
                .some(token => token.startsWith(q));
            if (
                code.toLocaleLowerCase("id-ID").startsWith(q) ||
                tokenMatch ||
                name.startsWith(q)
            ) {
                results.push(product);
                if (results.length >= MAX_SUGGESTIONS) break;
            }
        }
        return results;
    }

    function renderAutocomplete() {
        const input = el("expiredProductSearch");
        const list = el("expiredAutocomplete");
        if (!input || !list) return;
        const query = input.value.trim();
        list.innerHTML = "";

        if (!query) {
            list.hidden = true;
            return;
        }

        const items = findProducts(query);
        if (!items.length) {
            const empty = document.createElement("div");
            empty.className = "expired-autocomplete-empty";
            empty.textContent = state.products.length
                ? "Barang tidak ditemukan di Stok Toko."
                : "Data Stok Toko belum dimuat.";
            list.appendChild(empty);
            list.hidden = false;
            return;
        }

        for (const product of items) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "expired-autocomplete-option";
            const code = document.createElement("strong");
            code.textContent = normalizeCode(product.kode);
            const name = document.createElement("span");
            name.textContent = String(product.nama || "Nama barang tidak tersedia");
            button.append(code, document.createTextNode(" : "), name);
            button.addEventListener("pointerdown", event => event.preventDefault());
            button.addEventListener("click", () => selectProduct(product));
            list.appendChild(button);
        }
        list.hidden = false;
    }

    function selectProduct(product, fallbackRack = "", options = {}) {
        state.selectedProduct = product;
        state.existingProductConfirmationPending = false;
        const code = normalizeCode(product.kode);
        if (state.additionalExpiryBarcode && state.additionalExpiryBarcode !== code) {
            state.additionalExpiryBarcode = null;
        }
        const stock = state.stockIndex.get(code);
        const rack = String(fallbackRack || stock?.rak || "").trim();
        const name = String(product.nama || "");
        state.selectedRack = rack;

        el("expiredSelectedBarcode").value = code;
        el("expiredSelectedName").value = name;
        el("expiredSelectedRack").value = rack;

        const resultCard = el("expiredLookupResult");
        if (resultCard) {
            el("expiredLookupResultBarcode").textContent = code;
            el("expiredLookupResultRack").textContent = rack;
            el("expiredLookupResultName").textContent =
                name || "Nama barang tidak tersedia";
            el("expiredLookupResultStock").textContent =
                `Stok : ${formatStockValue(stock?.stok)}`;
            resultCard.hidden = false;
        }

        el("expiredProductSearch").value = `${code} : ${name}`;
        updateSearchClearButton(el("expiredProductSearch"));
        el("expiredProductSearch").placeholder = "Search....";
        el("expiredAutocomplete").hidden = true;

        if (rack) {
            setLookupMessage(`Barang dipilih. Rak ${rack} digunakan pada form.`);
        } else {
            setLookupMessage("");
        }

        state.scanMode = false;
        el("scanExpiredBarcode").classList.remove("is-scanning");
        renderScanButton("Scan");

        const validateRack = () => {
            if (normalizeCode(state.selectedProduct?.kode) !== code) return;
            validateSelectedProductRack(rack);
        };

        if (
            !options.skipUpdateConfirmation &&
            state.additionalExpiryBarcode !== code &&
            !state.editingRecord
        ) {
            window.requestAnimationFrame(() => {
                if (normalizeCode(state.selectedProduct?.kode) === code) {
                    confirmSelectedProductAdd(product).then(validateRack);
                }
            });
        } else {
            validateRack();
        }
    }

    function openExistingExpiryDetails(barcode) {
        const group = groupRecordsByProduct(state.records).find(
            item => item.barcode === barcode
        );
        const modal = el("expiredModal");

        if (!group || !modal) {
            showSuccess("Data expired untuk produk ini tidak ditemukan.", true);
            return Promise.resolve(false);
        }

        return new Promise(resolve => {
            state.detailReturnToAdd = resolve;
            modal.hidden = true;
            modal.setAttribute("aria-hidden", "true");
            state.activeDetailKey = group.key;
            renderRecords();
        });
    }

    async function confirmSelectedProductAdd(product) {
        const barcode = normalizeCode(product.kode);
        const existingRecords = state.records
            .filter(record => normalizeCode(record.barcode) === barcode)
            .sort(compareExpiryRecords);

        if (!existingRecords.length) return;

        const currentDrafts = state.drafts.filter(
            draft => draft.sourceType === "current"
        );
        const displayedRecordIds = new Set(
            currentDrafts.map(draft => draft.currentRecordId).filter(
                id => id !== null && id !== undefined
            )
        );
        const displayedRecordKeys = new Set(currentDrafts.map(getRecordKey));
        const missingCurrentRecords = existingRecords.filter(record => {
            const key = getRecordKey(record);
            return !(
                (record.id !== undefined && displayedRecordIds.has(record.id)) ||
                (key && displayedRecordKeys.has(key))
            );
        });

        if (!missingCurrentRecords.length) {
            state.additionalExpiryBarcode = barcode;
            return;
        }

        state.existingProductConfirmationPending = true;
        const productName = String(
            existingRecords[0].nama || product.nama || barcode
        );
        let confirmationResult;

        do {
            confirmationResult = await confirmExistingProductAdd(productName);

            if (confirmationResult === "check") {
                await openExistingExpiryDetails(barcode);
            }

            if (normalizeCode(state.selectedProduct?.kode) !== barcode) return;
        } while (confirmationResult === "check");

        state.existingProductConfirmationPending = false;

        if (!confirmationResult) {
            clearSelectedProduct();
            setLookupMessage(
                "Penambahan data dibatalkan. Silakan pilih produk kembali jika diperlukan.",
                true
            );
            return;
        }

        const existingKeys = new Set(
            state.drafts
                .filter(draft => draft.sourceType === "current")
                .map(getRecordKey)
        );
        const currentDraftsToAdd = [];

        missingCurrentRecords.forEach(record => {
            const key = getRecordKey(record);
            if (key && existingKeys.has(key)) return;

            currentDraftsToAdd.push({
                draftId: `current-${record.id ?? key}`,
                sourceType: "current",
                currentRecordId: record.id ?? null,
                barcode: normalizeCode(record.barcode),
                nama: String(record.nama || product.nama || ""),
                rak: String(record.rak || state.selectedRack || ""),
                bulan: Number(record.bulan),
                tahun: Number(record.tahun),
                tanggal: record.tanggal ?? null,
                eksekusi: record.eksekusi || "- 1 Bulan"
            });
            if (key) existingKeys.add(key);
        });

        state.drafts.push(...currentDraftsToAdd);

        state.additionalExpiryBarcode = barcode;
        el("expiredMonth").value = "";
        el("expiredDay").value = "";
        el("expiredYear").value = String(getLastUsedYear());
        setDateEntryMode(false);
        clearDateFieldErrors();
        renderDrafts();
        setLookupMessage(
            "Data saat ini ditampilkan. Masukkan tanggal expired baru untuk menambah data."
        );
    }

    function clearSelectedProduct() {
        hideLookupInputWarnings();
        state.selectedProduct = null;
        state.selectedRack = "";
        state.existingProductConfirmationPending = false;
        state.additionalExpiryBarcode = null;
        el("expiredSelectedBarcode").value = "";
        el("expiredSelectedName").value = "";
        el("expiredSelectedRack").value = "";
        const resultCard = el("expiredLookupResult");
        if (resultCard) resultCard.hidden = true;
        el("expiredProductSearch").value = "";
        updateSearchClearButton(el("expiredProductSearch"));
        el("expiredProductSearch").placeholder = "Search....";
        el("expiredMonth").value = "";
        el("expiredDay").value = "";
        el("expiredYear").value = String(getLastUsedYear());
        setDateEntryMode(false);
        clearDateFieldErrors();
        el("expiredAutocomplete").hidden = true;
    }

    function setDateEntryMode(enabled) {
        const toggle = el("expiredDateToggle");
        const dayField = el("expiredDayField");
        const dateRow = el("expiredDateRow");
        if (!toggle || !dayField || !dateRow) return;

        toggle.checked = Boolean(enabled);
        dayField.hidden = !toggle.checked;
        dateRow.classList.toggle("has-day", toggle.checked);

        if (!toggle.checked) {
            el("expiredDay").value = "";
        }
    }

    function readOptionalExpiryDay(month, year) {
        if (!el("expiredDateToggle").checked) {
            return { day: null, error: "" };
        }

        const rawDay = el("expiredDay").value.trim();
        if (!rawDay) {
            return {
                day: null,
                error: "Isi tanggal expired terlebih dahulu."
            };
        }

        const day = Number(rawDay);
        const maxDay = new Date(year, month, 0).getDate();
        if (!Number.isInteger(day) || day < 1 || day > maxDay) {
            return {
                day: null,
                error: `Tanggal untuk bulan ini harus antara 1 sampai ${maxDay}.`
            };
        }

        return { day, error: "" };
    }

    function prepareAdditionalExpiry(draft) {
        state.editingRecord = null;
        state.additionalExpiryBarcode = normalizeCode(draft.barcode);
        el("expiredModal").classList.remove("is-editing");

        selectProduct(
            {
                kode: draft.barcode,
                nama: draft.nama
            },
            draft.rak || "",
            { skipUpdateConfirmation: true }
        );

        el("expiredMonth").value = "";
        el("expiredYear").value = String(getLastUsedYear());
        el("expiredDay").value = "";
        el("expiredExecution").value = draft.eksekusi || "- 1 Bulan";

        setLookupMessage(
            "Produk dipilih ulang. Masukkan tanggal expired berikutnya."
        );
        el("expiredMonth").focus();
    }

    function formatMonthYear(month, year) {
        const monthIndex = Number(month) - 1;
        if (monthIndex < 0 || monthIndex > 11 || !year) return "—";
        return `${MONTHS[monthIndex]} ${year}`;
    }

    function formatExpiryDate(record) {
        const month = Number(record.bulan);
        const year = Number(record.tahun);
        const monthYear = formatMonthYear(month, year);
        const rawDay = record.tanggal;

        if (
            rawDay === null || rawDay === undefined || rawDay === "" ||
            !Number.isInteger(Number(rawDay))
        ) {
            return monthYear;
        }

        const day = Number(rawDay);
        if (day < 1 || day > new Date(year, month, 0).getDate()) {
            return monthYear;
        }

        return `${String(day).padStart(2, "0")} ${MONTHS[month - 1]} ${year}`;
    }

    function getMonthsUntilExpiry(record, now = new Date()) {
        const month = Number(record.bulan);
        const year = Number(record.tahun);

        if (
            !Number.isInteger(month) || month < 1 || month > 12 ||
            !Number.isInteger(year) || year < 2000 || year > 2100
        ) {
            return null;
        }

        const currentMonth = now.getFullYear() * 12 + now.getMonth();
        const expiryMonth = year * 12 + (month - 1);

        return expiryMonth - currentMonth;
    }


    function formatMonthDuration(months) {
        const years = Math.floor(months / 12);
        const remainingMonths = months % 12;

        if (years === 0) {
            return `${months} Bulan`;
        }

        if (remainingMonths === 0) {
            return `${years} Tahun`;
        }

        return `${years} th ${remainingMonths} bulan`;
    }

    function getKeterangan(record, now = new Date()) {
        if (record.executionPending === true) {
            return "Menunggu Update";
        }

        const monthsUntilExpiry = getMonthsUntilExpiry(record, now);

        if (monthsUntilExpiry === null) {
            return "—";
        }

        if (monthsUntilExpiry > 0) {
            return `- ${formatMonthDuration(monthsUntilExpiry)}`;
        }

        if (monthsUntilExpiry < 0) {
            return `+ ${formatMonthDuration(Math.abs(monthsUntilExpiry))}`;
        }

        return "Bulan Ini";
    }

  

    function getExecutionLeadMonths(record) {
        const execution = String(record.eksekusi || "- 1 Bulan");
        const match = execution.match(/(?:H\s*)?-\s*(\d+)\s*bulan/i);
        const months = match ? Number(match[1]) : 1;

        return Number.isInteger(months) && months > 0 ? months : 1;
    }

    function getExactExpiryDate(record) {
        const month = Number(record.bulan);
        const year = Number(record.tahun);
        const rawDay = record.tanggal;

        if (
            rawDay === null || rawDay === undefined || rawDay === "" ||
            !Number.isInteger(month) || month < 1 || month > 12 ||
            !Number.isInteger(year) || year < 2000 || year > 2100
        ) {
            return null;
        }

        const day = Number(rawDay);
        const lastDay = new Date(year, month, 0).getDate();
        if (!Number.isInteger(day) || day < 1 || day > lastDay) {
            return null;
        }

        return new Date(year, month - 1, day);
    }

    function subtractCalendarMonths(date, months) {
        const totalMonths =
            date.getFullYear() * 12 + date.getMonth() - months;
        const targetYear = Math.floor(totalMonths / 12);
        const targetMonth = totalMonths - targetYear * 12;
        const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
        const targetDay = Math.min(date.getDate(), lastDay);

        return new Date(targetYear, targetMonth, targetDay);
    }

    function getStatus(record, now = new Date()) {
        if (record.executionPending === true) {
            return {
                label: "Sudah Eksekusi",
                className: "expired-status-executed"
            };
        }

        const exactExpiryDate = getExactExpiryDate(record);
        if (exactExpiryDate) {
            const today = new Date(
                now.getFullYear(),
                now.getMonth(),
                now.getDate()
            );
            const executionDate = subtractCalendarMonths(
                exactExpiryDate,
                getExecutionLeadMonths(record)
            );
            const approachingDate = subtractCalendarMonths(executionDate, 1);

            if (today >= executionDate) {
                return {
                    label: "Perlu eksekusi",
                    className: "expired-status-needed"
                };
            }

            if (today >= approachingDate) {
                return {
                    label: "Mendekati Eksekusi",
                    className: "expired-status-approaching"
                };
            }

            return {
                label: "Aman",
                className: "expired-status-safe"
            };
        }

        // Untuk data lama yang hanya memiliki bulan dan tahun, bulan berjalan
        // sudah masuk rentang eksekusi; bulan yang telah lewat juga perlu dieksekusi.
        const monthsUntilExpiry = getMonthsUntilExpiry(record, now);
        const executionLeadMonths = getExecutionLeadMonths(record);
        if (monthsUntilExpiry === null || monthsUntilExpiry <= executionLeadMonths) {
            return {
                label: "Perlu eksekusi",
                className: "expired-status-needed"
            };
        }

        if (monthsUntilExpiry <= executionLeadMonths + 1) {
            return {
                label: "Mendekati Eksekusi",
                className: "expired-status-approaching"
            };
        }

        return {
            label: "Aman",
            className: "expired-status-safe"
        };
    }

    function isExpiryDatePassed(record, now = new Date()) {
        const today = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate()
        );
        const exactExpiryDate = getExactExpiryDate(record);

        if (exactExpiryDate) {
            return exactExpiryDate < today;
        }

        const monthsUntilExpiry = getMonthsUntilExpiry(record, now);
        return monthsUntilExpiry !== null && monthsUntilExpiry < 0;
    }

    function getRecordKey(record) {
        const barcode = normalizeCode(record.barcode);
        const month = Number(record.bulan);
        const year = Number(record.tahun);
        const rawDay = record.tanggal;
        const day = rawDay === null || rawDay === undefined || rawDay === ""
            ? 0
            : Number(rawDay);

        if (
            !barcode || !Number.isInteger(month) || month < 1 || month > 12 ||
            !Number.isInteger(year) || year < 2000 || year > 2100 ||
            !Number.isInteger(day) || day < 0 || day > new Date(year, month, 0).getDate()
        ) {
            return null;
        }

        return `${barcode}|${year}-${String(month).padStart(2, "0")}-${
            String(day).padStart(2, "0")
        }`;
    }

    async function deleteRecordIds(db, ids) {
        if (!ids.length) return;

        await new Promise((resolve, reject) => {
            const tx = db.transaction(EXPIRED_STORE, "readwrite");
            const store = tx.objectStore(EXPIRED_STORE);
            ids.forEach(id => store.delete(id));
            tx.oncomplete = resolve;
            tx.onerror = () => reject(
                tx.error || new Error("Data ganda tidak dapat dibersihkan.")
            );
            tx.onabort = () => reject(
                tx.error || new Error("Pembersihan data ganda dibatalkan.")
            );
        });
    }

    async function keepLatestRecords(db, records) {
        // ID IndexedDB auto-increment terbesar adalah input yang paling baru.
        const latestFirst = [...records].sort(
            (a, b) => Number(b.id || 0) - Number(a.id || 0)
        );
        const seenKeys = new Set();
        const uniqueRecords = [];
        const duplicateIds = [];

        latestFirst.forEach(record => {
            const key = getRecordKey(record);
            if (key && seenKeys.has(key)) {
                if (record.id !== undefined) duplicateIds.push(record.id);
                return;
            }
            if (key) seenKeys.add(key);
            uniqueRecords.push(record);
        });

        // Bersihkan juga dari IndexedDB agar data lama tidak muncul kembali
        // setelah satu data dihapus atau halaman dimuat ulang.
        await deleteRecordIds(db, duplicateIds);
        return uniqueRecords;
    }

    function compareExpiryRecords(first, second) {
        const firstValue =
            Number(first.tahun) * 10000 +
            Number(first.bulan) * 100 +
            (Number(first.tanggal) || 0);
        const secondValue =
            Number(second.tahun) * 10000 +
            Number(second.bulan) * 100 +
            (Number(second.tanggal) || 0);

        if (firstValue !== secondValue) return firstValue - secondValue;
        return Number(first.id || 0) - Number(second.id || 0);
    }

    function applyProductExecution(store, records, barcode, markedAt) {
        const productRecords = records
            .filter(record => normalizeCode(record.barcode) === barcode)
            .sort(compareExpiryRecords);

        if (!productRecords.length) return false;

        if (productRecords.length > 1) {
            const executedRecord = productRecords[0];
            if (executedRecord.id === undefined || executedRecord.id === null) {
                throw new Error("Data expired tidak memiliki ID penyimpanan.");
            }

            store.delete(executedRecord.id);
            productRecords.slice(1).forEach((record, index) => {
                const updatedRecord = { ...record };
                delete updatedRecord.executionPending;
                delete updatedRecord.executionMarkedAt;

                // Tandai tanggal berikutnya sebagai aktivitas terbaru produk.
                if (index === 0) {
                    updatedRecord.lastActionAt = markedAt;
                    updatedRecord.lastActionType = "eksekusi";
                    updatedRecord.updatedAt = markedAt;
                }

                if (
                    index === 0 ||
                    record.executionPending === true ||
                    record.executionMarkedAt
                ) {
                    store.put(updatedRecord);
                }
            });
            return true;
        }

        store.put({
            ...productRecords[0],
            executionPending: true,
            executionMarkedAt: markedAt,
            lastActionAt: markedAt,
            lastActionType: "eksekusi",
            updatedAt: markedAt
        });
        return true;
    }

    function groupRecordsByProduct(records) {
        const groups = new Map();

        records.forEach((record, index) => {
            const barcode = normalizeCode(record.barcode);
            const key = barcode || `record-${record.id ?? index}`;
            if (!groups.has(key)) {
                groups.set(key, {
                    key,
                    barcode,
                    records: []
                });
            }
            groups.get(key).records.push(record);
        });

        return Array.from(groups.values())
            .map(group => ({
                ...group,
                records: group.records.sort(compareExpiryRecords),
                latestActivity: group.records.reduce((latest, record) => {
                    const timestamp = Date.parse(
                        record.lastActionAt || record.updatedAt || record.createdAt || ""
                    );

                    if (Number.isFinite(timestamp)) {
                        return Math.max(latest, timestamp);
                    }

                    // Data lama tanpa timestamp tetap mengikuti urutan input IndexedDB.
                    return Math.max(latest, Number(record.id || 0));
                }, 0),
                latestActionRecord: group.records.reduce((latest, record) => {
                    const actionTime = Date.parse(record.lastActionAt || "");
                    if (!record.lastActionType || !Number.isFinite(actionTime)) {
                        return latest;
                    }
                    if (!latest) return record;
                    return actionTime > Date.parse(latest.lastActionAt) ? record : latest;
                }, null),
                latestRecordId: group.records.reduce(
                    (latest, record) => Math.max(latest, Number(record.id || 0)),
                    0
                )
            }))
            .sort((first, second) => {
                if (first.latestActivity !== second.latestActivity) {
                    return second.latestActivity - first.latestActivity;
                }

                return second.latestRecordId - first.latestRecordId;
            });
    }

    const RECENT_ACTION_DURATION_MS = 10 * 1000;

    function getRecentActionLabel(record, now = Date.now()) {
        if (!record?.lastActionAt || !record.lastActionType) return "";

        const actionTime = Date.parse(record.lastActionAt);
        const elapsed = now - actionTime;
        if (!Number.isFinite(actionTime) || elapsed < 0 || elapsed >= RECENT_ACTION_DURATION_MS) {
            return "";
        }

        const labels = {
            eksekusi: "Baru saja dieksekusi",
            update: "Baru saja diupdate",
            edit: "Baru saja diedit"
        };
        return labels[record.lastActionType] || "";
    }

    function scheduleRecentActionRefresh(groups) {
        if (state.recentActionTimer) {
            window.clearTimeout(state.recentActionTimer);
            state.recentActionTimer = null;
        }

        const now = Date.now();
        let nextExpiry = Infinity;

        groups.forEach(group => {
            group.records.forEach(record => {
                if (!record.lastActionAt || !record.lastActionType) return;
                const actionTime = Date.parse(record.lastActionAt);
                if (!Number.isFinite(actionTime)) return;
                const expiryTime = actionTime + RECENT_ACTION_DURATION_MS;
                if (expiryTime > now) nextExpiry = Math.min(nextExpiry, expiryTime);
            });
        });

        if (!Number.isFinite(nextExpiry)) return;

        state.recentActionTimer = window.setTimeout(() => {
            state.recentActionTimer = null;
            renderRecords();
        }, Math.max(0, nextExpiry - now) + 40);
    }

    function createStatusBadge(record, currentDate, actionRecord = record) {
        const stack = document.createElement("div");
        stack.className = "expired-status-stack";

        const badge = document.createElement("span");
        const status = getStatus(record, currentDate);
        badge.className = `expired-status-badge ${status.className}`;
        badge.textContent = status.label;
        stack.appendChild(badge);

        const recentLabel = getRecentActionLabel(actionRecord);
        if (recentLabel) {
            const actionText = document.createElement("small");
            const actionTypeClass = {
                eksekusi: "is-executed",
                edit: "is-edited",
                update: "is-updated"
            }[actionRecord.lastActionType] || "is-edited";
            actionText.className = `expired-status-recent-action ${actionTypeClass}`;
            actionText.textContent = recentLabel;
            stack.appendChild(actionText);
        }

        return stack;
    }

    function createKeteranganCell(record, currentDate) {
        const cell = document.createElement("td");

        if (record.executionPending === true) {
            const badge = document.createElement("span");
            badge.className = "expired-status-badge expired-status-executed";
            badge.textContent = "Menunggu Update";
            cell.appendChild(badge);
        } else {
            const monthsUntilExpiry = getMonthsUntilExpiry(record, currentDate);
            if (monthsUntilExpiry !== null && monthsUntilExpiry < 0) {
                const badge = document.createElement("span");
                badge.className =
                    "expired-status-badge expired-keterangan-overdue";
                badge.textContent = getKeterangan(record, currentDate);
                cell.appendChild(badge);
            } else {
                cell.textContent = getKeterangan(record, currentDate);
            }
        }

        return cell;
    }

    function closeDetailView() {
        const returnToAdd = state.detailReturnToAdd;
        state.detailReturnToAdd = null;
        state.activeDetailKey = null;
        renderRecords();

        if (returnToAdd) {
            const modal = el("expiredModal");
            if (modal) {
                modal.hidden = false;
                modal.setAttribute("aria-hidden", "false");
            }
            returnToAdd();
        }
    }

    function returnToMainListAfterChange(render = true) {
        const returnToAdd = state.detailReturnToAdd;
        state.detailReturnToAdd = null;
        state.activeDetailKey = null;
        state.currentPage = 1;

        if (returnToAdd) returnToAdd();
        if (render) renderRecords();
    }

    function createDetailView(group, currentDate) {
        const view = el("expiredDetailView");
        if (!view) return;

        view.innerHTML = "";
        const record = group.records[0];

        const modal = document.createElement("section");
        modal.className = "expired-detail-modal";
        modal.setAttribute("aria-labelledby", "expiredDetailTitle");
        modal.setAttribute("aria-modal", "true");
        modal.setAttribute("role", "dialog");

        const header = document.createElement("header");
        header.className = "expired-modal-header";

        const heading = document.createElement("div");

        const title = document.createElement("h3");
        title.id = "expiredDetailTitle";
        title.textContent = "Rincian Data Expired";

        const subtitle = document.createElement("p");
        subtitle.textContent =
            `${group.records.length.toLocaleString("id-ID")} tanggal expired untuk barang ini`;
        heading.append(title, subtitle);

        const closeButton = document.createElement("button");
        closeButton.type = "button";
        closeButton.className = "expired-modal-close";
        closeButton.textContent = "×";
        closeButton.setAttribute("aria-label", "Tutup rincian data expired");
        closeButton.title = "Tutup rincian";
        closeButton.addEventListener("click", closeDetailView);

        header.append(heading, closeButton);
        modal.appendChild(header);

        const modalBody = document.createElement("div");
        modalBody.className = "expired-modal-body expired-detail-modal-body";

        const productCard = document.createElement("section");
        productCard.className = "expired-detail-product-card";
        const stockData = getStockData(record);

        const productTop = document.createElement("div");
        productTop.className = "expired-lookup-result-top";
        const barcode = document.createElement("strong");
        barcode.textContent = record.barcode || "-";
        const rack = document.createElement("span");
        rack.textContent = getRackValue(record) || "-";
        productTop.append(barcode, rack);

        const productName = document.createElement("div");
        productName.className = "expired-lookup-result-name";
        productName.textContent = record.nama || "-";

        const productStock = document.createElement("strong");
        productStock.className = "expired-lookup-result-stock";
        productStock.textContent = `Stok : ${formatStockValue(stockData?.stok)}`;

        productCard.append(productTop, productName, productStock);
        modalBody.appendChild(productCard);

        const section = document.createElement("section");
        section.className = "expired-detail-record-section";
        const sectionTitle = document.createElement("h4");
        sectionTitle.textContent = "Daftar Tanggal Expired";
        section.appendChild(sectionTitle);

        const tableWrapper = document.createElement("div");
        tableWrapper.className = "expired-detail-table-wrapper";
        const table = document.createElement("table");
        table.className = "expired-detail-table";

        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");
        ["Tanggal Expired", "Keterangan", "Status", "Action"].forEach(label => {
            const th = document.createElement("th");
            th.textContent = label;
            headerRow.appendChild(th);
        });
        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");
        group.records.forEach(item => {
            const row = document.createElement("tr");
            if (state.highlightedRecordIds.has(item.id)) {
                row.classList.add("expired-row-new");
                setHighlightAnimationOffset(
                    row,
                    state.recordHighlightStartedAt,
                    RECORD_HIGHLIGHT_DURATION_MS
                );
            }
            const isPastExpiry =
                getStatus(item, currentDate).label === "Perlu eksekusi" &&
                isExpiryDatePassed(item, currentDate);
            if (isPastExpiry) {
                row.classList.add("expired-row-past");
                row.setAttribute("aria-label", "Tanggal expired sudah lewat");
            }

            const dateCell = document.createElement("td");
            dateCell.className = "expired-detail-date-cell";
            const dateText = document.createElement("span");
            dateText.textContent = formatExpiryDate(item);
            dateCell.appendChild(dateText);
            row.appendChild(dateCell);

            row.appendChild(createKeteranganCell(item, currentDate));

            const statusCell = document.createElement("td");
            statusCell.className = "expired-status-cell";
            statusCell.appendChild(createStatusBadge(item, currentDate));
            bindStatusDeleteGesture(statusCell, item);
            row.appendChild(statusCell);

            const actionCell = document.createElement("td");
            actionCell.appendChild(createMainActionButton(group, item, currentDate));
            row.appendChild(actionCell);

            tbody.appendChild(row);
        });
        table.appendChild(tbody);
        tableWrapper.appendChild(table);
        section.appendChild(tableWrapper);
        modalBody.appendChild(section);

        modal.appendChild(modalBody);
        view.appendChild(modal);
    }

    function updateStatusSummary(groups, currentDate) {
        const counts = {
            "Perlu eksekusi": 0,
            "Mendekati Eksekusi": 0,
            "Sudah Eksekusi": 0
        };

        groups.forEach(group => {
            const status = getStatus(group.records[0], currentDate).label;
            if (Object.prototype.hasOwnProperty.call(counts, status)) {
                counts[status] += 1;
            }
        });

        const summaryTargets = [
            ["expiredCountNeeded", counts["Perlu eksekusi"]],
            ["expiredCountApproaching", counts["Mendekati Eksekusi"]],
            ["expiredCountExecuted", counts["Sudah Eksekusi"]]
        ];

        summaryTargets.forEach(([id, count]) => {
            const target = el(id);
            if (target) {
                target.textContent = `${count.toLocaleString("id-ID")} produk`;
            }
        });
    }

    function matchesExpiredSearch(group, query, currentDate) {
        if (!query) return true;

        return group.records.some(record => {
            const status = getStatus(record, currentDate).label;
            const stockData = getStockData(record);
            return [
                record.barcode,
                record.nama,
                getRackValue(record),
                formatStockValue(stockData?.stok),
                formatExpiryDate(record),
                getKeterangan(record, currentDate),
                record.eksekusi || "- 1 Bulan",
                status
            ].some(value => normalizeText(value).includes(query));
        });
    }

    function formatStockValue(value) {
        if (value === null || value === undefined || value === "") return "-";
        const numericValue = Number(String(value).replace(/,/g, ""));
        return Number.isFinite(numericValue)
            ? numericValue.toLocaleString("id-ID")
            : String(value);
    }

    function getStockData(record) {
        return state.stockIndex.get(normalizeCode(record?.barcode)) || null;
    }

    function getRackValue(record) {
        const stockData = getStockData(record);
        return String(stockData?.rak || record?.rak || "").trim();
    }

    async function openInlineExecution(group) {
        if (!group || !group.barcode) return;

        const record = group.records[0];
        const stockData = getStockData(record);
        const confirmed = await window.showAppConfirm("", {
            title: "Konfirmasi Eksekusi",
            messageParts: [
                {
                    text: `Yakin ingin mengeksekusi ${
                        record.nama || record.barcode
                    }?\n\n`
                },
                {
                    text: `Stok: ${formatStockValue(stockData?.stok)}`,
                    strong: true
                }
            ],
            confirmText: "Eksekusi",
            cancelText: "Batal",
            destructive: true
        });

        if (confirmed) await executeInlineProduct(group);
    }

    async function executeInlineProduct(group) {
        if (!group || !group.barcode) return;

        const barcode = normalizeCode(group.barcode);
        if (state.executingBarcodes?.has(barcode)) return;
        if (!state.executingBarcodes) state.executingBarcodes = new Set();
        state.executingBarcodes.add(barcode);

        try {
            if (!state.db) state.db = await openExpiredDatabase();
            const markedAt = new Date().toISOString();
            let updated = false;

            await new Promise((resolve, reject) => {
                const tx = state.db.transaction(EXPIRED_STORE, "readwrite");
                const store = tx.objectStore(EXPIRED_STORE);
                const request = store.getAll();

                request.onsuccess = () => {
                    updated = applyProductExecution(
                        store,
                        request.result || [],
                        barcode,
                        markedAt
                    );
                };
                request.onerror = () => tx.abort();
                tx.oncomplete = resolve;
                tx.onerror = () => reject(
                    tx.error || new Error("Status eksekusi gagal disimpan.")
                );
                tx.onabort = () => reject(
                    tx.error || new Error("Proses eksekusi dibatalkan.")
                );
            });

            if (!updated) {
                throw new Error("Data produk sudah tidak ditemukan. Muat ulang daftar.");
            }

            await loadRecords();
            showSuccess(
                `Berhasil! ${group.records[0].nama || barcode} sudah dieksekusi.`
            );
        } catch (error) {
            showSuccess(
                "Eksekusi gagal disimpan: " +
                (error.message || "kesalahan database."),
                true
            );
        } finally {
            state.executingBarcodes.delete(barcode);
        }
    }

    function createMainActionButton(group, record, currentDate) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "expired-edit-button";

        if (getStatus(record, currentDate).label === "Perlu eksekusi") {
            button.classList.add(
                "expired-edit-button-execution",
                "expired-row-execute-button"
            );
            button.textContent = "Eksekusi";
            button.setAttribute(
                "aria-label",
                `Eksekusi ${record.nama || record.barcode}`
            );
            button.addEventListener("click", () => openInlineExecution(group));
        } else {
            const actionLabel = record.executionPending === true ? "Update" : "Edit";
            if (record.executionPending === true) {
                button.classList.add("expired-edit-button-update");
            }
            button.textContent = actionLabel;
            button.setAttribute(
                "aria-label",
                `${actionLabel} tanggal expired ${record.nama || record.barcode}`
            );
            button.addEventListener("click", () => openEditModal(record));
        }

        return button;
    }

    function createBarcodeCell(row, barcode, isRegistered, showIndicator) {
        const cell = document.createElement("td");
        const content = document.createElement("div");
        content.className = "expired-barcode-content";

        const code = document.createElement("span");
        code.className = "expired-barcode-value";
        code.textContent = String(barcode || "-");
        content.appendChild(code);

        if (showIndicator) {
            const indicator = document.createElement("span");
            indicator.className = isRegistered
                ? "expired-registration-indicator is-registered"
                : "expired-registration-indicator is-not-registered";
            indicator.setAttribute(
                "aria-label",
                isRegistered ? "Produk sudah terdata expired" : "Produk belum terdata expired"
            );
            indicator.title = isRegistered
                ? "Produk sudah terdata expired"
                : "Produk belum terdata expired";

            if (isRegistered && typeof window.getGlobalPopupIconMarkup === "function") {
                indicator.innerHTML = window.getGlobalPopupIconMarkup("success", "solid");
            } else {
                indicator.textContent = "×";
            }

            content.appendChild(indicator);
        }

        cell.appendChild(content);
        row.appendChild(cell);
    }

    function appendExpiredRecordCells(row, group, currentDate) {
        if (!group) {
            for (let index = 0; index < 4; index += 1) {
                addCell(row, "-");
            }
            return;
        }

        const mainRecord = group.records[0];
        const dateCell = document.createElement("td");
        const dateText = document.createElement("span");
        dateText.textContent = formatExpiryDate(mainRecord);
        dateCell.appendChild(dateText);

        if (group.records.length > 1) {
            const moreButton = document.createElement("button");
            moreButton.type = "button";
            moreButton.className = "expired-more-link";
            moreButton.textContent = " ... selengkapnya";
            moreButton.addEventListener("click", () => {
                state.activeDetailKey = group.key;
                renderRecords();
            });
            dateCell.appendChild(moreButton);
        }
        row.appendChild(dateCell);
        row.appendChild(createKeteranganCell(mainRecord, currentDate));

        const statusCell = document.createElement("td");
        statusCell.className = "expired-status-cell";
        statusCell.appendChild(createStatusBadge(
            mainRecord,
            currentDate,
            group.latestActionRecord || mainRecord
        ));
        bindStatusDeleteGesture(statusCell, mainRecord);
        row.appendChild(statusCell);

        const actionCell = document.createElement("td");
        actionCell.appendChild(
            createMainActionButton(group, mainRecord, currentDate)
        );
        row.appendChild(actionCell);
    }

    function matchesStockItemSearch(stockItem, group, query, currentDate) {
        if (!query) return true;

        const stockMatches = [
            stockItem.kode,
            stockItem.nama,
            stockItem.rak,
            formatStockValue(stockItem.stok)
        ].some(value => normalizeText(value).includes(query));

        return stockMatches || Boolean(
            group && matchesExpiredSearch(group, query, currentDate)
        );
    }

    function renderRecords() {
        const body = el("expiredTableBody");
        const listView = el("expiredListView");
        const detailView = el("expiredDetailView");
        if (!body || !listView || !detailView) return;

        const query = normalizeText(el("expiredSearch")?.value || "");
        const statusFilter = el("expiredStatusFilter")?.value || "all";
        const checkDataEnabled = Boolean(el("expiredCheckDataToggle")?.checked);
        const checkDataFilter = el("expiredCheckDataFilter")?.value || "all";
        const currentDate = new Date();
        const rackQuery = state.selectedRackFilter;
        const groups = groupRecordsByProduct(state.records);
        scheduleRecentActionRefresh(groups);
        updateStatusSummary(groups, currentDate);

        const activeGroup = groups.find(group => group.key === state.activeDetailKey);
        if (activeGroup) {
            listView.hidden = false;
            detailView.hidden = false;
            detailView.setAttribute("aria-hidden", "false");
            createDetailView(activeGroup, currentDate);
            return;
        }

        state.activeDetailKey = null;
        listView.hidden = false;
        detailView.hidden = true;
        detailView.setAttribute("aria-hidden", "true");

        let filteredItems;
        if (checkDataEnabled) {
            const groupsByBarcode = new Map(
                groups.map(group => [group.barcode, group])
            );

            filteredItems = state.stockRows.map((stockItem, index) => ({
                key: `stock-${stockItem.id}-${index}`,
                stock: stockItem,
                group: groupsByBarcode.get(normalizeCode(stockItem.kode)) || null
            })).filter(item => {
                const isRegistered = Boolean(item.group);
                if (checkDataFilter === "registered" && !isRegistered) return false;
                if (checkDataFilter === "not-registered" && isRegistered) return false;

                const applyStatusFilter = statusFilter !== "all" &&
                    checkDataFilter !== "not-registered";
                if (
                    applyStatusFilter &&
                    (!item.group || getStatus(item.group.records[0], currentDate).label !== statusFilter)
                ) {
                    return false;
                }

                const rackMatches = !rackQuery ||
                    normalizeRack(item.stock.rak) === rackQuery;
                return rackMatches && matchesStockItemSearch(
                    item.stock,
                    item.group,
                    query,
                    currentDate
                );
            });
        } else {
            filteredItems = groups.filter(group => {
                const mainRecord = group.records[0];
                const mainStatus = getStatus(mainRecord, currentDate).label;
                const rack = getRackValue(mainRecord);
                const matchesStatus = statusFilter === "all" || mainStatus === statusFilter;
                const matchesRack = !rackQuery || normalizeRack(rack) === rackQuery;

                return matchesStatus && matchesRack &&
                    matchesExpiredSearch(group, query, currentDate);
            }).map(group => ({
                key: group.key,
                group,
                stock: getStockData(group.records[0])
            }));
        }

        state.filteredGroupCount = filteredItems.length;
        const totalPages = Math.max(1, Math.ceil(filteredItems.length / state.pageSize));
        state.currentPage = Math.min(Math.max(1, state.currentPage), totalPages);
        const start = (state.currentPage - 1) * state.pageSize;
        const end = Math.min(start + state.pageSize, filteredItems.length);
        const pageItems = filteredItems.slice(start, end);

        body.replaceChildren();
        if (!filteredItems.length) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 8;
            cell.className = "expired-empty-cell";

            if (checkDataEnabled && !state.stockRows.length) {
                cell.textContent = "Data Stok Toko belum tersedia.";
            } else if (query || rackQuery || statusFilter !== "all") {
                cell.textContent = "Data tidak ditemukan.";
            } else if (checkDataEnabled && checkDataFilter === "not-registered") {
                cell.textContent = "Semua produk Stok Toko sudah terdata expired.";
            } else if (checkDataEnabled && checkDataFilter === "registered") {
                cell.textContent = "Belum ada produk Stok Toko yang terdata expired.";
            } else {
                cell.textContent = state.records.length
                    ? "Data tidak ditemukan."
                    : "Belum ada data expired.";
            }

            row.appendChild(cell);
            body.appendChild(row);
        } else {
            const fragment = document.createDocumentFragment();
            pageItems.forEach(item => {
                const group = item.group;
                const stockItem = item.stock || {};
                const mainRecord = group?.records[0] || null;
                const row = document.createElement("tr");

                if (
                    group &&
                    group.records.some(record => state.highlightedRecordIds.has(record.id))
                ) {
                    row.classList.add("expired-row-new");
                    setHighlightAnimationOffset(
                        row,
                        state.recordHighlightStartedAt,
                        RECORD_HIGHLIGHT_DURATION_MS
                    );
                }

                if (mainRecord) {
                    const isPastExpiry =
                        getStatus(mainRecord, currentDate).label === "Perlu eksekusi" &&
                        isExpiryDatePassed(mainRecord, currentDate);

                    if (isPastExpiry) {
                        row.classList.add("expired-row-past");
                        row.setAttribute("aria-label", "Tanggal expired sudah lewat");
                    }
                }

                createBarcodeCell(
                    row,
                    stockItem.kode || mainRecord?.barcode,
                    Boolean(group),
                    checkDataEnabled
                );
                addCell(row, stockItem.nama || mainRecord?.nama || "-");
                addCell(row, formatStockValue(stockItem.stok));
                addCell(row, stockItem.rak || "-");
                appendExpiredRecordCells(row, group, currentDate);
                fragment.appendChild(row);
            });
            body.appendChild(fragment);
        }

        const showing = el("expiredShowingCount");
        if (showing) {
            showing.textContent =
                `Showing ${(end - start).toLocaleString("id-ID")} of ` +
                `${filteredItems.length.toLocaleString("id-ID")} item`;
        }

        const pageInfo = el("expiredPageInfo");
        if (pageInfo) {
            pageInfo.textContent = `Halaman ${state.currentPage} / ${totalPages}`;
        }
        const previousButton = el("expiredPagePrev");
        const nextButton = el("expiredPageNext");
        if (previousButton) previousButton.disabled = state.currentPage <= 1;
        if (nextButton) nextButton.disabled = state.currentPage >= totalPages;

    }

    function addCell(row, value, blankWhenEmpty = false) {
        const cell = document.createElement("td");
        const text = String(value ?? "").trim();

        if (blankWhenEmpty) {
            const placeholderValues = [
                "",
                "—",
                "-",
                "rak tidak ditemukan"
            ];
            const normalizedText = text.toLocaleLowerCase("id-ID");
            cell.textContent = placeholderValues.includes(normalizedText)
                ? ""
                : text;
        } else {
            cell.textContent = text || "—";
        }

        row.appendChild(cell);
    }

    async function loadRecords(skipRender = false) {
        if (!state.db) state.db = await openExpiredDatabase();
        const records = await readAll(state.db, EXPIRED_STORE);
        state.records = await keepLatestRecords(state.db, records);
        buildExecutionProductIndexes();
        if (!skipRender) renderRecords();
    }

    function buildExecutionProductIndexes() {
        const groups = groupRecordsByProduct(state.records);
        state.executionProducts = groups.map(group => {
            const firstRecord = group.records[0];
            return {
                kode: normalizeCode(firstRecord.barcode || group.barcode),
                nama: String(firstRecord.nama || ""),
                rak: String(firstRecord.rak || "")
            };
        });

        state.executionCodeIndex = new Map();
        state.executionFirstCharIndex = new Map();

        state.executionProducts.forEach(product => {
            const code = normalizeCode(product.kode);
            if (!code) return;

            state.executionCodeIndex.set(normalizeText(code), product);
            const keys = new Set([code[0].toLocaleLowerCase("id-ID")]);
            normalizeText(product.nama)
                .split(/[^\p{L}\p{N}]+/u)
                .filter(Boolean)
                .forEach(token => keys.add(token[0]));

            keys.forEach(key => {
                if (!state.executionFirstCharIndex.has(key)) {
                    state.executionFirstCharIndex.set(key, []);
                }
                state.executionFirstCharIndex.get(key).push(product);
            });
        });
    }

    function findExecutionProducts(query) {
        const q = normalizeText(query);
        if (!q) return [];

        const exact = state.executionCodeIndex.get(
            normalizeText(normalizeCode(query))
        );
        if (exact) return [exact];

        const bucket = state.executionFirstCharIndex.get(q[0]) || [];
        const matches = [];

        for (const product of bucket) {
            const code = normalizeText(product.kode);
            const name = normalizeText(product.nama);
            const tokenMatch = name
                .split(/[^\p{L}\p{N}]+/u)
                .some(token => token.startsWith(q));

            if (code.startsWith(q) || tokenMatch || name.startsWith(q)) {
                matches.push(product);
                if (matches.length >= MAX_SUGGESTIONS) break;
            }
        }

        return matches;
    }

    function renderExecutionAutocomplete() {
        const input = el("expiredExecutionSearch");
        const list = el("expiredExecutionAutocomplete");
        if (!input || !list) return;

        const query = input.value.trim();
        list.innerHTML = "";
        if (!query) {
            list.hidden = true;
            return;
        }

        const products = findExecutionProducts(query);
        if (!products.length) {
            const empty = document.createElement("div");
            empty.className = "expired-autocomplete-empty";
            empty.textContent = "Produk tidak ditemukan.";
            list.appendChild(empty);
            list.hidden = false;
            return;
        }

        products.forEach(product => {
            const option = document.createElement("button");
            option.type = "button";
            option.className = "expired-autocomplete-option";

            const barcode = document.createElement("strong");
            barcode.textContent = product.kode;
            const name = document.createElement("span");
            name.textContent = product.nama || "Nama barang tidak tersedia";
            option.append(barcode, document.createTextNode(" : "), name);
            option.addEventListener("pointerdown", event => event.preventDefault());
            option.addEventListener("click", () => selectExecutionProduct(product));
            list.appendChild(option);
        });

        list.hidden = false;
    }

    function selectExecutionProduct(product) {
        state.executionSelectedProduct = product;
        el("expiredExecutionSearch").value = `${product.kode} : ${product.nama}`;
        updateSearchClearButton(el("expiredExecutionSearch"));
        el("expiredExecutionAutocomplete").hidden = true;

        const stockData = state.stockIndex.get(normalizeCode(product.kode));
        const rack = String(stockData?.rak || product.rak || "").trim();
        el("expiredExecutionResultBarcode").textContent = product.kode;
        el("expiredExecutionResultRack").textContent = rack;
        el("expiredExecutionResultName").textContent =
            product.nama || "Nama barang tidak tersedia";
        el("expiredExecutionResultStock").textContent =
            `Stok : ${formatStockValue(stockData?.stok)}`;
        el("expiredExecutionLookupResult").hidden = false;

        state.scanMode = false;
        state.scanTarget = "execution";
        el("scanExpiredExecutionBarcode").classList.remove("is-scanning");
        renderScanButton("Scan", "execution");
    }

    function clearExecutionSelectedProduct(clearInput = true) {
        state.executionSelectedProduct = null;
        const input = el("expiredExecutionSearch");
        if (input) {
            if (clearInput) input.value = "";
            updateSearchClearButton(input);
            input.placeholder = "Search....";
        }
        if (el("expiredExecutionAutocomplete")) {
            el("expiredExecutionAutocomplete").hidden = true;
        }
        if (el("expiredExecutionLookupResult")) {
            el("expiredExecutionLookupResult").hidden = true;
        }
    }

    function addExecutionDraft() {
        const product = state.executionSelectedProduct;
        if (!product) {
            renderExecutionAutocomplete();
            el("expiredExecutionSearch").focus();
            return;
        }

        const barcode = normalizeCode(product.kode);
        const duplicate = state.executionDrafts.some(
            draft => normalizeCode(draft.kode) === barcode
        );
        if (duplicate) {
            clearExecutionSelectedProduct();
            el("expiredExecutionSearch").focus();
            return;
        }

        state.executionDrafts.push({ ...product });
        renderExecutionDrafts();
        clearExecutionSelectedProduct();
        el("expiredExecutionSearch").focus();
    }

    function renderExecutionDrafts() {
        const list = el("expiredExecutionDraftList");
        if (!list) return;
        list.innerHTML = "";

        if (!state.executionDrafts.length) {
            const empty = document.createElement("p");
            empty.className = "expired-execution-empty";
            empty.textContent = "Belum ada produk di daftar input.";
            list.appendChild(empty);
            return;
        }

        state.executionDrafts.forEach((product, index) => {
            const card = document.createElement("article");
            card.className = "expired-execution-draft-card";

            const top = document.createElement("div");
            top.className = "expired-lookup-result-top";
            const barcode = document.createElement("strong");
            barcode.textContent = product.kode;
            const rack = document.createElement("span");
            const stockData = state.stockIndex.get(normalizeCode(product.kode));
            rack.textContent = stockData?.rak || product.rak || "";

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "expired-execution-draft-remove";
            remove.setAttribute(
                "aria-label",
                `Hapus ${product.nama || product.kode} dari daftar input`
            );
            remove.title = "Hapus dari daftar input";
            remove.innerHTML =
                '<svg viewBox="0 0 24 24" aria-hidden="true" ' +
                'focusable="false">' +
                '<path d="M3 6h18M8 6V4h8v2" />' +
                '<path d="M19 6l-1 14H6L5 6" />' +
                '<path d="M10 11v5M14 11v5" />' +
                '</svg>';
            remove.addEventListener("click", () => {
                state.executionDrafts.splice(index, 1);
                renderExecutionDrafts();
            });

            top.append(barcode, rack, remove);

            const name = document.createElement("div");
            name.className = "expired-lookup-result-name";
            name.textContent = product.nama || "Nama barang tidak tersedia";

            const stock = document.createElement("strong");
            stock.className = "expired-lookup-result-stock";
            stock.textContent = `Stok : ${formatStockValue(stockData?.stok)}`;

            card.append(top, name, stock);
            list.appendChild(card);
        });
    }

    function openExecutionModal() {
        stopCameraScanner();
        state.executionDrafts = [];
        state.scanTarget = "execution";
        state.scanMode = false;
        clearExecutionSelectedProduct();
        renderExecutionDrafts();

        const modal = el("expiredExecutionModal");
        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");
        el("expiredExecutionSearch").focus();
    }

    function closeExecutionModal() {
        stopCameraScanner();
        const modal = el("expiredExecutionModal");
        if (modal) {
            modal.hidden = true;
            modal.setAttribute("aria-hidden", "true");
        }
        state.executionDrafts = [];
        state.scanMode = false;
        state.scanTarget = "add";
        clearExecutionSelectedProduct();
        renderExecutionDrafts();
    }

    async function confirmExecution() {
        if (!state.executionDrafts.length) {
            showSuccess("Pilih minimal satu produk untuk dieksekusi.", true);
            return;
        }

        const button = el("confirmExpiredExecution");
        if (!button || button.disabled) return;

        const selectedBarcodes = new Set(
            state.executionDrafts
                .map(product => normalizeCode(product.kode))
                .filter(Boolean)
        );
        if (!selectedBarcodes.size) return;

        const stockLines = state.executionDrafts.map(product => {
            const stockData = state.stockIndex.get(normalizeCode(product.kode));
            return `${product.nama || product.kode}: ${formatStockValue(stockData?.stok)}`;
        });
        const stockMessage = stockLines.length === 1
            ? `Stok: ${stockLines[0]}`
            : `Stok:\n${stockLines.join("\n")}`;
        const confirmed = await window.showAppConfirm("", {
            title: "Konfirmasi Eksekusi",
            messageParts: [
                {
                    text: `Yakin ingin mengeksekusi ${
                        selectedBarcodes.size.toLocaleString("id-ID")
                    } produk?\n\n`
                },
                {
                    text: stockMessage,
                    strong: true
                }
            ],
            confirmText: "Eksekusi",
            cancelText: "Batal",
            destructive: true
        });
        if (!confirmed) return;

        button.disabled = true;
        button.textContent = "Memproses...";

        try {
            if (!state.db) state.db = await openExpiredDatabase();

            const markedAt = new Date().toISOString();
            let matchedProducts = 0;

            await new Promise((resolve, reject) => {
                const tx = state.db.transaction(EXPIRED_STORE, "readwrite");
                const store = tx.objectStore(EXPIRED_STORE);
                const request = store.getAll();

                request.onsuccess = () => {
                    const records = request.result || [];
                    selectedBarcodes.forEach(barcode => {
                        if (applyProductExecution(store, records, barcode, markedAt)) {
                            matchedProducts += 1;
                        }
                    });
                };
                request.onerror = () => tx.abort();
                tx.oncomplete = resolve;
                tx.onerror = () => reject(
                    tx.error || new Error("Status eksekusi gagal disimpan.")
                );
                tx.onabort = () => reject(
                    tx.error || new Error("Proses eksekusi dibatalkan.")
                );
            });

            if (!matchedProducts) {
                showSuccess(
                    "Produk yang dipilih sudah tidak ditemukan di Data Expired. " +
                    "Muat ulang daftar lalu coba lagi.",
                    true
                );
                return;
            }

            await loadRecords();
            closeExecutionModal();

            const partialResult = matchedProducts < selectedBarcodes.size;
            showSuccess(
                partialResult
                    ? `${matchedProducts} dari ${selectedBarcodes.size} produk berhasil dieksekusi.`
                    : `Berhasil! ${matchedProducts.toLocaleString("id-ID")} produk sudah dieksekusi.`,
                partialResult
            );
        } catch (error) {
            showSuccess(
                "Eksekusi gagal disimpan: " +
                (error.message || "kesalahan database."),
                true
            );
        } finally {
            button.disabled = false;
            button.textContent = "Eksekusi";
        }
    }

    function setDateFieldError(field, visible) {
        const error = el(field === "month" ? "expiredMonthError" : "expiredDayError");
        const input = el(field === "month" ? "expiredMonth" : "expiredDay");
        if (error) error.hidden = !visible;
        if (input) input.setAttribute("aria-invalid", visible ? "true" : "false");
    }

    function clearDateFieldErrors() {
        setDateFieldError("month", false);
        setDateFieldError("day", false);
    }

    function openModal() {
        const modal = el("expiredModal");
        state.scanTarget = "add";
        state.editingRecord = null;
        state.drafts = [];
        clearDraftHighlights();
        state.additionalExpiryBarcode = null;
        modal.classList.remove("is-editing");
        el("expiredModalTitle").textContent = "Tambah Data Expired";
        el("expiredModalDescription").textContent =
            "Tambahkan beberapa barang, lalu simpan sekaligus.";
        el("expiredOkBtn").textContent = "Oke";
        el("expiredOkBtn").disabled = false;
        clearDateFieldErrors();
        el("saveExpiredBatch").hidden = false;
        el("deleteExpiredRecord").hidden = true;
        el("deleteExpiredRecord").disabled = false;

        clearSelectedProduct();
        el("expiredMonth").value = "";
        el("expiredYear").value = String(getLastUsedYear());
        el("expiredExecution").value = "- 1 Bulan";
        el("expiredRackValidation").value = "";
        el("expiredOpnameField").hidden = false;
        el("expiredOpnameToggle").checked = false;
        setDateEntryMode(false);

        const resultCard = el("expiredLookupResult");
        if (resultCard) resultCard.hidden = true;
        state.scanMode = false;
        el("scanExpiredBarcode").classList.remove("is-scanning");
        renderScanButton("Scan");
        setLookupMessage("Menyiapkan indeks pencarian dari Stok Toko...");
        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");
        renderDrafts();
        loadLookupIndexes().then(() => {
            if (state.products.length) el("expiredProductSearch").focus();
        }).catch(() => {});
    }

    function openEditModal(record) {
        stopCameraScanner();
        state.scanTarget = "add";
        state.drafts = [];
        state.editingRecord = record;

        const modal = el("expiredModal");
        modal.classList.add("is-editing");
        const isExecutionUpdate = record.executionPending === true;
        el("expiredModalTitle").textContent = isExecutionUpdate
            ? "Update Data Expired"
            : "Edit Data Expired";
        el("expiredModalDescription").textContent =
            "Perbarui tanggal expired atau perintah eksekusi produk ini.";
        el("expiredOkBtn").textContent = isExecutionUpdate ? "Update" : "Simpan";
        el("saveExpiredBatch").hidden = true;
        el("expiredOpnameField").hidden = true;
        el("expiredOpnameToggle").checked = false;
        el("deleteExpiredRecord").hidden = false;
        el("deleteExpiredRecord").disabled = false;
        clearDateFieldErrors();
        el("expiredModalFooter").appendChild(el("expiredOkBtn"));

        clearSelectedProduct();
        selectProduct(
            {
                kode: record.barcode,
                nama: record.nama
            },
            record.rak || "",
            { skipUpdateConfirmation: true }
        );
        el("expiredMonth").value = String(record.bulan || "");
        el("expiredYear").value = String(record.tahun || new Date().getFullYear());
        el("expiredExecution").value =
            /- 2 Bulan/i.test(record.eksekusi || "")
                ? "- 2 Bulan"
                : "- 1 Bulan";
        setDateEntryMode(
            record.tanggal !== null &&
            record.tanggal !== undefined &&
            record.tanggal !== ""
        );
        el("expiredDay").value = record.tanggal ? String(record.tanggal) : "";

        setLookupMessage("Data produk otomatis diambil dari baris yang dipilih.");
        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");
        renderDrafts();
    }

    function closeModal() {
        stopCameraScanner();
        hideLookupInputWarnings();
        const modal = el("expiredModal");
        modal.hidden = true;
        modal.setAttribute("aria-hidden", "true");
        modal.classList.remove("is-editing");
        el("expiredOpnameField").hidden = true;
        el("expiredOpnameToggle").checked = false;
        state.drafts = [];
        clearDraftHighlights();
        state.selectedProduct = null;
        state.selectedRack = "";
        state.existingProductConfirmationPending = false;
        state.additionalExpiryBarcode = null;
        state.editingRecord = null;
        state.scanMode = false;
        state.scanTarget = "add";
        setDateEntryMode(false);
        el("saveExpiredBatch").hidden = false;
        el("deleteExpiredRecord").hidden = true;
        el("deleteExpiredRecord").disabled = false;
        el("expiredDateRow").appendChild(el("expiredOkBtn"));
        el("expiredOkBtn").textContent = "Oke";
        clearDateFieldErrors();
        el("expiredOkBtn").disabled = false;
    }

    function hideLookupInputWarnings() {
        const warning = el("expiredLookupInputWarning");
        if (warning) {
            warning.hidden = true;
            warning.classList.remove("is-visible", "is-blinking");
        }

        if (state.lookupWarningBlinkTimer) {
            window.clearTimeout(state.lookupWarningBlinkTimer);
            state.lookupWarningBlinkTimer = null;
        }
    }

    function showLookupInputWarnings() {
        hideLookupInputWarnings();

        const warning = el("expiredLookupInputWarning");
        if (!warning) return;

        warning.hidden = false;
        warning.classList.add("is-visible", "is-blinking");
        state.lookupWarningBlinkTimer = window.setTimeout(() => {
            warning.classList.remove("is-blinking");
            state.lookupWarningBlinkTimer = null;
        }, 3000);
    }

    async function addDraft() {
        const product = state.selectedProduct;
        const month = Number(el("expiredMonth").value);
        const year = Number(el("expiredYear").value);

        if (state.existingProductConfirmationPending) {
            setLookupMessage("Selesaikan konfirmasi produk terlebih dahulu.", true);
            return;
        }

        if (!product) {
            showLookupInputWarnings();
            el("expiredProductSearch").focus();
            return;
        }

        const monthMissing = !month;
        const dayMissing = el("expiredDateToggle").checked && !el("expiredDay").value.trim();
        setDateFieldError("month", monthMissing);
        setDateFieldError("day", dayMissing);
        if (monthMissing || dayMissing) {
            el(monthMissing ? "expiredMonth" : "expiredDay").focus();
            return;
        }
        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
            setLookupMessage("Tahun expired harus antara 2000 sampai 2100.", true);
            el("expiredYear").focus();
            return;
        }

        const dateEntry = readOptionalExpiryDay(month, year);
        if (dateEntry.error) {
            setLookupMessage(dateEntry.error, true);
            el("expiredDay").focus();
            return;
        }
        setDateFieldError("day", false);

        const barcode = normalizeCode(product.kode);
        const stock = state.stockIndex.get(barcode);
        const execution = el("expiredExecution").value || "- 1 Bulan";
        const draft = {
            draftId: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
            sourceType: "new",
            barcode,
            nama: String(product.nama || ""),
            rak: state.selectedRack || stock?.rak || "",
            bulan: month,
            tahun: year,
            tanggal: dateEntry.day,
            eksekusi: execution
        };
        const key = getRecordKey(draft);

        if (!key) {
            showSuccess("Barcode atau tanggal expired tidak valid.", true);
            return;
        }

        const duplicateInDrafts = state.drafts.some(
            item => getRecordKey(item) === key
        );
        if (duplicateInDrafts) {
            showDuplicateExpiryWarning();
            return;
        }

        const hasExistingProduct = state.records.some(
            record => normalizeCode(record.barcode) === barcode
        );
        const confirmedExistingProduct = state.additionalExpiryBarcode === barcode;

        if (hasExistingProduct && !confirmedExistingProduct) {
            showSuccess(
                "Konfirmasi penambahan produk belum diselesaikan. Pilih produk kembali.",
                true
            );
            return;
        }

        rememberExpiryYear(year);
        addDraftToList(draft);
        state.additionalExpiryBarcode = null;
        clearSelectedProduct();
        el("expiredDay").value = "";
        setLookupMessage(
            `Tanggal expired ditambahkan ke daftar input (${state.drafts.length}).`
        );
        el("expiredProductSearch").focus();
    }

    function setHighlightAnimationOffset(row, startedAt, duration) {
        if (!startedAt) return;

        const elapsed = Math.min(
            Date.now() - startedAt,
            duration
        ) / 1000;
        row.style.setProperty(
            "--expired-highlight-delay",
            `-${elapsed.toFixed(3)}s`
        );
    }

    function addDraftToList(draft) {
        state.drafts.unshift(draft);
        state.highlightedDraftIds.add(draft.draftId);
        state.highlightedDraftStartedAt.set(draft.draftId, Date.now());

        const existingTimer = state.draftHighlightTimers.get(draft.draftId);
        if (existingTimer) window.clearTimeout(existingTimer);

        const timer = window.setTimeout(() => {
            state.highlightedDraftIds.delete(draft.draftId);
            state.highlightedDraftStartedAt.delete(draft.draftId);
            state.draftHighlightTimers.delete(draft.draftId);
            renderDrafts();
        }, DRAFT_HIGHLIGHT_DURATION_MS);
        state.draftHighlightTimers.set(draft.draftId, timer);
        renderDrafts();
    }

    function clearDraftHighlights() {
        state.draftHighlightTimers.forEach(timer => window.clearTimeout(timer));
        state.draftHighlightTimers.clear();
        state.highlightedDraftIds.clear();
        state.highlightedDraftStartedAt.clear();
    }

    function highlightSavedRecords(recordIds) {
        if (state.recordHighlightTimer !== null) {
            window.clearTimeout(state.recordHighlightTimer);
            state.recordHighlightTimer = null;
        }

        state.highlightedRecordIds = new Set(recordIds);
        state.recordHighlightStartedAt = state.highlightedRecordIds.size
            ? Date.now()
            : 0;
        renderRecords();
        if (!state.highlightedRecordIds.size) return;

        state.recordHighlightTimer = window.setTimeout(() => {
            state.highlightedRecordIds.clear();
            state.recordHighlightStartedAt = 0;
            state.recordHighlightTimer = null;
            renderRecords();
        }, RECORD_HIGHLIGHT_DURATION_MS);
    }

    function renderDrafts() {
        const body = el("expiredDraftTableBody");
        if (!body) return;

        body.innerHTML = "";
        if (!state.drafts.length) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");
            cell.colSpan = 5;
            cell.className = "expired-empty-cell";
            cell.textContent = "Belum ada barang di daftar simpan.";
            row.appendChild(cell);
            body.appendChild(row);
        } else {
            state.drafts.forEach(draft => {
                const row = document.createElement("tr");
                const isCurrentData = draft.sourceType === "current";

                if (isCurrentData) {
                    row.classList.add("expired-draft-row-current");
                } else if (state.highlightedDraftIds.has(draft.draftId)) {
                    row.classList.add("expired-draft-row-new");
                    setHighlightAnimationOffset(
                        row,
                        state.highlightedDraftStartedAt.get(draft.draftId),
                        DRAFT_HIGHLIGHT_DURATION_MS
                    );
                }

                const barcodeCell = document.createElement("td");
                barcodeCell.appendChild(document.createTextNode(draft.barcode));
                const sourceLabel = document.createElement("small");
                sourceLabel.className = isCurrentData
                    ? "expired-draft-source-label is-current"
                    : "expired-draft-source-label is-new";
                sourceLabel.textContent = isCurrentData
                    ? "Data saat ini"
                    : "Data Terbaru";
                barcodeCell.appendChild(document.createElement("br"));
                barcodeCell.appendChild(sourceLabel);
                row.appendChild(barcodeCell);

                addCell(row, draft.nama);
                addCell(row, draft.rak, true);
                addCell(row, formatExpiryDate(draft));

                const actionCell = document.createElement("td");
                const actions = document.createElement("div");
                actions.className = "expired-draft-actions";

                if (isCurrentData) {
                    const addButton = document.createElement("button");
                    addButton.type = "button";
                    addButton.className = "expired-draft-current-add-button";
                    addButton.textContent = "Tambah";
                    addButton.setAttribute(
                        "aria-label",
                        `Tambah tanggal expired untuk ${draft.nama || draft.barcode}`
                    );
                    addButton.addEventListener("click", () => {
                        prepareAdditionalExpiry(draft);
                    });
                    actions.appendChild(addButton);
                } else {
                    const addDateButton = document.createElement("button");
                    addDateButton.type = "button";
                    addDateButton.className = "expired-add-date-button";
                    addDateButton.textContent = "+";
                    addDateButton.setAttribute(
                        "aria-label",
                        `Tambah tanggal expired lain untuk ${draft.nama || draft.barcode}`
                    );
                    addDateButton.title = "Tambah tanggal expired lain untuk produk ini";
                    addDateButton.addEventListener("click", () => {
                        prepareAdditionalExpiry(draft);
                    });

                    const removeButton = document.createElement("button");
                    removeButton.type = "button";
                    removeButton.className = "expired-delete-button";
                    removeButton.textContent = "×";
                    removeButton.setAttribute(
                        "aria-label",
                        `Hapus ${draft.nama || draft.barcode} dari daftar input`
                    );
                    removeButton.title = "Hapus dari daftar input";
                    removeButton.addEventListener("click", () => {
                        const timer = state.draftHighlightTimers.get(draft.draftId);
                        if (timer) window.clearTimeout(timer);
                        state.draftHighlightTimers.delete(draft.draftId);
                        state.highlightedDraftIds.delete(draft.draftId);
                        state.highlightedDraftStartedAt.delete(draft.draftId);
                        state.drafts = state.drafts.filter(
                            item => item.draftId !== draft.draftId
                        );
                        renderDrafts();
                    });

                    actions.append(addDateButton, removeButton);
                }

                actionCell.appendChild(actions);
                row.appendChild(actionCell);
                body.appendChild(row);
            });
        }

        const saveButton = el("saveExpiredBatch");
        if (saveButton) {
            const newDraftCount = state.drafts.filter(
                draft => draft.sourceType !== "current"
            ).length;
            saveButton.disabled = newDraftCount === 0;
            saveButton.textContent = newDraftCount
                ? `Simpan (${newDraftCount})`
                : "Simpan";
        }
    }

    async function saveEditedRecord() {
        const original = state.editingRecord;
        const button = el("expiredOkBtn");
        if (!original || !state.selectedProduct) return;

        const month = Number(el("expiredMonth").value);
        const year = Number(el("expiredYear").value);
        const monthMissing = !month;
        const dayMissing = el("expiredDateToggle").checked && !el("expiredDay").value.trim();
        setDateFieldError("month", monthMissing);
        setDateFieldError("day", dayMissing);
        if (monthMissing || dayMissing) {
            el(monthMissing ? "expiredMonth" : "expiredDay").focus();
            return;
        }
        if (!Number.isInteger(year) || year < 2000 || year > 2100) {
            setLookupMessage("Tahun expired harus antara 2000 sampai 2100.", true);
            el("expiredYear").focus();
            return;
        }

        const dateEntry = readOptionalExpiryDay(month, year);
        if (dateEntry.error) {
            setLookupMessage(dateEntry.error, true);
            el("expiredDay").focus();
            return;
        }
        setDateFieldError("day", false);

        const barcode = normalizeCode(state.selectedProduct.kode || original.barcode);
        rememberExpiryYear(year);

        const isExecutionUpdate = original.executionPending === true;
        const replaceProductHistory =
            isExecutionUpdate && barcode === normalizeCode(original.barcode);
        const actionTimestamp = new Date().toISOString();
        const {
            executionPending,
            executionMarkedAt,
            ...originalRecord
        } = original;

        const updatedRecord = {
            ...originalRecord,
            barcode,
            nama: String(state.selectedProduct.nama || original.nama || ""),
            rak: state.selectedRack || original.rak || "",
            bulan: month,
            tahun: year,
            tanggal: dateEntry.day,
            tahunBulan: `${year}-${String(month).padStart(2, "0")}`,
            eksekusi: el("expiredExecution").value || "- 1 Bulan",
            lastActionAt: actionTimestamp,
            lastActionType: isExecutionUpdate ? "update" : "edit",
            updatedAt: actionTimestamp
        };

        const submitLabel = isExecutionUpdate ? "Update" : "Simpan";
        button.disabled = true;
        button.textContent = "Menyimpan...";

        try {
            if (!state.db) state.db = await openExpiredDatabase();

            let originalMissing = false;
            let duplicateDateFound = false;
            await new Promise((resolve, reject) => {
                const tx = state.db.transaction(EXPIRED_STORE, "readwrite");
                const store = tx.objectStore(EXPIRED_STORE);
                const getAllRequest = store.getAll();

                getAllRequest.onsuccess = () => {
                    const existingRecords = getAllRequest.result || [];
                    originalMissing = !existingRecords.some(
                        existing => existing.id === original.id
                    );
                    if (originalMissing) return;

                    const updatedKey = getRecordKey(updatedRecord);
                    duplicateDateFound = existingRecords.some(existing =>
                        existing.id !== original.id &&
                        getRecordKey(existing) === updatedKey &&
                        !(
                            replaceProductHistory &&
                            normalizeCode(existing.barcode) === barcode
                        )
                    );
                    if (duplicateDateFound) return;

                    if (replaceProductHistory) {
                        existingRecords.forEach(existing => {
                            if (
                                existing.id !== original.id &&
                                normalizeCode(existing.barcode) === barcode
                            ) {
                                store.delete(existing.id);
                            }
                        });
                    }

                    // Edit biasa memperbarui satu record. Update hanya mengganti
                    // riwayat produk bila record asal berstatus Menunggu Update.
                    store.put(updatedRecord);
                };

                getAllRequest.onerror = () => tx.abort();
                tx.oncomplete = resolve;
                tx.onerror = () => reject(
                    tx.error || new Error("Data expired gagal diperbarui.")
                );
                tx.onabort = () => reject(
                    tx.error || new Error("Perubahan data dibatalkan.")
                );
            });

            if (originalMissing) {
                setLookupMessage(
                    "Data yang akan diperbarui sudah tidak ditemukan. Muat ulang Data Expired.",
                    true
                );
                button.disabled = false;
                button.textContent = submitLabel;
                return;
            }

            if (duplicateDateFound) {
                setLookupMessage(
                    "Tanggal expired tersebut sudah digunakan oleh catatan lain untuk produk ini.",
                    true
                );
                button.disabled = false;
                button.textContent = submitLabel;
                return;
            }

            await loadRecords(true);
            closeModal();
            returnToMainListAfterChange();
            showSuccess("Berhasil! Data expired telah diperbarui.");
        } catch (error) {
            setLookupMessage(
                "Data gagal diperbarui: " +
                (error.message || "kesalahan database."),
                true
            );
            button.disabled = false;
            button.textContent = submitLabel;
        }
    }

    async function saveBatch() {
        const draftsToSave = state.drafts.filter(
            draft => draft.sourceType !== "current"
        );
        if (!draftsToSave.length) return;

        const saveButton = el("saveExpiredBatch");
        const addToOpname = el("expiredOpnameToggle")?.checked === true;
        saveButton.disabled = true;
        saveButton.textContent = "Menyimpan...";

        try {
            if (!state.db) {
                state.db = await openExpiredDatabase();
            }

            let savedCount = 0;
            let duplicateCount = 0;
            const savedRecordIds = new Set();
            const savedDrafts = [];

            await new Promise((resolve, reject) => {
                const tx = state.db.transaction(EXPIRED_STORE, "readwrite");
                const store = tx.objectStore(EXPIRED_STORE);
                const getAllRequest = store.getAll();

                getAllRequest.onsuccess = () => {
                    const existingRecords = getAllRequest.result || [];
                    const existingKeys = new Set(
                        existingRecords.map(getRecordKey).filter(Boolean)
                    );
                    const processedKeys = new Set();

                    draftsToSave.forEach(draft => {
                        const key = getRecordKey(draft);
                        if (!key || existingKeys.has(key) || processedKeys.has(key)) {
                            duplicateCount += 1;
                            return;
                        }

                        processedKeys.add(key);
                        const createdAt = new Date().toISOString();
                        const record = {
                            barcode: draft.barcode,
                            nama: draft.nama,
                            rak: draft.rak,
                            bulan: draft.bulan,
                            tahun: draft.tahun,
                            tanggal: draft.tanggal ?? null,
                            tahunBulan: `${draft.tahun}-${String(draft.bulan).padStart(2, "0")}`,
                            eksekusi: draft.eksekusi || "- 1 Bulan",
                            createdAt
                        };
                        const addRequest = store.add(record);
                        addRequest.onsuccess = () => {
                            savedRecordIds.add(addRequest.result);
                        };
                        savedDrafts.push(draft);
                        savedCount += 1;
                    });
                };

                getAllRequest.onerror = () => tx.abort();
                tx.oncomplete = resolve;
                tx.onerror = () => reject(
                    tx.error || new Error("Data gagal disimpan.")
                );
                tx.onabort = () => reject(
                    tx.error || new Error("Penyimpanan dibatalkan.")
                );
            });

            let opnameSaveFailed = false;
            if (
                addToOpname &&
                savedDrafts.length &&
                typeof window.addProductsToOpname === "function"
            ) {
                const opnameProducts = savedDrafts.map(draft => {
                    const stock = state.stockIndex.get(normalizeCode(draft.barcode));
                    return {
                        barcode: draft.barcode,
                        nama: stock?.nama || draft.nama,
                        rak: stock?.rak || draft.rak || "-",
                        stok: stock?.stok ?? ""
                    };
                });
                opnameSaveFailed = window.addProductsToOpname(opnameProducts) === false;
            }

            state.drafts = [];
            clearDraftHighlights();
            await loadRecords(true);
            closeModal();
            returnToMainListAfterChange(false);
            highlightSavedRecords(savedRecordIds);

            if (savedCount > 0) {
                let message =
                    `Berhasil! ${savedCount.toLocaleString("id-ID")} ` +
                    "data expired berhasil ditambahkan.";
                if (duplicateCount > 0) {
                    message += ` ${duplicateCount.toLocaleString("id-ID")} data ganda dilewati.`;
                }
                if (opnameSaveFailed) {
                    message += " Data Opname gagal ditambahkan. Periksa ruang penyimpanan browser.";
                }
                showSuccess(message, opnameSaveFailed);
            } else if (duplicateCount > 0) {
                showSuccess(
                    opnameSaveFailed
                        ? DUPLICATE_EXPIRY_MESSAGE + " Data Opname gagal ditambahkan."
                        : DUPLICATE_EXPIRY_MESSAGE,
                    true
                );
            }
        } catch (error) {
            setLookupMessage(
                "Gagal menyimpan data: " +
                (error.message || "kesalahan database."),
                true
            );
            saveButton.disabled = false;
            renderDrafts();
        }
    }

    async function deleteRecord(id, recordsToDelete = null) {
        const selectedRecords = Array.isArray(recordsToDelete)
            ? recordsToDelete
            : [state.records.find(item => item.id === id)];
        const records = selectedRecords.filter(Boolean);
        const record = records.find(item => item.id === id) || records[0];
        const ids = [...new Set(records.map(item => item.id).filter(
            value => value !== undefined && value !== null
        ))];

        if (!record || !ids.length) return false;

        const isGroupDeletion = ids.length > 1;
        const productName = record.nama || record.barcode || "barang ini";
        const confirmationMessage = isGroupDeletion
            ? `Hapus seluruh ${ids.length.toLocaleString("id-ID")} tanggal expired untuk ${productName}?`
            : `Hapus data expired untuk ${productName}?`;

        const confirmed = await window.showAppConfirm(confirmationMessage, {
            title: "Hapus Data Expired",
            confirmText: "Hapus",
            destructive: true
        });
        if (!confirmed) return false;

        try {
            if (!state.db) state.db = await openExpiredDatabase();
            await new Promise((resolve, reject) => {
                const tx = state.db.transaction(EXPIRED_STORE, "readwrite");
                const store = tx.objectStore(EXPIRED_STORE);
                ids.forEach(recordId => store.delete(recordId));
                tx.oncomplete = resolve;
                tx.onerror = () => reject(
                    tx.error || new Error("Data gagal dihapus.")
                );
                tx.onabort = () => reject(
                    tx.error || new Error("Penghapusan data dibatalkan.")
                );
            });
            await loadRecords();
            showSuccess(
                isGroupDeletion
                    ? `Berhasil! ${ids.length.toLocaleString("id-ID")} tanggal expired untuk barang telah dihapus.`
                    : "Berhasil! Data expired telah dihapus."
            );
            return true;
        } catch (error) {
            showSuccess("Data gagal dihapus. Silakan coba lagi.", true);
            return false;
        }
    }

    async function deleteEditedRecord() {
        const record = state.editingRecord;
        const button = el("deleteExpiredRecord");
        if (!record || !button || button.disabled) return;

        button.disabled = true;
        const deleted = await deleteRecord(record.id);
        if (deleted) {
            closeModal();
            return;
        }

        if (state.editingRecord) button.disabled = false;
    }

    function bindStatusDeleteGesture(cell, record, recordsToDelete = [record]) {
        let holdTimer = null;
        let startX = 0;
        let startY = 0;

        const clearHoldTimer = () => {
            if (holdTimer !== null) {
                clearTimeout(holdTimer);
                holdTimer = null;
            }
        };

        cell.tabIndex = 0;
        cell.setAttribute("role", "button");
        const isGroupDeletion = recordsToDelete.length > 1;
        cell.setAttribute(
            "aria-label",
            isGroupDeletion
                ? `Tekan dan tahan untuk menghapus semua tanggal expired ${record.nama || record.barcode}`
                : `Tekan dan tahan untuk menghapus data ${record.nama || record.barcode}`
        );
        cell.title = isGroupDeletion
            ? "Tekan dan tahan untuk menghapus seluruh tanggal expired barang ini"
            : "Tekan dan tahan untuk menghapus data ini";

        cell.addEventListener("pointerdown", event => {
            if (event.pointerType === "mouse" && event.button !== 0) return;
            clearHoldTimer();
            startX = event.clientX;
            startY = event.clientY;
            holdTimer = window.setTimeout(() => {
                holdTimer = null;
                deleteRecord(record.id, recordsToDelete);
            }, 600);
        });

        cell.addEventListener("pointermove", event => {
            if (holdTimer === null) return;
            if (
                Math.abs(event.clientX - startX) > 12 ||
                Math.abs(event.clientY - startY) > 12
            ) {
                clearHoldTimer();
            }
        });

        ["pointerup", "pointercancel", "pointerleave"].forEach(eventName => {
            cell.addEventListener(eventName, clearHoldTimer);
        });
        cell.addEventListener("contextmenu", event => event.preventDefault());
        cell.addEventListener("keydown", event => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            deleteRecord(record.id, recordsToDelete);
        });
    }

    function showSuccess(message, isError = false) {
        const isRackWarning = isError && [
            "Rak tidak sesuai",
            "Belum terdaftar Rak"
        ].includes(String(message).trim());

        window.showGlobalPopup({
            title: isError
                ? (isRackWarning ? "" : "Belum berhasil")
                : "Berhasil",
            message,
            messageStrong: isRackWarning,
            type: isError ? "warning" : "success",
            showButton: false,
            closeOnBackdrop: true,
            autoCloseMs: isError ? 0 : 2200
        });
    }

    function stopCameraScanner() {
        state.cameraActive = false;
        state.cameraTorch = false;

        const scanner = state.html5QrCode;
        state.html5QrCode = null;

        const torchButton = el("expiredCameraTorch");
        if (torchButton) {
            torchButton.classList.remove("is-active");
            torchButton.textContent = "⚡";
        }

        const reader = el("expiredCameraReader");
        if (scanner) {
            Promise.resolve()
                .then(() => scanner.stop())
                .catch(() => {})
                .finally(() => {
                    try {
                        scanner.clear();
                    } catch (_) {
                        // Scanner bisa gagal memulai kamera; bersihkan tetap aman.
                    }
                    if (reader) reader.innerHTML = "";
                });
        } else if (reader) {
            reader.innerHTML = "";
        }

        const modal = el("expiredCameraModal");
        if (modal) {
            modal.hidden = true;
            modal.setAttribute("aria-hidden", "true");
        }
    }

    function handleScannedBarcode(rawCode) {
        const code = normalizeCode(rawCode);
        if (!code) return;
        playScanSound();

        if (state.scanTarget === "execution") {
            const input = el("expiredExecutionSearch");
            input.value = code;
            updateSearchClearButton(input);
            const product = state.executionCodeIndex.get(normalizeText(code));
            state.scanMode = false;
            el("scanExpiredExecutionBarcode").classList.remove("is-scanning");
            renderScanButton("Scan", "execution");

            if (product) {
                selectExecutionProduct(product);
            } else {
                clearExecutionSelectedProduct();
                input.value = code;
                updateSearchClearButton(input);
                const list = el("expiredExecutionAutocomplete");
                list.innerHTML = "";
                const empty = document.createElement("div");
                empty.className = "expired-autocomplete-empty";
                empty.textContent = "Produk tidak ditemukan.";
                list.appendChild(empty);
                list.hidden = false;
                input.focus();
            }
            return;
        }

        const input = el("expiredProductSearch");
        input.value = code;
        updateSearchClearButton(input);
        const product = state.codeIndex.get(normalizeText(code));
        if (product) {
            selectProduct(product);
            setLookupMessage(
                `Barcode ${code} ditemukan. Periksa bulan/tahun expired ` +
                "sebelum menambahkan."
            );
        } else {
            state.scanMode = false;
            el("scanExpiredBarcode").classList.remove("is-scanning");
            renderScanButton("Scan");
            setLookupMessage(`Barcode ${code} tidak ditemukan di Stok Toko.`, true);
            input.focus();
        }
    }

    async function startCameraScanner() {
        if (typeof window.Html5Qrcode !== "function") {
            return false;
        }

        const reader = el("expiredCameraReader");
        const modal = el("expiredCameraModal");
        const status = el("expiredCameraStatus");
        if (!reader || !modal) return false;

        reader.innerHTML = "";
        const supportedFormats = window.Html5QrcodeSupportedFormats || {};
        const formats = [
            "EAN_13",
            "EAN_8",
            "UPC_A",
            "UPC_E",
            "CODE_128",
            "CODE_39",
            "ITF"
        ]
            .map(name => supportedFormats[name])
            .filter(format => format !== undefined);

        const scanner = new window.Html5Qrcode(
            "expiredCameraReader",
            formats.length ? { formatsToSupport: formats } : {}
        );

        state.html5QrCode = scanner;
        state.cameraActive = true;
        state.cameraTorch = false;
        modal.hidden = false;
        modal.setAttribute("aria-hidden", "false");

        if (status) {
            status.textContent =
                "Arahkan barcode ke kamera belakang perangkat.";
        }

        try {
            await scanner.start(
                { facingMode: "environment" },
                {
                    fps: 10,
                    qrbox: 250
                },
                decodedText => {
                    if (!state.cameraActive) return;

                    stopCameraScanner();
                    handleScannedBarcode(decodedText);
                },
                () => {}
            );

            return true;
        } catch (error) {
            state.cameraActive = false;
            state.html5QrCode = null;
            modal.hidden = true;
            modal.setAttribute("aria-hidden", "true");
            reader.innerHTML = "";

            try {
                await scanner.clear();
            } catch (_) {
                // Tidak ada elemen scanner yang perlu dibersihkan.
            }

            throw error;
        }
    }

    function setupEvents() {
        setupSearchClearButton("expiredProductSearch", clearSelectedProduct);
        setupSearchClearButton("expiredExecutionSearch");
        setupSearchClearButton("expiredRackValidation", () => {
            const rackInput = el("expiredRackValidation");
            closeRackAutocomplete(rackInput);
            rackInput?.dispatchEvent(new Event("change", { bubbles: true }));
        });
        el("expiredRackValidation")?.parentElement
            ?.querySelector(".expired-search-clear")
            ?.addEventListener("pointerdown", event => event.preventDefault());
        setupRackAutocomplete();

        el("expiredRackValidation")?.addEventListener(
            "change",
            () => validateSelectedProductRack()
        );
        el("addExpiredData")?.addEventListener("click", openModal);
        el("closeExpiredExecution")?.addEventListener("click", closeExecutionModal);
        el("cancelExpiredExecution")?.addEventListener("click", closeExecutionModal);
        el("expiredExecutionModal")?.addEventListener("click", event => {
            if (event.target === el("expiredExecutionModal")) {
                closeExecutionModal();
            }
        });
        el("addExpiredExecutionDraft")?.addEventListener(
            "click",
            addExecutionDraft
        );
        el("confirmExpiredExecution")?.addEventListener(
            "click",
            confirmExecution
        );
        el("expiredExecutionSearch")?.addEventListener("input", () => {
            clearExecutionSelectedProduct(false);
            renderExecutionAutocomplete();
        });
        el("expiredExecutionSearch")?.addEventListener("focus", () => {
            if (el("expiredExecutionSearch").value.trim()) {
                renderExecutionAutocomplete();
            }
        });
        el("expiredExecutionSearch")?.addEventListener("keydown", event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (state.scanMode && state.scanTarget === "execution") {
                playScanSound();
            }

            const query = el("expiredExecutionSearch").value.trim();
            const exact = state.executionCodeIndex.get(
                normalizeText(normalizeCode(query))
            );

            if (exact) {
                selectExecutionProduct(exact);
            } else if (state.scanMode && state.scanTarget === "execution") {
                const list = el("expiredExecutionAutocomplete");
                list.innerHTML = "";
                const empty = document.createElement("div");
                empty.className = "expired-autocomplete-empty";
                empty.textContent = "Produk tidak ditemukan.";
                list.appendChild(empty);
                list.hidden = false;
                state.scanMode = false;
                el("scanExpiredExecutionBarcode").classList.remove("is-scanning");
                renderScanButton("Scan", "execution");
            } else {
                const matches = findExecutionProducts(query);
                if (matches.length === 1) {
                    selectExecutionProduct(matches[0]);
                } else {
                    renderExecutionAutocomplete();
                }
            }
        });
        el("expiredExecutionSearch")?.addEventListener("blur", () => {
            window.setTimeout(() => {
                if (el("expiredExecutionAutocomplete")) {
                    el("expiredExecutionAutocomplete").hidden = true;
                }
            }, 160);
        });
        el("scanExpiredExecutionBarcode")?.addEventListener(
            "click",
            async () => {
                state.scanTarget = "execution";
                state.scanMode = false;
                clearExecutionSelectedProduct();
                try {
                    const cameraOpened = await startCameraScanner();
                    if (cameraOpened) return;
                } catch (error) {
                    stopCameraScanner();
                }

                state.scanMode = true;
                const button = el("scanExpiredExecutionBarcode");
                button.classList.add("is-scanning");
                renderScanButton("Siap Scan", "execution");
                const input = el("expiredExecutionSearch");
                input.value = "";
                input.placeholder = "Search....";
                input.focus();
            }
        );
        el("closeExpiredModal")?.addEventListener("click", closeModal);
        el("cancelExpiredModal")?.addEventListener("click", closeModal);
        el("deleteExpiredRecord")?.addEventListener("click", deleteEditedRecord);
        el("expiredModal")?.addEventListener("click", event => {
            if (event.target === el("expiredModal")) closeModal();
        });
        el("expiredDetailView")?.addEventListener("click", event => {
            if (event.target === el("expiredDetailView")) {
                closeDetailView();
            }
        });
        el("expiredSearch")?.addEventListener("input", () => {
            state.currentPage = 1;
            renderRecords();
        });
        const isStatusFilterBlocked = () => Boolean(
            el("expiredCheckDataToggle")?.checked &&
            el("expiredCheckDataFilter")?.value === "not-registered"
        );

        const hideStatusFilterWarning = () => {
            const warning = el("expiredStatusFilterWarning");
            if (!warning) return;
            warning.hidden = true;
            warning.classList.remove("is-visible", "is-blinking");
            if (state.statusFilterWarningTimer) {
                clearTimeout(state.statusFilterWarningTimer);
                state.statusFilterWarningTimer = null;
            }
        };

        const showStatusFilterWarning = () => {
            const warning = el("expiredStatusFilterWarning");
            if (!warning) return;
            warning.hidden = false;
            warning.classList.add("is-visible", "is-blinking");
            if (state.statusFilterWarningTimer) {
                clearTimeout(state.statusFilterWarningTimer);
            }
            state.statusFilterWarningTimer = setTimeout(() => {
                warning.classList.remove("is-blinking");
                state.statusFilterWarningTimer = null;
            }, 3000);
        };

        let statusWarningDismissedOnPointer = false;

        document.addEventListener("pointerdown", () => {
            const warning = el("expiredStatusFilterWarning");
            if (!warning || warning.hidden) return;
            hideStatusFilterWarning();
            statusWarningDismissedOnPointer = true;
            setTimeout(() => {
                statusWarningDismissedOnPointer = false;
            }, 0);
        }, true);

        const syncStatusFilterAvailability = () => {
            const statusFilter = el("expiredStatusFilter");
            const blocked = isStatusFilterBlocked();
            if (!statusFilter) return;
            statusFilter.disabled = false;
            statusFilter.setAttribute("aria-disabled", String(blocked));
            statusFilter.classList.toggle("is-blocked", blocked);
            if (!blocked) hideStatusFilterWarning();
        };

        const statusFilter = el("expiredStatusFilter");
        statusFilter?.addEventListener("pointerdown", event => {
            if (!isStatusFilterBlocked()) return;
            event.preventDefault();
            if (statusWarningDismissedOnPointer) return;
            showStatusFilterWarning();
        });
        statusFilter?.addEventListener("keydown", event => {
            if (!isStatusFilterBlocked() || event.key === "Tab") return;
            event.preventDefault();
            showStatusFilterWarning();
        });
        statusFilter?.addEventListener("change", event => {
            if (isStatusFilterBlocked()) {
                event.target.value = "all";
                showStatusFilterWarning();
                return;
            }
            hideStatusFilterWarning();
            state.currentPage = 1;
            renderRecords();
        });

        const checkDataToggle = el("expiredCheckDataToggle");
        const checkDataControl = checkDataToggle?.closest(
            ".expired-check-data-control"
        );
        const syncCheckDataLayout = enabled => {
            const isActive = Boolean(enabled);
            checkDataControl?.classList.toggle("is-active", isActive);
            checkDataControl?.parentElement?.classList.toggle(
                "is-check-data-active",
                isActive
            );
        };

        syncCheckDataLayout(checkDataToggle?.checked);
        syncStatusFilterAvailability();
        checkDataToggle?.addEventListener("change", event => {
            const enabled = Boolean(event.target.checked);
            const filter = el("expiredCheckDataFilter");
            if (filter) filter.hidden = !enabled;
            syncCheckDataLayout(enabled);
            hideStatusFilterWarning();
            syncStatusFilterAvailability();
            state.currentPage = 1;
            renderRecords();
        });
        el("expiredCheckDataFilter")?.addEventListener("change", () => {
            hideStatusFilterWarning();
            syncStatusFilterAvailability();
            state.currentPage = 1;
            renderRecords();
        });
        el("expiredRackFilter")?.addEventListener("input", () => {
            state.selectedRackFilter = "";
            state.currentPage = 1;
            renderRecords();
        });
        el("expiredRackFilter")?.addEventListener("change", event => {
            if (event.target.dataset.rackSelectionCommitted !== "true") return;

            state.selectedRackFilter = normalizeRack(event.target.value);
            delete event.target.dataset.rackSelectionCommitted;
            state.currentPage = 1;
            renderRecords();
        });
        el("expiredPagePrev")?.addEventListener("click", () => {
            if (state.currentPage <= 1) return;
            state.currentPage -= 1;
            renderRecords();
        });
        el("expiredPageNext")?.addEventListener("click", () => {
            const totalPages = Math.max(
                1,
                Math.ceil(state.filteredGroupCount / state.pageSize)
            );
            if (state.currentPage >= totalPages) return;
            state.currentPage += 1;
            renderRecords();
        });
        el("expiredDateToggle")?.addEventListener("change", event => {
            setDateEntryMode(event.target.checked);
            setDateFieldError("day", false);
        });
        el("expiredYear")?.addEventListener("focus", event => {
            const field = event.target;
            const lastPosition = String(field.value || "").length;
            if (!lastPosition) return;

            window.requestAnimationFrame(() => {
                if (document.activeElement === field) {
                    field.setSelectionRange(lastPosition - 1, lastPosition);
                }
            });
        });
        el("expiredYear")?.addEventListener("input", event => {
            event.target.value = event.target.value.replace(/\D/g, "").slice(0, 4);
        });
        el("expiredYear")?.addEventListener("change", event => {
            rememberExpiryYear(event.target.value);
        });
        el("expiredMonth")?.addEventListener("change", () => {
            setDateFieldError("month", false);
        });
        el("expiredDay")?.addEventListener("input", () => {
            setDateFieldError("day", false);
        });
        document.addEventListener("pointerdown", event => {
            const warning = el("expiredLookupInputWarning");
            if (warning?.hidden !== false) return;
            if (warning.contains(event.target)) return;
            hideLookupInputWarnings();
        }, true);

        el("expiredProductSearch")?.addEventListener("input", () => {
            hideLookupInputWarnings();
            state.additionalExpiryBarcode = null;
            state.selectedProduct = null;
            state.existingProductConfirmationPending = false;
            el("expiredSelectedBarcode").value = "";
            el("expiredSelectedName").value = "";
            el("expiredSelectedRack").value = "";
            const resultCard = el("expiredLookupResult");
            if (resultCard) resultCard.hidden = true;
            renderAutocomplete();
        });
        el("expiredProductSearch")?.addEventListener("keydown", event => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (state.scanMode && state.scanTarget === "add") {
                playScanSound();
            }
            const query = el("expiredProductSearch").value.trim();
            if (state.scanMode && state.scanTarget === "execution") {
                const executionProduct = state.executionCodeIndex.get(
                    normalizeText(normalizeCode(query))
                );
                state.scanMode = false;
                el("scanExpiredExecutionBarcode").classList.remove("is-scanning");
                renderScanButton("Scan", "execution");
                if (executionProduct) {
                    selectExecutionProduct(executionProduct);
                } else {
                    renderExecutionAutocomplete();
                    const list = el("expiredExecutionAutocomplete");
                    if (list && !query) list.hidden = true;
                }
                return;
            }

            const exact = state.codeIndex.get(normalizeText(normalizeCode(query)));
            const matches = findProducts(query);
            if (exact) {
                selectProduct(exact);
            } else if (state.scanMode) {
                setLookupMessage(
                    "Barcode tidak ditemukan di Stok Toko. " +
                    "Periksa barcode atau unggah data Stok Toko terbaru.",
                    true
                );
                state.scanMode = false;
                el("scanExpiredBarcode").classList.remove("is-scanning");
                renderScanButton("Scan");
            } else if (matches.length === 1) {
                selectProduct(matches[0]);
            } else if (matches.length > 1) {
                selectProduct(matches[0]);
            }
        });
        el("expiredProductSearch")?.addEventListener("focus", () => {
            if (el("expiredProductSearch").value.trim()) renderAutocomplete();
        });
        el("scanExpiredBarcode")?.addEventListener("click", async () => {
            hideLookupInputWarnings();
            try {
                await loadLookupIndexes();
            } catch (_) {
                return;
            }

            clearSelectedProduct();
            state.scanMode = false;
            el("scanExpiredBarcode").classList.remove("is-scanning");
            renderScanButton("Scan");
            try {
                const cameraOpened = await startCameraScanner();
                if (cameraOpened) return;
            } catch (error) {
                stopCameraScanner();
                setLookupMessage(
                    "Kamera tidak dapat dibuka. Anda tetap bisa memakai " +
                    "scanner fisik atau mengetik barcode."
                );
            }
            state.scanMode = true;
            const button = el("scanExpiredBarcode");
            button.classList.add("is-scanning");
            renderScanButton("Siap Scan");
            const input = el("expiredProductSearch");
            input.value = "";
            input.placeholder = "Search....";
            input.focus();
            setLookupMessage(
                "Mode scanner fisik aktif. Pindai barcode ke kolom ini, " +
                "lalu pastikan scanner mengirim tombol Enter."
            );
        });
        el("expiredCameraTorch")?.addEventListener("click", async () => {
            const scanner = state.html5QrCode;
            const button = el("expiredCameraTorch");
            if (!scanner || !state.cameraActive || !button) return;

            const nextTorchState = !state.cameraTorch;

            try {
                await scanner.applyVideoConstraints({
                    torch: nextTorchState,
                    advanced: [{ torch: nextTorchState }]
                });

                state.cameraTorch = nextTorchState;
                button.classList.toggle("is-active", nextTorchState);
                button.textContent = nextTorchState ? "⚡̸" : "⚡";
            } catch (error) {
                const status = el("expiredCameraStatus");
                if (status) {
                    status.textContent =
                        "Perangkat atau browser tidak mendukung senter.";
                }
            }
        });
        el("closeExpiredCamera")?.addEventListener("click", stopCameraScanner);
        el("stopExpiredCamera")?.addEventListener("click", stopCameraScanner);
        el("expiredCameraModal")?.addEventListener("click", event => {
            if (event.target === el("expiredCameraModal")) stopCameraScanner();
        });
        el("expiredProductSearch")?.addEventListener("blur", () => {
            setTimeout(() => {
                if (el("expiredAutocomplete")) {
                    el("expiredAutocomplete").hidden = true;
                }
            }, 160);
        });
        el("expiredOkBtn")?.addEventListener("click", () => {
            if (state.editingRecord) {
                saveEditedRecord();
                return;
            }
            addDraft();
        });
        el("saveExpiredBatch")?.addEventListener("click", saveBatch);
        document.addEventListener("keydown", event => {
            if (event.key !== "Escape") return;
            if (
                el("expiredCameraModal") &&
                !el("expiredCameraModal").hidden
            ) {
                stopCameraScanner();
            } else if (
                el("expiredExecutionModal") &&
                !el("expiredExecutionModal").hidden
            ) {
                closeExecutionModal();
            } else if (el("expiredModal") && !el("expiredModal").hidden) {
                closeModal();
            } else if (
                el("expiredDetailView") &&
                !el("expiredDetailView").hidden
            ) {
                closeDetailView();
            }
        });
    }

    function setupHorizontalScrollIndicator() {
        const tableBody = el("expiredTableBody");
        const wrapper = tableBody?.closest(".expired-table-wrapper");

        if (
            !wrapper ||
            wrapper.dataset.scrollIndicatorReady === "true"
        ) {
            return;
        }

        const indicator = document.createElement("div");
        indicator.className = "expired-scroll-indicator";
        indicator.setAttribute("aria-hidden", "true");

        const thumb = document.createElement("span");
        thumb.className = "expired-scroll-indicator-thumb";
        indicator.appendChild(thumb);
        wrapper.insertAdjacentElement("afterend", indicator);
        wrapper.dataset.scrollIndicatorReady = "true";

        const updateIndicator = () => {
            const visibleWidth = wrapper.clientWidth;
            const contentWidth = wrapper.scrollWidth;

            if (!visibleWidth || !contentWidth) return;

            const visibleRatio = Math.min(1, visibleWidth / contentWidth);
            const thumbWidth = Math.min(100, Math.max(12, visibleRatio * 100));
            const maxScroll = Math.max(0, contentWidth - visibleWidth);
            const maxThumbTravel = 100 - thumbWidth;
            const thumbPosition = maxScroll > 0
                ? (wrapper.scrollLeft / maxScroll) * maxThumbTravel
                : 0;

            thumb.style.width = `${thumbWidth}%`;
            thumb.style.left = `${thumbPosition}%`;
        };

        wrapper.addEventListener("scroll", updateIndicator, { passive: true });
        window.addEventListener("resize", updateIndicator, { passive: true });

        if (typeof ResizeObserver === "function") {
            const observer = new ResizeObserver(updateIndicator);
            observer.observe(wrapper);

            const table = wrapper.querySelector("table");
            if (table) observer.observe(table);
        }

        updateIndicator();
    }

    let initialized = false;
    let initPromise = null;

    async function initExpiredPage() {
        // The menu markup is inserted only when the user first opens Data Expired.
        if (!el("expiredTableBody")) return;
        if (initialized) {
            if (!state.stockIndexLoaded) {
                try {
                    await loadStockIndex();
                    renderRecords();
                } catch (error) {
                    console.warn("Stok Toko belum dapat diperbarui:", error);
                }
            }
            return;
        }
        if (initPromise) return initPromise;

        initPromise = (async () => {
            setupHorizontalScrollIndicator();
            setupEvents();
            try {
                state.db = await openExpiredDatabase();
                try {
                    await loadStockIndex();
                } catch (stockError) {
                    console.warn("Stok Toko belum dapat dibaca:", stockError);
                }
                await loadRecords();
            } catch (error) {
                const body = el("expiredTableBody");
                if (body) {
                    body.innerHTML = "";
                    const row = document.createElement("tr");
                    const cell = document.createElement("td");
                    cell.colSpan = 8;
                    cell.className = "expired-empty-cell";
                    cell.textContent =
                        "Data expired belum dapat dibaca. Silakan " +
                        "refresh aplikasi.";
                    row.appendChild(cell);
                    body.appendChild(row);
                }
                console.error("Gagal menginisialisasi Data Expired:", error);
            } finally {
                initialized = true;
                initPromise = null;
            }
        })();

        return initPromise;
    }

    // Called by app.js after the Data Expired fragment is loaded.
    window.initExpiredPage = initExpiredPage;
})();
