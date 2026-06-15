const fs = require('fs');
const path = require('path');

const base = process.env.UPSTREAM || 'http://203.2.114.232:47278';
const username = process.env.UPSTREAM_USERNAME;
const password = process.env.UPSTREAM_PASSWORD;
const provinceCode = process.env.SYNC_PROVINCE_CODE || '35';
const provinceName = process.env.SYNC_PROVINCE_NAME || '福建';
const categories = (process.env.SYNC_CATEGORIES || '物理,历史').split(',').map((item) => item.trim()).filter(Boolean);
const scoreMin = Number(process.env.SYNC_SCORE_MIN || 180);
const scoreMax = Number(process.env.SYNC_SCORE_MAX || 700);
const recommendStep = Number(process.env.SYNC_RECOMMEND_STEP || 10);
const universityProvinces = (process.env.SYNC_UNIVERSITY_PROVINCES || '*')
  .split(',')
  .map((item) => (item.trim() === '*' || item.trim().toUpperCase() === 'ALL' ? '' : item.trim()));
const requestedBatches = (process.env.SYNC_BATCHES || '')
  .split(',')
  .map((item) => (item.trim() === '全部' || item.trim().toUpperCase() === 'ALL' ? '' : item.trim()))
  .filter((item, index, array) => index === array.indexOf(item));

if (!username || !password) {
  console.error('Missing UPSTREAM_USERNAME or UPSTREAM_PASSWORD.');
  process.exit(1);
}

async function api(pathname, options = {}) {
  const response = await fetch(`${base}${pathname}`, options);
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload || (payload.code !== 0 && payload.code !== undefined)) {
    throw new Error(payload?.message || `Request failed: ${pathname}`);
  }
  return payload.data !== undefined ? payload.data : payload;
}

async function login() {
  const data = await api('/api/v1/consultant/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (!data.token) throw new Error('Login response missing token.');
  return data.token;
}

function query(params) {
  return new URLSearchParams(params).toString();
}

function itemKey(item) {
  return item.id || `${item.院校代码}-${item.专业组代码}-${item.专业代码}-${item.科类}-${item.批次}`;
}

function dedupeById(items) {
  const map = new Map();
  for (const item of items) {
    const key = itemKey(item);
    if (!map.has(key)) map.set(key, item);
  }
  return [...map.values()];
}

async function main() {
  const token = await login();
  const auth = { Authorization: `Bearer ${token}` };
  const jsonHeaders = { ...auth, 'Content-Type': 'application/json' };
  const scoreRanks = {};
  const allBatches = new Set();
  const itemsById = new Map();
  const majors = new Set();
  const institutions = new Map();

  for (const keyword of ['', '计算机', '医学', '教育', '工程', '财经', '护理', '电气', '软件']) {
    const result = await api(`/api/v1/consultant/live/majors/search?${query({ keyword })}`, { headers: auth });
    for (const name of Array.isArray(result) ? result : []) majors.add(name);
  }

  for (const keyword of ['', '大学', '学院', '职业', '厦门', '福州', '泉州', '福建']) {
    const result = await api(`/api/v1/consultant/institutions/search?${query({ keyword })}`, { headers: auth });
    for (const item of result.items || []) institutions.set(item.code || item.name, item);
  }

  for (const category of categories) {
    const batches = await api(`/api/v1/consultant/batches?${query({ province_code: provinceCode, category })}`, { headers: auth });
    for (const batch of batches) allBatches.add(batch);
    scoreRanks[category] = {};

    for (let score = scoreMin; score <= scoreMax; score += 1) {
      try {
        const data = await api(`/api/v1/consultant/score-rank?${query({ province_code: provinceCode, score, category, year: 2025 })}`, { headers: auth });
        if (data?.rank) scoreRanks[category][score] = data;
      } catch {}
    }

    const syncBatches = requestedBatches.length ? requestedBatches : ['', '本科批', '高职专科批'];
    for (const batch of syncBatches) {
      for (const universityProvince of universityProvinces) {
        for (let score = scoreMin; score <= scoreMax; score += recommendStep) {
          const rank = scoreRanks[category][score]?.rank || 0;
          if (!rank) continue;
          const tier_limits = { 大冲: 500, 小冲: 500, 稍稳: 500, 大稳: 500, 小保: 500, 大保: 500 };
          const body = {
            province: provinceCode,
            category,
            subjects: '',
            score,
            rank,
            batch,
            major: '',
            university: '',
            universityProvince,
            chong_limit: 1000,
            wen_limit: 1000,
            bao_limit: 1000,
            tier_limits,
          };
          const data = await api('/api/v1/consultant/live/recommend', {
            method: 'POST',
            headers: jsonHeaders,
            body: JSON.stringify(body),
          });
          for (const item of data.items || []) {
            const key = itemKey(item);
            if (!itemsById.has(key)) itemsById.set(key, item);
          }
          const area = universityProvince || '全国';
          process.stdout.write(`\\r${category} ${batch || '全部批次'} ${area} ${score}/${scoreMax} records=${itemsById.size}`);
        }
      }
    }
    process.stdout.write('\\n');
  }

  const output = {
    syncedAt: new Date().toISOString(),
    source: base,
    provinceCode,
    provinceName,
    categories,
    batches: [...allBatches],
    year_map: { 1: 2025, 2: 2024, 3: 2023 },
    majors: [...majors].sort(),
    institutions: [...institutions.values()].sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-CN')),
    scoreRanks,
    items: dedupeById([...itemsById.values()]),
  };

  const dir = path.join(__dirname, '..', 'public', 'imported-data', 'upstream');
  fs.mkdirSync(dir, { recursive: true });
  const target = path.join(dir, 'fujian-snapshot.json');
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(output));
  fs.renameSync(tmp, target);
  console.log(`\\nSaved ${output.items.length} recommendation records to ${target}`);
}

main().catch((error) => {
  console.error(`Sync failed: ${error.message}`);
  process.exit(1);
});
