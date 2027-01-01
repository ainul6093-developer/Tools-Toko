/* =========================================
   TOOLS TOKO
   APP.JS
========================================= */

/* =========================================
   ELEMENT
========================================= */

const menuToggle =
    document.getElementById("menuToggle");

const sidebar =
    document.getElementById("sidebar");

const sidebarOverlay =
    document.getElementById("sidebarOverlay");

const navItems =
    document.querySelectorAll(".nav-item");

const pages =
    document.querySelectorAll(".page");

const mainContent = document.getElementById("mainContent");


/* =========================================
   GLOBAL INPUT EXPERIENCE
   Berlaku juga untuk kolom di halaman yang dimuat dinamis.
========================================= */

(function setupGlobalInputExperience() {
    "use strict";

    const TEXT_FIELD_SELECTOR = [
        [
            "input:not([type='checkbox'])",
            ":not([type='radio'])",
            ":not([type='button'])",
            ":not([type='submit'])",
            ":not([type='reset'])",
            ":not([type='file'])",
            ":not([type='hidden'])",
            ":not([type='range'])",
            ":not([type='color'])"
        ].join(""),
        "textarea"
    ].join(", ");

    const CARET_HIDDEN_CLASS = "global-input-caret-hidden";
    const selectionTimers = new WeakMap();

    function normalizeNumericInput(field) {
        if (!(field instanceof HTMLInputElement) || field.type !== "number") {
            return;
        }

        // Tipe text mendukung seleksi teks di HP, inputMode tetap membuka keypad angka.
        field.type = "text";
        field.inputMode = "numeric";
        field.dataset.globalNumericInput = "true";
    }

    function isEditableTextField(element) {
        if (!(element instanceof HTMLElement)) return false;
        if (element.hasAttribute("data-global-input-exempt")) return false;

        normalizeNumericInput(element);

        if (!element.matches(TEXT_FIELD_SELECTOR)) return false;
        if (element.disabled || element.readOnly) return false;

        return true;
    }

    function cancelSelectionTimer(field) {
        const timer = selectionTimers.get(field);
        if (timer !== undefined) {
            clearTimeout(timer);
            selectionTimers.delete(field);
        }
    }

    function selectAllText(field) {
        if (!field || !field.isConnected) return;

        try {
            if (typeof field.select === "function") {
                field.select();
                return;
            }

            if (typeof field.setSelectionRange === "function") {
                field.setSelectionRange(0, String(field.value || "").length);
            }
        } catch (error) {
            // Beberapa tipe kolom tidak mendukung seleksi teks.
        }
    }

    // Ketukan pertama memilih seluruh isi dan menyembunyikan garis kursor.
    document.addEventListener("focusin", function (event) {
        const field = event.target;
        if (!isEditableTextField(field)) return;

        cancelSelectionTimer(field);
        field.classList.add(CARET_HIDDEN_CLASS);

        requestAnimationFrame(function () {
            if (document.activeElement === field) {
                selectAllText(field);
            }
        });
    }, true);

    // Ketukan berikutnya pada kolom aktif mengembalikan kursor normal.
    document.addEventListener("pointerdown", function (event) {
        if (!(event.target instanceof Element)) return;

        const field = event.target.closest(TEXT_FIELD_SELECTOR);
        if (!isEditableTextField(field)) return;

        if (document.activeElement === field) {
            cancelSelectionTimer(field);
            field.classList.remove(CARET_HIDDEN_CLASS);
        }
    }, true);

    // Setelah berhenti mengetik 3 detik, seluruh teks terpilih otomatis.
    document.addEventListener("input", function (event) {
        const field = event.target;
        if (!isEditableTextField(field)) return;

        field.classList.remove(CARET_HIDDEN_CLASS);
        cancelSelectionTimer(field);

        const timer = window.setTimeout(function () {
            selectionTimers.delete(field);

            if (
                document.activeElement !== field ||
                !String(field.value || "").length
            ) {
                return;
            }

            selectAllText(field);
            field.classList.add(CARET_HIDDEN_CLASS);
        }, 3000);

        selectionTimers.set(field, timer);
    }, true);

    document.addEventListener("focusout", function (event) {
        const field = event.target;
        if (!isEditableTextField(field)) return;

        cancelSelectionTimer(field);
        field.classList.remove(CARET_HIDDEN_CLASS);
    }, true);
})();


/* =========================================
   GLOBAL APP DIALOG
   Menggantikan alert / confirm bawaan browser.
========================================= */

const appDialogQueue = [];
let activeAppDialog = null;
let appDialogElements = null;
let appDialogTimer = null;

function getAppDialogElements() {
    if (appDialogElements) return appDialogElements;

    const backdrop = document.createElement("div");
    backdrop.className = "app-dialog-backdrop";
    backdrop.hidden = true;
    backdrop.setAttribute("aria-hidden", "true");
    backdrop.innerHTML =
        '<section class="app-dialog-card" role="dialog" aria-modal="true" ' +
            'aria-labelledby="appDialogTitle" aria-describedby="appDialogMessage" tabindex="-1">' +
            '<div class="app-dialog-icon" id="appDialogIcon" aria-hidden="true"></div>' +
            '<h2 class="app-dialog-title" id="appDialogTitle"></h2>' +
            '<p class="app-dialog-message" id="appDialogMessage"></p>' +
            '<div class="app-dialog-actions" id="appDialogActions"></div>' +
        '</section>';
    document.body.appendChild(backdrop);

    appDialogElements = {
        backdrop,
        card: backdrop.querySelector(".app-dialog-card"),
        icon: backdrop.querySelector("#appDialogIcon"),
        title: backdrop.querySelector("#appDialogTitle"),
        message: backdrop.querySelector("#appDialogMessage"),
        actions: backdrop.querySelector("#appDialogActions")
    };

    backdrop.addEventListener("click", event => {
        if (event.target !== backdrop || !activeAppDialog) return;
        if (activeAppDialog.closeOnBackdrop === false) return;
        closeAppDialog(activeAppDialog.confirm ? false : true);
    });

    return appDialogElements;
}

function createAppDialogIcon(type, variant = "default") {
    if (type === "success") {
        const circleColor = variant === "solid" ? "#16a34a" : "#dcfce7";
        const checkColor = variant === "solid" ? "#ffffff" : "#15803d";

        return '<svg viewBox="0 0 64 64" focusable="false">' +
            `<circle cx="32" cy="32" r="25" fill="${circleColor}"/>` +
            `<path d="m19 32 8.5 8.5L46 22" fill="none" stroke="${checkColor}" ` +
            'stroke-linecap="round" stroke-linejoin="round" stroke-width="5"/>' +
            '</svg>';
    }

    if (type === "info") {
        return '<svg viewBox="0 0 64 64" focusable="false">' +
            '<circle cx="32" cy="32" r="25" fill="#dbeafe"/>' +
            '<path d="M32 28v16" stroke="#1d4ed8" stroke-linecap="round" stroke-width="5"/>' +
            '<circle cx="32" cy="19" r="3" fill="#1d4ed8"/>' +
            '</svg>';
    }

    return '<svg viewBox="0 0 64 64" focusable="false">' +
        '<path d="M27.4 7.8a5.3 5.3 0 0 1 9.2 0l22 39.1a5.3 5.3 0 0 1-4.6 7.9H10a5.3 5.3 0 0 1-4.6-7.9l22-39.1Z" ' +
            'fill="#facc15" stroke="#f59e0b" stroke-width="1.5"/>' +
        '<path d="M31.9 18.5v20.2" stroke="#1f2937" stroke-linecap="round" stroke-width="5.5"/>' +
        '<circle cx="31.9" cy="46.2" r="3.1" fill="#1f2937"/>' +
        '</svg>';
}

function renderAppDialogMessage(dialog) {
    const message = appDialogElements.message;
    message.textContent = "";
    message.classList.toggle("is-strong", dialog.messageStrong === true);

    if (Array.isArray(dialog.messageParts)) {
        dialog.messageParts.forEach(part => {
            const node = part.strong
                ? document.createElement("strong")
                : document.createTextNode(String(part.text ?? ""));
            if (part.strong) node.textContent = String(part.text ?? "");
            message.appendChild(node);
        });
    } else {
        message.textContent = String(dialog.message ?? "");
    }
}

function showNextAppDialog() {
    if (activeAppDialog || !appDialogQueue.length) return;

    const dialog = appDialogQueue.shift();
    const ui = getAppDialogElements();
    activeAppDialog = dialog;
    ui.icon.innerHTML = createAppDialogIcon(dialog.type);
    ui.icon.className = "app-dialog-icon is-" + dialog.type;
    ui.title.textContent = dialog.title || "";
    ui.title.hidden = !dialog.title;
    renderAppDialogMessage(dialog);
    ui.actions.innerHTML = "";
    ui.actions.classList.toggle("is-three-actions", Boolean(dialog.checkText));

    if (dialog.confirm) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "app-dialog-button app-dialog-secondary";
        cancel.textContent = dialog.cancelText || "Batal";
        cancel.addEventListener("click", () => closeAppDialog(false));
        ui.actions.appendChild(cancel);
    }

    if (dialog.checkText) {
        const check = document.createElement("button");
        check.type = "button";
        check.className = "app-dialog-button app-dialog-check";
        check.textContent = dialog.checkText;
        check.addEventListener("click", () => closeAppDialog("check"));
        ui.actions.appendChild(check);
    }

    if (dialog.showButton !== false || dialog.confirm) {
        const primary = document.createElement("button");
        primary.type = "button";
        primary.className = "app-dialog-button app-dialog-primary";
        if (dialog.destructive) primary.classList.add("is-danger");
        primary.textContent = dialog.confirm
            ? (dialog.confirmText || "Lanjut")
            : (dialog.buttonText || "Oke");
        primary.addEventListener("click", () => closeAppDialog(true));
        ui.actions.appendChild(primary);
    }

    ui.backdrop.hidden = false;
    ui.backdrop.setAttribute("aria-hidden", "false");
    document.body.classList.add("app-dialog-open");

    if (appDialogTimer !== null) {
        clearTimeout(appDialogTimer);
        appDialogTimer = null;
    }
    if (Number(dialog.autoCloseMs) > 0) {
        appDialogTimer = window.setTimeout(
            () => closeAppDialog(true),
            Number(dialog.autoCloseMs)
        );
    }

    const focusTarget = ui.actions.querySelector(".app-dialog-primary") || ui.card;
    window.requestAnimationFrame(() => focusTarget.focus?.());
}

function closeAppDialog(result) {
    if (!activeAppDialog) return;

    const dialog = activeAppDialog;
    activeAppDialog = null;
    if (appDialogTimer !== null) {
        clearTimeout(appDialogTimer);
        appDialogTimer = null;
    }

    const ui = getAppDialogElements();
    ui.backdrop.hidden = true;
    ui.backdrop.setAttribute("aria-hidden", "true");
    document.body.classList.remove("app-dialog-open");
    dialog.resolve(result === "check" ? "check" : Boolean(result));
    Promise.resolve().then(showNextAppDialog);
}

function showGlobalPopup(options = {}) {
    return new Promise(resolve => {
        appDialogQueue.push({
            title: options.title || "",
            message: options.message || "",
            messageParts: options.messageParts,
            messageStrong: options.messageStrong === true,
            type: options.type || "info",
            confirm: options.confirm === true,
            confirmText: options.confirmText || "Lanjut",
            cancelText: options.cancelText || "Batal",
            checkText: options.checkText ? String(options.checkText) : "",
            buttonText: options.buttonText || "Oke",
            showButton: options.showButton !== false,
            closeOnBackdrop: options.closeOnBackdrop !== false,
            autoCloseMs: Number(options.autoCloseMs) || 0,
            destructive: options.destructive === true,
            resolve
        });
        showNextAppDialog();
    });
}

window.showGlobalPopup = showGlobalPopup;
window.getGlobalPopupIconMarkup = (type, variant) => createAppDialogIcon(type, variant);
window.showAppAlert = (message, options = {}) => showGlobalPopup({
    ...options,
    message,
    confirm: false,
    type: options.type || "info"
});
window.showAppConfirm = (message, options = {}) => showGlobalPopup({
    ...options,
    message,
    confirm: true,
    type: options.type || "warning",
    showButton: true
});

document.addEventListener("keydown", event => {
    if (!activeAppDialog) return;
    if (event.key === "Escape") {
        event.preventDefault();
        closeAppDialog(activeAppDialog.confirm ? false : true);
    }
    if (event.key === "Enter" && !activeAppDialog.confirm) {
        event.preventDefault();
        closeAppDialog(true);
    }
});

const pageFragments = new Map([
    ["master-data", "html/master/master-produk.html?v=16"],
    ["stok-toko", "html/master/stok-toko.html?v=2"],
    ["stok-gudang", "html/master/stok-gudang.html?v=2"],
    ["data-expired", "html/laporan/data-expired.html?v=56"],
    ["opname", "html/opname.html?v=2"]
]);
const loadedPageFragments = new Set();
const pageLoadPromises = new Map();

// CSS halaman dinamis dimuat sebelum fragmen HTML ditampilkan.
// Setiap halaman stok memiliki stylesheet mandiri dan tidak berbagi file CSS.
const pageStylesheets = new Map([
    ["master-data", "css/master/master-produk.css?v=19"],
    ["stok-toko", "css/master/stok-toko.css?v=20"],
    ["stok-gudang", "css/master/stok-gudang.css?v=20"],
    ["data-expired", "css/laporan/data-expired.css?v=80"],
    ["opname", "css/opname.css?v=2"]
]);
const pageStylesheetPromises = new Map();

function loadPageStylesheet(pageName) {
    const stylesheetPath = pageStylesheets.get(pageName);
    if (!stylesheetPath) return Promise.resolve();
    // Kunci berdasarkan path agar CSS bersama tidak dimuat dua kali untuk dua halaman.
    if (pageStylesheetPromises.has(stylesheetPath)) {
        return pageStylesheetPromises.get(stylesheetPath);
    }

    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = stylesheetPath;
    link.dataset.pageStylesheet = pageName;

    const promise = new Promise(resolve => {
        link.addEventListener("load", resolve, { once: true });
        link.addEventListener("error", () => {
            link.remove();
            pageStylesheetPromises.delete(stylesheetPath);
            console.error("Gagal memuat CSS halaman " + pageName + ": " + stylesheetPath);
            // Kegagalan CSS tidak boleh menggagalkan pemuatan HTML halaman.
            resolve();
        }, { once: true });
        document.head.appendChild(link);
    });

    pageStylesheetPromises.set(stylesheetPath, promise);
    return promise;
}

async function loadPageFragment(pageName) {
    if (!pageFragments.has(pageName)) return;
    const page = document.getElementById("page-" + pageName);
    if (!page || loadedPageFragments.has(pageName)) return;
    if (pageLoadPromises.has(pageName)) return pageLoadPromises.get(pageName);

    const fragmentPath = pageFragments.get(pageName);
    const promise = fetch(fragmentPath)
        .then(response => {
            if (!response.ok) throw new Error("HTTP " + response.status);
            return response.text();
        })
        .then(async markup => {
            // Muat CSS khusus sebelum memasukkan markup agar tidak sempat
            // tampil tanpa gaya.
            await loadPageStylesheet(pageName);
            page.innerHTML = markup;
            loadedPageFragments.add(pageName);
            page.setAttribute("aria-busy", "false");
        })
        .catch(error => {
            page.innerHTML =
                '<div class="page-load-error">' +
                'Konten menu gagal dimuat. Periksa folder html ' +
                'lalu buka aplikasi melalui Acode Preview/server.' +
                '</div>';
            page.setAttribute("aria-busy", "false");
            pageLoadPromises.delete(pageName);
            console.error("Gagal memuat halaman " + pageName + ":", error);
            throw error;
        });
    page.setAttribute("aria-busy", "true");
    pageLoadPromises.set(pageName, promise);
    return promise;
}

/* =========================================
   SUBMENU MASTER DATA
========================================= */

const masterDataGroup =
    document.getElementById("masterDataGroup");

const masterDataToggle =
    document.getElementById("masterDataToggle");

/* =========================================
   SUBMENU LAPORAN
========================================= */

const laporanGroup =
    document.getElementById("laporanGroup");

const laporanToggle =
    document.getElementById("laporanToggle");

/* Sinkronkan status submenu dan atribut aksesibilitasnya. */
function setSubmenuState(group, toggle, isOpen) {
    if (group) {
        group.classList.toggle("open", isOpen);
    }

    if (toggle) {
        toggle.setAttribute("aria-expanded", String(isOpen));
    }
}

if (masterDataToggle && masterDataGroup) {
    masterDataToggle.addEventListener("click", function () {
        const isOpen = !masterDataGroup.classList.contains("open");

        // Hanya satu kelompok submenu yang boleh terbuka pada satu waktu.
        setSubmenuState(laporanGroup, laporanToggle, false);
        setSubmenuState(masterDataGroup, masterDataToggle, isOpen);
    });
}

if (laporanToggle && laporanGroup) {
    laporanToggle.addEventListener("click", function () {
        const isOpen = !laporanGroup.classList.contains("open");

        // Hanya satu kelompok submenu yang boleh terbuka pada satu waktu.
        setSubmenuState(masterDataGroup, masterDataToggle, false);
        setSubmenuState(laporanGroup, laporanToggle, isOpen);
    });
}

/* =========================================
   SIDEBAR HP
========================================= */

function toggleSidebar() {

    sidebar.classList.toggle("open");

    sidebarOverlay.classList.toggle("show");

}

function closeSidebar() {

    sidebar.classList.remove("open");

    sidebarOverlay.classList.remove("show");

}

/* =========================================
   GESTURE SWIPE SIDEBAR HP
========================================= */

let touchStartX = 0;
let touchStartY = 0;
let touchEndX = 0;
let allowSidebarSwipe = true;
let activeTableSwipeArea = null;

// Cari wadah tabel yang benar-benar memiliki scroll horizontal.
// Deteksi ini berlaku untuk semua tabel, tanpa bergantung pada nama class.
function getHorizontallyScrollableTableArea(target) {
    const table = target.closest("table");
    if (!table) return null;

    let ancestor = table.parentElement;

    while (ancestor && ancestor !== document.body) {
        const style = window.getComputedStyle(ancestor);
        const allowsHorizontalScroll = [
            style.overflowX,
            style.overflow
        ].some(value => ["auto", "scroll", "overlay"].includes(value));

        if (
            allowsHorizontalScroll &&
            ancestor.scrollWidth > ancestor.clientWidth + 1
        ) {
            return ancestor;
        }

        ancestor = ancestor.parentElement;
    }

    return null;
}

document.addEventListener("touchstart", function(event) {
    if (window.innerWidth > 700 || !event.changedTouches.length) return;

    const touch = event.changedTouches[0];
    touchStartX = touch.screenX;
    touchStartY = touch.screenY;
    touchEndX = touchStartX;
    allowSidebarSwipe = true;
    activeTableSwipeArea = getHorizontallyScrollableTableArea(event.target);
}, { passive: true });

document.addEventListener("touchmove", function(event) {
    if (
        window.innerWidth > 700 ||
        !activeTableSwipeArea ||
        !event.changedTouches.length
    ) {
        return;
    }

    const touch = event.changedTouches[0];
    const deltaX = touch.screenX - touchStartX;
    const deltaY = touch.screenY - touchStartY;

    // Kunci gesture sidebar hanya saat gerakan horizontal dimulai di tabel
    // yang dapat digeser. Scroll tabel tetap ditangani browser.
    if (Math.abs(deltaX) > 8 && Math.abs(deltaX) > Math.abs(deltaY)) {
        allowSidebarSwipe = false;
    }
}, { passive: true });

document.addEventListener("touchend", function(event) {
    if (window.innerWidth > 700) {
        activeTableSwipeArea = null;
        allowSidebarSwipe = true;
        return;
    }

    if (!event.changedTouches.length) return;
    touchEndX = event.changedTouches[0].screenX;

    if (allowSidebarSwipe) {
        handleSwipe();
    }

    activeTableSwipeArea = null;
    allowSidebarSwipe = true;
}, { passive: true });

document.addEventListener("touchcancel", function() {
    activeTableSwipeArea = null;
    allowSidebarSwipe = true;
}, { passive: true });

function handleSwipe() {

    const swipeDistance =
        touchEndX - touchStartX;

    /* Usap kanan */

    if (
        swipeDistance > 70 &&
        !sidebar.classList.contains("open")
    ) {

        toggleSidebar();

    }

    /* Usap kiri */

    if (
        swipeDistance < -70 &&
        sidebar.classList.contains("open")
    ) {

        closeSidebar();

    }

}

menuToggle.addEventListener(
    "click",
    toggleSidebar
);

sidebarOverlay.addEventListener(
    "click",
    closeSidebar
);

/* =========================================
   TAMPILKAN HALAMAN
========================================= */

async function showPage(pageName) {

    // Pastikan CSS halaman siap sebelum halaman diaktifkan agar tidak tampil tanpa gaya.
    if (pageStylesheets.has(pageName)) {
        await loadPageStylesheet(pageName);
    }

    pages.forEach(function(page) {
        page.classList.remove("active");
    });

    const targetPage = document.getElementById("page-" + pageName);
    if (targetPage) {
        targetPage.classList.add("active");
    }

    try {
        await loadPageFragment(pageName);
    } catch (_) {
        // The page displays its own loading error; keep navigation responsive.
    }

    if (pageName === "master-data" && typeof initMasterProduk === "function") {
        initMasterProduk();
    }

    // Data Expired is initialized only after its HTML fragment has been inserted.
    if (pageName === "data-expired" && typeof window.initExpiredPage === "function") {
        await window.initExpiredPage();
    }

    if (pageName === "opname" && typeof window.initOpnamePage === "function") {
        await window.initOpnamePage();
    }

    if (pageName === "stok-toko" && typeof window.initStokTokoPage === "function") {
        window.initStokTokoPage();
    }

    if (pageName === "stok-gudang" && typeof window.initStokGudangPage === "function") {
        window.initStokGudangPage();
    }

    // Developer form elements exist only after their HTML fragment has loaded.
    if (pageName === "developer" && typeof window.initDeveloperPage === "function") {
        window.initDeveloperPage();
    }

    const isMasterDataPage = [
        "master-data",
        "stok-toko",
        "stok-gudang"
    ].includes(pageName);
    const isLaporanPage = ["laporan", "data-expired"].includes(pageName);
    setSubmenuState(masterDataGroup, masterDataToggle, isMasterDataPage);
    setSubmenuState(laporanGroup, laporanToggle, isLaporanPage);

    if (masterDataToggle) masterDataToggle.classList.toggle("active", isMasterDataPage);
    if (laporanToggle) laporanToggle.classList.toggle("active", isLaporanPage);

    navItems.forEach(function(item) {
        item.classList.toggle("active", item.dataset.page === pageName);
    });

    if (window.innerWidth <= 700) closeSidebar();
}

/* =========================================
   KLIK MENU UTAMA
========================================= */

navItems.forEach(function(item) {

    item.addEventListener(
        "click",
        function(event) {

            event.preventDefault();

            const pageName =
                this.dataset.page;

            showPage(pageName);

            /* Ubah URL tanpa reload */

            history.pushState(
                null,
                "",
                "#" + pageName
            );

        }
    );

});

/* =========================================
   FAST MENU (delegated because Home is loaded on demand)
========================================= */

if (mainContent) {
    mainContent.addEventListener("click", function(event) {
        const card = event.target.closest(".fast-card[data-page]");
        if (!card) return;
        const pageName = card.dataset.page;
        showPage(pageName);
        history.pushState(null, "", "#" + pageName);
    });
}

/* =========================================
   HALAMAN SAAT APLIKASI DIBUKA
========================================= */

function loadInitialPage() {

    const hash =
        window.location.hash.replace(
            "#",
            ""
        );

    if (hash) {

        const targetPage =
            document.getElementById(
                "page-" + hash
            );

        if (targetPage) {

            showPage(hash);

            return;

        }

    }

    /* Default = Home */

    showPage("home");

}

/*
   Jalankan setelah semua script pada index.html selesai dimuat.
   Ini penting untuk tautan langsung ke Master Produk atau halaman Stok,
   karena fungsi inisialisasinya didefinisikan pada file JS berikutnya.
*/
if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadInitialPage, { once: true });
} else {
    loadInitialPage();
}

/* =========================================
   BROWSER BACK / FORWARD
========================================= */

window.addEventListener(
    "popstate",
    function() {

        loadInitialPage();

    }
);

/* =========================================
   SETTING APLIKASI
========================================= */

const SETTINGS_KEY = "toolsTokoSettings";

/* Default setting */

const defaultSettings = {
    initialized: true,

    cabang: {
        id: "",
        nama: ""
    },

    user: {
        id: "",
        nama: "",
        username: "",
        role: "",
        status: "aktif"
    }
};

/* Buat salinan default agar objek cabang/user tidak berbagi referensi. */
function createDefaultSettings() {
    return {
        ...defaultSettings,
        cabang: { ...defaultSettings.cabang },
        user: { ...defaultSettings.user }
    };
}

/* Ambil setting sekaligus pulihkan struktur jika data tersimpan tidak valid. */
function getSettings() {
    const saved = localStorage.getItem(SETTINGS_KEY);

    if (saved) {
        try {
            const parsed = JSON.parse(saved);

            if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
                const cabang = parsed.cabang &&
                    typeof parsed.cabang === "object" &&
                    !Array.isArray(parsed.cabang)
                    ? parsed.cabang
                    : {};

                const user = parsed.user &&
                    typeof parsed.user === "object" &&
                    !Array.isArray(parsed.user)
                    ? parsed.user
                    : {};

                return {
                    ...defaultSettings,
                    ...parsed,
                    cabang: { ...defaultSettings.cabang, ...cabang },
                    user: { ...defaultSettings.user, ...user }
                };
            }

            console.warn("Format pengaturan tidak valid, menggunakan default.");
        } catch (error) {
            console.warn("Setting rusak, menggunakan default.");
        }
    }

    const settings = createDefaultSettings();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return settings;
}

/* Simpan setting */

function saveSettings(settings) {

    localStorage.setItem(
        SETTINGS_KEY,
        JSON.stringify(settings)
    );

}

/* =========================================
   DATA CABANG AKTIF
========================================= */

function getCabangAktif() {

    const settings = getSettings();

    return settings.cabang || {
        id: "",
        nama: ""
    };

}

function setCabangAktif(id, nama) {

    const settings = getSettings();

    settings.cabang = {
        id: id,
        nama: nama
    };

    saveSettings(settings);

}

function clearCabangAktif() {

    const settings = getSettings();

    settings.cabang = {
        id: "",
        nama: ""
    };

    saveSettings(settings);

}

/* =========================================
   USER AKTIF
========================================= */

function getUserAktif() {

    const settings = getSettings();

    return settings.user || {
        id: "",
        nama: "",
        username: "",
        role: "",
        status: "aktif"
    };

}

function setUserAktif(
    id,
    nama,
    username,
    role
) {

    const settings = getSettings();

    settings.user = {
        id: id,
        nama: nama,
        username: username,
        role: role,
        status: "aktif"
    };

    saveSettings(settings);

}

function clearUserAktif() {

    const settings = getSettings();

    settings.user = {
        id: "",
        nama: "",
        username: "",
        role: "",
        status: "aktif"
    };

    saveSettings(settings);

}

/* =========================================
   ROLE USER
========================================= */

const availableRoles = [
    "developer",
    "admin",
    "gudang",
    "toko"
];

/* =========================================
   HAK AKSES
========================================= */

const accessPermissions = {

    developer: [
        "home",
        "master-data",
        "gudang",
        "toko",
        "laporan",
        "admin",
        "developer"
    ],

    admin: [
        "home",
        "master-data",
        "admin"
    ],

    gudang: [
        "home",
        "master-data",
        "gudang"
    ],

    toko: [
        "home",
        "master-data",
        "toko"
    ]

};

/* =========================================
   CEK HAK AKSES
========================================= */

function hasAccess(pageName) {

    const user =
        getUserAktif();

    const role =
        user.role;

    if (!role) {
        return false;
    }

    const permissions =
        accessPermissions[role];

    if (!permissions) {
        return false;
    }

    return permissions.includes(pageName);
}

/* Inisialisasi */

getSettings();

/* =========================================
   DEVELOPER - GLOBAL MENU
   Pengaturan cabang dan reset pengaturan
========================================= */

/* =========================================
   TOOLS TOKO — DEVELOPER
   Pengaturan cabang dan reset pengaturan
========================================= */

(function () {
    "use strict";

    function loadBranchSetting(page) {
        const branchIdInput = page.querySelector("#branchId");
        const branchNameInput = page.querySelector("#branchName");
        const cabang = getCabangAktif();

        if (branchIdInput) branchIdInput.value = cabang.id || "";
        if (branchNameInput) branchNameInput.value = cabang.nama || "";
    }

    async function resetSettings(page) {
        const yakin = await window.showAppConfirm(
            "Yakin ingin mereset semua pengaturan aplikasi?",
            {
                title: "Reset Pengaturan",
                confirmText: "Reset",
                destructive: true
            }
        );
        if (!yakin) return;

        saveSettings(createDefaultSettings());
        loadBranchSetting(page);
        window.showAppAlert("Pengaturan berhasil direset.", {
            title: "Berhasil",
            type: "success",
            autoCloseMs: 2200
        });
    }

    function bindOnce(element, eventName, handler, marker) {
        if (!element || element.dataset[marker] === "true") return;
        element.dataset[marker] = "true";
        element.addEventListener(eventName, handler);
    }

    window.initDeveloperPage = function initDeveloperPage() {
        const page = document.getElementById("page-developer");
        if (!page) return;

        const branchIdInput = page.querySelector("#branchId");
        const branchNameInput = page.querySelector("#branchName");
        const saveBranchButton = page.querySelector("#saveBranch");
        const resetSettingsButton = page.querySelector("#resetSettings");

        loadBranchSetting(page);

        bindOnce(saveBranchButton, "click", function () {
            const id = branchIdInput ? branchIdInput.value.trim() : "";
            const nama = branchNameInput ? branchNameInput.value.trim() : "";

            if (!id || !nama) {
                window.showAppAlert("ID Cabang dan Nama Cabang harus diisi.", {
                    title: "Periksa Data",
                    type: "warning"
                });
                return;
            }

            setCabangAktif(id, nama);
            window.showAppAlert("Data cabang berhasil disimpan.", {
                title: "Berhasil",
                type: "success",
                autoCloseMs: 2200
            });
        }, "branchHandlerBound");

        bindOnce(resetSettingsButton, "click", function () {
            resetSettings(page);
        }, "resetHandlerBound");
    };
})();
