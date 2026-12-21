/*
 * AGY Cache Pulse v1.0.0 — Native cache TTL timer & auto-warmer for `agy --hub`
 * - Mounts inside the chat top bar directly left of the "⋮" menu button.
 * - Uses Antigravity's native Tailwind overlay/menu classes (desktop popover + mobile bottom sheet).
 * - Syncs real server-side cache age and context usage from GET /pulse/<uuid>.
 * - Auto-selects English or Russian UI based on navigator.language.
 */
(() => {
  'use strict';

  if (window.__agyCachePulseMounted) return;
  window.__agyCachePulseMounted = true;

  const VERSION = '1.0.0';
  const CFG_KEY = 'agy_cache_pulse_cfg_v2';
  const STATE_KEY = 'agy_cache_pulse_state_v2';
  const UUID_RE = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
  const DEFAULT_CFG = {
    intervalSec: 290, // 4m 50s (safe margin inside ~5m implicit cache TTL)
    maxTicks: 4,
    minTokens: 80 * 1024, // 80K binary (81,920 tokens)
    autoDefault: true,
  };

  const IS_RU = /^ru\b/i.test(navigator.language || '');
  const T = IS_RU
    ? {
        title: 'AGY Cache Pulse — кэш и контекст',
        context: 'Контекст',
        cacheHit: 'Кэш-хит',
        cacheTtl: 'TTL кэша',
        autoTicks: 'Автотики',
        autoWarm: 'Автоподогрев',
        warmNow: 'Прогреть кэш',
        warmHint:
          'Отправляет короткий запрос для продления жизни кэша.\nДля защиты от случайного нажатия нужно нажать 2 раза.',
        confirmWarm: 'Точно прогреть?',
        confirmCold: 'Кэш истёк — нажми ещё раз',
        settings: 'Настройки',
        interval: 'Интервал',
        intervalHint:
          'У implicit-кэша Gemini нет гарантированного TTL (best-effort; 4м 50с — безопасный дефолт).\nНа практике кэш часто держится до ~10 минут — увеличение интервала на ваш страх и риск.',
        minUnit: 'м',
        secUnit: 'с',
        minLabel: 'Минуты',
        secLabel: 'Секунды',
        maxTicks: 'Макс. тиков',
        maxTicksHint:
          'Сколько раз подряд автоподогрев продлит кэш в неактивном чате, если включён режим AUTO.',
        minCtx: 'Мин. контекст',
        minCtxHint:
          'Порог объёма контекста, с которого стартует автопрогрев (1K = 1024 токена).\nМожно вводить 80 (= 80K) или 80000.\nПри 90% скидке кэша 4 прогрева окупаются уже на среднем чате, а порог 80K не даёт греть впустую мелкие одноразовые чаты.',
        belowMin: (k) => `ниже порога (${k}K)`,
        autoNewChats: 'AUTO в новых чатах',
        autoNewChatsHint:
          'Включает автопрогрев по умолчанию во всех новых чатах.\nЕсли выключено — AUTO нужно включать вручную в каждом чате.',
        ctxMeter: 'Счётчик ходов в чате',
        ctxMeterHint:
          'Показывает в начале каждого ответа агента занятый контекст и кэш (0 токенов, кэш не ломает).\nПример: ✦ 142K / 512K (28%) · кэш 98%',
        cold: 'истёк',
        noComposer: 'нет поля ввода',
        agentBusy: 'агент занят',
        draftPaused: 'черновик — пауза',
        sending: 'отправка…',
        keepalivePrompt: (n, tot) =>
          `[cache-keepalive ${n}/${tot}] Автоподогрев кэша. Ответь ровно: Кэш прогрет (${n}/${tot}), ок.`,
      }
    : {
        title: 'AGY Cache Pulse — cache TTL & context',
        context: 'Context',
        cacheHit: 'Cache hit',
        cacheTtl: 'Cache TTL',
        autoTicks: 'Auto ticks',
        autoWarm: 'Auto-warm',
        warmNow: 'Warm cache',
        warmHint:
          'Sends a short keepalive ping to extend cache TTL.\nRequires 2 clicks/taps to prevent accidental triggers.',
        confirmWarm: 'Confirm warm?',
        confirmCold: 'Cache expired — tap again',
        settings: 'Settings',
        interval: 'Interval',
        intervalHint:
          'Gemini implicit cache has no guaranteed TTL (best-effort; default 4m 50s for safety).\nIn practice, it often survives up to ~10 minutes — increase at your own risk.',
        minUnit: 'm',
        secUnit: 's',
        minLabel: 'Minutes',
        secLabel: 'Seconds',
        maxTicks: 'Max ticks',
        maxTicksHint:
          'Maximum number of consecutive auto-warm pings in an idle chat while AUTO is enabled.',
        minCtx: 'Min context',
        minCtxHint:
          'Minimum context size before AUTO starts warming (1K = 1024 tokens).\nAccepts 80 (= 80K) or 80000.\nWith 90% cache discount, 4 pings pay off by 2x on active sessions, while 80K avoids warming throwaway chats.',
        belowMin: (k) => `below ${k}K threshold`,
        autoNewChats: 'AUTO in new chats',
        autoNewChatsHint:
          'Enables auto-warm by default in every new chat.\nWhen off, toggle AUTO individually per chat.',
        ctxMeter: 'Turn meter in chat',
        ctxMeterHint:
          'Shows context usage and cache hit rate above each agent reply (0 tokens, never breaks cache).\nExample: ✦ 142K / 512K (28%) · cache 98%',
        cold: 'expired',
        noComposer: 'composer not found',
        agentBusy: 'agent busy',
        draftPaused: 'draft — paused',
        sending: 'sending…',
        keepalivePrompt: (n, tot) =>
          `[cache-keepalive ${n}/${tot}] Cache keepalive ping. Reply only: ok (${n}/${tot}).`,
      };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return { ...fallback, ...JSON.parse(raw) };
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore storage quota errors
    }
  }

  const cfg = loadJson(CFG_KEY, { ...DEFAULT_CFG });
  const savedStates = loadJson(STATE_KEY, {});
  const chatStates = new Map();
  let activeConvId = '';
  let lastSniffedConvId = '';

  function extractUrlConvId() {
    try {
      const joined = `${location.pathname} ${location.search} ${location.hash}`;
      const m = joined.match(UUID_RE);
      return m ? m[1].toLowerCase() : '';
    } catch {
      return '';
    }
  }

  function updateActiveConv(id) {
    if (!id || id === activeConvId) return;
    activeConvId = id;
    const st = getState(id);
    st.serverChecked = false;
    resetPingConfirm();
    render();
    pollServerPulse(true);
  }

  // Passive fetch observer: catches cascadeId from RPC calls even if URL has no UUID
  const origFetch = window.fetch;
  if (typeof origFetch === 'function') {
    window.fetch = function (input, init) {
      try {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url && !url.includes('/pulse/') && !url.includes('/__agy_')) {
          if (typeof init?.body === 'string' && /cascade_?id/i.test(init.body)) {
            const m = init.body.match(/"cascade_?id"\s*:\s*"([0-9a-f-]{36})"/i);
            if (m) {
              lastSniffedConvId = m[1].toLowerCase();
              if (!extractUrlConvId()) updateActiveConv(lastSniffedConvId);
            }
          }
        }
      } catch {
        // ignore
      }
      return origFetch.apply(this, arguments);
    };
  }

  function syncConvId() {
    const urlId = extractUrlConvId();
    const chosen = urlId || lastSniffedConvId;
    if (chosen && chosen !== activeConvId) updateActiveConv(chosen);
  }

  function chatKey() {
    return activeConvId || 'default';
  }

  function persistState(key, st) {
    savedStates[key] = {
      auto: !!st.auto,
      ticks: st.ticks || 0,
      lastActivityMs: st.lastActivityMs || Date.now(),
      expired: !!st.expired,
    };
    const keys = Object.keys(savedStates);
    if (keys.length > 50) {
      for (const k of keys.slice(0, keys.length - 50)) delete savedStates[k];
    }
    saveJson(STATE_KEY, savedStates);
  }

  function getState(key = chatKey()) {
    if (!chatStates.has(key)) {
      const prev = savedStates[key];
      chatStates.set(key, {
        auto: prev ? !!prev.auto : !!cfg.autoDefault,
        ticks: prev ? Number(prev.ticks || 0) : 0,
        lastActivityMs: prev ? Number(prev.lastActivityMs || Date.now()) : Date.now(),
        expired: prev ? !!prev.expired : false,
        statusNote: '',
        sending: false,
        usedTokens: 0,
        limitTokens: 0,
        pct: 0,
        cacheHitPct: null,
        serverSynced: false,
        serverChecked: false,
      });
    }
    return chatStates.get(key);
  }

  function fmtK(tokens) {
    if (!tokens || tokens <= 0) return '—';
    if (tokens >= 1000000) return `${(tokens / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
    if (tokens >= 1000) return `${Math.round(tokens / 1000)}K`;
    return String(tokens);
  }

  function applyServerConfig(srvCfg) {
    if (!srvCfg || typeof srvCfg !== 'object') return;
    let changed = false;
    const nextInt = Math.max(60, Math.min(600, parseInt(srvCfg.intervalSec, 10) || cfg.intervalSec));
    const nextMax = Math.max(1, Math.min(20, parseInt(srvCfg.maxTicks, 10) || cfg.maxTicks));
    const nextMin = Math.max(0, Math.min(512 * 1024, parseInt(srvCfg.minTokens, 10) || 0));
    const nextDef = typeof srvCfg.autoDefault === 'boolean' ? srvCfg.autoDefault : cfg.autoDefault;
    if (nextInt !== cfg.intervalSec) { cfg.intervalSec = nextInt; changed = true; }
    if (nextMax !== cfg.maxTicks) { cfg.maxTicks = nextMax; changed = true; }
    if (nextMin !== cfg.minTokens) { cfg.minTokens = nextMin; changed = true; }
    if (nextDef !== cfg.autoDefault) { cfg.autoDefault = nextDef; changed = true; }
    if (changed) {
      saveJson(CFG_KEY, cfg);
      if (typeof syncIntervalInputs === 'function') syncIntervalInputs();
      if (typeof $max !== 'undefined' && $max) $max.value = String(cfg.maxTicks);
      if (typeof syncMinCtxInput === 'function') syncMinCtxInput();
      if (typeof $autodef !== 'undefined' && $autodef) $autodef.setChecked(!!cfg.autoDefault);
    }
  }

  async function pushServerConfig(body) {
    try {
      await origFetch('/pulse/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
    } catch {
      // ignore
    }
  }

  async function fetchServerConfig() {
    try {
      const res = await origFetch('/pulse/config', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok && data.cfg) {
        applyServerConfig(data.cfg);
        if (data.sessions && activeConvId && typeof data.sessions[activeConvId] === 'boolean') {
          const st = getState(activeConvId);
          st.auto = data.sessions[activeConvId];
          persistState(activeConvId, st);
        }
        render();
      }
    } catch {
      // ignore
    }
  }

  let lastPulseFetchMs = 0;
  let pulseInFlight = false;

  async function pollServerPulse(force = false) {
    const id = activeConvId;
    if (!id || !UUID_RE.test(id)) return;
    if (document.hidden && !force) return;
    const now = Date.now();
    if (!force && (pulseInFlight || now - lastPulseFetchMs < 9500)) return;
    pulseInFlight = true;
    lastPulseFetchMs = now;
    try {
      const res = await origFetch(`/pulse/${encodeURIComponent(id)}`, {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) return;
      const data = await res.json();
      const st = getState(id);
      st.serverChecked = true;
      if (!data || !data.ok) {
        render();
        return;
      }
      const skewMs = data.server_now_ms ? Date.now() - Number(data.server_now_ms) : 0;
      if (data.cfg) applyServerConfig(data.cfg);
      if (typeof data.session_auto === 'boolean') {
        st.auto = data.session_auto;
      }
      if (typeof data.consecutive_keepalives === 'number' && data.consecutive_keepalives >= 0) {
        st.ticks = data.consecutive_keepalives;
      }
      if (data.last_turn_ms) {
        const syncedMs = Number(data.last_turn_ms) + skewMs;
        st.lastActivityMs = syncedMs;
        st.serverSynced = true;
        const elapsedSec = (Date.now() - syncedMs) / 1000;
        st.expired = elapsedSec >= cfg.intervalSec;
        persistState(id, st);
      }
      if (typeof data.used_tokens === 'number' && data.used_tokens > 0) {
        st.usedTokens = data.used_tokens;
        st.limitTokens = Number(data.limit_tokens || 512000);
        st.pct = typeof data.pct === 'number' ? Math.round(data.pct) : 0;
        st.cacheHitPct = typeof data.cache_hit_pct === 'number' ? Math.round(data.cache_hit_pct) : null;
      }
      render();
    } catch {
      const st = getState(id);
      st.serverChecked = true;
      render();
    } finally {
      pulseInFlight = false;
    }
  }

  function queryAllDeep(selector, root = document) {
    const out = [];
    const visited = new Set();
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (!node || visited.has(node) || !node.querySelectorAll) continue;
      visited.add(node);
      for (const item of node.querySelectorAll(selector)) out.push(item);
      for (const item of node.querySelectorAll('*')) {
        if (item.shadowRoot) stack.push(item.shadowRoot);
      }
    }
    return out;
  }

  function isVisible(node) {
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    if (rect.width < 8 || rect.height < 8) return false;
    const st = getComputedStyle(node);
    return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
  }

  function findComposer() {
    const candidates = queryAllDeep('textarea, [contenteditable="true"][role="textbox"], [contenteditable="true"]')
      .filter((node) => !node.closest('#agy-cache-pulse-pop'))
      .filter(isVisible)
      .filter((node) => !node.disabled && node.getAttribute('aria-disabled') !== 'true');
    if (!candidates.length) return null;
    candidates.sort((a, b) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return rb.bottom - ra.bottom || rb.width - ra.width;
    });
    return candidates[0];
  }

  function readComposerText(node) {
    if (!node) return '';
    if (node.tagName === 'TEXTAREA' || node.tagName === 'INPUT') return (node.value || '').trim();
    return (node.innerText || node.textContent || '').trim();
  }

  function isAgentBusy() {
    const btns = queryAllDeep('button, [role="button"]')
      .filter((node) => !node.closest('#agy-cache-pulse-pop') && node.id !== 'agy-cache-pulse-trigger')
      .filter(isVisible);
    for (const btn of btns) {
      const label = (
        (btn.getAttribute('aria-label') || '') +
        ' ' +
        (btn.getAttribute('title') || '') +
        ' ' +
        (btn.textContent || '')
      )
        .trim()
        .toLowerCase();
      if (/record|mic|voice|dictat|audio|speech|микрофон|запис|голос/.test(label)) continue;
      if (/^(stop|cancel|остановить|отмена)\b/.test(label)) return true;
    }
    return false;
  }

  function findSendButton(composer) {
    if (!composer) return null;
    const compRect = composer.getBoundingClientRect();
    let scope = composer.parentElement;
    for (let i = 0; i < 6 && scope; i++, scope = scope.parentElement) {
      const btns = Array.from(scope.querySelectorAll('button, [role="button"]'))
        .filter((node) => !node.closest('#agy-cache-pulse-pop') && node.id !== 'agy-cache-pulse-trigger')
        .filter(isVisible)
        .filter((node) => !node.disabled && node.getAttribute('aria-disabled') !== 'true')
        .filter((node) => !node.getAttribute('aria-haspopup'));

      const matches = [];
      for (const btn of btns) {
        const label = (
          (btn.getAttribute('aria-label') || '') +
          ' ' +
          (btn.getAttribute('title') || '') +
          ' ' +
          (btn.textContent || '')
        )
          .trim()
          .toLowerCase();
        if (label === '+' || /attach|add|plus|upload|file|mic|voice|record|dictat|model|прикреп|добав|микрофон|модел/.test(label)) {
          continue;
        }
        const explicitSubmit = btn.getAttribute('type') === 'submit';
        const isSendLabel = /\b(send|submit|отправ)/.test(label);
        if (explicitSubmit || isSendLabel) {
          matches.push(btn);
        }
      }
      if (matches.length) {
        matches.sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right);
        const rightHalf = matches.find((b) => b.getBoundingClientRect().left >= compRect.left + compRect.width * 0.45);
        return rightHalf || matches[0];
      }
    }
    return null;
  }

  function setComposerText(node, text) {
    node.focus();
    if (node.tagName === 'TEXTAREA' || node.tagName === 'INPUT') {
      const proto = node.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      if (setter) setter.call(node, text);
      else node.value = text;
      node.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      node.dispatchEvent(new Event('change', { bubbles: true, composed: true }));
      return;
    }
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(node);
    sel.removeAllRanges();
    sel.addRange(range);
    const ok = document.execCommand && document.execCommand('insertText', false, text);
    if (!ok) {
      node.textContent = text;
      node.dispatchEvent(
        new InputEvent('input', {
          bubbles: true,
          composed: true,
          inputType: 'insertText',
          data: text,
        })
      );
    }
  }

  let ownSendGuardUntil = 0;

  async function sendKeepalivePing(manual = false) {
    const key = chatKey();
    const st = getState(key);
    if (st.sending) return false;
    const composer = findComposer();
    if (!composer) {
      st.statusNote = T.noComposer;
      render();
      return false;
    }
    if (isAgentBusy()) {
      st.statusNote = T.agentBusy;
      render();
      return false;
    }
    if (readComposerText(composer).length > 0) {
      st.statusNote = T.draftPaused;
      render();
      return false;
    }

    const nextTick = manual ? Math.min(st.ticks + 1, cfg.maxTicks) : st.ticks + 1;
    const prompt = T.keepalivePrompt(nextTick, cfg.maxTicks);

    st.sending = true;
    st.statusNote = T.sending;
    render();
    try {
      // Cross-tab / cross-device mutex: only one open browser/PWA claims an auto-tick
      if (!manual && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)) {
        try {
          const resp = await fetch(`/pulse/${key}/claim`, { method: 'POST', credentials: 'same-origin' });
          if (resp.ok) {
            const data = await resp.json();
            if (data && data.claimed === false) {
              st.lastActivityMs = Date.now();
              st.expired = false;
              st.statusNote = '';
              persistState(key, st);
              setTimeout(() => pollServerPulse(true), 3000);
              return false;
            }
          }
        } catch {}
      }
      ownSendGuardUntil = Date.now() + 2500;
      setComposerText(composer, prompt);
      await new Promise((r) => setTimeout(r, 150));
      const sendBtn = findSendButton(composer);
      if (sendBtn) {
        sendBtn.click();
      } else {
        composer.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'Enter',
            code: 'Enter',
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
            composed: true,
          })
        );
      }
      st.ticks = nextTick;
      st.lastActivityMs = Date.now();
      st.expired = false;
      st.statusNote = '';
      persistState(key, st);
      setTimeout(() => pollServerPulse(true), 4000);
      return true;
    } finally {
      st.sending = false;
      render();
    }
  }

  function onUserActivity() {
    if (Date.now() < ownSendGuardUntil) return;
    const key = chatKey();
    const st = getState(key);
    st.lastActivityMs = Date.now();
    st.ticks = 0;
    st.expired = false;
    st.statusNote = '';
    persistState(key, st);
    render();
    setTimeout(() => pollServerPulse(true), 2000);
    setTimeout(() => pollServerPulse(true), 5000);
    setTimeout(() => pollServerPulse(true), 9000);
  }

  document.addEventListener(
    'keydown',
    (e) => {
      if (Date.now() < ownSendGuardUntil) return;
      if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target;
      if (!t || t.closest?.('#agy-cache-pulse-pop')) return;
      if (t.tagName === 'TEXTAREA' || t.isContentEditable) {
        setTimeout(onUserActivity, 250);
      }
    },
    true
  );

  document.addEventListener(
    'click',
    (e) => {
      if (Date.now() < ownSendGuardUntil) return;
      const btn = e.target?.closest?.('button, [role="button"]');
      if (!btn || btn.closest('#agy-cache-pulse-pop') || btn.id === 'agy-cache-pulse-trigger') return;
      const label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.getAttribute('title') || '')).toLowerCase();
      if (btn.getAttribute('type') === 'submit' || /\b(send|submit|отправ)/.test(label)) {
        setTimeout(onUserActivity, 250);
      }
    },
    true
  );

  // Minimal layout/signal CSS only — all surfaces/borders/fonts come from Antigravity's native Tailwind classes
  const STYLE = `
    #agy-cache-pulse-trigger {
      font-weight: 400 !important;
      font-variant-numeric: tabular-nums;
      flex-shrink: 0;
      white-space: nowrap;
    }
    #agy-cache-pulse-trigger.acp-warn { color: #e2b93b !important; }
    #agy-cache-pulse-trigger.acp-crit { color: #e8a5a8 !important; }
    #agy-cache-pulse-trigger.acp-cold { opacity: 0.55; }

    #agy-cache-pulse-backdrop {
      display: none;
      position: fixed;
      inset: 0;
      z-index: 2147482990;
      background: rgba(0, 0, 0, 0.45);
    }
    #agy-cache-pulse-backdrop.open { display: block; }

    #agy-cache-pulse-pop {
      display: none;
      position: fixed;
      z-index: 2147483000;
    }
    #agy-cache-pulse-pop.open { display: flex; }

    #agy-cache-pulse-pop.acp-sheet {
      left: 0 !important;
      right: 0 !important;
      top: auto !important;
      bottom: 0 !important;
      width: 100%;
      border-radius: 16px 16px 0 0 !important;
      border-left: none !important;
      border-right: none !important;
      border-bottom: none !important;
      padding: 6px 6px max(12px, env(safe-area-inset-bottom)) 6px !important;
      animation: acpSlideUp 0.16s ease-out;
    }
    @keyframes acpSlideUp {
      from { transform: translateY(20px); opacity: 0.7; }
      to { transform: translateY(0); opacity: 1; }
    }

    .acp-badge-off {
      color: #e8a5a8 !important;
      border-color: rgba(201, 111, 115, 0.7) !important;
      background: rgba(217, 119, 119, 0.14) !important;
    }
    .acp-confirm { color: #e2b93b !important; }
    .acp-settings-box { display: none; }
    .acp-settings-box.open { display: flex; }
    .acp-info-tip {
      display: none;
      position: fixed;
      z-index: 2147483050;
      width: 260px;
      max-width: calc(100vw - 16px);
      white-space: pre-line;
      line-height: 1.4;
      pointer-events: none;
    }
    .acp-info-tip.open { display: block; }
    #agy-cache-pulse-pop input[type="number"]::-webkit-inner-spin-button,
    #agy-cache-pulse-pop input[type="number"]::-webkit-outer-spin-button {
      -webkit-appearance: none;
      margin: 0;
    }
    #agy-cache-pulse-pop input[type="number"] {
      -moz-appearance: textfield;
      appearance: textfield;
      border-radius: 6px !important;
    }
    .acp-switch {
      position: relative;
      display: inline-flex;
      align-items: center;
      width: 30px;
      height: 17px;
      padding: 2px;
      border-radius: 9999px;
      border: 1px solid var(--color-border, var(--border, rgba(255,255,255,0.16)));
      background: var(--color-secondary, var(--secondary, rgba(255,255,255,0.12)));
      cursor: pointer;
      transition: background 0.15s ease, border-color 0.15s ease;
      flex-shrink: 0;
    }
    .acp-switch[aria-checked="true"] {
      background: var(--color-primary, var(--primary, #8ab4f8));
      border-color: transparent;
    }
    .acp-switch-thumb {
      width: 11px;
      height: 11px;
      border-radius: 9999px;
      background: #ffffff;
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
      transform: translateX(0);
      transition: transform 0.15s ease;
    }
    .acp-switch[aria-checked="true"] .acp-switch-thumb {
      transform: translateX(13px);
    }
  `;

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'text') node.textContent = v;
      else if (k === 'className') node.className = v;
      else if (k === 'style') Object.assign(node.style, v);
      else node.setAttribute(k, String(v));
    }
    for (const ch of children) {
      if (ch) node.appendChild(ch);
    }
    return node;
  }

  function svgIcon(pathD, size = 16) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 -960 960 960');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', 'text-secondary-foreground shrink-0');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', pathD);
    svg.appendChild(p);
    return svg;
  }

  const ICON_BOLT = 'M422-120l40-260H300l228-460h30l-40 260h162L452-120h-30Z';
  const ICON_SYNC = 'M480-160q-134 0-227-93t-93-227q0-134 93-227t227-93q69 0 132 28.5T720-690v-110h80v280H520v-80h168q-32-56-87.5-88T480-720q-100 0-170 70t-70 170q0 100 70 170t170 70q77 0 139-44t87-116h84q-28 106-114 173t-196 67Z';
  const ICON_TUNE = 'M440-120v-240h80v80h320v80H520v80h-80Zm-320-80v-80h240v80H120Zm160-160v-80H120v-80h160v-80h80v240h-80Zm160-80v-80h400v80H440Zm160-160v-240h80v80h160v80H680v80h-80Zm-480-80v-80h400v80H120Z';
  const ICON_CHEV = 'M517.85-480L354.92-642.92q-8.31-8.31-8.5-20.88t8.5-21.27T376-693.77t21.08,8.69L576.85-505.31q5.62,5.62 7.92,11.85T587.08-480t-2.31,13.46t-7.92,11.85L397.08-274.92q-8.31,8.31-20.88,8.5t-21.27-8.5T346.23-296t8.69-21.08L517.85-480Z';
  const ICON_MINUS = 'M240-440v-80h480v80H240Z';
  const ICON_PLUS = 'M440-440H200v-80h240v-240h80v240h240v80H520v240h-80v-240Z';
  const ICON_INFO = 'M450-290h60V-520H450v230Zm52.92-307.75q9.38-9.29 9.38-23.02t-9.29-23.02T480-653.07t-23.02,9.29t-9.29,23.02t9.38,23.02T480-588.46t22.92-9.29ZM480.07-100q-78.84,0-148.2-29.92T211.18-211.13T129.93-331.76T100-479.93t29.92-148.2t81.21-120.68t120.63-81.25T479.93-860t148.2,29.92t120.68,81.21t81.25,120.63T860-480.07t-29.92,148.2T748.87-211.18T628.24-129.93T480.07-100ZM480-160q134,0 227-93t93-227T707-707T480-800T253-707T160-480t93,227t227,93Zm0-320Z';

  const styleEl = document.createElement('style');
  styleEl.textContent = STYLE;
  document.head.appendChild(styleEl);

  const $time = el('span', { id: 'acp-time', text: '4:50' });
  const $trigger = el(
    'button',
    {
      id: 'agy-cache-pulse-trigger',
      type: 'button',
      className: 'inline-flex items-center px-2 py-1 rounded-md text-compact text-secondary-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer outline-none no-focus-ring select-none',
      'aria-expanded': 'false',
      'aria-haspopup': 'menu',
      title: T.title,
    },
    [$time]
  );

  const $backdrop = el('div', { id: 'agy-cache-pulse-backdrop' });

  const ITEM_CLS =
    'agy-overlay-item group w-full px-2 text-left text-compact cursor-pointer outline-none no-focus-ring transition-colors select-none flex items-center justify-between rounded-md pointer-coarse:min-h-11 py-1.5 gap-2 hover:bg-secondary hover:text-foreground text-secondary-foreground';

  const $statCtx = el('span', { className: 'text-foreground tabular-nums', text: '—' });
  const $statCache = el('span', { className: 'text-foreground tabular-nums', text: '—' });
  const $statTtl = el('span', { className: 'text-foreground tabular-nums', text: '—' });
  const $statTicks = el('span', { className: 'text-foreground tabular-nums', text: '0/4' });
  const $statNote = el('div', { className: 'text-xs acp-confirm pt-0.5', style: { display: 'none' } });

  const $summary = el('div', { className: 'px-2 py-1.5 flex flex-col gap-1 text-compact text-secondary-foreground select-none' }, [
    el('div', { className: 'flex items-center justify-between gap-3' }, [el('span', { text: T.context }), $statCtx]),
    el('div', { className: 'flex items-center justify-between gap-3' }, [el('span', { text: T.cacheHit }), $statCache]),
    el('div', { className: 'flex items-center justify-between gap-3' }, [el('span', { text: T.cacheTtl }), $statTtl]),
    el('div', { className: 'flex items-center justify-between gap-3' }, [el('span', { text: T.autoTicks }), $statTicks]),
    $statNote,
  ]);

  const $toggleBadge = el('span', {
    className: 'text-xs px-1.5 py-0.5 rounded border border-border text-secondary-foreground',
    text: 'AUTO',
  });
  const $toggleRow = el('button', { id: 'acp-toggle', role: 'menuitem', type: 'button', className: ITEM_CLS }, [
    el('span', { className: 'flex items-center gap-1.5 min-w-0 truncate' }, [svgIcon(ICON_SYNC), el('span', { text: T.autoWarm })]),
    $toggleBadge,
  ]);

  const $infoTip = el('div', {
    className:
      'acp-info-tip surface-glass bg-card text-foreground border border-border rounded-md shadow-md px-2.5 py-2 text-xs',
    role: 'tooltip',
  });
  document.body.appendChild($infoTip);

  let activeInfoBtn = null;
  function showInfoTip(anchor, text) {
    $infoTip.textContent = text;
    $infoTip.classList.add('open');
    const r = anchor.getBoundingClientRect();
    const tw = $infoTip.offsetWidth || 260;
    const th = $infoTip.offsetHeight || 72;
    const vw = window.innerWidth;
    let left = Math.round(r.left + r.width / 2 - tw / 2);
    if (left < 8) left = 8;
    if (left + tw > vw - 8) left = Math.max(8, vw - tw - 8);
    let top = Math.round(r.top - th - 8);
    if (top < 8) top = Math.round(r.bottom + 8);
    $infoTip.style.left = left + 'px';
    $infoTip.style.top = top + 'px';
  }
  function hideInfoTip() {
    activeInfoBtn = null;
    $infoTip.classList.remove('open');
  }
  function makeInfoBtn(text) {
    const svg = svgIcon(ICON_INFO, 16);
    svg.setAttribute('class', 'h-3.5 w-3.5 text-muted-foreground hover:text-foreground transition-colors');
    const btn = el(
      'span',
      {
        role: 'button',
        tabindex: '0',
        className: 'cursor-pointer select-none inline-flex items-center outline-none shrink-0',
        'aria-label': 'Info',
      },
      [svg]
    );
    btn.addEventListener('mouseenter', () => showInfoTip(btn, text));
    btn.addEventListener('mouseleave', () => {
      if (activeInfoBtn !== btn) $infoTip.classList.remove('open');
    });
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (activeInfoBtn === btn) {
        hideInfoTip();
      } else {
        activeInfoBtn = btn;
        showInfoTip(btn, text);
      }
    });
    return btn;
  }

  const $pingText = el('span', { text: T.warmNow });
  const $pingRow = el('button', { id: 'acp-ping', role: 'menuitem', type: 'button', className: ITEM_CLS }, [
    el('span', { className: 'flex items-center gap-1.5 min-w-0 truncate' }, [svgIcon(ICON_BOLT), $pingText]),
    makeInfoBtn(T.warmHint),
  ]);

  const $gearChev = el('span', { className: 'flex shrink-0 opacity-50 transition-transform' }, [svgIcon(ICON_CHEV, 14)]);
  const $gearRow = el('button', { id: 'acp-gear', role: 'menuitem', type: 'button', className: ITEM_CLS }, [
    el('span', { className: 'flex items-center gap-1.5 min-w-0 truncate' }, [svgIcon(ICON_TUNE), el('span', { text: T.settings })]),
    $gearChev,
  ]);

  function makeStepper(inputEl, step, min, max, onStep) {
    const STEP_BTN =
      'inline-flex items-center justify-center px-1.5 py-0.5 text-secondary-foreground hover:text-foreground hover:bg-card/60 transition-colors cursor-pointer select-none outline-none';
    const dec = el('button', { type: 'button', className: STEP_BTN, 'aria-label': '−' }, [svgIcon(ICON_MINUS, 12)]);
    const inc = el('button', { type: 'button', className: STEP_BTN, 'aria-label': '+' }, [svgIcon(ICON_PLUS, 12)]);
    dec.addEventListener('click', (e) => {
      e.stopPropagation();
      const v = Math.max(min, Math.min(max, (parseInt(inputEl.value, 10) || 0) - step));
      inputEl.value = String(v);
      onStep();
    });
    inc.addEventListener('click', (e) => {
      e.stopPropagation();
      const v = Math.max(min, Math.min(max, (parseInt(inputEl.value, 10) || 0) + step));
      inputEl.value = String(v);
      onStep();
    });
    return el(
      'span',
      { className: 'inline-flex items-center rounded-md bg-secondary border border-border overflow-hidden' },
      [dec, inputEl, inc]
    );
  }

  const INPUT_CLS =
    'w-7 py-0.5 text-center text-compact bg-transparent text-foreground border-0 outline-none tabular-nums';
  const $intMin = el('input', { id: 'acp-int-min', className: INPUT_CLS, type: 'number', inputmode: 'numeric', min: 0, max: 10, step: 1, 'aria-label': T.minLabel });
  const $intSec = el('input', { id: 'acp-int-sec', className: INPUT_CLS, type: 'number', inputmode: 'numeric', min: 0, max: 59, step: 5, 'aria-label': T.secLabel });
  const $max = el('input', { id: 'acp-max', className: INPUT_CLS, type: 'number', inputmode: 'numeric', min: 1, max: 20, step: 1 });
  const $minCtx = el('input', {
    id: 'acp-min-ctx',
    className: 'w-11 py-0.5 text-center text-compact bg-transparent text-foreground border-0 outline-none tabular-nums',
    type: 'text',
    inputmode: 'numeric',
    'aria-label': T.minCtx,
  });
  function makeSwitch(id, initial, onToggle) {
    const sw = el(
      'button',
      {
        id,
        type: 'button',
        role: 'switch',
        'aria-checked': initial ? 'true' : 'false',
        className: 'acp-switch outline-none',
      },
      [el('span', { className: 'acp-switch-thumb' })]
    );
    sw.getChecked = () => sw.getAttribute('aria-checked') === 'true';
    sw.setChecked = (v) => sw.setAttribute('aria-checked', v ? 'true' : 'false');
    sw.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = !sw.getChecked();
      sw.setChecked(next);
      onToggle(next);
    });
    return sw;
  }

  const $autodef = makeSwitch('acp-autodef', !!cfg.autoDefault, (val) => {
    cfg.autoDefault = val;
    saveJson(CFG_KEY, cfg);
    pushServerConfig({ cfg });
  });
  const $ctxMeter = makeSwitch('acp-ctx-meter', true, async (want) => {
    try {
      const res = await origFetch('/__agy_ctx_meter', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ enabled: want }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.ok) $ctxMeter.setChecked(!!data.enabled);
      }
    } catch {
      // ignore
    }
  });

  function onIntervalChange() {
    const m = Math.max(0, Math.min(10, parseInt($intMin.value, 10) || 0));
    const s = Math.max(0, Math.min(59, parseInt($intSec.value, 10) || 0));
    cfg.intervalSec = Math.max(60, Math.min(600, m * 60 + s));
    syncIntervalInputs();
    saveJson(CFG_KEY, cfg);
    pushServerConfig({ cfg });
    render();
  }

  function onMaxChange() {
    const v = Math.max(1, Math.min(20, parseInt($max.value, 10) || 4));
    cfg.maxTicks = v;
    $max.value = String(v);
    saveJson(CFG_KEY, cfg);
    pushServerConfig({ cfg });
    render();
  }

  function syncMinCtxInput() {
    const k = Math.max(0, Math.round((cfg.minTokens || 0) / 1024));
    $minCtx.value = `${k}K`;
  }

  function parseMinCtxRaw(raw) {
    const s = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
    if (!s) return 0;
    const isK = s.endsWith('k') || s.endsWith('к');
    const num = parseFloat(s.replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(num) || num <= 0) return 0;
    // Dual parser: "80" or "80k" -> 80 * 1024; "80000" -> 80000 tokens
    const tokens = isK || num < 1000 ? Math.round(num * 1024) : Math.round(num);
    return Math.max(0, Math.min(1024 * 1024, tokens));
  }

  function onMinCtxChange() {
    cfg.minTokens = parseMinCtxRaw($minCtx.value);
    syncMinCtxInput();
    saveJson(CFG_KEY, cfg);
    pushServerConfig({ cfg });
    render();
  }

  function makeMinCtxStepper() {
    const STEP_BTN =
      'inline-flex items-center justify-center px-1.5 py-0.5 text-secondary-foreground hover:text-foreground hover:bg-card/60 transition-colors cursor-pointer select-none outline-none';
    const dec = el('button', { type: 'button', className: STEP_BTN, 'aria-label': '−' }, [svgIcon(ICON_MINUS, 12)]);
    const inc = el('button', { type: 'button', className: STEP_BTN, 'aria-label': '+' }, [svgIcon(ICON_PLUS, 12)]);
    dec.addEventListener('click', (e) => {
      e.stopPropagation();
      cfg.minTokens = Math.max(0, (cfg.minTokens || 0) - 10 * 1024);
      syncMinCtxInput();
      saveJson(CFG_KEY, cfg);
      pushServerConfig({ cfg });
      render();
    });
    inc.addEventListener('click', (e) => {
      e.stopPropagation();
      cfg.minTokens = Math.min(512 * 1024, (cfg.minTokens || 0) + 10 * 1024);
      syncMinCtxInput();
      saveJson(CFG_KEY, cfg);
      pushServerConfig({ cfg });
      render();
    });
    return el(
      'span',
      { className: 'inline-flex items-center rounded-md bg-secondary border border-border overflow-hidden' },
      [dec, $minCtx, inc]
    );
  }

  const $intWarn = el('span', {
    id: 'acp-int-warn',
    className: 'text-xs leading-none select-none cursor-help',
    style: { color: '#e2b93b', display: 'none' },
    title: IS_RU
      ? 'Больше 5 мин: у implicit-кэша нет гарантированного TTL, выше риск сброса'
      : 'Over 5 min: implicit cache has no guaranteed TTL, higher risk of miss',
    text: '⚠️',
  });

  const $settings = el('div', { className: 'acp-settings-box flex-col gap-2 px-2 py-2 text-compact text-secondary-foreground' }, [
    el('div', { className: 'flex items-center justify-between gap-2' }, [
      el('span', { className: 'inline-flex items-center gap-1' }, [
        el('label', { for: 'acp-int-min', text: T.interval }),
        makeInfoBtn(T.intervalHint),
        $intWarn,
      ]),
      el('span', { className: 'inline-flex items-center gap-1' }, [
        makeStepper($intMin, 1, 0, 10, onIntervalChange),
        el('span', { className: 'opacity-70', text: T.minUnit }),
        makeStepper($intSec, 5, 0, 55, onIntervalChange),
        el('span', { className: 'opacity-70', text: T.secUnit }),
      ]),
    ]),
    el('div', { className: 'flex items-center justify-between gap-2' }, [
      el('span', { className: 'inline-flex items-center gap-1' }, [
        el('label', { for: 'acp-max', text: T.maxTicks }),
        makeInfoBtn(T.maxTicksHint),
      ]),
      makeStepper($max, 1, 1, 20, onMaxChange),
    ]),
    el('div', { className: 'flex items-center justify-between gap-2' }, [
      el('span', { className: 'inline-flex items-center gap-1' }, [
        el('label', { for: 'acp-min-ctx', text: T.minCtx }),
        makeInfoBtn(T.minCtxHint),
      ]),
      makeMinCtxStepper(),
    ]),
    el('div', { className: 'flex items-center justify-between gap-2' }, [
      el('span', { className: 'inline-flex items-center gap-1' }, [
        el('label', { for: 'acp-autodef', text: T.autoNewChats }),
        makeInfoBtn(T.autoNewChatsHint),
      ]),
      $autodef,
    ]),
    el('div', { className: 'flex items-center justify-between gap-2' }, [
      el('span', { className: 'inline-flex items-center gap-1' }, [
        el('label', { for: 'acp-ctx-meter', text: T.ctxMeter }),
        makeInfoBtn(T.ctxMeterHint),
      ]),
      $ctxMeter,
    ]),
  ]);

  const $pop = el(
    'div',
    {
      id: 'agy-cache-pulse-pop',
      role: 'menu',
      'aria-orientation': 'vertical',
      className:
        'agy-overlay surface-glass bg-card text-foreground rounded-[10px] border border-border shadow-md outline-none no-focus-ring min-w-[244px] scrollbar-none flex flex-col p-1 gap-px',
    },
    [
      $summary,
      el('div', { role: 'separator', className: 'h-px bg-border my-1 -mx-1' }),
      el('div', { role: 'group', className: 'flex flex-col gap-px' }, [$toggleRow, $pingRow]),
      el('div', { role: 'separator', className: 'h-px bg-border my-1 -mx-1' }),
      $gearRow,
      $settings,
    ]
  );

  document.body.appendChild($backdrop);
  document.body.appendChild($pop);

  function syncIntervalInputs() {
    const total = Math.max(60, Math.min(600, Math.round(cfg.intervalSec || 290)));
    cfg.intervalSec = total;
    $intMin.value = String(Math.floor(total / 60));
    $intSec.value = String(total % 60);
    $intWarn.style.display = total > 300 ? 'inline-flex' : 'none';
  }
  syncIntervalInputs();
  syncMinCtxInput();
  $max.value = String(cfg.maxTicks);
  $autodef.setChecked(!!cfg.autoDefault);

  let popOpen = false;
  let pingConfirmUntil = 0;
  let pingConfirmTimer = null;

  function resetPingConfirm() {
    pingConfirmUntil = 0;
    if (pingConfirmTimer) {
      clearTimeout(pingConfirmTimer);
      pingConfirmTimer = null;
    }
    $pingText.textContent = T.warmNow;
    $pingRow.classList.remove('acp-confirm');
  }

  function isMobileLayout() {
    return window.innerWidth < 768;
  }

  function positionPopover() {
    if (!popOpen) return;
    const mobile = isMobileLayout();
    $pop.classList.toggle('acp-sheet', mobile);
    $backdrop.classList.toggle('open', mobile);
    if (mobile) {
      $pop.style.width = '';
      return;
    }

    // Measure full expanded width (with Settings open) synchronously before paint
    // so toggling Settings never causes horizontal jitter at any language or zoom level.
    const wasSettingsOpen = $settings.classList.contains('open');
    $pop.style.visibility = 'hidden';
    $pop.style.width = '';
    if (!wasSettingsOpen) $settings.classList.add('open');
    const measuredW = Math.ceil($pop.getBoundingClientRect().width);
    if (!wasSettingsOpen) $settings.classList.remove('open');

    const popW = Math.max(244, measuredW || 244);
    $pop.style.width = popW + 'px';

    const tr = $trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const top = Math.max(8, Math.round(tr.bottom + 6));
    let left = Math.round(tr.right - popW);
    if (left < 8) left = 8;
    if (left + popW > vw - 8) left = Math.max(8, vw - popW - 8);
    $pop.style.top = top + 'px';
    $pop.style.left = left + 'px';
    $pop.style.visibility = '';
  }

  async function syncCtxMeter() {
    try {
      const res = await origFetch('/__agy_ctx_meter', { method: 'GET', cache: 'no-store', credentials: 'same-origin' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) $ctxMeter.setChecked(!!data.enabled);
    } catch {
      // ignore if endpoint not configured
    }
  }

  function setPopOpen(open) {
    popOpen = open;
    $pop.classList.toggle('open', open);
    $trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      pollServerPulse(true);
      syncCtxMeter();
      positionPopover();
    } else {
      $backdrop.classList.remove('open');
      hideInfoTip();
      resetPingConfirm();
    }
  }

  $trigger.addEventListener('click', (e) => {
    e.stopPropagation();
    setPopOpen(!popOpen);
  });

  $backdrop.addEventListener('click', () => setPopOpen(false));

  document.addEventListener('click', (e) => {
    if (!popOpen) return;
    if ($pop.contains(e.target) || $trigger.contains(e.target)) return;
    setPopOpen(false);
  });

  document.addEventListener('keydown', (e) => {
    if (popOpen && e.key === 'Escape') setPopOpen(false);
  });

  $toggleRow.addEventListener('click', (e) => {
    e.stopPropagation();
    const key = chatKey();
    const st = getState(key);
    st.auto = !st.auto;
    if (st.auto && st.expired) {
      st.expired = false;
      st.ticks = 0;
      st.lastActivityMs = Date.now();
    }
    st.statusNote = '';
    persistState(key, st);
    if (UUID_RE.test(key)) pushServerConfig({ session: { uuid: key, auto: st.auto } });
    render();
  });

  $pingRow.addEventListener('click', (e) => {
    e.stopPropagation();
    const now = Date.now();
    if (now < pingConfirmUntil) {
      resetPingConfirm();
      setPopOpen(false);
      sendKeepalivePing(true);
      return;
    }
    const st = getState();
    const elapsedSec = (now - st.lastActivityMs) / 1000;
    const isCold = st.expired || elapsedSec >= cfg.intervalSec;
    pingConfirmUntil = now + 3500;
    $pingText.textContent = isCold ? T.confirmCold : T.confirmWarm;
    $pingRow.classList.add('acp-confirm');
    pingConfirmTimer = setTimeout(resetPingConfirm, 3500);
  });

  $gearRow.addEventListener('click', (e) => {
    e.stopPropagation();
    const opened = $settings.classList.toggle('open');
    $gearChev.style.transform = opened ? 'rotate(90deg)' : '';
  });

  $intMin.addEventListener('change', onIntervalChange);
  $intSec.addEventListener('change', onIntervalChange);
  $max.addEventListener('change', onMaxChange);
  $minCtx.addEventListener('change', onMinCtxChange);
  $minCtx.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      $minCtx.blur();
    }
  });

  // --- Mount trigger directly left of "⋮" in the chat top header ---
  function findHeaderMoreButton() {
    const vw = window.innerWidth;
    const topBtns = Array.from(document.querySelectorAll('button, [role="button"]'))
      .filter((b) => b.id !== 'agy-cache-pulse-trigger' && !b.closest('#agy-cache-pulse-pop'))
      .filter(isVisible)
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.top >= 0 && r.top < 64 && r.height <= 48 && r.width <= 52 && r.right > vw * 0.55;
      });

    if (!topBtns.length) return null;

    for (const b of topBtns) {
      const label = ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')).toLowerCase();
      if (/more|option|menu|action|ещё|дополн/.test(label)) return b;
    }

    const filtered = topBtns.filter((b) => {
      const label = ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '')).toLowerCase();
      return !/search|settings|поиск|настрой/.test(label);
    });
    if (!filtered.length) return null;

    const hasLeftBack = Array.from(document.querySelectorAll('button, [role="button"]')).some((b) => {
      if (!isVisible(b)) return false;
      const r = b.getBoundingClientRect();
      return r.top >= 0 && r.top < 64 && r.left < 56 && r.width <= 48;
    });
    const isDesktop = vw >= 768;
    if (!isDesktop && !hasLeftBack && !extractUrlConvId()) return null;

    filtered.sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    return filtered[0];
  }

  let mountRaf = 0;
  function ensureMounted() {
    mountRaf = 0;
    const moreBtn = findHeaderMoreButton();
    if (moreBtn && moreBtn.parentElement) {
      $trigger.style.display = '';
      if ($trigger.nextElementSibling !== moreBtn) {
        moreBtn.parentElement.insertBefore($trigger, moreBtn);
      }
      if (popOpen) positionPopover();
      return;
    }

    if ($trigger.isConnected) $trigger.style.display = 'none';
    if (popOpen) setPopOpen(false);
  }

  function scheduleMount() {
    if (mountRaf) return;
    mountRaf = requestAnimationFrame(ensureMounted);
  }

  const domObserver = new MutationObserver(scheduleMount);
  if (document.body) {
    domObserver.observe(document.body, { childList: true, subtree: true });
  }

  function fmtSec(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  function render() {
    const st = getState();
    const elapsedSec = (Date.now() - st.lastActivityMs) / 1000;
    const remSec = cfg.intervalSec - elapsedSec;

    $toggleBadge.textContent = st.auto ? 'AUTO' : 'OFF';
    $toggleBadge.classList.toggle('acp-badge-off', !st.auto);

    if (st.usedTokens > 0) {
      $statCtx.textContent = `${fmtK(st.usedTokens)} / ${fmtK(st.limitTokens)} (${st.pct}%)`;
    } else {
      $statCtx.textContent = '—';
    }
    $statCache.textContent = st.cacheHitPct !== null ? `${st.cacheHitPct}%` : '—';
    $statTicks.textContent = `${st.ticks}/${cfg.maxTicks}`;
    if (st.statusNote) {
      $statNote.textContent = st.statusNote;
      $statNote.style.display = '';
    } else {
      $statNote.style.display = 'none';
    }

    const HARD_EXPIRY_SEC = 600; // hard 10 min total cap
    const isOvertime = elapsedSec >= cfg.intervalSec && elapsedSec < HARD_EXPIRY_SEC;
    const isHardExpired = elapsedSec >= HARD_EXPIRY_SEC;
    const overSec = Math.max(0, Math.floor(elapsedSec - cfg.intervalSec));

    if (isHardExpired) {
      $statTtl.textContent = T.cold;
    } else if (isOvertime) {
      $statTtl.textContent = `+${fmtSec(overSec)}`;
    } else {
      $statTtl.textContent = fmtSec(remSec);
    }

    $trigger.classList.remove('acp-warn', 'acp-crit', 'acp-cold');
    if (!st.auto) {
      $trigger.style.visibility = '';
      $time.textContent = 'AGY Cache Pulse';
      $trigger.classList.add('acp-cold');
      return;
    }

    // Wait for /pulse/<uuid> before revealing the live timer (prevents fake 4:50 -> expired flash)
    if (activeConvId && UUID_RE.test(activeConvId) && !st.serverChecked) {
      $trigger.style.visibility = 'hidden';
      return;
    }
    $trigger.style.visibility = '';

    if (isHardExpired) {
      $time.textContent = T.cold;
      $trigger.classList.add('acp-cold');
      return;
    }

    if (isOvertime) {
      $time.textContent = `+${fmtSec(overSec)}`;
      $trigger.classList.add('acp-crit');
      return;
    }

    $time.textContent = fmtSec(remSec);
    if (remSec < 40) {
      $trigger.classList.add('acp-crit');
    } else if (remSec <= 90) {
      $trigger.classList.add('acp-warn');
    }
  }

  window.addEventListener('popstate', () => {
    syncConvId();
    scheduleMount();
  });
  window.addEventListener('hashchange', () => {
    syncConvId();
    scheduleMount();
  });
  window.addEventListener('resize', () => {
    scheduleMount();
    positionPopover();
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      syncConvId();
      scheduleMount();
      pollServerPulse(true);
    }
  });

  setInterval(() => {
    syncConvId();
    ensureMounted();
    pollServerPulse(false);
    const key = chatKey();
    const st = getState(key);
    if (st.sending) return;
    if (activeConvId && UUID_RE.test(activeConvId) && !st.serverChecked) return;
    const busy = isAgentBusy();
    const minTok = Number(cfg.minTokens || 0);
    const belowMin = minTok > 0 && st.usedTokens > 0 && st.usedTokens < minTok;
    const elapsedSec = (Date.now() - st.lastActivityMs) / 1000;
    // Never auto-warm an already-cold chat (e.g. opening an old session or waking from sleep)
    const alreadyCold = st.expired || elapsedSec > cfg.intervalSec + 45;
    if (alreadyCold) {
      if (!st.expired) {
        st.expired = true;
        persistState(key, st);
      }
      render();
      return;
    }
    if (!busy && elapsedSec >= cfg.intervalSec) {
      if (st.auto && !belowMin && st.ticks < cfg.maxTicks) {
        sendKeepalivePing(false);
      } else if (!st.expired) {
        st.expired = true;
        if (st.auto && belowMin) st.statusNote = T.belowMin(Math.round(minTok / 1024));
        persistState(key, st);
      }
    }
    render();
  }, 1000);

  syncConvId();
  ensureMounted();
  fetchServerConfig();
  pollServerPulse(true);
  render();
  console.info(`[AGY Cache Pulse] v${VERSION} mounted`);
})();
