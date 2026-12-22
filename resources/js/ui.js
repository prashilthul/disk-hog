(function () {
    'use strict';

    const ICONS = {
        folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>',
        file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5"/></svg>',
        symlink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
        other: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/></svg>',
        warning: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>',
        copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
        close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 6l12 12"/><path d="M18 6 6 18"/></svg>',
        empty: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/><path d="M9 13h6"/></svg>',
        shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 6v6c0 4.5 3.4 8.4 8 9 4.6-.6 8-4.5 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/></svg>'
    };

    function icon(name, className) {
        const svg = ICONS[name] || ICONS.file;
        const extra = className ? ' ' + className : '';
        return '<span class="icon' + extra + '" aria-hidden="true">' + svg + '</span>';
    }

    function createElement(tag, className, text) {
        const element = document.createElement(tag);
        if (className) {
            element.className = className;
        }
        if (text !== undefined && text !== null) {
            element.textContent = text;
        }
        return element;
    }

    function toast(message, options) {
        const settings = options || {};
        const container = document.getElementById('toasts');
        if (!container) {
            return;
        }
        while (container.children.length >= 4) {
            container.removeChild(container.firstChild);
        }
        const element = createElement('div', 'toast toast-' + (settings.type || 'info'), message);
        element.setAttribute('role', settings.type === 'error' ? 'alert' : 'status');
        container.appendChild(element);
        const duration = settings.duration || (settings.type === 'error' ? 6500 : 3800);
        setTimeout(function () {
            element.classList.add('is-leaving');
            setTimeout(function () {
                if (element.parentNode) {
                    element.parentNode.removeChild(element);
                }
            }, 180);
        }, duration);
    }

    function openModal(content, options) {
        const root = document.getElementById('modal-root');
        if (!root) {
            return null;
        }
        const settings = options || {};
        const backdrop = createElement('div', 'modal-backdrop');
        const dialog = createElement('div', 'modal-card ' + (settings.size === 'wide' ? 'modal-wide' : ''));
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-modal', 'true');
        if (settings.labelledBy) {
            dialog.setAttribute('aria-labelledby', settings.labelledBy);
        }
        backdrop.appendChild(dialog);
        root.appendChild(backdrop);
        backdrop.addEventListener('mousedown', function (event) {
            if (event.target === backdrop) {
                closeModal();
            }
        });
        return dialog;
    }

    function closeModal() {
        const root = document.getElementById('modal-root');
        if (root) {
            root.innerHTML = '';
        }
    }

    function isModalOpen() {
        const root = document.getElementById('modal-root');
        return Boolean(root && root.children.length > 0);
    }

    window.DiskHogUI = {
        icon: icon,
        createElement: createElement,
        toast: toast,
        openModal: openModal,
        closeModal: closeModal,
        isModalOpen: isModalOpen
    };
})();
