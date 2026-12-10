/* =========================================================
   课余拾光 2.0 · Student Time Tracker
   纯前端单页应用 · 原生 JavaScript
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 常量 ---------- */
  const CATEGORIES = Object.freeze([
    { key: 'study', name: '学习时间', hint: '上课 / 作业 / 阅读', chartName: '学习时间', color: '#4C7DF7' },
    { key: 'play', name: '娱乐时间', hint: '打游戏 / 看视频', chartName: '娱乐时间（打游戏/看视频）', color: '#FF8B63' },
    { key: 'sport', name: '运动时间', hint: '跑步 / 球类 / 拉伸', chartName: '运动时间', color: '#32C7A0' },
    { key: 'other', name: '其他时间', hint: '社团 / 通勤 / 杂事', chartName: '其他时间', color: '#F2C14E' }
  ]);

  const DEFAULT_PLAN = Object.freeze({ study: 3.5, play: 2.5, sport: 1, other: 1 });
  const IDEAL_PERCENTAGES = Object.freeze({ study: 45, play: 20, sport: 15, other: 20 });

  const STORAGE_KEYS = Object.freeze({
    checkins: 'timeflow.checkins.v1',
    plan: 'timeflow.plan.v1',
    theme: 'timeflow.theme.v1',
    tasks: 'timeflow.tasks.v1',
    focus: 'timeflow.focus.v1'
  });

  const MOODS = Object.freeze({
    happy: { emoji: '😄', label: '开心' },
    calm: { emoji: '🙂', label: '充实' },
    tired: { emoji: '😮‍💨', label: '疲惫' },
    fired: { emoji: '🔥', label: '燃起来' }
  });

  const FOCUS_MODES = Object.freeze([25, 45, 60]);
  const MAX_TOTAL_HOURS = 12;
  const MAX_CATEGORY_HOURS = 8;
  const MAX_TEXT_LENGTH = 80;
  const MAX_TASK_LENGTH = 60;
  const MAX_TASKS = 6;
  const RING_CIRCUMFERENCE = 2 * Math.PI * 39;
  const FOCUS_RING_CIRCUMFERENCE = 2 * Math.PI * 110;

  const QUOTES = Object.freeze([
    '时间不是挤出来的，是选出来的。',
    '把今天过好，就是给未来最好的答案。',
    '不必一口气跑很远，今天向前一步就好。',
    '你怎样度过一天，就怎样度过一生。',
    '认真生活的人，会收到时间的礼物。',
    '先把想做的事，放进今天。',
    '允许自己慢一点，但别停下来。',
    '每一个被记住的小事，都是成长的证据。'
  ]);

  const WEEKDAYS = Object.freeze(['周日', '周一', '周二', '周三', '周四', '周五', '周六']);
  const VIEW_TITLES = Object.freeze({
    today: '今日概览',
    plan: '时间规划',
    focus: '专注空间',
    insights: '数据洞察'
  });
  const VALID_VIEWS = Object.freeze(['today', 'plan', 'focus', 'insights']);

  const TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });

  /* ---------- 状态 ---------- */
  const state = {
    plan: { ...DEFAULT_PLAN },
    tasks: [],
    checkins: [],
    focusSessions: [],
    filter: 'all',
    mood: 'calm',
    activeView: 'today',
    chart: null,
    insightChart: null,
    storageAvailable: true,
    currentDay: '',
    didSeedCheckins: false,
    didSeedTasks: false,
    toastTimer: 0,
    planSaveTimer: 0,
    planAnimationId: 0,
    resizeObserver: null,
    scheduleVariant: 0,
    focusMode: 25,
    focusTimer: {
      status: 'idle',
      remaining: 25 * 60,
      endAt: null,
      intervalId: 0,
      startedAt: null
    },
    initialized: false
  };

  const memoryStore = new Map();
  let sliderInputs = new Map();
  let deferredInstallPrompt = null;

  /* ---------- 基础工具 ---------- */
  const $ = (selector, root) => (root || document).querySelector(selector);
  const $$ = (selector, root) => Array.from((root || document).querySelectorAll(selector));

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function roundHalf(value) {
    return Math.round(value * 2) / 2;
  }

  function clampHalf(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min || 0;
    const lower = typeof min === 'number' ? min : 0;
    const upper = typeof max === 'number' ? max : MAX_CATEGORY_HOURS;
    return Math.min(upper, Math.max(lower, roundHalf(number)));
  }

  function formatHours(value) {
    const number = Number(value) || 0;
    return Number.isInteger(number) ? String(number) : number.toFixed(1);
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function addDays(date, days) {
    const result = new Date(date);
    result.setDate(result.getDate() + days);
    return result;
  }

  function startOfWeek(date) {
    const start = startOfDay(date);
    const day = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - day);
    return start;
  }

  function isSameDay(first, second) {
    return toDateKey(first) === toDateKey(second);
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function formatRecordTime(date) {
    return TIME_FORMATTER.format(date).replace(/\u200e/g, '');
  }

  function formatShortDate(date) {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }

  function formatDayName(date) {
    return WEEKDAYS[date.getDay()];
  }

  function getGreeting(date) {
    const hour = date.getHours();
    if (hour < 5) return '夜深了，记得给明天留点力气';
    if (hour < 11) return '早上好，今天也要闪闪发光';
    if (hour < 14) return '中午好，给自己一点留白';
    if (hour < 18) return '下午好，继续稳稳向前';
    return '晚上好，收好今天的闪光时刻';
  }

  function getQuote(date) {
    const index = (date.getFullYear() * 372 + date.getMonth() * 31 + date.getDate()) % QUOTES.length;
    return QUOTES[index];
  }

  function setText(selector, value) {
    const element = $(selector);
    if (element) element.textContent = value;
  }

  function bumpNumber(element) {
    if (!element) return;
    element.classList.remove('number-bump');
    void element.offsetWidth;
    element.classList.add('number-bump');
  }

  function prefersReducedMotion() {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }

  function getPlanTotal(plan) {
    const source = plan || state.plan;
    return roundHalf(CATEGORIES.reduce((sum, category) => sum + (Number(source[category.key]) || 0), 0));
  }

  function getPercentages() {
    const total = getPlanTotal();
    const result = {};

    if (total <= 0) {
      CATEGORIES.forEach((category) => {
        result[category.key] = 0;
      });
      return result;
    }

    const entries = CATEGORIES.map((category) => {
      const raw = ((Number(state.plan[category.key]) || 0) / total) * 100;
      return {
        key: category.key,
        base: Math.floor(raw),
        fraction: raw - Math.floor(raw)
      };
    });

    let remainder = 100 - entries.reduce((sum, item) => sum + item.base, 0);
    entries
      .slice()
      .sort((first, second) => second.fraction - first.fraction)
      .forEach((item) => {
        if (remainder > 0) {
          const target = entries.find((entry) => entry.key === item.key);
          target.base += 1;
          remainder -= 1;
        }
      });

    entries.forEach((item) => {
      result[item.key] = item.base;
    });

    return result;
  }

  /* ---------- 存储 ---------- */
  function testStorage() {
    try {
      const key = '__timeflow_storage_test__';
      window.localStorage.setItem(key, '1');
      window.localStorage.removeItem(key);
      return true;
    } catch (error) {
      return false;
    }
  }

  function readRaw(key) {
    if (state.storageAvailable) {
      try {
        return window.localStorage.getItem(key);
      } catch (error) {
        state.storageAvailable = false;
      }
    }
    return memoryStore.has(key) ? memoryStore.get(key) : null;
  }

  function writeRaw(key, value) {
    memoryStore.set(key, value);
    if (!state.storageAvailable) return;

    try {
      window.localStorage.setItem(key, value);
    } catch (error) {
      state.storageAvailable = false;
      syncStorageUI();
    }
  }

  function syncStorageUI() {
    if (!state.storageAvailable) {
      setText('#saveStateText', '临时保存');
      setText('#storageNote', '内存模式 · 关闭页面后不保留');
      const saveState = $('.save-state');
      if (saveState) saveState.title = '浏览器禁用了本地存储，本次数据只会保留到关闭页面';
    }
  }

  /* ---------- 计划数据 ---------- */
  function sanitizePlan(rawPlan) {
    const source = rawPlan && typeof rawPlan === 'object' ? rawPlan : {};
    const plan = {};
    let remaining = MAX_TOTAL_HOURS;

    CATEGORIES.forEach((category) => {
      const fallback = DEFAULT_PLAN[category.key];
      const rawValue = Object.prototype.hasOwnProperty.call(source, category.key)
        ? source[category.key]
        : fallback;
      const value = Math.min(clampHalf(rawValue, 0, MAX_CATEGORY_HOURS), remaining);
      plan[category.key] = roundHalf(value);
      remaining = roundHalf(remaining - plan[category.key]);
    });

    return plan;
  }

  function loadPlan() {
    const raw = readRaw(STORAGE_KEYS.plan);
    if (!raw) return sanitizePlan(DEFAULT_PLAN);

    try {
      return sanitizePlan(JSON.parse(raw));
    } catch (error) {
      return sanitizePlan(DEFAULT_PLAN);
    }
  }

  function savePlanNow() {
    window.clearTimeout(state.planSaveTimer);
    writeRaw(STORAGE_KEYS.plan, JSON.stringify(state.plan));
  }

  function schedulePlanSave() {
    window.clearTimeout(state.planSaveTimer);
    state.planSaveTimer = window.setTimeout(savePlanNow, 120);
  }

  /* ---------- 任务数据 ---------- */
  function normalizeTask(item) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.text !== 'string') return null;

    const text = item.text.trim().slice(0, MAX_TASK_LENGTH);
    if (!text) return null;

    const createdAt = new Date(item.createdAt);
    const createdAtIso = Number.isNaN(createdAt.getTime()) ? new Date().toISOString() : createdAt.toISOString();
    const done = Boolean(item.done);
    let completedAt = null;

    if (done) {
      const completedDate = item.completedAt ? new Date(item.completedAt) : null;
      completedAt = completedDate && !Number.isNaN(completedDate.getTime())
        ? completedDate.toISOString()
        : createdAtIso;
    }

    return {
      id: typeof item.id === 'string' && item.id ? item.id : createId(),
      text,
      done,
      createdAt: createdAtIso,
      completedAt,
      demo: Boolean(item.demo)
    };
  }

  function createDemoTasks() {
    const now = new Date();
    const yesterday = addDays(now, -1);
    yesterday.setHours(20, 10, 0, 0);

    return [
      {
        id: createId(),
        text: '完成人工智能课程网站的答辩彩排',
        done: false,
        createdAt: new Date().toISOString(),
        completedAt: null,
        demo: true
      },
      {
        id: createId(),
        text: '整理本周的课程笔记',
        done: true,
        createdAt: addDays(now, -1).toISOString(),
        completedAt: yesterday.toISOString(),
        demo: true
      },
      {
        id: createId(),
        text: '晚饭后散步 30 分钟',
        done: false,
        createdAt: new Date().toISOString(),
        completedAt: null,
        demo: true
      }
    ];
  }

  function loadTasks() {
    const raw = readRaw(STORAGE_KEYS.tasks);
    if (raw === null) {
      const demo = createDemoTasks();
      state.didSeedTasks = true;
      writeRaw(STORAGE_KEYS.tasks, JSON.stringify(demo));
      return demo;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeTask).filter(Boolean);
    } catch (error) {
      return [];
    }
  }

  function saveTasks() {
    writeRaw(STORAGE_KEYS.tasks, JSON.stringify(state.tasks));
  }

  /* ---------- 专注数据 ---------- */
  function normalizeFocusSession(item) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.label !== 'string') return null;

    const minutes = Number(item.minutes);
    if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 180) return null;

    const completedAt = new Date(item.completedAt);
    if (Number.isNaN(completedAt.getTime())) return null;

    return {
      id: typeof item.id === 'string' && item.id ? item.id : createId(),
      minutes: Math.round(minutes),
      label: item.label.trim().slice(0, 50) || '自由专注',
      completedAt: completedAt.toISOString()
    };
  }

  function loadFocusSessions() {
    const raw = readRaw(STORAGE_KEYS.focus);
    if (!raw) return [];

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeFocusSession).filter(Boolean);
    } catch (error) {
      return [];
    }
  }

  function saveFocusSessions() {
    state.focusSessions.sort((first, second) => new Date(second.completedAt) - new Date(first.completedAt));
    writeRaw(STORAGE_KEYS.focus, JSON.stringify(state.focusSessions));
  }

  /* ---------- 打卡数据 ---------- */
  function createDemoCheckins() {
    const templates = [
      {
        daysAgo: 1,
        hour: 20,
        minute: 15,
        mood: 'calm',
        text: '晚饭后去操场慢跑了两公里，回来时晚风刚刚好。'
      },
      {
        daysAgo: 2,
        hour: 22,
        minute: 5,
        mood: 'happy',
        text: '把拖了三天的实验报告写完，终于可以安心睡觉了。'
      },
      {
        daysAgo: 3,
        hour: 19,
        minute: 10,
        mood: 'fired',
        text: '背完了 50 个英语单词，还顺手整理了明天的待办。'
      }
    ];

    return templates.map((template) => {
      const date = new Date();
      date.setDate(date.getDate() - template.daysAgo);
      date.setHours(template.hour, template.minute, 0, 0);
      return {
        id: createId(),
        text: template.text,
        createdAt: date.toISOString(),
        demo: true,
        mood: template.mood
      };
    });
  }

  function normalizeCheckin(item) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.text !== 'string') return null;

    const text = item.text.trim().slice(0, MAX_TEXT_LENGTH);
    if (!text) return null;

    const createdAt = new Date(item.createdAt);
    if (Number.isNaN(createdAt.getTime())) return null;

    return {
      id: typeof item.id === 'string' && item.id ? item.id : createId(),
      text,
      createdAt: createdAt.toISOString(),
      demo: Boolean(item.demo),
      mood: MOODS[item.mood] ? item.mood : null
    };
  }

  function loadCheckins() {
    const raw = readRaw(STORAGE_KEYS.checkins);

    if (raw === null) {
      const demoRecords = createDemoCheckins();
      state.didSeedCheckins = true;
      writeRaw(STORAGE_KEYS.checkins, JSON.stringify(demoRecords));
      return demoRecords;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.map(normalizeCheckin).filter(Boolean);
    } catch (error) {
      return [];
    }
  }

  function saveCheckins() {
    state.checkins.sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));
    writeRaw(STORAGE_KEYS.checkins, JSON.stringify(state.checkins));
  }

  /* ---------- 日期与问候 ---------- */
  function updateDateUI() {
    const now = new Date();
    const dateKey = toDateKey(now);
    const todayLabel = $('#todayLabel');
    const checkinDate = $('#checkinDate');

    if (todayLabel) {
      todayLabel.textContent = `${now.getMonth() + 1}月${now.getDate()}日 · ${WEEKDAYS[now.getDay()]}`;
      todayLabel.dateTime = dateKey;
    }

    if (checkinDate) {
      checkinDate.textContent = `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}`;
      checkinDate.dateTime = dateKey;
    }

    setText('#todaySnapshotTitle', getGreeting(now));
    setText('#dailyQuote', getQuote(now));
    state.currentDay = dateKey;
  }

  /* ---------- 主题 ---------- */
  function syncThemeUI() {
    const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const button = $('#themeToggle');
    const meta = $('meta[name="theme-color"]');

    if (button) {
      const isDark = theme === 'dark';
      button.setAttribute('aria-pressed', String(isDark));
      button.setAttribute('aria-label', isDark ? '切换到浅色模式' : '切换到深色模式');
      button.title = isDark ? '切换到浅色模式' : '切换深色模式';
    }

    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#081322' : '#eef7ff');
    }
  }

  function applyTheme(theme, persist) {
    document.documentElement.dataset.theme = theme;
    syncThemeUI();

    if (persist) {
      writeRaw(STORAGE_KEYS.theme, theme);
    }

    if (state.chart) renderChart(true);
    if (state.insightChart) renderInsightChart(true);
  }

  function toggleTheme() {
    const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark', true);
  }

  /* ---------- 视图导航 ---------- */
  function getViewFromLocation() {
    const hash = window.location.hash.replace('#', '');
    return VALID_VIEWS.includes(hash) ? hash : 'today';
  }

  function setActiveNav(view) {
    $$('.nav-link[data-view], .mobile-tab[data-view]').forEach((button) => {
      const active = button.dataset.view === view;
      button.classList.toggle('is-active', active);
      if (active) {
        button.setAttribute('aria-current', 'page');
      } else {
        button.removeAttribute('aria-current');
      }
    });
  }

  function activateView(view, options) {
    const settings = Object.assign({ updateHash: true, scroll: true }, options || {});
    const targetView = VALID_VIEWS.includes(view) ? view : 'today';

    state.activeView = targetView;

    $$('.view[data-view-panel]').forEach((panel) => {
      const active = panel.dataset.viewPanel === targetView;
      panel.hidden = !active;
      panel.classList.toggle('is-active', active);
    });

    setActiveNav(targetView);
    document.title = `${VIEW_TITLES[targetView]} · 课余拾光 2.0`;

    if (settings.updateHash && window.location.hash !== `#${targetView}`) {
      window.history.pushState({ view: targetView }, '', `#${targetView}`);
    }

    if (settings.scroll) {
      window.scrollTo({
        top: 0,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth'
      });
    }

    window.requestAnimationFrame(() => {
      if (targetView === 'plan') {
        ensureMainChart();
        if (state.chart) {
          state.chart.resize();
          renderChart();
        }
      }
      if (targetView === 'insights') {
        ensureInsightChart();
        if (state.insightChart) {
          state.insightChart.resize();
          renderInsightChart();
        }
      }
      if (targetView === 'focus') {
        renderFocusTimer();
      }
    });
  }

  function initNavigation() {
    $$('.nav-link[data-view], .mobile-tab[data-view]').forEach((button) => {
      button.addEventListener('click', () => {
        activateView(button.dataset.view, { updateHash: true, scroll: true });
      });
    });

    document.addEventListener('click', (event) => {
      const trigger = event.target.closest('[data-view-target]');
      if (!trigger) return;
      event.preventDefault();
      activateView(trigger.dataset.viewTarget, { updateHash: true, scroll: true });
    });

    window.addEventListener('popstate', () => {
      activateView(getViewFromLocation(), { updateHash: false, scroll: true });
    });

    window.addEventListener('hashchange', () => {
      const view = getViewFromLocation();
      if (view !== state.activeView) {
        activateView(view, { updateHash: false, scroll: true });
      }
    });

    const initialView = getViewFromLocation();
    if (!window.location.hash) {
      window.history.replaceState({ view: 'today' }, '', '#today');
    }
    activateView(initialView, { updateHash: false, scroll: false });
  }

  function setupHeaderScroll() {
    const header = $('.site-header');
    let ticking = false;

    window.addEventListener('scroll', () => {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);
        ticking = false;
      });
    }, { passive: true });
  }

  /* ---------- 图表基础 ---------- */
  function hasECharts() {
    return Boolean(window.echarts && typeof window.echarts.init === 'function');
  }

  function getChartColors() {
    const rootStyle = window.getComputedStyle(document.documentElement);
    const isDark = document.documentElement.dataset.theme === 'dark';
    return {
      border: rootStyle.getPropertyValue('--surface-solid').trim() || (isDark ? '#101e33' : '#ffffff'),
      tooltipBackground: isDark ? 'rgba(16, 30, 51, 0.97)' : 'rgba(255, 255, 255, 0.98)',
      tooltipBorder: isDark ? 'rgba(161, 190, 238, 0.2)' : 'rgba(37, 74, 135, 0.12)',
      tooltipText: isDark ? '#edf4ff' : '#17243d',
      mutedText: isDark ? '#9fb0ca' : '#6a7d99',
      axisLine: isDark ? 'rgba(161, 190, 238, 0.12)' : 'rgba(37, 74, 135, 0.1)',
      splitLine: isDark ? 'rgba(161, 190, 238, 0.08)' : 'rgba(37, 74, 135, 0.07)',
      fontFamily: rootStyle.fontFamily || 'sans-serif',
      isDark: isDark
    };
  }

  function buildChartOption() {
    const colors = getChartColors();
    const total = getPlanTotal();
    const reduceMotion = prefersReducedMotion();

    const data = CATEGORIES
      .filter((category) => state.plan[category.key] > 0)
      .map((category) => ({
        name: category.chartName,
        value: state.plan[category.key],
        itemStyle: { color: category.color }
      }));

    return {
      backgroundColor: 'transparent',
      color: CATEGORIES.map((category) => category.color),
      animation: !reduceMotion,
      animationDuration: reduceMotion ? 0 : 750,
      animationDurationUpdate: reduceMotion ? 0 : 340,
      animationEasing: 'cubicOut',
      animationEasingUpdate: 'cubicOut',
      tooltip: {
        trigger: 'item',
        confine: true,
        backgroundColor: colors.tooltipBackground,
        borderColor: colors.tooltipBorder,
        borderWidth: 1,
        padding: [10, 13],
        textStyle: {
          color: colors.tooltipText,
          fontFamily: colors.fontFamily,
          fontSize: 12
        },
        extraCssText: 'border-radius: 11px; box-shadow: 0 16px 35px -18px rgba(17, 38, 77, .45);',
        formatter: function (params) {
          const value = Number(params.value) || 0;
          const percent = Number(params.percent) || 0;
          return `
            <div style="display:flex;align-items:center;gap:7px;font-weight:700;">
              <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${params.color};"></span>
              ${params.name}
            </div>
            <div style="margin-top:5px;color:${colors.mutedText};font-size:11px;">
              <strong style="color:${colors.tooltipText};font-size:13px;">${formatHours(value)}</strong> 小时
              <span style="margin-left:5px;">· ${percent}%</span>
            </div>
          `;
        }
      },
      aria: {
        enabled: true,
        description: `课余时间分配饼图。学习 ${formatHours(state.plan.study)} 小时，娱乐 ${formatHours(state.plan.play)} 小时，运动 ${formatHours(state.plan.sport)} 小时，其他 ${formatHours(state.plan.other)} 小时，共 ${formatHours(total)} 小时。`
      },
      series: [
        {
          name: '课余时间分配',
          type: 'pie',
          radius: ['61%', '83%'],
          center: ['50%', '50%'],
          startAngle: 92,
          clockwise: true,
          avoidLabelOverlap: true,
          padAngle: 1.5,
          itemStyle: {
            borderColor: colors.border,
            borderWidth: 4,
            borderRadius: 9
          },
          label: { show: false },
          labelLine: { show: false },
          emphasis: {
            scale: true,
            scaleSize: 7,
            itemStyle: {
              shadowBlur: 22,
              shadowColor: 'rgba(24, 61, 128, 0.2)'
            }
          },
          data: data
        }
      ]
    };
  }

  function ensureMainChart() {
    const chartHost = $('#timeChart');
    const fallback = $('#chartFallback');
    if (!chartHost || !fallback) return;

    if (state.chart) return;

    if (hasECharts()) {
      try {
        chartHost.hidden = false;
        fallback.hidden = true;
        state.chart = window.echarts.init(chartHost, null, { renderer: 'canvas' });
        return;
      } catch (error) {
        state.chart = null;
      }
    }

    chartHost.hidden = true;
    fallback.hidden = false;
  }

  function renderFallbackPlan(total) {
    const ring = $('#fallbackRing');
    if (!ring) return;

    if (total <= 0) {
      ring.hidden = true;
      return;
    }

    ring.hidden = false;
    let cursor = 0;
    const stops = [];

    CATEGORIES.forEach((category) => {
      const value = Number(state.plan[category.key]) || 0;
      if (value <= 0) return;
      const start = (cursor / total) * 100;
      cursor += value;
      const end = (cursor / total) * 100;
      stops.push(`${category.color} ${start.toFixed(3)}% ${end.toFixed(3)}%`);
    });

    ring.style.background = stops.length
      ? `conic-gradient(${stops.join(', ')})`
      : 'var(--surface-tint)';
  }

  function renderChart(forceOption) {
    const total = getPlanTotal();
    const emptyState = $('#chartEmpty');
    const center = $('.chart-center');
    const chartHost = $('#timeChart');

    if (emptyState) emptyState.hidden = total > 0;
    if (center) center.hidden = total <= 0;

    if (state.chart) {
      if (total <= 0) {
        state.chart.clear();
      } else {
        state.chart.setOption(buildChartOption(), Boolean(forceOption));
      }
    }

    renderFallbackPlan(total);

    if (chartHost) {
      chartHost.setAttribute(
        'aria-label',
        total > 0
          ? `课余时间分配饼图：学习 ${formatHours(state.plan.study)} 小时，娱乐 ${formatHours(state.plan.play)} 小时，运动 ${formatHours(state.plan.sport)} 小时，其他 ${formatHours(state.plan.other)} 小时。`
          : '尚未分配课余时间'
      );
    }
  }

  /* ---------- 计划视图 ---------- */
  function buildSliders() {
    const container = $('#allocationSliders');
    if (!container) return;

    container.innerHTML = '';
    sliderInputs = new Map();

    CATEGORIES.forEach((category) => {
      const row = document.createElement('div');
      row.className = 'slider-row';
      row.dataset.key = category.key;
      row.style.setProperty('--accent', category.color);
      row.innerHTML = `
        <div class="slider-meta">
          <span class="category-dot" aria-hidden="true"></span>
          <span class="slider-text">
            <strong>${category.name}</strong>
            <small>${category.hint}</small>
          </span>
        </div>
        <div class="slider-control">
          <input
            class="time-range"
            type="range"
            min="0"
            max="${MAX_CATEGORY_HOURS}"
            step="0.5"
            value="${state.plan[category.key]}"
            data-key="${category.key}"
            aria-label="${category.name}（小时）"
          >
          <div class="slider-bounds" aria-hidden="true"><span>0h</span><span>最多 ${MAX_CATEGORY_HOURS}h</span></div>
        </div>
        <output class="slider-output" data-output="${category.key}">
          <strong>${formatHours(state.plan[category.key])}</strong><span>h</span>
        </output>
      `;
      container.appendChild(row);

      const input = $('input[type="range"]', row);
      sliderInputs.set(category.key, input);
    });
  }

  function syncSliderBounds() {
    const total = getPlanTotal();

    CATEGORIES.forEach((category) => {
      const input = sliderInputs.get(category.key);
      if (!input) return;

      const otherTotal = Math.max(0, total - state.plan[category.key]);
      const available = roundHalf(MAX_TOTAL_HOURS - otherTotal);
      const max = Math.min(MAX_CATEGORY_HOURS, Math.max(state.plan[category.key], available));
      input.max = String(max);
      input.setAttribute('aria-valuemax', String(max));
    });
  }

  function updateSliderVisual(input) {
    if (!input) return;
    const max = Number(input.max) || 1;
    const value = Number(input.value) || 0;
    input.style.setProperty('--fill', `${Math.min(100, (value / max) * 100)}%`);
  }

  function renderLegend(percentages) {
    const legend = $('#chartLegend');
    if (!legend) return;

    legend.innerHTML = '';

    CATEGORIES.forEach((category) => {
      const item = document.createElement('li');
      item.className = 'legend-item';
      item.style.setProperty('--dot', category.color);
      item.title = `${category.name}：${category.hint}`;
      item.innerHTML = `
        <span class="legend-dot" aria-hidden="true"></span>
        <span class="legend-name">${category.name}</span>
        <span class="legend-value">${formatHours(state.plan[category.key])}h</span>
        <span class="legend-percent">${percentages[category.key]}% · ${category.hint}</span>
      `;
      legend.appendChild(item);
    });
  }

  function renderPlanUI() {
    const total = getPlanTotal();
    const percentages = getPercentages();

    syncSliderBounds();

    CATEGORIES.forEach((category) => {
      const input = sliderInputs.get(category.key);
      const output = $(`[data-output="${category.key}"]`);
      if (input) {
        input.value = String(state.plan[category.key]);
        input.setAttribute('aria-valuetext', `${formatHours(state.plan[category.key])} 小时`);
        updateSliderVisual(input);
      }
      if (output) {
        const strong = $('strong', output);
        if (strong) strong.textContent = formatHours(state.plan[category.key]);
      }
    });

    setText('#chartTotalHours', formatHours(total));
    setText('#chartCenterValue', formatHours(total));

    renderLegend(percentages);
    renderChart();
    updateAI();
    updateDashboard();
    renderSchedule();
    renderAchievements();
  }

  function handleSliderInput(event) {
    const input = event.target.closest('.time-range');
    if (!input) return;

    cancelPlanAnimation();

    const key = input.dataset.key;
    if (!CATEGORIES.some((category) => category.key === key)) return;

    const max = Number(input.max) || MAX_CATEGORY_HOURS;
    const value = clampHalf(input.value, 0, max);
    state.plan[key] = value;
    input.value = String(value);
    updateSliderVisual(input);

    renderPlanUI();
    schedulePlanSave();
  }

  function buildBalancedPlan(total) {
    const units = Math.max(1, Math.round(total * 2));
    const ratios = {
      study: 0.45,
      play: 0.2,
      sport: 0.18,
      other: 0.17
    };

    const entries = CATEGORIES.map((category) => {
      const raw = units * ratios[category.key];
      return {
        key: category.key,
        base: Math.floor(raw),
        fraction: raw - Math.floor(raw)
      };
    });

    let remainder = units - entries.reduce((sum, item) => sum + item.base, 0);
    entries
      .slice()
      .sort((first, second) => second.fraction - first.fraction)
      .forEach((item) => {
        if (remainder > 0) {
          const target = entries.find((entry) => entry.key === item.key);
          target.base += 1;
          remainder -= 1;
        }
      });

    const plan = {};
    entries.forEach((item) => {
      plan[item.key] = item.base / 2;
    });
    return plan;
  }

  function cancelPlanAnimation() {
    if (state.planAnimationId) {
      window.cancelAnimationFrame(state.planAnimationId);
      state.planAnimationId = 0;
    }
    const button = $('#suggestPlan');
    if (button) button.classList.remove('is-animating');
  }

  function applySuggestedPlan() {
    cancelPlanAnimation();

    const currentTotal = getPlanTotal();
    const targetTotal = currentTotal > 0 ? currentTotal : 8;
    const target = buildBalancedPlan(targetTotal);
    const start = {
      study: state.plan.study,
      play: state.plan.play,
      sport: state.plan.sport,
      other: state.plan.other
    };
    const button = $('#suggestPlan');

    if (prefersReducedMotion()) {
      state.plan = sanitizePlan(target);
      savePlanNow();
      renderPlanUI();
      showToast('已生成更均衡的时间分配方案。', 'success');
      return;
    }

    if (button) button.classList.add('is-animating');
    const startedAt = performance.now();
    const duration = 560;

    function animate(now) {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);

      CATEGORIES.forEach((category) => {
        const from = start[category.key];
        const to = target[category.key];
        state.plan[category.key] = clampHalf(from + (to - from) * eased, 0, MAX_CATEGORY_HOURS);
      });

      renderPlanUI();

      if (progress < 1) {
        state.planAnimationId = window.requestAnimationFrame(animate);
      } else {
        state.plan = sanitizePlan(target);
        state.planAnimationId = 0;
        if (button) button.classList.remove('is-animating');
        savePlanNow();
        renderPlanUI();
        showToast('已根据「学习优先、劳逸结合」生成均衡方案。', 'success');
      }
    }

    state.planAnimationId = window.requestAnimationFrame(animate);
  }

  function resetPlan() {
    cancelPlanAnimation();
    state.plan = sanitizePlan(DEFAULT_PLAN);
    savePlanNow();
    renderPlanUI();
    showToast('已恢复默认时间分配。', 'info');
  }

  /* ---------- AI 建议 ---------- */
  function calculateBalanceScore(percentages) {
    const total = getPlanTotal();
    if (total <= 0) return 0;

    const distance = CATEGORIES.reduce(
      (sum, category) => sum + Math.abs(percentages[category.key] - IDEAL_PERCENTAGES[category.key]),
      0
    ) / 2;

    return Math.max(20, Math.min(99, Math.round(100 - distance * 1.65)));
  }

  function updateAI() {
    const total = getPlanTotal();
    const percentages = getPercentages();
    const todayCount = getTodayCheckins().length;
    const streak = calculateStreak();
    const adviceElement = $('#aiAdvice');
    const scoreElement = $('#balanceScore');
    const barElement = $('#balanceBar');
    const captionElement = $('#balanceCaption');
    const progressElement = $('#balanceProgress');
    const tagsElement = $('#aiTags');

    if (!adviceElement || !scoreElement || !barElement || !captionElement) return;

    let advice = '';
    let caption = '';

    if (total <= 0) {
      advice = '还没有安排今天的课余时间。先拖动下方的滑杆，给今天一点方向吧。';
      caption = '先分配时间，平衡指数才有意义。';
    } else if (percentages.play > 30) {
      advice = `娱乐占了 ${percentages.play}%，今天有点“上头”。试着把其中 30 分钟换成散步或复盘，晚上会更轻松。`;
    } else if (percentages.study < 35) {
      advice = `学习时间只占 ${percentages.study}%，不妨先锁定一段 45 分钟的专注时间，完成最要紧的那件事。`;
    } else if (percentages.sport < 10) {
      advice = `运动只占 ${percentages.sport}%，久坐容易疲惫。傍晚留 30 分钟走一走，晚上的效率会更高。`;
    } else if (percentages.other > 30) {
      advice = `“其他时间”占了 ${percentages.other}%，可以挑一件最想做的事，把它变成今天的小目标。`;
    } else if (todayCount === 0) {
      advice = '学习和运动都照顾到了，今天的配比很健康。还差一次打卡，先完成一件 10 分钟的小事吧。';
    } else if (streak > 1) {
      advice = `学习和运动都照顾到了，节奏很稳。已经连续打卡 ${streak} 天，继续保持这份小小的坚持。`;
    } else {
      advice = '学习和运动都照顾到了，今天的配比很健康。把这份好状态延续到晚上吧。';
    }

    const score = calculateBalanceScore(percentages);

    if (score >= 90) {
      caption = '非常均衡，今天的时间安排很健康。';
    } else if (score >= 80) {
      caption = '整体不错，再微调一点就更理想了。';
    } else if (score >= 65) {
      caption = '有侧重点，也有可以优化的空间。';
    } else if (total > 0) {
      caption = '有点失衡，试着把时间挪回更重要的地方。';
    } else {
      caption = '先分配时间，平衡指数才有意义。';
    }

    adviceElement.textContent = advice;
    scoreElement.textContent = String(score);
    barElement.style.width = `${score}%`;
    captionElement.textContent = caption;

    if (progressElement) {
      progressElement.setAttribute('aria-valuenow', String(score));
    }

    if (tagsElement) {
      tagsElement.innerHTML = '';
      const tags = [];

      if (total > 0) {
        tags.push({ label: `学习 ${percentages.study}%`, tone: percentages.study >= 40 ? 'good' : 'warn' });
        tags.push({ label: `娱乐 ${percentages.play}%`, tone: percentages.play <= 30 ? 'good' : 'warn' });
        tags.push({ label: `运动 ${percentages.sport}%`, tone: percentages.sport >= 12 ? 'good' : 'warn' });
      }

      tags.push({ label: streak > 0 ? `连续 ${streak} 天` : '从今天开始', tone: 'info' });

      tags.forEach((tag) => {
        const chip = document.createElement('span');
        chip.className = `ai-tag ai-tag--${tag.tone}`;
        chip.textContent = tag.label;
        tagsElement.appendChild(chip);
      });
    }
  }

  /* ---------- AI 节奏建议 ---------- */
  function formatClock(minutesFromMidnight) {
    const hours = Math.floor(minutesFromMidnight / 60);
    const minutes = minutesFromMidnight % 60;
    return `${pad2(hours)}:${pad2(minutes)}`;
  }

  function buildScheduleBlocks() {
    const plan = state.plan;
    const firstTask = state.tasks.find((task) => !task.done);
    const variants = [
      [
        { category: 'study', start: 8 * 60 + 30, cap: 150, title: '深度学习', note: firstTask ? `优先推进：${firstTask.text}` : '把最需要脑力的事放在最前面。' },
        { category: 'other', start: 14 * 60 + 30, cap: 90, title: '推进要事', note: '处理课程、社团或零碎但重要的事务。' },
        { category: 'sport', start: 17 * 60 + 30, cap: 60, title: '动一动', note: '跑步、拉伸或散步都可以，让身体上线。' },
        { category: 'play', start: 19 * 60 + 30, cap: 150, title: '放松与复盘', note: '给娱乐留边界，结束前花 10 分钟写今日总结。' }
      ],
      [
        { category: 'study', start: 9 * 60, cap: 180, title: '第一段深度专注', note: firstTask ? `从最重要的事开始：${firstTask.text}` : '选一件最重要的事，连续推进。' },
        { category: 'sport', start: 14 * 60, cap: 60, title: '午后重启', note: '短暂运动比继续硬撑更能恢复注意力。' },
        { category: 'other', start: 16 * 60, cap: 90, title: '事务处理', note: '集中处理消息、杂事和明天的准备。' },
        { category: 'play', start: 19 * 60 + 30, cap: 120, title: '放松与兴趣', note: '留一点纯粹的时间给自己喜欢的事。' }
      ]
    ];

    const variant = variants[state.scheduleVariant % variants.length];
    const categoryMap = {};
    CATEGORIES.forEach((category) => {
      categoryMap[category.key] = category;
    });

    return variant
      .map((block) => {
        const available = Number(plan[block.category]) * 60;
        const duration = Math.max(0, Math.min(block.cap, Math.round(available / 15) * 15));
        if (duration <= 0) return null;
        return {
          category: categoryMap[block.category],
          start: block.start,
          end: block.start + duration,
          duration,
          title: block.title,
          note: block.note
        };
      })
      .filter(Boolean)
      .sort((first, second) => first.start - second.start);
  }

  function renderSchedule() {
    const container = $('#scheduleList');
    if (!container) return;

    container.innerHTML = '';
    const blocks = buildScheduleBlocks();

    if (!blocks.length) {
      const empty = document.createElement('div');
      empty.className = 'schedule-empty';
      empty.textContent = '还没有可排的时间。先去上方给今天分配一点课余时长吧。';
      container.appendChild(empty);
      return;
    }

    blocks.forEach((block) => {
      const element = document.createElement('article');
      element.className = 'schedule-block';
      element.style.setProperty('--accent', block.category.color);
      element.innerHTML = `
        <div class="schedule-block__top">
          <span class="schedule-time">${formatClock(block.start)} — ${formatClock(block.end)}</span>
          <span class="schedule-category">${block.category.name.replace('时间', '')}</span>
        </div>
        <h4>${block.title}</h4>
        <p>${block.note}</p>
        <span class="schedule-duration"><strong>${formatHours(block.duration / 60)}</strong> 小时建议</span>
      `;
      container.appendChild(element);
    });
  }

  /* ---------- 概览数据 ---------- */
  function getTodayCheckins() {
    const today = new Date();
    return state.checkins.filter((item) => isSameDay(new Date(item.createdAt), today));
  }

  function calculateStreak() {
    if (!state.checkins.length) return 0;

    const days = new Set(state.checkins.map((item) => toDateKey(new Date(item.createdAt))));
    const cursor = new Date();
    cursor.setHours(12, 0, 0, 0);

    if (!days.has(toDateKey(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }

    let streak = 0;
    while (days.has(toDateKey(cursor))) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function getTodayFocusSessions() {
    const today = new Date();
    return state.focusSessions.filter((session) => isSameDay(new Date(session.completedAt), today));
  }

  function getFocusMinutesBetween(start, end) {
    return state.focusSessions
      .filter((session) => {
        const date = new Date(session.completedAt);
        return date >= start && date < end;
      })
      .reduce((sum, session) => sum + session.minutes, 0);
  }

  function getTotalFocusMinutes() {
    return state.focusSessions.reduce((sum, session) => sum + session.minutes, 0);
  }

  function getWeekFocusMinutes() {
    const now = new Date();
    return getFocusMinutesBetween(startOfWeek(now), addDays(startOfWeek(now), 7));
  }

  function getCompletedTasksCount() {
    return state.tasks.filter((task) => task.done).length;
  }

  function calculateDayProgress() {
    const total = getPlanTotal();
    const taskTotal = state.tasks.length;
    const taskDone = getCompletedTasksCount();
    const taskRatio = taskTotal > 0 ? taskDone / taskTotal : 0;
    const todayFocus = getTodayFocusSessions().reduce((sum, session) => sum + session.minutes, 0);

    const planScore = total > 0 ? 1 : 0;
    const checkinScore = getTodayCheckins().length > 0 ? 1 : 0;
    const focusScore = Math.min(1, todayFocus / 25);

    return Math.round(planScore * 20 + taskRatio * 30 + checkinScore * 25 + focusScore * 25);
  }

  function updateDashboard(animateNumbers) {
    const todayCount = getTodayCheckins().length;
    const streak = calculateStreak();
    const total = getPlanTotal();
    const todayFocus = getTodayFocusSessions();
    const todayFocusMinutes = todayFocus.reduce((sum, session) => sum + session.minutes, 0);
    const todayTasksDone = state.tasks.filter((task) => task.done).length;
    const progress = calculateDayProgress();

    const todayCountElement = $('#todayCheckins');
    const streakElement = $('#streakCount');
    const focusElement = $('#focusTodayMinutes');

    if (todayCountElement) todayCountElement.textContent = String(todayCount);
    if (streakElement) streakElement.textContent = String(streak);
    if (focusElement) focusElement.textContent = String(todayFocusMinutes);

    if (animateNumbers) {
      bumpNumber(todayCountElement);
      bumpNumber(streakElement);
      bumpNumber(focusElement);
    }

    setText('#checkinStreak', String(streak));
    setText('#todayCheckinHint', todayCount > 0 ? `今天已完成 ${todayCount} 次打卡` : '今天还没有打卡');

    const ring = $('#dayRingProgress');
    if (ring) {
      ring.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress / 100));
    }

    setText('#todayProgressValue', String(progress));

    let progressTitle = '今天刚刚开始';
    let progressCaption = '完成一件要事，给今天一个漂亮的起点。';
    if (progress >= 100) {
      progressTitle = '今日节奏拉满';
      progressCaption = '计划、专注、行动都到位了，给自己一点掌声。';
    } else if (progress >= 80) {
      progressTitle = '今天很扎实';
      progressCaption = '再推一步，就接近今天的满分节奏。';
    } else if (progress >= 50) {
      progressTitle = '渐入佳境';
      progressCaption = '你正在把想法变成行动，继续保持。';
    } else if (progress >= 25) {
      progressTitle = '节奏正在形成';
      progressCaption = '完成下一件小事，让计划滚动起来。';
    }

    setText('#todayProgressTitle', progressTitle);
    setText('#todayProgressCaption', progressCaption);

    let note = '计划已就位，就差今天的第一件小事了。';
    if (total <= 0) {
      note = '还没有安排课余时间，去规划一下今天吧。';
    } else if (todayCount > 0) {
      note = `已规划 ${formatHours(total)} 小时 · 今天已打卡 ${todayCount} 次`;
    } else if (todayTasksDone > 0) {
      note = `已规划 ${formatHours(total)} 小时 · 已完成 ${todayTasksDone} 件要事`;
    } else {
      note = `已规划 ${formatHours(total)} 小时 · 先完成一件小事吧`;
    }
    setText('#heroPlanNote', note);

    setText('#focusTeaserMinutes', String(todayFocusMinutes));
    setText('#focusTeaserSessions', String(todayFocus.length));
  }

  /* ---------- 任务视图 ---------- */
  function renderTasks() {
    const list = $('#taskList');
    const empty = $('#taskEmpty');
    const count = $('#taskCount');
    const bar = $('#taskProgressBar');
    const progress = $('#taskProgress');
    const progressText = $('#taskProgressText');
    const percentElement = $('#taskPercent');

    if (!list || !empty) return;

    const total = state.tasks.length;
    const done = getCompletedTasksCount();
    const percent = total > 0 ? Math.round((done / total) * 100) : 0;

    list.innerHTML = '';
    list.hidden = total === 0;
    empty.hidden = total > 0;

    state.tasks.forEach((task, index) => {
      const item = document.createElement('li');
      item.className = `task-item${task.done ? ' is-done' : ''}`;
      item.style.setProperty('--delay', `${Math.min(index * 40, 200)}ms`);
      item.dataset.id = task.id;

      const check = document.createElement('button');
      check.type = 'button';
      check.className = 'task-check';
      check.dataset.action = 'toggle-task';
      check.dataset.id = task.id;
      check.setAttribute('aria-pressed', String(task.done));
      check.setAttribute('aria-label', task.done ? `标记未完成：${task.text}` : `标记完成：${task.text}`);
      check.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4.4 10.3 8.1 14l7.5-8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

      const body = document.createElement('div');
      body.className = 'task-body';

      const text = document.createElement('span');
      text.className = 'task-text';
      text.textContent = task.text;

      const meta = document.createElement('div');
      meta.className = 'task-meta';
      const date = new Date(task.createdAt);
      const dateText = document.createElement('span');
      dateText.textContent = isSameDay(date, new Date()) ? '今天加入' : `${date.getMonth() + 1}月${date.getDate()}日加入`;
      meta.appendChild(dateText);

      if (task.demo) {
        const demoTag = document.createElement('span');
        demoTag.className = 'task-demo-tag';
        demoTag.textContent = '示例';
        meta.appendChild(demoTag);
      }

      body.append(text, meta);

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'task-delete';
      remove.dataset.action = 'delete-task';
      remove.dataset.id = task.id;
      remove.title = '删除任务';
      remove.setAttribute('aria-label', `删除任务：${task.text}`);
      remove.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 6h12M8 6V4.6c0-.6.5-1.1 1.1-1.1h1.8c.6 0 1.1.5 1.1 1.1V6m-7 0 .6 9.3c.1.7.7 1.2 1.4 1.2h4.4c.7 0 1.3-.5 1.4-1.2L15 6M8.2 9v4.7M11.8 9v4.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

      item.append(check, body, remove);
      list.appendChild(item);
    });

    if (count) count.textContent = `${done} / ${total}`;
    if (bar) bar.style.width = `${percent}%`;
    if (progress) progress.setAttribute('aria-valuenow', String(percent));
    if (percentElement) percentElement.textContent = `${percent}%`;

    if (progressText) {
      if (total === 0) {
        progressText.textContent = '还没有安排任务';
      } else if (done === total) {
        progressText.textContent = '全部完成，今天很稳';
      } else {
        progressText.textContent = `已完成 ${done} 件，还剩 ${total - done} 件`;
      }
    }
  }

  function handleTaskSubmit(event) {
    event.preventDefault();
    const form = $('#taskForm');
    const input = $('#taskInput');
    if (!input) return;

    const text = input.value.trim().replace(/\s+/g, ' ');
    if (!text) {
      if (form) {
        form.classList.remove('is-shaking');
        void form.offsetWidth;
        form.classList.add('is-shaking');
      }
      showToast('先把想完成的事写下来吧。', 'error');
      input.focus();
      return;
    }

    if (state.tasks.length >= MAX_TASKS) {
      showToast(`今日要事最多保留 ${MAX_TASKS} 件，先完成或删除一条吧。`, 'info');
      return;
    }

    state.tasks.push({
      id: createId(),
      text: text.slice(0, MAX_TASK_LENGTH),
      done: false,
      createdAt: new Date().toISOString(),
      completedAt: null,
      demo: false
    });
    saveTasks();
    input.value = '';
    renderTasks();
    refreshActivityViews();
    showToast('已经放进口袋，下一步就是完成它。', 'success');
    input.focus();
  }

  function handleTaskListClick(event) {
    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;

    const id = actionButton.dataset.id;
    const task = state.tasks.find((item) => item.id === id);
    if (!task) return;

    if (actionButton.dataset.action === 'toggle-task') {
      task.done = !task.done;
      task.completedAt = task.done ? new Date().toISOString() : null;
      saveTasks();
      renderTasks();
      refreshActivityViews();
      if (task.done) {
        showToast('又完成一件，今天的进度往前挪了一点。', 'success');
      }
    }

    if (actionButton.dataset.action === 'delete-task') {
      state.tasks = state.tasks.filter((item) => item.id !== id);
      saveTasks();
      renderTasks();
      refreshActivityViews();
      showToast('任务已移除。', 'info');
    }
  }

  function clearCompletedTasks() {
    const completed = state.tasks.filter((task) => task.done).length;
    if (!completed) {
      showToast('还没有已完成的任务。', 'info');
      return;
    }
    state.tasks = state.tasks.filter((task) => !task.done);
    saveTasks();
    renderTasks();
    refreshActivityViews();
    showToast(`已清理 ${completed} 件已完成任务。`, 'success');
  }

  /* ---------- 打卡视图 ---------- */
  function setMood(mood) {
    if (!MOODS[mood]) return;
    state.mood = mood;
    $$('#moodPicker .mood-option').forEach((button) => {
      const active = button.dataset.mood === mood;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function getDateGroupLabel(date) {
    const today = new Date();
    if (isSameDay(date, today)) return '今天';
    if (isSameDay(date, addDays(today, -1))) return '昨天';

    const weekday = WEEKDAYS[date.getDay()];
    if (date.getFullYear() !== today.getFullYear()) {
      return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 · ${weekday}`;
    }
    return `${date.getMonth() + 1}月${date.getDate()}日 · ${weekday}`;
  }

  function updateCharCounter() {
    const input = $('#checkinInput');
    const counter = $('#charCount');
    const wrapper = $('.char-counter');
    if (!input || !counter) return;

    const length = input.value.length;
    counter.textContent = String(length);
    if (wrapper) wrapper.classList.toggle('is-near-limit', length >= 64);
  }

  function handleCheckinSubmit(event) {
    event.preventDefault();

    const input = $('#checkinInput');
    const inputShell = $('.input-shell');
    if (!input) return;

    const text = input.value.trim().replace(/\s+/g, ' ');
    if (!text) {
      if (inputShell) {
        inputShell.classList.remove('is-shaking');
        void inputShell.offsetWidth;
        inputShell.classList.add('is-shaking');
      }
      showToast('先写下一件值得记录的小事吧。', 'error');
      input.focus();
      return;
    }

    state.checkins.push({
      id: createId(),
      text: text.slice(0, MAX_TEXT_LENGTH),
      createdAt: new Date().toISOString(),
      demo: false,
      mood: state.mood
    });
    saveCheckins();
    input.value = '';
    updateCharCounter();
    refreshActivityViews(true);
    burstSparks($('#checkinSubmit'));
    showToast('打卡成功，今天也为自己留下了一颗小星星。', 'success');
    input.focus();
  }

  function createRecordElement(record, index) {
    const date = new Date(record.createdAt);
    const item = document.createElement('article');
    item.className = 'record-item';
    item.style.setProperty('--delay', `${Math.min(index * 42, 250)}ms`);

    const marker = document.createElement('span');
    marker.className = 'record-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.innerHTML = '<svg viewBox="0 0 20 20" fill="none"><path d="M4.5 10.4 8 13.9l7.4-7.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const main = document.createElement('div');
    main.className = 'record-main';

    const text = document.createElement('p');
    text.className = 'record-text';
    text.textContent = record.text;

    const meta = document.createElement('div');
    meta.className = 'record-meta';

    const time = document.createElement('time');
    time.dateTime = record.createdAt;
    time.textContent = formatRecordTime(date);
    meta.appendChild(time);

    if (record.mood && MOODS[record.mood]) {
      const mood = document.createElement('span');
      mood.className = 'record-demo-tag';
      mood.textContent = `${MOODS[record.mood].emoji} ${MOODS[record.mood].label}`;
      meta.appendChild(mood);
    }

    if (record.demo) {
      const demoTag = document.createElement('span');
      demoTag.className = 'record-demo-tag';
      demoTag.textContent = '示例';
      meta.appendChild(demoTag);
    }

    main.append(text, meta);

    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'record-delete';
    deleteButton.dataset.id = record.id;
    deleteButton.title = '删除这条打卡';
    deleteButton.setAttribute('aria-label', `删除打卡：${record.text.slice(0, 24)}`);
    deleteButton.innerHTML = '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M4 6h12M8 6V4.6c0-.6.5-1.1 1.1-1.1h1.8c.6 0 1.1.5 1.1 1.1V6m-7 0 .6 9.3c.1.7.7 1.2 1.4 1.2h4.4c.7 0 1.3-.5 1.4-1.2L15 6M8.2 9v4.7M11.8 9v4.7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';

    item.append(marker, main, deleteButton);
    return item;
  }

  function createRecentElement(record) {
    const date = new Date(record.createdAt);
    const item = document.createElement('article');
    item.className = 'recent-item';

    const marker = document.createElement('span');
    marker.className = 'recent-marker';
    marker.setAttribute('aria-hidden', 'true');
    marker.innerHTML = '<svg viewBox="0 0 20 20" fill="none"><path d="M4.5 10.4 8 13.9l7.4-7.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

    const body = document.createElement('div');
    body.className = 'recent-body';

    const text = document.createElement('p');
    text.className = 'recent-text';
    text.textContent = record.text;

    const meta = document.createElement('div');
    meta.className = 'recent-meta';

    const time = document.createElement('time');
    time.dateTime = record.createdAt;
    time.textContent = `${date.getMonth() + 1}月${date.getDate()}日 ${formatRecordTime(date)}`;
    meta.appendChild(time);

    if (record.mood && MOODS[record.mood]) {
      const mood = document.createElement('span');
      mood.className = 'recent-mood';
      mood.textContent = `${MOODS[record.mood].emoji} ${MOODS[record.mood].label}`;
      meta.appendChild(mood);
    }

    if (record.demo) {
      const demo = document.createElement('span');
      demo.className = 'recent-mood';
      demo.textContent = '示例';
      meta.appendChild(demo);
    }

    body.append(text, meta);
    item.append(marker, body);
    return item;
  }

  function renderRecentRecords() {
    const list = $('#recentRecordList');
    const empty = $('#recentEmpty');
    if (!list || !empty) return;

    const sorted = state.checkins
      .slice()
      .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt))
      .slice(0, 3);

    list.innerHTML = '';
    list.hidden = sorted.length === 0;
    empty.hidden = sorted.length > 0;
    sorted.forEach((record) => list.appendChild(createRecentElement(record)));
  }

  function getFilteredCheckins() {
    const sorted = state.checkins
      .slice()
      .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));

    if (state.filter === 'all') return sorted;

    const now = new Date();
    const threshold = state.filter === 'week'
      ? startOfWeek(now)
      : new Date(now.getFullYear(), now.getMonth(), 1);

    return sorted.filter((item) => new Date(item.createdAt) >= threshold);
  }

  function renderRecords() {
    const list = $('#recordList');
    const empty = $('#emptyState');
    const count = $('#recordsCount');
    if (!list || !empty) return;

    const records = getFilteredCheckins();
    list.innerHTML = '';

    if (!records.length) {
      list.hidden = true;
      empty.hidden = false;

      const hasAnyRecord = state.checkins.length > 0;
      setText('#emptyTitle', hasAnyRecord ? '这个时间段还没有记录' : '这里还空着');
      setText(
        '#emptyText',
        hasAnyRecord ? '换个筛选条件看看，或者去写下今天的第一件小事。' : '去写下第一件值得纪念的小事吧。'
      );
      if (count) count.textContent = '共 0 条';
      updateFilterTabs();
      return;
    }

    list.hidden = false;
    empty.hidden = true;

    const groups = new Map();
    records.forEach((record) => {
      const key = toDateKey(new Date(record.createdAt));
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(record);
    });

    let itemIndex = 0;
    groups.forEach((groupRecords) => {
      const group = document.createElement('section');
      group.className = 'record-group';

      const head = document.createElement('div');
      head.className = 'record-group__head';

      const title = document.createElement('h4');
      title.textContent = getDateGroupLabel(new Date(groupRecords[0].createdAt));

      const countBadge = document.createElement('span');
      countBadge.textContent = `${groupRecords.length} 条`;

      head.append(title, countBadge);

      const items = document.createElement('div');
      items.className = 'record-group__items';

      groupRecords.forEach((record) => {
        items.appendChild(createRecordElement(record, itemIndex));
        itemIndex += 1;
      });

      group.append(head, items);
      list.appendChild(group);
    });

    if (count) count.textContent = `共 ${records.length} 条`;
    updateFilterTabs();
  }

  function updateFilterTabs() {
    $$('.filter-tab').forEach((button) => {
      const active = button.dataset.filter === state.filter;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  function handleDeleteRecord(button) {
    const id = button.dataset.id;
    const index = state.checkins.findIndex((item) => item.id === id);
    if (index < 0) return;

    const removed = state.checkins.splice(index, 1)[0];
    saveCheckins();
    refreshActivityViews();
    showToast('这条打卡已删除。', 'info', {
      label: '撤销',
      onClick: function () {
        if (state.checkins.some((item) => item.id === removed.id)) return;
        state.checkins.push(removed);
        saveCheckins();
        refreshActivityViews(true);
        showToast('已恢复刚才删除的打卡。', 'success');
      }
    });
  }

  function openClearDialog() {
    const dialog = $('#clearDialog');
    const text = $('#clearDialogText');

    if (!state.checkins.length) {
      showToast('现在还没有可以清空的打卡记录。', 'info');
      return;
    }

    if (text) {
      text.textContent = `这 ${state.checkins.length} 条记录会从本地浏览器中永久删除，无法恢复。`;
    }

    if (dialog && typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
      return;
    }

    if (window.confirm(`确定要清空全部 ${state.checkins.length} 条打卡记录吗？此操作无法撤销。`)) {
      clearAllRecords();
    }
  }

  function clearAllRecords() {
    state.checkins = [];
    writeRaw(STORAGE_KEYS.checkins, '[]');
    refreshActivityViews();
    const dialog = $('#clearDialog');
    if (dialog && dialog.open) dialog.close();
    showToast('全部打卡已清空，新的故事可以开始了。', 'info');
  }

  function exportRecords() {
    if (!state.checkins.length) {
      showToast('还没有打卡记录可以导出。', 'info');
      return;
    }

    const records = state.checkins
      .slice()
      .sort((first, second) => new Date(first.createdAt) - new Date(second.createdAt));

    const rows = [['日期', '时间', '打卡内容', '心情', '记录类型']];
    records.forEach((record) => {
      const date = new Date(record.createdAt);
      const mood = record.mood && MOODS[record.mood] ? `${MOODS[record.mood].emoji} ${MOODS[record.mood].label}` : '';
      rows.push([
        `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
        formatRecordTime(date),
        record.text,
        mood,
        record.demo ? '示例记录' : '真实记录'
      ]);
    });

    const csv = rows
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const today = new Date();

    link.href = url;
    link.download = `课余拾光-打卡记录-${today.getFullYear()}${pad2(today.getMonth() + 1)}${pad2(today.getDate())}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
    showToast('打卡记录已导出为 CSV 文件。', 'success');
  }

  /* ---------- 专注空间 ---------- */
  function formatTimer(seconds) {
    const safe = Math.max(0, Math.ceil(seconds));
    return `${pad2(Math.floor(safe / 60))}:${pad2(safe % 60)}`;
  }

  function renderFocusTimer() {
    const timer = state.focusTimer;
    const ring = $('#focusRingProgress');
    const timeElement = $('#focusTime');
    const statusElement = $('#focusStatusLabel');
    const modeLabel = $('#focusModeLabel');
    const toggleButton = $('#focusToggle');
    const card = $('.focus-timer-card');

    if (!timeElement || !toggleButton) return;

    timeElement.textContent = formatTimer(timer.remaining);
    setText('#focusModeLabel', `番茄专注 · ${state.focusMode} 分钟`);

    if (statusElement) {
      statusElement.textContent = timer.status === 'running'
        ? '正在专注'
        : timer.status === 'paused'
          ? '已暂停'
          : '准备开始';
    }

    if (ring) {
      const total = state.focusMode * 60;
      const remainingRatio = Math.max(0, Math.min(1, timer.remaining / total));
      ring.style.strokeDasharray = String(FOCUS_RING_CIRCUMFERENCE);
      ring.style.strokeDashoffset = String(FOCUS_RING_CIRCUMFERENCE * (1 - remainingRatio));
    }

    $$('.focus-mode').forEach((button) => {
      const active = Number(button.dataset.minutes) === state.focusMode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });

    if (card) {
      card.classList.toggle('is-running', timer.status === 'running');
      card.classList.toggle('is-paused', timer.status === 'paused');
    }

    const icon = timer.status === 'running'
      ? '<path d="M6.5 5v10M13.5 5v10" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
      : '<path d="m7 5.5 7 4.5-7 4.5v-9Z" fill="currentColor"/>';
    const label = timer.status === 'running'
      ? '暂停一下'
      : timer.status === 'paused'
        ? '继续专注'
        : '开始专注';
    toggleButton.innerHTML = `<svg viewBox="0 0 20 20" fill="none" aria-hidden="true">${icon}</svg><span>${label}</span>`;
    toggleButton.setAttribute('aria-label', label);

    if (modeLabel) modeLabel.textContent = `番茄专注 · ${state.focusMode} 分钟`;
  }

  function stopFocusInterval() {
    if (state.focusTimer.intervalId) {
      window.clearInterval(state.focusTimer.intervalId);
      state.focusTimer.intervalId = 0;
    }
  }

  function completeFocusSession() {
    stopFocusInterval();

    const intentionInput = $('#focusIntention');
    const label = intentionInput && intentionInput.value.trim()
      ? intentionInput.value.trim().slice(0, 50)
      : '自由专注';

    state.focusSessions.push({
      id: createId(),
      minutes: state.focusMode,
      label,
      completedAt: new Date().toISOString()
    });
    saveFocusSessions();

    state.focusTimer.status = 'idle';
    state.focusTimer.remaining = state.focusMode * 60;
    state.focusTimer.endAt = null;
    state.focusTimer.startedAt = null;

    renderFocusTimer();
    renderFocusStats();
    renderFocusHistory();
    refreshActivityViews();
    if (intentionInput) intentionInput.value = '';
    if (state.activeView === 'focus') {
      burstSparks($('#focusToggle'));
    }
    showToast(`完成 ${state.focusMode} 分钟专注，记上一朵小红花。`, 'success');
  }

  function tickFocus() {
    const timer = state.focusTimer;
    if (timer.status !== 'running' || !timer.endAt) return;

    const remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
    if (remaining !== timer.remaining) {
      timer.remaining = remaining;
      renderFocusTimer();
    }

    if (remaining <= 0) {
      completeFocusSession();
    }
  }

  function startFocusTimer() {
    const timer = state.focusTimer;
    if (timer.status === 'running') {
      const remaining = Math.max(0, Math.ceil((timer.endAt - Date.now()) / 1000));
      timer.remaining = remaining;
      timer.status = 'paused';
      timer.endAt = null;
      stopFocusInterval();
      renderFocusTimer();
      return;
    }

    if (timer.status === 'idle') {
      timer.remaining = state.focusMode * 60;
    }

    timer.status = 'running';
    timer.endAt = Date.now() + timer.remaining * 1000;
    timer.startedAt = new Date().toISOString();
    stopFocusInterval();
    state.focusTimer.intervalId = window.setInterval(tickFocus, 250);
    tickFocus();
    renderFocusTimer();
  }

  function resetFocusTimer() {
    stopFocusInterval();
    state.focusTimer.status = 'idle';
    state.focusTimer.remaining = state.focusMode * 60;
    state.focusTimer.endAt = null;
    state.focusTimer.startedAt = null;
    renderFocusTimer();
  }

  function selectFocusMode(minutes) {
    if (!FOCUS_MODES.includes(minutes)) return;
    if (state.focusTimer.status !== 'idle') {
      stopFocusInterval();
      state.focusTimer.status = 'idle';
      showToast('专注时长已切换，计时重新开始。', 'info');
    }
    state.focusMode = minutes;
    state.focusTimer.remaining = minutes * 60;
    state.focusTimer.endAt = null;
    renderFocusTimer();
  }

  function renderFocusStats() {
    const todaySessions = getTodayFocusSessions();
    const todayMinutes = todaySessions.reduce((sum, session) => sum + session.minutes, 0);
    const weekMinutes = getWeekFocusMinutes();
    const totalMinutes = getTotalFocusMinutes();
    const totalCount = state.focusSessions.length;

    setText('#focusTodayStat', String(todayMinutes));
    setText('#focusWeekStat', String(weekMinutes));
    setText('#focusTotalStat', String(totalMinutes));
    setText('#focusCountStat', String(totalCount));

    const insight = $('#focusInsight');
    if (insight) {
      if (!totalCount) {
        insight.textContent = '还没有专注记录，开始第一个番茄吧。';
      } else if (todayMinutes >= 50) {
        insight.textContent = `今天已经专注 ${todayMinutes} 分钟，进入了很不错的状态。`;
      } else if (todayMinutes > 0) {
        insight.textContent = `今天已专注 ${todayMinutes} 分钟，再完成一个番茄会更有节奏。`;
      } else {
        insight.textContent = `你累计专注了 ${totalMinutes} 分钟，今天还没有开始。`;
      }
    }
  }

  function renderFocusHistory() {
    const container = $('#focusHistory');
    const empty = $('#focusEmpty');
    const count = $('#focusHistoryCount');
    if (!container || !empty) return;

    const sessions = state.focusSessions
      .slice()
      .sort((first, second) => new Date(second.completedAt) - new Date(first.completedAt))
      .slice(0, 6);

    if (count) count.textContent = `共 ${state.focusSessions.length} 次`;
    container.innerHTML = '';
    container.hidden = sessions.length === 0;
    empty.hidden = sessions.length > 0;

    sessions.forEach((session) => {
      const date = new Date(session.completedAt);
      const item = document.createElement('article');
      item.className = 'focus-record';
      item.innerHTML = `
        <span class="focus-record__icon" aria-hidden="true">⏳</span>
        <div class="focus-record__body">
          <strong></strong>
          <span>${date.getMonth() + 1}月${date.getDate()}日 ${formatRecordTime(date)}</span>
        </div>
        <span class="focus-record__duration">${session.minutes}<small>min</small></span>
      `;
      const label = $('strong', item);
      if (label) label.textContent = session.label;
      container.appendChild(item);
    });
  }

  /* ---------- 数据洞察 ---------- */
  function getLastSevenDays() {
    const days = [];
    const today = startOfDay(new Date());
    for (let index = 6; index >= 0; index -= 1) {
      days.push(addDays(today, -index));
    }
    return days;
  }

  function getCheckinCountOn(date) {
    return state.checkins.filter((item) => isSameDay(new Date(item.createdAt), date)).length;
  }

  function getFocusMinutesOn(date) {
    return state.focusSessions
      .filter((session) => isSameDay(new Date(session.completedAt), date))
      .reduce((sum, session) => sum + session.minutes, 0);
  }

  function updateInsightStats() {
    setText('#insightTotalCheckins', String(state.checkins.length));
    setText('#insightStreak', String(calculateStreak()));
    setText('#insightFocusMinutes', String(getTotalFocusMinutes()));
    setText('#insightTasksDone', String(getCompletedTasksCount()));
  }

  function renderWeeklyFallback() {
    const container = $('#weeklyFallback');
    if (!container) return;

    const days = getLastSevenDays();
    const focusValues = days.map(getFocusMinutesOn);
    const maxFocus = Math.max(1, ...focusValues);

    container.innerHTML = '';
    days.forEach((date) => {
      const checkins = getCheckinCountOn(date);
      const focus = getFocusMinutesOn(date);
      const wrapper = document.createElement('div');
      wrapper.className = 'weekly-fallback__day';
      const bars = document.createElement('div');
      bars.className = 'weekly-fallback__bars';

      const checkinBar = document.createElement('span');
      checkinBar.className = 'weekly-fallback__bar';
      checkinBar.style.height = `${Math.min(92, Math.max(3, (checkins / 3) * 90))}%`;
      checkinBar.title = `${formatShortDate(date)}：打卡 ${checkins} 次`;

      const focusBar = document.createElement('span');
      focusBar.className = 'weekly-fallback__bar weekly-fallback__bar--focus';
      focusBar.style.height = `${Math.max(3, (focus / maxFocus) * 90)}%`;
      focusBar.title = `${formatShortDate(date)}：专注 ${focus} 分钟`;

      bars.append(checkinBar, focusBar);

      const label = document.createElement('span');
      label.className = 'weekly-fallback__label';
      label.textContent = formatDayName(date);

      wrapper.append(bars, label);
      container.appendChild(wrapper);
    });
  }

  function buildInsightOption() {
    const colors = getChartColors();
    const reduceMotion = prefersReducedMotion();
    const days = getLastSevenDays();
    const labels = days.map((date) => `${date.getMonth() + 1}/${date.getDate()}`);
    const checkinData = days.map(getCheckinCountOn);
    const focusData = days.map(getFocusMinutesOn);

    return {
      backgroundColor: 'transparent',
      animation: !reduceMotion,
      animationDuration: reduceMotion ? 0 : 700,
      textStyle: { fontFamily: colors.fontFamily },
      tooltip: {
        trigger: 'axis',
        confine: true,
        backgroundColor: colors.tooltipBackground,
        borderColor: colors.tooltipBorder,
        borderWidth: 1,
        padding: [10, 13],
        textStyle: { color: colors.tooltipText, fontFamily: colors.fontFamily, fontSize: 12 },
        extraCssText: 'border-radius: 11px; box-shadow: 0 16px 35px -18px rgba(17, 38, 77, .45);',
        formatter: function (params) {
          const title = params[0] ? params[0].axisValue : '';
          const checkins = params.find((item) => item.seriesName === '打卡次数');
          const focus = params.find((item) => item.seriesName === '专注分钟');
          return `
            <div style="font-weight:700;margin-bottom:5px;">${title}</div>
            <div style="font-size:11px;color:${colors.mutedText};">打卡 <strong style="color:${colors.tooltipText}">${checkins ? checkins.value : 0}</strong> 次 · 专注 <strong style="color:${colors.tooltipText}">${focus ? focus.value : 0}</strong> 分钟</div>
          `;
        }
      },
      grid: { top: 44, right: 18, bottom: 30, left: 12, containLabel: true },
      legend: {
        top: 4,
        right: 0,
        itemWidth: 10,
        itemHeight: 7,
        icon: 'roundRect',
        textStyle: { color: colors.mutedText, fontSize: 10, fontFamily: colors.fontFamily },
        data: ['打卡次数', '专注分钟']
      },
      xAxis: {
        type: 'category',
        boundaryGap: true,
        data: labels,
        axisLine: { lineStyle: { color: colors.axisLine } },
        axisTick: { show: false },
        axisLabel: { color: colors.mutedText, fontSize: 9, margin: 10 }
      },
      yAxis: [
        {
          type: 'value',
          minInterval: 1,
          name: '次',
          nameTextStyle: { color: colors.mutedText, fontSize: 9, padding: [0, 4, 0, 0] },
          axisLabel: { color: colors.mutedText, fontSize: 9 },
          splitLine: { lineStyle: { color: colors.splitLine } },
          axisLine: { show: false }
        },
        {
          type: 'value',
          name: '分钟',
          nameTextStyle: { color: colors.mutedText, fontSize: 9, padding: [0, 0, 0, 4] },
          axisLabel: { color: colors.mutedText, fontSize: 9 },
          splitLine: { show: false },
          axisLine: { show: false }
        }
      ],
      series: [
        {
          name: '打卡次数',
          type: 'bar',
          barWidth: 18,
          data: checkinData,
          itemStyle: {
            color: '#4C7DF7',
            borderRadius: [6, 6, 2, 2]
          },
          emphasis: { itemStyle: { color: '#3769e9' } }
        },
        {
          name: '专注分钟',
          type: 'line',
          yAxisIndex: 1,
          smooth: true,
          symbol: 'circle',
          symbolSize: 7,
          data: focusData,
          lineStyle: { width: 2, color: '#32C7A0' },
          itemStyle: { color: '#32C7A0', borderColor: colors.border, borderWidth: 2 },
          areaStyle: {
            color: colors.isDark ? 'rgba(50, 199, 160, 0.1)' : 'rgba(50, 199, 160, 0.08)'
          }
        }
      ]
    };
  }

  function ensureInsightChart() {
    if (state.activeView !== 'insights') return;

    const host = $('#weeklyChart');
    const fallback = $('#weeklyFallback');
    if (!host || !fallback) return;

    if (state.insightChart) {
      host.hidden = false;
      fallback.hidden = true;
      return;
    }

    if (hasECharts()) {
      try {
        host.hidden = false;
        fallback.hidden = true;
        state.insightChart = window.echarts.init(host, null, { renderer: 'canvas' });
        renderInsightChart(true);
        return;
      } catch (error) {
        state.insightChart = null;
      }
    }

    host.hidden = true;
    fallback.hidden = false;
    renderWeeklyFallback();
  }

  function renderInsightChart(force) {
    if (!state.insightChart) return;
    state.insightChart.setOption(buildInsightOption(), Boolean(force));
  }

  function renderWeeklyChart() {
    renderWeeklyFallback();
    if (state.insightChart) {
      renderInsightChart();
    }
  }

  function renderHeatmap() {
    const container = $('#heatmap');
    const range = $('#heatmapRange');
    if (!container) return;

    const today = startOfDay(new Date());
    const firstDay = addDays(startOfWeek(today), -28);
    container.innerHTML = '';

    for (let index = 0; index < 35; index += 1) {
      const date = addDays(firstDay, index);
      const checkins = getCheckinCountOn(date);
      const focus = getFocusMinutesOn(date);
      const isFuture = date > today;
      const score = checkins * 2 + (focus > 0 ? 1 + Math.min(2, Math.floor(focus / 30)) : 0);
      const level = score === 0 ? 0 : score >= 6 ? 3 : score >= 3 ? 2 : 1;

      const cell = document.createElement('span');
      cell.className = `heat-cell level-${level}${isFuture ? ' is-future' : ''}${isSameDay(date, today) ? ' is-today' : ''}`;
      cell.title = isFuture
        ? `${date.getMonth() + 1}月${date.getDate()}日 · 还没到呢`
        : `${date.getMonth() + 1}月${date.getDate()}日 · 打卡 ${checkins} 次 · 专注 ${focus} 分钟`;
      cell.setAttribute('aria-label', cell.title);
      container.appendChild(cell);
    }

    if (range) {
      range.textContent = `${firstDay.getMonth() + 1}/${firstDay.getDate()} — ${today.getMonth() + 1}/${today.getDate()}`;
    }
  }

  function getAchievementData() {
    const totalFocus = getTotalFocusMinutes();
    const tasksDone = getCompletedTasksCount();
    const streak = calculateStreak();
    const balance = calculateBalanceScore(getPercentages());
    const checkinCount = state.checkins.length;
    const focusCount = state.focusSessions.length;

    return [
      {
        id: 'first-checkin',
        icon: '🌱',
        title: '第一颗星',
        description: '完成第一次打卡',
        current: checkinCount,
        target: 1,
        unlocked: checkinCount >= 1,
        color: '#32C7A0'
      },
      {
        id: 'streak-3',
        icon: '🔥',
        title: '三日不辍',
        description: '连续打卡 3 天',
        current: streak,
        target: 3,
        unlocked: streak >= 3,
        color: '#FF8B63'
      },
      {
        id: 'streak-7',
        icon: '🏆',
        title: '一周坚持',
        description: '连续打卡 7 天',
        current: streak,
        target: 7,
        unlocked: streak >= 7,
        color: '#F2C14E'
      },
      {
        id: 'focus-first',
        icon: '⏳',
        title: '专注初体验',
        description: '完成 1 次番茄专注',
        current: focusCount,
        target: 1,
        unlocked: focusCount >= 1,
        color: '#4C7DF7'
      },
      {
        id: 'focus-100',
        icon: '🧠',
        title: '深潜 100 分钟',
        description: '累计专注 100 分钟',
        current: totalFocus,
        target: 100,
        unlocked: totalFocus >= 100,
        color: '#7B8EF7'
      },
      {
        id: 'tasks-10',
        icon: '✅',
        title: '执行派',
        description: '累计完成 10 项任务',
        current: tasksDone,
        target: 10,
        unlocked: tasksDone >= 10,
        color: '#32C7A0'
      },
      {
        id: 'balance-90',
        icon: '⚖️',
        title: '时间平衡师',
        description: '时间平衡指数达到 90',
        current: balance,
        target: 90,
        unlocked: balance >= 90 && getPlanTotal() > 0,
        color: '#F2C14E'
      },
      {
        id: 'record-10',
        icon: '📚',
        title: '生活收藏家',
        description: '累计打卡 10 次',
        current: checkinCount,
        target: 10,
        unlocked: checkinCount >= 10,
        color: '#FF8B63'
      }
    ];
  }

  function renderAchievements() {
    const container = $('#achievementsGrid');
    const count = $('#achievementCount');
    if (!container) return;

    const achievements = getAchievementData();
    const unlocked = achievements.filter((item) => item.unlocked).length;

    if (count) count.textContent = `${unlocked} / ${achievements.length}`;
    container.innerHTML = '';

    achievements.forEach((achievement) => {
      const percent = Math.min(100, Math.round((achievement.current / achievement.target) * 100));
      const card = document.createElement('article');
      card.className = `achievement${achievement.unlocked ? ' is-unlocked' : ''}`;
      card.style.setProperty('--badge-color', achievement.color);
      card.innerHTML = `
        <div class="achievement__icon" aria-hidden="true">${achievement.icon}</div>
        <div class="achievement__info">
          <div class="achievement__top">
            <h4>${achievement.title}</h4>
            <span class="achievement__state">${achievement.unlocked ? '已点亮' : '未解锁'}</span>
          </div>
          <p>${achievement.description}</p>
          <div class="achievement__progress"><span style="width:${percent}%"></span></div>
          <span class="achievement__state">${Math.min(achievement.current, achievement.target)} / ${achievement.target}</span>
        </div>
      `;
      container.appendChild(card);
    });
  }

  function renderWeeklyReport() {
    const textElement = $('#weeklyReportText');
    const tagsElement = $('#weeklyReportTags');
    if (!textElement || !tagsElement) return;

    const now = new Date();
    const weekStart = startOfWeek(now);
    const weekEnd = addDays(weekStart, 7);
    const weekCheckins = state.checkins.filter((item) => {
      const date = new Date(item.createdAt);
      return date >= weekStart && date < weekEnd;
    }).length;
    const weekFocus = getFocusMinutesBetween(weekStart, weekEnd);
    const weekTasks = state.tasks.filter((task) => {
      if (!task.completedAt) return false;
      const date = new Date(task.completedAt);
      return date >= weekStart && date < weekEnd;
    }).length;
    const bestDay = getBestDayThisWeek(weekStart);

    let text = '';
    if (!weekCheckins && !weekFocus && !weekTasks) {
      text = '这一周还没有留下数据。可以从一件小事、一段 25 分钟专注或一个任务开始，让轨迹慢慢长出来。';
    } else if (bestDay) {
      text = `本周你完成了 ${weekCheckins} 次打卡、${weekFocus} 分钟专注，勾掉了 ${weekTasks} 件要事。最活跃的是${WEEKDAYS[bestDay.getDay()]}（${formatShortDate(bestDay)}），继续保持这份节奏。`;
    } else {
      text = `本周你完成了 ${weekCheckins} 次打卡、${weekFocus} 分钟专注，勾掉了 ${weekTasks} 件要事。`;
    }

    if (bestDay && weekCheckins + weekTasks + Math.ceil(weekFocus / 25) >= 4) {
      text += ' 这不是完美主义，而是你愿意为想要的生活多走一步。';
    }

    textElement.textContent = text;
    tagsElement.innerHTML = '';

    [
      `打卡 ${weekCheckins} 次`,
      `专注 ${weekFocus} 分钟`,
      `任务 ${weekTasks} 件`,
      calculateStreak() > 0 ? `连续 ${calculateStreak()} 天` : '本周新起点'
    ].forEach((label) => {
      const tag = document.createElement('span');
      tag.className = 'report-tag';
      tag.textContent = label;
      tagsElement.appendChild(tag);
    });
  }

  function getBestDayThisWeek(weekStart) {
    let best = null;
    let bestScore = 0;
    for (let index = 0; index < 7; index += 1) {
      const date = addDays(weekStart, index);
      if (date > new Date()) break;
      const score = getCheckinCountOn(date) * 2 + getFocusMinutesOn(date) / 25;
      if (score > bestScore) {
        bestScore = score;
        best = date;
      }
    }
    return bestScore > 0 ? best : null;
  }

  function renderInsightsAll() {
    updateInsightStats();
    renderHeatmap();
    renderAchievements();
    renderWeeklyReport();
    renderWeeklyChart();
  }

  function refreshActivityViews(animateNumbers) {
    renderTasks();
    renderRecentRecords();
    renderRecords();
    renderFocusStats();
    renderFocusHistory();
    updateDashboard(Boolean(animateNumbers));
    updateAI();
    renderInsightsAll();
    renderSchedule();
  }

  /* ---------- PWA / 手机安装 ---------- */
  function isStandaloneMode() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    if (window.chrome && window.chrome.webview) return;

    const secureContext = window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';

    if (!secureContext) return;

    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // PWA support is optional; the website works normally without it.
      });
    });
  }

  function setupPwaInstall() {
    const installButton = $('#installPwa');
    if (!installButton) return;

    const isWebView = Boolean(window.chrome && window.chrome.webview);
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent);
    const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);

    if (isWebView || isStandaloneMode()) {
      installButton.hidden = true;
      return;
    }

    if (isMobile) {
      installButton.hidden = false;
    }

    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      deferredInstallPrompt = event;
      installButton.hidden = false;
    });

    installButton.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const result = await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;

        if (result && result.outcome === 'accepted') {
          installButton.hidden = true;
          showToast('已开始安装，桌面会出现课余拾光图标。', 'success');
        } else {
          showToast('已取消安装，可以随时再试。', 'info');
        }
        return;
      }

      if (isIos) {
        showToast('Safari：点底部「分享」→「添加到主屏幕」。', 'info');
      } else {
        showToast('打开浏览器菜单，选择「安装应用」或「添加到主屏幕」。', 'info');
      }
    });

    window.addEventListener('appinstalled', () => {
      installButton.hidden = true;
      showToast('安装完成，可以从主屏幕像 App 一样打开。', 'success');
    });
  }

  /* ---------- Toast 与动效 ---------- */
  function hideToast() {
    const toast = $('#toast');
    const action = $('#toastAction');
    if (!toast) return;

    window.clearTimeout(state.toastTimer);
    toast.classList.remove('is-visible');
    if (action) {
      action.hidden = true;
      action.onclick = null;
    }
  }

  function showToast(message, variant, action) {
    const toast = $('#toast');
    const messageElement = $('#toastMessage');
    const actionButton = $('#toastAction');
    if (!toast || !messageElement) return;

    window.clearTimeout(state.toastTimer);
    toast.className = `toast toast--${variant || 'success'}`;
    messageElement.textContent = message;

    if (actionButton) {
      actionButton.onclick = null;
      if (action && typeof action.onClick === 'function') {
        actionButton.hidden = false;
        actionButton.textContent = action.label || '撤销';
        actionButton.onclick = function () {
          hideToast();
          action.onClick();
        };
      } else {
        actionButton.hidden = true;
      }
    }

    void toast.offsetWidth;
    toast.classList.add('is-visible');

    const duration = action ? 5500 : (variant === 'info' ? 3800 : 3000);
    state.toastTimer = window.setTimeout(hideToast, duration);
  }

  function burstSparks(anchor) {
    const layer = $('#sparkLayer');
    if (!layer || !anchor || prefersReducedMotion()) return;

    const rect = anchor.getBoundingClientRect();
    const colors = ['#4C7DF7', '#FF8B63', '#32C7A0', '#F2C14E', '#8FB3FF'];

    for (let index = 0; index < 14; index += 1) {
      const spark = document.createElement('span');
      spark.className = 'spark';
      spark.style.left = `${rect.left + rect.width * (0.2 + Math.random() * 0.6)}px`;
      spark.style.top = `${rect.top + rect.height * 0.4}px`;
      spark.style.setProperty('--spark-x', `${(Math.random() - 0.5) * 160}px`);
      spark.style.setProperty('--spark-y', `${-35 - Math.random() * 110}px`);
      spark.style.setProperty('--spark-color', colors[index % colors.length]);
      spark.style.animationDelay = `${Math.floor(Math.random() * 90)}ms`;
      layer.appendChild(spark);
      window.setTimeout(() => spark.remove(), 1000);
    }
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    const themeToggle = $('#themeToggle');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    const checkinForm = $('#checkinForm');
    if (checkinForm) checkinForm.addEventListener('submit', handleCheckinSubmit);

    const checkinInput = $('#checkinInput');
    if (checkinInput) checkinInput.addEventListener('input', updateCharCounter);

    $$('.quick-chip').forEach((button) => {
      button.addEventListener('click', () => {
        const input = $('#checkinInput');
        if (!input) return;
        input.value = button.dataset.fill || button.textContent.trim();
        updateCharCounter();
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
    });

    const moodPicker = $('#moodPicker');
    if (moodPicker) {
      moodPicker.addEventListener('click', (event) => {
        const button = event.target.closest('.mood-option');
        if (button) setMood(button.dataset.mood);
      });
    }

    const taskForm = $('#taskForm');
    if (taskForm) taskForm.addEventListener('submit', handleTaskSubmit);

    const taskList = $('#taskList');
    if (taskList) taskList.addEventListener('click', handleTaskListClick);

    const clearDone = $('#clearDoneTasks');
    if (clearDone) clearDone.addEventListener('click', clearCompletedTasks);

    const sliders = $('#allocationSliders');
    if (sliders) sliders.addEventListener('input', handleSliderInput);

    const suggestButton = $('#suggestPlan');
    if (suggestButton) suggestButton.addEventListener('click', applySuggestedPlan);

    const resetButton = $('#resetPlan');
    if (resetButton) resetButton.addEventListener('click', resetPlan);

    const scheduleButton = $('#generateSchedule');
    if (scheduleButton) {
      scheduleButton.addEventListener('click', () => {
        state.scheduleVariant = (state.scheduleVariant + 1) % 2;
        renderSchedule();
        showToast('已换一种节奏，看看哪个更像今天的你。', 'info');
      });
    }

    const focusToggle = $('#focusToggle');
    if (focusToggle) focusToggle.addEventListener('click', startFocusTimer);

    const focusReset = $('#focusReset');
    if (focusReset) focusReset.addEventListener('click', resetFocusTimer);

    const focusModes = $('#focusModes');
    if (focusModes) {
      focusModes.addEventListener('click', (event) => {
        const button = event.target.closest('.focus-mode');
        if (button) selectFocusMode(Number(button.dataset.minutes));
      });
    }

    const recordList = $('#recordList');
    if (recordList) {
      recordList.addEventListener('click', (event) => {
        const button = event.target.closest('.record-delete');
        if (button) handleDeleteRecord(button);
      });
    }

    $$('.filter-tab').forEach((button) => {
      button.addEventListener('click', () => {
        state.filter = button.dataset.filter || 'all';
        renderRecords();
      });
    });

    const clearButton = $('#clearAll');
    if (clearButton) clearButton.addEventListener('click', openClearDialog);

    const cancelClear = $('#cancelClear');
    if (cancelClear) {
      cancelClear.addEventListener('click', () => {
        const dialog = $('#clearDialog');
        if (dialog) dialog.close();
      });
    }

    const confirmClear = $('#confirmClear');
    if (confirmClear) confirmClear.addEventListener('click', clearAllRecords);

    const dialog = $('#clearDialog');
    if (dialog) {
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
    }

    const exportButton = $('#exportRecords');
    if (exportButton) exportButton.addEventListener('click', exportRecords);

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const toast = $('#toast');
        if (toast && toast.classList.contains('is-visible')) hideToast();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && state.focusTimer.status === 'running') {
        tickFocus();
      }
    });

    window.addEventListener('resize', () => {
      if (state.chart) state.chart.resize();
      if (state.insightChart) state.insightChart.resize();
    });

    window.addEventListener('beforeunload', () => {
      if (state.planSaveTimer) savePlanNow();
    });

    window.addEventListener('echarts-ready', () => {
      if (state.activeView === 'plan') {
        ensureMainChart();
        if (state.chart) {
          state.chart.resize();
          renderChart();
        }
      }
      if (state.activeView === 'insights') {
        ensureInsightChart();
        if (state.insightChart) {
          state.insightChart.resize();
          renderInsightChart();
        }
      }
    });
  }

  /* ---------- 启动 ---------- */
  function init() {
    if (state.initialized) return;
    state.initialized = true;

    state.storageAvailable = testStorage();
    state.plan = loadPlan();
    state.checkins = loadCheckins();
    state.tasks = loadTasks();
    state.focusSessions = loadFocusSessions();
    state.focusTimer.remaining = state.focusMode * 60;

    updateDateUI();
    bindEvents();
    buildSliders();
    setMood('calm');

    renderTasks();
    renderRecentRecords();
    renderRecords();
    renderPlanUI();
    renderFocusStats();
    renderFocusHistory();
    renderFocusTimer();
    renderInsightsAll();
    renderSchedule();
    renderWeeklyFallback();
    syncThemeUI();
    syncStorageUI();
    setupHeaderScroll();
    setupPwaInstall();
    registerServiceWorker();
    initNavigation();

    window.setInterval(() => {
      const previousDay = state.currentDay;
      updateDateUI();
      if (previousDay && previousDay !== state.currentDay) {
        refreshActivityViews();
      }
    }, 60000);

    if (!state.storageAvailable) {
      window.setTimeout(() => {
        showToast('浏览器禁用了本地存储，本次数据只会保留到关闭页面。', 'error');
      }, 900);
    } else if (state.didSeedCheckins || state.didSeedTasks) {
      window.setTimeout(() => {
        showToast('已放入示例数据，可直接体验，也可以从任务和打卡开始。', 'info');
      }, 900);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
