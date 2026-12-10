/* =========================================================
   课余拾光 · Student Time Tracker
   纯前端单页应用 · 原生 JavaScript
   ========================================================= */
(function () {
  'use strict';

  /* ---------- 常量与配置 ---------- */
  const CATEGORIES = Object.freeze([
    {
      key: 'study',
      name: '学习时间',
      hint: '上课 / 作业 / 阅读',
      chartName: '学习时间',
      color: '#4C7DF7'
    },
    {
      key: 'play',
      name: '娱乐时间',
      hint: '打游戏 / 看视频',
      chartName: '娱乐时间（打游戏/看视频）',
      color: '#FF8B63'
    },
    {
      key: 'sport',
      name: '运动时间',
      hint: '跑步 / 球类 / 拉伸',
      chartName: '运动时间',
      color: '#32C7A0'
    },
    {
      key: 'other',
      name: '其他时间',
      hint: '社团 / 通勤 / 杂事',
      chartName: '其他时间',
      color: '#F2C14E'
    }
  ]);

  const DEFAULT_PLAN = Object.freeze({
    study: 3.5,
    play: 2.5,
    sport: 1,
    other: 1
  });

  const IDEAL_PERCENTAGES = Object.freeze({
    study: 45,
    play: 20,
    sport: 15,
    other: 20
  });

  const STORAGE_KEYS = Object.freeze({
    checkins: 'timeflow.checkins.v1',
    plan: 'timeflow.plan.v1',
    theme: 'timeflow.theme.v1'
  });

  const MAX_TOTAL_HOURS = 12;
  const MAX_CATEGORY_HOURS = 8;
  const MAX_TEXT_LENGTH = 80;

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
  const TIME_FORMATTER = new Intl.DateTimeFormat('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });

  /* ---------- 运行时状态 ---------- */
  const state = {
    plan: { ...DEFAULT_PLAN },
    checkins: [],
    filter: 'all',
    chart: null,
    chartMode: 'fallback',
    storageAvailable: true,
    currentDay: '',
    didSeed: false,
    initialized: false,
    toastTimer: 0,
    planSaveTimer: 0,
    planAnimationId: 0,
    resizeObserver: null
  };

  const memoryStore = new Map();
  let sliderInputs = new Map();

  /* ---------- 工具函数 ---------- */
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

  function isSameDay(first, second) {
    return toDateKey(first) === toDateKey(second);
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }
    return `checkin-${Date.now()}-${Math.random().toString(16).slice(2)}`;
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

  function formatRecordTime(date) {
    return TIME_FORMATTER.format(date).replace(/\u200e/g, '');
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

  /* ---------- 本地存储 ---------- */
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
    const saveStateText = $('#saveStateText');
    const storageNote = $('#storageNote');

    if (!state.storageAvailable) {
      if (saveStateText) saveStateText.textContent = '临时保存';
      if (storageNote) storageNote.textContent = '内存模式 · 关闭页面后不保留';
      const saveState = $('.save-state');
      if (saveState) saveState.title = '浏览器禁用了本地存储，本次数据只会保留到关闭页面';
    }
  }

  /* ---------- 数据读取与清洗 ---------- */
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

  function createDemoCheckins() {
    const templates = [
      {
        daysAgo: 1,
        hour: 20,
        minute: 15,
        text: '晚饭后去操场慢跑了两公里，回来时晚风刚刚好。'
      },
      {
        daysAgo: 2,
        hour: 22,
        minute: 5,
        text: '把拖了三天的实验报告写完，终于可以安心睡觉了。'
      },
      {
        daysAgo: 3,
        hour: 19,
        minute: 10,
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
        demo: true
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
      demo: Boolean(item.demo)
    };
  }

  function loadCheckins() {
    const raw = readRaw(STORAGE_KEYS.checkins);

    if (raw === null) {
      const demoRecords = createDemoCheckins();
      state.didSeed = true;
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

  function savePlanNow() {
    window.clearTimeout(state.planSaveTimer);
    writeRaw(STORAGE_KEYS.plan, JSON.stringify(state.plan));
  }

  function schedulePlanSave() {
    window.clearTimeout(state.planSaveTimer);
    state.planSaveTimer = window.setTimeout(savePlanNow, 120);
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

    if (state.chart) {
      renderChart(true);
    }
  }

  function toggleTheme() {
    const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    applyTheme(current === 'dark' ? 'light' : 'dark', true);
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

  function getChartColors() {
    const rootStyle = window.getComputedStyle(document.documentElement);
    const isDark = document.documentElement.dataset.theme === 'dark';
    return {
      border: rootStyle.getPropertyValue('--surface-solid').trim() || (isDark ? '#101e33' : '#ffffff'),
      tooltipBackground: isDark ? 'rgba(16, 30, 51, 0.97)' : 'rgba(255, 255, 255, 0.98)',
      tooltipBorder: isDark ? 'rgba(161, 190, 238, 0.2)' : 'rgba(37, 74, 135, 0.12)',
      tooltipText: isDark ? '#edf4ff' : '#17243d',
      mutedText: isDark ? '#9fb0ca' : '#6a7d99',
      fontFamily: rootStyle.fontFamily || 'sans-serif'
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
      animationDuration: reduceMotion ? 0 : 800,
      animationDurationUpdate: reduceMotion ? 0 : 360,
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

  function initChart() {
    if (state.chart) return;

    const chartHost = $('#timeChart');
    const fallback = $('#chartFallback');
    if (!chartHost || !fallback) return;

    if (window.echarts && typeof window.echarts.init === 'function') {
      try {
        chartHost.hidden = false;
        fallback.hidden = true;
        state.chart = window.echarts.init(chartHost, null, { renderer: 'canvas' });
        state.chartMode = 'echarts';

        if (!state.resizeObserver && typeof window.ResizeObserver === 'function') {
          const visual = $('.chart-visual');
          if (visual) {
            state.resizeObserver = new ResizeObserver(() => {
              if (state.chart) state.chart.resize();
            });
            state.resizeObserver.observe(visual);
          }
        }
        return;
      } catch (error) {
        state.chart = null;
      }
    }

    state.chartMode = 'fallback';
    chartHost.hidden = true;
    fallback.hidden = false;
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
    setText('#plannedHours', `${formatHours(total)} 小时`);

    const progress = $('#planProgress');
    const progressFill = $('#planProgressFill');
    const progressPercent = Math.min(100, Math.max(0, (total / MAX_TOTAL_HOURS) * 100));

    if (progressFill) progressFill.style.width = `${progressPercent}%`;
    if (progress) {
      progress.setAttribute('aria-valuenow', String(total));
      progress.setAttribute('aria-valuemax', String(MAX_TOTAL_HOURS));
    }

    renderLegend(percentages);
    renderChart();
    updateAI();
    updateDashboard();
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

  /* ---------- AI 建议引擎 ---------- */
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
        tags.push({
          label: `学习 ${percentages.study}%`,
          tone: percentages.study >= 40 ? 'good' : 'warn'
        });
        tags.push({
          label: `娱乐 ${percentages.play}%`,
          tone: percentages.play <= 30 ? 'good' : 'warn'
        });
        tags.push({
          label: `运动 ${percentages.sport}%`,
          tone: percentages.sport >= 12 ? 'good' : 'warn'
        });
      }

      tags.push({
        label: streak > 0 ? `连续 ${streak} 天` : '从今天开始',
        tone: 'info'
      });

      tags.forEach((tag) => {
        const chip = document.createElement('span');
        chip.className = `ai-tag ai-tag--${tag.tone}`;
        chip.textContent = tag.label;
        tagsElement.appendChild(chip);
      });
    }
  }

  /* ---------- 打卡统计与列表 ---------- */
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

  function updateDashboard(animateNumbers) {
    const todayCount = getTodayCheckins().length;
    const streak = calculateStreak();
    const total = getPlanTotal();
    const todayCountElement = $('#todayCheckins');
    const streakElement = $('#streakCount');
    const totalElement = $('#totalCheckins');

    if (todayCountElement) todayCountElement.textContent = String(todayCount);
    if (streakElement) streakElement.textContent = String(streak);
    if (totalElement) totalElement.textContent = String(state.checkins.length);

    if (animateNumbers) {
      bumpNumber(todayCountElement);
      bumpNumber(streakElement);
      bumpNumber(totalElement);
    }

    setText('#checkinStreak', String(streak));
    setText(
      '#todayCheckinHint',
      todayCount > 0 ? `今天已完成 ${todayCount} 次打卡` : '今天还没有打卡'
    );

    const note = $('#heroPlanNote');
    if (note) {
      if (total <= 0) {
        note.textContent = '还没有安排时间，先拖动滑杆给今天一点方向。';
      } else if (todayCount > 0) {
        note.textContent = `今天已经留下 ${todayCount} 个闪光时刻，继续保持。`;
      } else if (total >= MAX_TOTAL_HOURS) {
        note.textContent = '今日规划已经排满，记得给自己留一点休息。';
      } else {
        note.textContent = '计划已就位，就差今天的第一件小事了。';
      }
    }
  }

  function getWeekStart(date) {
    const start = startOfDay(date);
    const day = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - day);
    return start;
  }

  function getFilteredCheckins() {
    const sorted = state.checkins
      .slice()
      .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));

    if (state.filter === 'all') return sorted;

    const now = new Date();
    const threshold = state.filter === 'week'
      ? getWeekStart(now)
      : new Date(now.getFullYear(), now.getMonth(), 1);

    return sorted.filter((item) => new Date(item.createdAt) >= threshold);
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
        hasAnyRecord
          ? '换个筛选条件看看，或者去写下今天的第一件小事。'
          : '去写下第一件值得纪念的小事吧。'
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

    const record = {
      id: createId(),
      text: text.slice(0, MAX_TEXT_LENGTH),
      createdAt: new Date().toISOString(),
      demo: false
    };

    state.checkins.push(record);
    saveCheckins();
    input.value = '';
    updateCharCounter();
    renderRecords();
    updateDashboard(true);
    updateAI();

    burstSparks($('#checkinSubmit'));
    showToast('打卡成功，今天也为自己留下了一颗小星星。', 'success');
    input.focus();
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

  function fillQuickText(button) {
    const input = $('#checkinInput');
    if (!input) return;

    input.value = button.dataset.fill || button.textContent.trim();
    updateCharCounter();
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }

  function handleDeleteRecord(button) {
    const id = button.dataset.id;
    const index = state.checkins.findIndex((item) => item.id === id);
    if (index < 0) return;

    const removed = state.checkins.splice(index, 1)[0];
    saveCheckins();
    renderRecords();
    updateDashboard();
    updateAI();

    showToast('这条打卡已删除。', 'info', {
      label: '撤销',
      onClick: function () {
        if (state.checkins.some((item) => item.id === removed.id)) return;
        state.checkins.push(removed);
        saveCheckins();
        renderRecords();
        updateDashboard(true);
        updateAI();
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
    renderRecords();
    updateDashboard();
    updateAI();

    const dialog = $('#clearDialog');
    if (dialog && dialog.open) dialog.close();

    showToast('全部记录已清空，新的故事可以开始了。', 'info');
  }

  function exportRecords() {
    if (!state.checkins.length) {
      showToast('还没有打卡记录可以导出。', 'info');
      return;
    }

    const records = state.checkins
      .slice()
      .sort((first, second) => new Date(first.createdAt) - new Date(second.createdAt));

    const rows = [['日期', '时间', '打卡内容', '记录类型']];
    records.forEach((record) => {
      const date = new Date(record.createdAt);
      rows.push([
        `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`,
        formatRecordTime(date),
        record.text,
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

  /* ---------- 导航与滚动 ---------- */
  function updateNavState() {
    const header = $('.site-header');
    if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);

    const sections = ['overview', 'plan', 'records']
      .map((id) => document.getElementById(id))
      .filter(Boolean);

    if (!sections.length) return;

    const marker = window.scrollY + Math.min(window.innerHeight * 0.35, 280);
    let activeId = 'overview';

    sections.forEach((section) => {
      if (section.offsetTop <= marker) activeId = section.id;
    });

    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 8) {
      activeId = 'records';
    }

    $$('.nav-link').forEach((link) => {
      link.classList.toggle('is-active', link.dataset.section === activeId);
    });
  }

  function setupScrollWatcher() {
    let ticking = false;

    function onScroll() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(() => {
        updateNavState();
        ticking = false;
      });
    }

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    updateNavState();
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    const themeToggle = $('#themeToggle');
    if (themeToggle) themeToggle.addEventListener('click', toggleTheme);

    const form = $('#checkinForm');
    if (form) form.addEventListener('submit', handleCheckinSubmit);

    const input = $('#checkinInput');
    if (input) input.addEventListener('input', updateCharCounter);

    $$('.quick-chip').forEach((button) => {
      button.addEventListener('click', () => fillQuickText(button));
    });

    const sliders = $('#allocationSliders');
    if (sliders) sliders.addEventListener('input', handleSliderInput);

    const suggestButton = $('#suggestPlan');
    if (suggestButton) suggestButton.addEventListener('click', applySuggestedPlan);

    const resetButton = $('#resetPlan');
    if (resetButton) resetButton.addEventListener('click', resetPlan);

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

    $$('.nav-link').forEach((link) => {
      link.addEventListener('click', () => {
        $$('.nav-link').forEach((other) => other.classList.toggle('is-active', other === link));
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const toast = $('#toast');
        if (toast && toast.classList.contains('is-visible')) hideToast();
      }
    });

    window.addEventListener('beforeunload', () => {
      if (state.planSaveTimer) savePlanNow();
    });

    window.addEventListener('echarts-ready', () => {
      if (!state.chart) {
        initChart();
        if (state.chart) renderPlanUI();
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

    updateDateUI();
    bindEvents();
    buildSliders();

    initChart();
    renderPlanUI();
    renderRecords();
    syncThemeUI();
    syncStorageUI();
    setupScrollWatcher();

    // 每分钟刷新问候与日期；跨过零点时同步刷新“今天”的统计。
    window.setInterval(() => {
      const previousDay = state.currentDay;
      updateDateUI();
      if (previousDay && previousDay !== state.currentDay) {
        renderRecords();
        updateDashboard();
        updateAI();
      }
    }, 60000);

    if (!state.storageAvailable) {
      window.setTimeout(() => {
        showToast('浏览器禁用了本地存储，本次数据只会保留到关闭页面。', 'error');
      }, 900);
    } else if (state.didSeed) {
      window.setTimeout(() => {
        showToast('已放入 3 条示例记录，可直接体验，也可以清空后开始。', 'info');
      }, 900);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
