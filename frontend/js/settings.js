/* ═══════════════════════════════════════════════════════════
   QuMesh Settings Controller — settings.js
   ═══════════════════════════════════════════════════════════ */

document.addEventListener('DOMContentLoaded', () => {
    QuMeshNav.init('settings', 'SETTINGS', 'System & Backend Configuration Status');

    const apiUrlEl = document.getElementById('set-api-url');
    if (apiUrlEl) {
        apiUrlEl.innerText = QuMeshAPI.BASE_URL;
    }

    // Load saved preferences
    const isCollapsed = localStorage.getItem('qumesh_sidebar_collapsed') === 'true';
    const sidebarSelect = document.getElementById('opt-sidebar');
    if (sidebarSelect) {
        sidebarSelect.value = isCollapsed ? 'collapsed' : 'expanded';
    }

    window.saveSetting = function (key, value) {
        if (key === 'sidebar') {
            const collapse = value === 'collapsed';
            localStorage.setItem('qumesh_sidebar_collapsed', collapse);
            if (collapse) document.body.classList.add('sidebar-collapsed');
            else document.body.classList.remove('sidebar-collapsed');
            showToast('Preference Saved', 'Sidebar state updated.', 'success');
        } else {
            localStorage.setItem(`qumesh_pref_${key}`, value);
            showToast('Preference Saved', `${key} preference updated.`, 'info');
        }
    };
});

