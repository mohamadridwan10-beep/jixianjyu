const fs = require('fs');
const path = require('path');

const cacheName = 'fujian-snapshot.json';
const defaultLimits = { 大冲: 2, 小冲: 2, 稍稳: 3, 大稳: 3, 小保: 2, 大保: 1 };

function normalize(value) {
  return String(value || '').trim().toLowerCase();
}

function numberValue(value) {
  const number = Number(String(value || '').replace(/[^\d.]/g, ''));
  return Number.isFinite(number) ? number : 0;
}

function tierByScore(rowScore, userScore) {
  const diff = rowScore - userScore;
  if (diff > 20) return '大冲';
  if (diff > 10) return '小冲';
  if (diff >= -5) return '稍稳';
  if (diff >= -15) return '大稳';
  if (diff >= -30) return '小保';
  return '大保';
}

function splitKeywords(value) {
  return String(value || '')
    .split(/[，,、；;\s]+/)
    .map((item) => normalize(item))
    .filter(Boolean);
}

function createUpstreamCache(publicDir) {
  const filePath = path.join(publicDir, 'imported-data', 'upstream', cacheName);
  let cached = null;

  function load() {
    if (cached) return cached;
    try {
      cached = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    } catch {
      cached = { items: [], scoreRanks: {}, majors: [], institutions: [] };
    }
    return cached;
  }

  function hasItems() {
    return load().items.length > 0;
  }

  function batches() {
    return load().batches || [];
  }

  function scoreRank(params) {
    const data = load();
    const category = params.category || '物理';
    const score = String(Number(params.score) || 0);
    const categoryRanks = data.scoreRanks?.[category] || {};
    const exact = categoryRanks[score];
    if (exact) return { ...exact, available: true };
    const scores = Object.keys(categoryRanks).map(Number).filter(Number.isFinite);
    if (!scores.length) return null;
    const nearest = scores.sort((a, b) => Math.abs(a - Number(score)) - Math.abs(b - Number(score)))[0];
    return { ...categoryRanks[String(nearest)], score: Number(score), nearest_score: nearest, available: true };
  }

  function majorSuggestions(keyword) {
    const key = normalize(keyword);
    return load().majors
      .filter((name) => !key || normalize(name).includes(key))
      .slice(0, 30);
  }

  function schoolSuggestions(keyword) {
    const key = normalize(keyword);
    return load().institutions
      .filter((item) => !key || normalize(item.name).includes(key))
      .slice(0, 40);
  }

  function recommend(body) {
    const data = load();
    if (!data.items?.length) return null;
    const sourceProvince = normalize(body.province);
    const category = normalize(body.category);
    const batch = normalize(body.batch);
    const provinceFilter = splitKeywords(body.universityProvince);
    const majorKeys = splitKeywords(body.major);
    const schoolKey = normalize(body.university);
    const userScore = Number(body.score) || 0;
    const userRank = Number(body.rank) || 0;

    const rows = data.items
      .filter((row) => {
        if (sourceProvince && !['35', normalize(row.生源地), normalize(data.provinceName)].includes(sourceProvince)) return false;
        if (category && normalize(row.科类) !== category) return false;
        if (batch && normalize(row.批次) !== batch) return false;
        if (provinceFilter.length && !provinceFilter.includes(normalize(row.所在省))) return false;
        if (schoolKey && !normalize(row.院校名称).includes(schoolKey)) return false;
        if (majorKeys.length) {
          const majorText = normalize(`${row.专业名称 || ''} ${row.专业全称 || ''} ${row.专业类 || ''}`);
          if (!majorKeys.every((key) => majorText.includes(key))) return false;
        }
        return true;
      })
      .map((row) => {
        const score = numberValue(row.最低分1);
        const rank = numberValue(row.最低位次1);
        const distance = userRank && rank ? Math.abs(rank - userRank) : Math.abs(score - userScore);
        return { row, score, rank, distance };
      })
      .sort((a, b) => a.distance - b.distance);

    const used = {};
    const limits = body.tier_limits || defaultLimits;
    const items = [];
    for (const item of rows) {
      const tier = userScore && item.score ? tierByScore(item.score, userScore) : item.row.梯度 || '稳';
      const limit = Number(limits[tier] ?? defaultLimits[tier] ?? 3);
      if ((used[tier] || 0) >= limit) continue;
      used[tier] = (used[tier] || 0) + 1;
      items.push({ ...item.row, 梯度: tier });
      if (items.length >= 120) break;
    }
    return { items, year_map: data.year_map || { 1: 2025, 2: 2024, 3: 2023 }, source: 'upstream-cache' };
  }

  return { batches, hasItems, majorSuggestions, recommend, schoolSuggestions, scoreRank };
}

module.exports = { createUpstreamCache };
