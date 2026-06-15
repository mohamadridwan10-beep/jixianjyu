const fs = require('fs');
const path = require('path');
const { createUpstreamCache } = require('./upstream-cache');

const provinces = ['福建', '北京', '天津', '河北', '山西', '内蒙古', '辽宁', '吉林', '黑龙江', '上海', '江苏', '浙江', '安徽', '江西', '山东', '河南', '湖北', '湖南', '广东', '广西', '海南', '重庆', '四川', '贵州', '云南', '西藏', '陕西', '甘肃', '青海', '宁夏', '新疆'];
const provinceCodes = { 35: '福建' };

function normalizeText(value) {
  return String(value || '').trim().toLowerCase();
}

function scoreNumber(value) {
  const score = Number(String(value || '').replace(/[^\d.]/g, ''));
  return Number.isFinite(score) ? score : 0;
}

function pickValue(row, keys) {
  for (const key of keys) {
    const value = row[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') return value;
  }
  return '';
}

function createDataService(publicDir) {
  const provinceDir = path.join(publicDir, 'imported-data', 'province');
  const majorsFile = path.join(publicDir, 'imported-data', 'majors.json');
  const upstreamCache = createUpstreamCache(publicDir);
  let admissionRows = null;
  let majorRows = null;

  function loadRows() {
    if (admissionRows) return admissionRows;
    if (!fs.existsSync(provinceDir)) return (admissionRows = []);
    admissionRows = fs
      .readdirSync(provinceDir)
      .filter((name) => name.endsWith('.json'))
      .flatMap((name) => {
        try {
          const rows = JSON.parse(fs.readFileSync(path.join(provinceDir, name), 'utf8'));
          return Array.isArray(rows) ? rows : [];
        } catch {
          return [];
        }
      });
    return admissionRows;
  }

  function loadMajors() {
    if (majorRows) return majorRows;
    try {
      const payload = JSON.parse(fs.readFileSync(majorsFile, 'utf8'));
      majorRows = Array.isArray(payload) ? payload : payload.majors || [];
    } catch {
      majorRows = [];
    }
    return majorRows;
  }

  function schoolName(row) {
    return row.学校 || row.院校名称 || row.university || '';
  }

  function summarize(rows) {
    const sourceProvinces = new Set();
    const subjects = new Set();
    let minScore = Infinity;
    let maxScore = 0;

    for (const row of rows) {
      if (row.生源地) sourceProvinces.add(row.生源地);
      if (row.选科) subjects.add(row.选科);
      const score = scoreNumber(row.最低分);
      if (score) {
        minScore = Math.min(minScore, score);
        maxScore = Math.max(maxScore, score);
      }
    }

    return {
      sourceProvinceCount: sourceProvinces.size,
      subjects: [...subjects].sort(),
      minScore: Number.isFinite(minScore) ? minScore : null,
      maxScore: maxScore || null,
    };
  }

  function findRows(params) {
    const keyword = normalizeText(params.keyword);
    const sourceProvince = normalizeText(provinceCodes[params.sourceProvince] || params.sourceProvince);
    const subject = normalizeText(params.subject);

    return loadRows()
      .filter((row) => {
        if (keyword && !normalizeText(schoolName(row)).includes(keyword)) return false;
        if (sourceProvince && normalizeText(row.生源地) !== sourceProvince) return false;
        if (subject && normalizeText(row.选科) !== subject) return false;
        return true;
      })
      .sort((a, b) => {
        const provinceDiff = provinces.indexOf(a.生源地) - provinces.indexOf(b.生源地);
        return provinceDiff || scoreNumber(b.最低分) - scoreNumber(a.最低分);
      });
  }

  function schoolSuggestions(keyword) {
    const key = normalizeText(keyword);
    const matched = new Set(upstreamCache.schoolSuggestions(keyword).map((item) => item.name));
    for (const row of loadRows()) {
      const school = schoolName(row);
      if (school && (!key || normalizeText(school).includes(key))) matched.add(school);
      if (matched.size >= 40) break;
    }
    return [...matched];
  }

  function majorSuggestions(keyword) {
    const key = normalizeText(keyword);
    const online = upstreamCache.majorSuggestions(keyword);
    const local = loadMajors()
      .filter((major) => {
        const name = normalizeText(major.name);
        const category = normalizeText(major.category);
        return !key || name.includes(key) || category.includes(key);
      })
      .map((major) => major.name);
    return [...new Set([...online, ...local])].slice(0, 30);
  }

  function gradient(rowScore, userScore) {
    const diff = rowScore - userScore;
    if (diff > 20) return '大冲';
    if (diff > 10) return '小冲';
    if (diff >= -5) return '稍稳';
    if (diff >= -15) return '大稳';
    if (diff >= -30) return '小保';
    return '大保';
  }

  function recommend(body) {
    const cached = upstreamCache.recommend(body);
    if (cached?.items?.length) return cached;
    const userScore = Number(body.score) || 0;
    const subject = body.category || '';
    const universityProvince = normalizeText(body.universityProvince);
    const sourceProvince = body.province || '福建';
    const schoolKeyword = body.university || '';
    const tierLimits = body.tier_limits || {};
    const defaultLimits = { 大冲: 2, 小冲: 2, 稍稳: 3, 大稳: 3, 小保: 2, 大保: 1 };
    const used = {};

    const rows = findRows({
      keyword: schoolKeyword,
      sourceProvince,
      subject,
    })
      .filter((row) => {
        if (!universityProvince) return true;
        return normalizeText(row.省份) === universityProvince;
      })
      .map((row) => ({ row, score: scoreNumber(row.最低分) }))
      .filter((item) => !userScore || item.score)
      .sort((a, b) => Math.abs(a.score - userScore) - Math.abs(b.score - userScore));

    const items = [];
    for (const item of rows) {
      const tier = userScore ? gradient(item.score, userScore) : '稳';
      const limit = Number(tierLimits[tier] ?? defaultLimits[tier] ?? 3);
      if ((used[tier] || 0) >= limit) continue;
      used[tier] = (used[tier] || 0) + 1;
      const subjectText = item.row.选科 ? `本地院校分数线（${item.row.选科}）` : '本地院校分数线';
      const rankText =
        pickValue(item.row, ['最低位次1', '最低位次', '24位次', '位次', 'rank']) || '-';
      items.push({
        梯度: tier,
        院校名称: schoolName(item.row),
        专业名称: pickValue(item.row, ['专业名称', '专业全称', '专业', 'major']) || subjectText,
        最低分1: item.row.最低分 || '',
        最低位次1: rankText,
        公私性质: item.row.办学性质 || '',
        专业层次: '',
        城市: item.row.省份 || '',
        生源地: item.row.生源地 || '',
        所在省: item.row.省份 || '',
        选科要求: item.row.选科 || '',
        专业备注: '离线数据包暂无专业录取明细，线上模式会显示原后台完整专业数据。',
        院校备注: rankText === '-' ? '离线数据包暂无真实位次，线上模式会显示原后台位次。' : '',
      });
      if (items.length >= 80) break;
    }

    return { items, year_map: { 1: '2025' }, source: 'local-data' };
  }

  function scoreRank(params) {
    const cached = upstreamCache.scoreRank(params || {});
    if (cached) return cached;
    return {
      rank: null,
      available: false,
      message: '离线数据包暂无一分一段位次表，请手动输入位次或使用线上模式。',
    };
  }

  function batches() {
    const cached = upstreamCache.batches();
    return cached.length ? cached : ['本科批', '高职专科批'];
  }

  return { batches, findRows, summarize, recommend, schoolSuggestions, majorSuggestions, scoreRank };
}

function createLocalApiHandler({ publicDir, sendJson }) {
  const data = createDataService(publicDir);

  return function handleLocalApi(req, res) {
    if (req.method !== 'GET') {
      sendJson(res, 405, { code: 405, message: 'Method Not Allowed' });
      return;
    }

    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/api/local/institutions') {
      const items = data.schoolSuggestions(url.searchParams.get('keyword'));
      sendJson(res, 200, { code: 0, data: { items } });
      return;
    }
    if (url.pathname === '/api/local/institution-records') {
      const rows = data.findRows({
        keyword: url.searchParams.get('keyword'),
        sourceProvince: url.searchParams.get('sourceProvince'),
        subject: url.searchParams.get('subject'),
      });
      const limit = Math.min(Number(url.searchParams.get('limit')) || 1000, 5000);
      sendJson(res, 200, {
        code: 0,
        data: {
          total: rows.length,
          returned: Math.min(rows.length, limit),
          summary: data.summarize(rows),
          items: rows.slice(0, limit),
        },
      });
      return;
    }

    sendJson(res, 404, { code: 404, message: 'Local API not found' });
  };
}

function createOfflineConsultantHandler({ publicDir, sendJson, readBody, localUsername }) {
  const data = createDataService(publicDir);
  const profile = {
    id: 'local-consultant',
    username: localUsername,
    nickname: '集贤教育顾问',
    provinces: [
      {
        province_code: '35',
        province_name: '福建',
        exam_mode: '3+1+2',
        selectable_subjects: ['物理', '历史', '化学', '生物', '政治', '地理'],
      },
    ],
    mode: 'local-offline',
  };

  return async function handleOfflineConsultantApi(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/api/v1/consultant/profile') {
      sendJson(res, 200, { code: 0, data: profile });
      return;
    }
    if (url.pathname === '/api/v1/consultant/system-config') {
      sendJson(res, 200, { code: 0, data: { enable_live_access: true } });
      return;
    }
    if (url.pathname === '/api/v1/consultant/batches') {
      sendJson(res, 200, { code: 0, data: data.batches() });
      return;
    }
    if (url.pathname === '/api/v1/consultant/score-rank') {
      sendJson(res, 200, {
        code: 0,
        data: data.scoreRank({
          province: url.searchParams.get('province_code'),
          score: url.searchParams.get('score'),
          category: url.searchParams.get('category'),
        }),
      });
      return;
    }
    if (url.pathname === '/api/v1/consultant/live/majors/search') {
      sendJson(res, 200, { code: 0, data: data.majorSuggestions(url.searchParams.get('keyword')) });
      return;
    }
    if (url.pathname === '/api/v1/consultant/institutions/search') {
      const items = data
        .schoolSuggestions(url.searchParams.get('keyword'))
        .map((name) => ({ name }));
      sendJson(res, 200, { code: 0, data: { items } });
      return;
    }
    if (url.pathname === '/api/v1/consultant/live/recommend') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      sendJson(res, 200, { code: 0, data: data.recommend(body) });
      return;
    }

    sendJson(res, 503, {
      code: 503,
      message: '本地数据包暂不支持该接口，请使用院校全量或主查询。',
    });
  };
}

module.exports = { createLocalApiHandler, createOfflineConsultantHandler };
