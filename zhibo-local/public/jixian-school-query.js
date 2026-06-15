(() => {
  const state = {
    modal: null,
    button: null,
    input: null,
    source: null,
    subject: null,
    meta: null,
    body: null,
    datalist: null,
    suggestionsTimer: null,
  };

  const sourceProvinces = [
    '',
    '福建',
    '北京',
    '天津',
    '河北',
    '山西',
    '内蒙古',
    '辽宁',
    '吉林',
    '黑龙江',
    '上海',
    '江苏',
    '浙江',
    '安徽',
    '江西',
    '山东',
    '河南',
    '湖北',
    '湖南',
    '广东',
    '广西',
    '海南',
    '重庆',
    '四川',
    '贵州',
    '云南',
    '西藏',
    '陕西',
    '甘肃',
    '青海',
    '宁夏',
    '新疆',
  ];

  function isMainPage() {
    return !!localStorage.getItem('consultant_token') && location.pathname !== '/login';
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  function getSavedUniversity() {
    try {
      return JSON.parse(localStorage.getItem('dashboard.queryState') || '{}').university || '';
    } catch {
      return '';
    }
  }

  function createOption(value, label) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = label || value || '全部';
    return option;
  }

  function ensureButton() {
    if (!isMainPage()) {
      state.button?.remove();
      state.button = null;
      return;
    }
    if (state.button) return;

    state.button = el('button', 'jixian-school-button', '院校全量');
    state.button.type = 'button';
    state.button.title = '查询院校全部本地数据';
    state.button.addEventListener('click', openModal);
    document.body.appendChild(state.button);
  }

  function openModal() {
    if (state.modal) {
      state.input?.focus();
      return;
    }

    state.modal = el('div', 'jixian-school-mask');
    state.modal.innerHTML = `
      <div class="jixian-school-panel" role="dialog" aria-label="院校全量查询">
        <div class="jixian-school-header">
          <div>
            <div class="jixian-school-title">院校全量查询</div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:2px">本地数据包查询，适合平板直播展示</div>
          </div>
          <button class="jixian-school-close" type="button">关闭</button>
        </div>
        <div class="jixian-school-toolbar">
          <input type="search" placeholder="输入院校名称，如 厦门大学" list="jixian-school-list" />
          <datalist id="jixian-school-list"></datalist>
          <select class="jixian-source"></select>
          <select class="jixian-subject">
            <option value="">全部选科</option>
            <option value="物理">物理</option>
            <option value="历史">历史</option>
            <option value="综合改革">综合改革</option>
          </select>
          <button class="jixian-school-query" type="button">查询全部数据</button>
        </div>
        <div class="jixian-school-meta"></div>
        <div class="jixian-school-body">
          <div class="jixian-school-empty">输入院校名称后点击查询</div>
        </div>
      </div>
    `;

    document.body.appendChild(state.modal);
    state.input = state.modal.querySelector('input');
    state.source = state.modal.querySelector('.jixian-source');
    state.subject = state.modal.querySelector('.jixian-subject');
    state.meta = state.modal.querySelector('.jixian-school-meta');
    state.body = state.modal.querySelector('.jixian-school-body');
    state.datalist = state.modal.querySelector('datalist');

    sourceProvinces.forEach((name) => {
      state.source.appendChild(createOption(name, name ? `${name}生源` : '全部生源'));
    });
    state.source.value = '福建';
    state.input.value = getSavedUniversity();

    state.modal.querySelector('.jixian-school-close').addEventListener('click', closeModal);
    state.modal.querySelector('.jixian-school-query').addEventListener('click', queryRecords);
    state.input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') queryRecords();
      if (event.key === 'Escape') closeModal();
    });
    state.input.addEventListener('input', scheduleSuggestions);
    state.modal.addEventListener('click', (event) => {
      if (event.target === state.modal) closeModal();
    });

    state.input.focus();
    scheduleSuggestions();
  }

  function closeModal() {
    state.modal?.remove();
    state.modal = null;
  }

  function setMeta(items) {
    state.meta.innerHTML = '';
    items.forEach((text) => state.meta.appendChild(el('span', 'jixian-school-chip', text)));
  }

  function renderTable(items) {
    if (!items.length) {
      state.body.innerHTML = '<div class="jixian-school-empty">没有查到匹配数据</div>';
      return;
    }

    const rows = items
      .map((item) => {
        const cells = [
          item.生源地 || '',
          item.学校 || item.院校名称 || '',
          item.省份 || '',
          item.选科 || '',
          item.最低分 || '',
          item.办学性质 || '',
        ];
        return `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`;
      })
      .join('');

    state.body.innerHTML = `
      <table class="jixian-school-table">
        <thead>
          <tr><th>生源地</th><th>院校</th><th>所在省</th><th>选科</th><th>最低分</th><th>性质</th></tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => {
      const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return map[char];
    });
  }

  async function queryRecords() {
    const keyword = state.input.value.trim();
    if (!keyword) {
      state.body.innerHTML = '<div class="jixian-school-empty">请先输入院校名称</div>';
      return;
    }

    state.body.innerHTML = '<div class="jixian-school-empty">正在查询...</div>';
    const params = new URLSearchParams({
      keyword,
      sourceProvince: state.source.value,
      subject: state.subject.value,
      limit: '5000',
    });
    const response = await fetch(`/api/local/institution-records?${params}`);
    const payload = await response.json();
    const data = payload.data || {};
    const summary = data.summary || {};

    setMeta([
      `共 ${data.total || 0} 条`,
      `生源地 ${summary.sourceProvinceCount || 0} 个`,
      summary.minScore ? `最低分 ${summary.minScore}-${summary.maxScore}` : '暂无分数',
      summary.subjects?.length ? `选科 ${summary.subjects.join('/')}` : '不限选科',
    ]);
    renderTable(data.items || []);
  }

  function scheduleSuggestions() {
    window.clearTimeout(state.suggestionsTimer);
    state.suggestionsTimer = window.setTimeout(loadSuggestions, 220);
  }

  async function loadSuggestions() {
    const keyword = state.input?.value.trim() || '';
    if (!state.datalist) return;
    const response = await fetch(`/api/local/institutions?keyword=${encodeURIComponent(keyword)}`);
    const payload = await response.json();
    state.datalist.innerHTML = '';
    for (const item of payload.data?.items || []) {
      const option = document.createElement('option');
      option.value = item;
      state.datalist.appendChild(option);
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.modal) closeModal();
  });
  window.setInterval(ensureButton, 800);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureButton);
  } else {
    ensureButton();
  }
})();
