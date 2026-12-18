window.__ModuleLoader__.load({
  id: 'dsh-finance-workbench',
  factory: (require) => {
    const module = { exports: {} };
    const React = require('react');
    const { createPortal } = require('react-dom');
    const h = React.createElement;
    const NS = 'dsh-finance-workbench';
    const STYLE_ID = 'dsh-finance-workbench-style';

    const CSS = [
      '.dfw-chip{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 10px;border-radius:8px;border:1px solid rgba(201,165,92,.45);background:linear-gradient(135deg,#12263f,#1e3a5f);color:#f4e9cf;font-size:12px;font-weight:600;cursor:pointer;white-space:nowrap}',
      '.dfw-chip:hover{filter:brightness(1.12)}',
      '.dfw-fab{position:fixed;right:18px;bottom:18px;z-index:2147482000;display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 14px;border-radius:999px;border:1px solid rgba(201,165,92,.55);background:linear-gradient(135deg,#12263f,#1e3a5f);color:#f4e9cf;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap;box-shadow:0 8px 24px rgba(4,12,24,.35)}',
      '.dfw-fab:hover{filter:brightness(1.15)}',
      '.dfw-overlay{position:fixed;inset:0;z-index:2147483000;background:rgba(8,18,32,.72);backdrop-filter:blur(4px);display:flex;align-items:stretch;justify-content:center;padding:18px}',
      '.dfw-frame-wrap{display:flex;flex-direction:column;width:min(1440px,100%);height:100%;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 24px 70px rgba(0,0,0,.45)}',
      '.dfw-bar{display:flex;align-items:center;gap:12px;padding:10px 14px;background:#12263f;color:#fff;flex:none}',
      '.dfw-title{font-weight:700;font-size:14px}',
      '.dfw-note{font-size:11px;color:#9db0c7;flex:1}',
      '.dfw-close{border:none;background:#eef2f7;color:#12263f;border-radius:7px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer}',
      '.dfw-close:hover{background:#fff}',
      '.dfw-frame{flex:1;width:100%;border:0;background:#f4f6f9}',
      '@media (max-width:640px){.dfw-overlay{padding:0}.dfw-frame-wrap{border-radius:0}}',
    ].join('');

    function ensureStyle() {
      if (typeof document === 'undefined') return;
      if (document.getElementById(STYLE_ID)) return;
      const style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    function WorkbenchChip() {
      const [open, setOpen] = React.useState(false);
      React.useEffect(() => {
        if (!open) return undefined;
        ensureStyle();
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false);
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
      }, [open]);
      ensureStyle();
      const button = h(
        'button',
        {
          type: 'button',
          className: 'dfw-chip',
          title: '打开金途工作台（DSH 插件）',
          onClick: () => setOpen(true),
        },
        '💼 金途工作台'
      );
      if (!open) return button;
      const overlay = h(
        'div',
        { className: 'dfw-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': '金途工作台' },
        h(
          'div',
          { className: 'dfw-frame-wrap' },
          h(
            'div',
            { className: 'dfw-bar' },
            h('span', { className: 'dfw-title' }, '💼 金途工作台'),
            h('span', { className: 'dfw-note' }, 'DSH 插件工作台 · 数据与快照由本地插件提供'),
            h('button', { type: 'button', className: 'dfw-close', onClick: () => setOpen(false) }, '关闭 ✕')
          ),
          h('iframe', { className: 'dfw-frame', src: '/finance-workbench/', title: '金途工作台' })
        )
      );
      return h(React.Fragment, null, button, createPortal(overlay, document.body));
    }

    function mountFloatingLauncher() {
      if (typeof document === 'undefined') return () => {};
      const FAB_ID = 'dsh-finance-workbench-fab';
      let fab;
      let overlay;
      let keyHandler;
      const close = () => {
        if (overlay) {
          overlay.remove();
          overlay = undefined;
        }
        if (keyHandler) {
          document.removeEventListener('keydown', keyHandler);
          keyHandler = undefined;
        }
        if (fab) fab.style.display = '';
      };
      const open = () => {
        ensureStyle();
        if (overlay) return;
        overlay = document.createElement('div');
        overlay.className = 'dfw-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-label', '金途工作台');
        const wrap = document.createElement('div');
        wrap.className = 'dfw-frame-wrap';
        const bar = document.createElement('div');
        bar.className = 'dfw-bar';
        const title = document.createElement('span');
        title.className = 'dfw-title';
        title.textContent = '💼 金途工作台';
        const note = document.createElement('span');
        note.className = 'dfw-note';
        note.textContent = 'DSH 插件工作台 · 数据与快照由本地插件提供';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'dfw-close';
        closeBtn.textContent = '关闭 ✕';
        closeBtn.addEventListener('click', close);
        bar.append(title, note, closeBtn);
        const frame = document.createElement('iframe');
        frame.className = 'dfw-frame';
        frame.src = '/finance-workbench/';
        frame.title = '金途工作台';
        wrap.append(bar, frame);
        overlay.appendChild(wrap);
        overlay.addEventListener('click', (event) => {
          if (event.target === overlay) close();
        });
        keyHandler = (event) => {
          if (event.key === 'Escape') close();
        };
        document.addEventListener('keydown', keyHandler);
        document.body.appendChild(overlay);
        if (fab) fab.style.display = 'none';
      };
      const ensureFab = () => {
        if (!document.body) return;
        if (fab && fab.isConnected) return;
        const existing = document.getElementById(FAB_ID);
        if (existing) {
          fab = existing;
          return;
        }
        ensureStyle();
        const button = document.createElement('button');
        button.id = FAB_ID;
        button.type = 'button';
        button.className = 'dfw-fab';
        button.title = '打开金途工作台（DSH 插件）';
        button.setAttribute('aria-label', '打开金途工作台');
        button.textContent = '💼 金途工作台';
        button.addEventListener('click', open);
        document.body.appendChild(button);
        fab = button;
      };
      const observer = new MutationObserver(() => {
        if (fab && !fab.isConnected) fab = undefined;
        ensureFab();
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      ensureFab();
      return () => {
        observer.disconnect();
        close();
        if (fab && fab.isConnected) fab.remove();
        fab = undefined;
      };
    }

    function apply(ctx) {
      try {
        const stopLauncher = mountFloatingLauncher();
        if (typeof ctx.effect === 'function') {
          ctx.effect(() => stopLauncher, 'dsh-finance-workbench: floating launcher');
        }
      } catch (error) {
        try {
          console.warn('[dsh-finance-workbench] floating launcher mount failed:', error);
        } catch {
          /* ignore */
        }
      }
      try {
        ctx.slots.inject('conversation.session.header.utilities', () => {
          ctx.slots.register(
            {
              name: 'conversation.session.header.utilities',
              id: 'dsh-finance-workbench.chip',
              order: 27,
              locale: NS,
              inject: () => ({}),
            },
            WorkbenchChip
          );
        });
      } catch (error) {
        try {
          console.warn('[dsh-finance-workbench] chip slot registration failed:', error);
        } catch {
          /* ignore */
        }
      }
    }

    module.exports = { apply, inject: ['slots'] };
    return module.exports;
  },
});
