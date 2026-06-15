(() => {
  const tiers = [
    { key: 'chong', label: '冲', className: 'is-chong', test: (value) => value.includes('冲') },
    { key: 'wen', label: '稳', className: 'is-wen', test: (value) => value.includes('稳') },
    { key: 'bao', label: '保', className: 'is-bao', test: (value) => value.includes('保') },
  ];
  const state = { button: null, modal: null, lastSignature: '' };

  function readJson(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key) || '') || fallback;
    } catch {
      return fallback;
    }
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => {
      const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return map[char];
    });
  }

  function pick(row, names) {
    for (const name of names) {
      if (row[name] !== undefined && row[name] !== null && row[name] !== '') return row[name];
    }
    return '';
  }

  function schoolName(row) {
    return pick(row, ['院校名称', '学校', 'university', '大学']);
  }

  function provinceOf(row) {
    return pick(row, ['所在省', '省份', '大学省份']);
  }

  function currentProvince() {
    const query = readJson('dashboard.queryState', {});
    return query.studentProvince || '福建';
  }

  function currentResults() {
    const rows = readJson('dashboard.results', []);
    return Array.isArray(rows) ? rows : [];
  }

  function rowTier(row) {
    const raw = String(row.梯度 || row.tier || '');
    return tiers.find((tier) => tier.test(raw)) || tiers[1];
  }

  function scoreValue(row) {
    return pick(row, ['最低分1', '最低分', '24分数', 'score']);
  }

  function rankValue(row) {
    return pick(row, ['最低位次1', '最低位次', '24位次', 'rank']);
  }

  function majorValue(row) {
    return pick(row, ['专业名称', '专业全称', '专业', 'major']);
  }

  function rowDetail(row) {
    return {
      major: majorValue(row) || '未标注专业',
      score: scoreValue(row),
      rank: rankValue(row),
      nature: pick(row, ['公私性质', '办学性质', '性质']),
      level: pick(row, ['专业层次', '本/专', '层次']),
      city: pick(row, ['城市', '所在省', '省份']),
    };
  }

  function groupRows(rows) {
    const province = currentProvince();
    const grid = {};
    for (const tier of tiers) grid[tier.key] = { local: new Map(), outside: new Map() };

    for (const row of rows) {
      const name = schoolName(row);
      if (!name) continue;
      const tier = rowTier(row);
      const column = provinceOf(row) === province ? 'local' : 'outside';
      const bucket = grid[tier.key][column];
      if (!bucket.has(name)) {
        bucket.set(name, { name, details: [], minScore: '', minRank: '', province: provinceOf(row) });
      }
      const school = bucket.get(name);
      school.details.push(rowDetail(row));
      const score = scoreValue(row);
      const rank = rankValue(row);
      if (score && (!school.minScore || Number(score) < Number(school.minScore))) school.minScore = score;
      if (rank && (!school.minRank || Number(rank) < Number(school.minRank))) school.minRank = rank;
    }

    return grid;
  }

  function detailsTable(rows) {
    const lines = rows.slice(0, 12).map((detail) => `
      <tr>
        <td>${escapeHtml(detail.major)}</td>
        <td>${escapeHtml(detail.score || '-')}</td>
        <td>${escapeHtml(detail.rank || '-')}</td>
        <td>${escapeHtml(detail.nature || '-')}</td>
        <td>${escapeHtml(detail.level || '-')}</td>
        <td>${escapeHtml(detail.city || '-')}</td>
      </tr>
    `).join('');
    return `
      <table class="jixian-detail-table">
        <thead><tr><th>专业</th><th>分数</th><th>位次</th><th>性质</th><th>层次</th><th>地区</th></tr></thead>
        <tbody>${lines}</tbody>
      </table>
    `;
  }

  function schoolCard(school) {
    const majors = new Set(school.details.map((item) => item.major).filter(Boolean));
    const chips = [
      school.minScore ? `${school.minScore}分` : '',
      school.minRank ? `${school.minRank}位` : '',
      majors.size ? `${majors.size}个专业` : '',
      school.province || '',
    ].filter(Boolean);

    return `
      <details class="jixian-school-card">
        <summary>
          <span class="jixian-school-name">${escapeHtml(school.name)}</span>
          <span class="jixian-school-meta">${chips.map((chip) => `<span>${escapeHtml(chip)}</span>`).join('')}</span>
        </summary>
        ${detailsTable(school.details)}
      </details>
    `;
  }

  function schoolList(map) {
    const schools = [...map.values()];
    if (!schools.length) return '<div class="jixian-empty-cell">暂无推荐</div>';
    return `<div class="jixian-school-list">${schools.map(schoolCard).join('')}</div>`;
  }

  function renderBoard() {
    const rows = currentResults();
    const grid = groupRows(rows);
    const total = (tier) => grid[tier.key].local.size + grid[tier.key].outside.size;

    return `
      <div class="jixian-board-panel">
        <div class="jixian-board-heading">
          <h2>推荐报考学校</h2>
          <div class="jixian-board-actions">
            <button type="button" data-jixian-close>详细数据</button>
          </div>
        </div>
        <div class="jixian-board-grid">
          <div class="jixian-board-head">
            <div>层次</div>
            <div>省内高校</div>
            <div>省外高校</div>
          </div>
          ${tiers.map((tier) => `
            <div class="jixian-board-row ${tier.className}">
              <div class="jixian-tier-cell">
                <div class="jixian-tier-name">${tier.label}</div>
                <div class="jixian-tier-count">(${total(tier)})</div>
              </div>
              <div class="jixian-school-cell">${schoolList(grid[tier.key].local)}</div>
              <div class="jixian-school-cell">${schoolList(grid[tier.key].outside)}</div>
            </div>
          `).join('')}
        </div>
        <p class="jixian-board-note">点击学校名称可展开专业、分数、位次等明细；关闭后仍保留原详细表格。</p>
      </div>
    `;
  }

  function openBoard() {
    if (!currentResults().length) return;
    if (!state.modal) {
      state.modal = document.createElement('div');
      state.modal.className = 'jixian-board-mask';
      document.body.appendChild(state.modal);
    }
    state.modal.innerHTML = renderBoard();
    state.modal.querySelector('[data-jixian-close]').addEventListener('click', closeBoard);
  }

  function closeBoard() {
    state.modal?.remove();
    state.modal = null;
  }

  function ensureButton() {
    const rows = currentResults();
    if (!rows.length || location.pathname === '/login') {
      state.button?.remove();
      state.button = null;
      closeBoard();
      return;
    }
    if (!state.button) {
      state.button = document.createElement('button');
      state.button.className = 'jixian-board-button';
      state.button.type = 'button';
      state.button.textContent = '推荐版';
      state.button.addEventListener('click', openBoard);
      document.body.appendChild(state.button);
    }

    const signature = JSON.stringify(rows).slice(0, 1200) + rows.length;
    if (signature !== state.lastSignature) {
      state.lastSignature = signature;
      openBoard();
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeBoard();
  });
  window.setInterval(ensureButton, 900);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureButton);
  } else {
    ensureButton();
  }
})();
