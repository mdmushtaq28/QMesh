/* ═══════════════════════════════════════════════════════════
   QuMesh Global Navigation & Header Builder — nav.js
   ═══════════════════════════════════════════════════════════ */

(function () {
    const NAV_ITEMS = [
        { section: 'MAIN' },
        { id: 'dashboard', label: 'Dashboard', icon: '◉', href: '/frontend/index.html' },
        { id: 'about', label: 'What is QuMesh?', icon: '◎', href: '/frontend/about.html' },
        { id: 'comm', label: 'Communication Lab', icon: '📡', href: '/frontend/comm.html' },
        { id: 'nodes', label: 'Node Swarm', icon: '◈', href: '/frontend/nodes.html' },
        { section: 'SECURITY & NETWORK' },
        { id: 'security', label: 'Security & Crypto', icon: '🛡', href: '/frontend/security.html' },
        { id: 'topology', label: 'Network Topology', icon: '◇', href: '/frontend/topology.html' },
        { id: 'fault-tolerance', label: 'Fault Tolerance', icon: '⚡', href: '/frontend/fault-tolerance.html' },
        { id: 'attacks', label: 'Attack Simulator', icon: '🔥', href: '/frontend/attacks.html' },
        { id: 'audit', label: 'Audit Logs', icon: '▤', href: '/frontend/audit.html' },
        { section: 'SYSTEM' },
        { id: 'settings', label: 'Settings', icon: '⚙', href: '/frontend/settings.html' }
    ];

    /**
     * Render the persistent sidebar
     */
    function initSidebar(activePageId) {
        const sidebarContainer = document.getElementById('sidebar-container');
        if (!sidebarContainer) return;

        // Restore collapsed state from localStorage
        if (localStorage.getItem('qumesh_sidebar_collapsed') === 'true') {
            document.body.classList.add('sidebar-collapsed');
        }

        let navHtml = `
            <aside class="sidebar">
                <div class="sidebar-brand">
                    <div class="sidebar-brand-icon">⚛</div>
                    <div class="sidebar-brand-text">
                        <div class="sidebar-brand-title text-gradient">QuMesh</div>
                        <div class="sidebar-brand-sub">Quantum-Safe IoT Mesh</div>
                    </div>
                </div>
                <nav class="sidebar-nav">`;

        NAV_ITEMS.forEach(item => {
            if (item.section) {
                navHtml += `<div class="nav-section-title">${item.section}</div>`;
            } else {
                const isActive = item.id === activePageId ? 'active' : '';
                navHtml += `
                    <a href="${item.href}" class="nav-item ${isActive}">
                        <span class="nav-icon">${item.icon}</span>
                        <span class="nav-label">${item.label}</span>
                    </a>`;
            }
        });

        navHtml += `
                </nav>
                <div class="sidebar-toggle">
                    <button id="btn-toggle-sidebar" title="Toggle Sidebar">↔</button>
                </div>
            </aside>`;

        sidebarContainer.innerHTML = navHtml;

        // Add toggle listener
        document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
            document.body.classList.toggle('sidebar-collapsed');
            const isCollapsed = document.body.classList.contains('sidebar-collapsed');
            localStorage.setItem('qumesh_sidebar_collapsed', isCollapsed);
        });
    }

    /**
     * Render global page header
     */
    function initHeader(title, subtitle) {
        const headerContainer = document.getElementById('header-container');
        if (!headerContainer) return;

        headerContainer.innerHTML = `
            <header class="page-header">
                <div class="page-header-left">
                    <h1 class="text-gradient">${title}</h1>
                    <p>${subtitle}</p>
                </div>
                <div class="page-header-right">
                    <div class="status-badge" id="global-backend-badge">
                        <span class="dot"></span>
                        <span id="global-backend-status-text">Backend Offline</span>
                    </div>
                    <span class="last-updated" id="global-last-updated">Updating...</span>
                </div>
            </header>`;
    }

    /**
     * Shared toast helper
     */
    window.showToast = function (title, message, type = 'info') {
        let container = document.getElementById('toast-container');
        if (!container) {
            container = document.createElement('div');
            container.id = 'toast-container';
            container.className = 'toast-container';
            document.body.appendChild(container);
        }

        const toast = document.createElement('div');
        toast.className = `toast ${type}`;
        toast.innerHTML = `
            <div class="toast-title">${title}</div>
            <div class="toast-body">${message}</div>`;

        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = '0';
            toast.style.transform = 'translateX(20px)';
            setTimeout(() => toast.remove(), 300);
        }, 4000);
    };

    /**
     * Start background health indicator monitor
     */
    function startHealthMonitor() {
        async function checkHealth() {
            try {
                const metrics = await QuMeshAPI.getMetrics();
                const badge = document.getElementById('global-backend-badge');
                const text = document.getElementById('global-backend-status-text');
                const updated = document.getElementById('global-last-updated');

                if (badge && text) {
                    badge.className = 'status-badge connected';
                    text.innerText = 'Backend Connected';
                }
                if (updated) {
                    const now = new Date();
                    updated.innerText = `Updated ${now.toLocaleTimeString()}`;
                }
            } catch (e) {
                const badge = document.getElementById('global-backend-badge');
                const text = document.getElementById('global-backend-status-text');
                if (badge && text) {
                    badge.className = 'status-badge';
                    text.innerText = 'Backend Disconnected';
                }
            }
        }

        checkHealth();
        setInterval(checkHealth, 5000);
    }

    window.QuMeshNav = {
        init: function (activePageId, pageTitle, pageSubtitle) {
            initSidebar(activePageId);
            initHeader(pageTitle, pageSubtitle);
            startHealthMonitor();
        }
    };
})();
