/** energy-fee-card：国家电网 / 杭州天然气 通用能源费用卡片
 *  结构：常量与工具 → 数据源 → 视图组件 → 样式 → 卡片 */

/* ========== 常量与工具 ========== */
// 统一色板（中等明度，深浅色主题都清晰）：低 → 高 = 蓝、青、琥珀、珊瑚
const C = { blue: 'var(--efc-blue)', teal: 'var(--efc-teal)', amber: 'var(--efc-amber)', coral: 'var(--efc-coral)' };
const PV = [['t','尖',C.coral],['p','峰',C.amber],['n','平',C.teal],['v','谷',C.blue]];
const TIER_COLORS = [C.teal, C.amber, C.coral];
const KINDS = {
  electricity: { title: '电费', unit: 'kWh', icon: 'mdi:lightning-bolt', color: C.blue },
  gas: { title: '燃气费', unit: 'm³', icon: 'mdi:fire', color: 'var(--efc-wine)' },
};
const num = v => Number(v) || 0;
const f = (v, d = 1) => v == null ? '—' : num(v).toFixed(d);
const money = v => v == null ? '未出账' : '¥' + f(v, 2);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const addM = (m, k) => ymd(new Date(+m.slice(0,4), +m.slice(5,7)-1+k, 1)).slice(0,7);
const sum = list => list.reduce((a, x) => {
  for (const k of ['use','cost','t','p','n','v']) a[k] += x[k] || 0;
  return a;
}, { use:0, cost:0, t:0, p:0, n:0, v:0 });
const inPrefix = (map, prefix) => Object.keys(map).filter(k => k.startsWith(prefix)).map(k => map[k]);

/* ========== 数据源：统一输出 { days, months, tier, est } ========== */
function electricityData(state) {
  const a = state?.attributes;
  if (!a?.daylist) throw new Error('实体不存在，或没有 daylist 属性');
  const rec = (o, pre) => ({ use: num(o[pre+'EleNum']), cost: num(o[pre+'EleCost']),
    t: num(o[pre+'TPq']), p: num(o[pre+'PPq']), n: num(o[pre+'NPq']), v: num(o[pre+'VPq']) });
  const days = {}, months = {}, std = a['计费标准'] || {};
  for (const d of a.daylist) {
    if (d.dayEleNum == null || d.dayEleNum === '') continue;
    const k = String(d.day).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
    days[k] = rec(d, 'day');
    if (d.dayEleCost == null) days[k].cost = null;
  }
  for (const m of a.monthlist || []) months[String(m.month).replace(/^(\d{4})(\d\d)$/, '$1-$2')] = rec(m, 'month');
  for (const m of new Set(Object.keys(days).map(k => k.slice(0,7)))) months[m] ||= sum(inPrefix(days, m));
  const scope = String(std['计费标准'] || '').startsWith('月') ? '月' : '年';
  const level = std[`当前${scope}阶梯档`];
  const tier = level ? { level, scope, used: num(std[`${scope}阶梯累计用电量`]),
    limits: [num(std[`${scope}阶梯第2档起始电量`]), num(std[`${scope}阶梯第3档起始电量`])] } : null;
  return { days, months, tier, est: new Set() };
}

async function gasData(hass, entities, account) {
  const ids = await hass.callWS({ type: 'recorder/list_statistic_ids' });
  const user = account || ids.map(x => x.statistic_id).find(x => x.startsWith('hangzhou_ranqi:usage_'))?.split('usage_')[1];
  if (!user) throw new Error('没有找到燃气统计数据');
  const [u, c] = [`hangzhou_ranqi:usage_${user}`, `hangzhou_ranqi:cost_${user}`];
  const start = new Date(); start.setFullYear(start.getFullYear() - 3);
  const r = await hass.callWS({ type: 'recorder/statistics_during_period',
    start_time: start.toISOString(), statistic_ids: [u, c], period: 'day', types: ['change'] });
  const days = {}, months = {}, est = new Set();
  for (const x of r[u] || []) days[ymd(new Date(x.start))] = { use: num(x.change), cost: 0 };
  for (const x of r[c] || []) { const d = days[ymd(new Date(x.start))]; if (d) d.cost = num(x.change); }

  // 历史月份：账单按抄表区间天数分摊
  const bills = [...(entities.last_bill_amount?.attributes.bills || [])].sort((a, b) => a.read_date.localeCompare(b.read_date));
  for (let i = 1; i < bills.length; i++) {
    const from = +new Date(bills[i-1].read_date), n = Math.round((new Date(bills[i].read_date) - from) / 864e5);
    for (let j = 1; j <= n; j++) {
      const m = new Date(from + j*864e5).toISOString().slice(0,7);
      months[m] ||= { use: 0, cost: 0 };
      months[m].use += bills[i].usage / n; months[m].cost += bills[i].amount / n;
      est.add(m);
    }
  }
  // 有完整每日数据的月份以每日数据为准
  const first = Object.keys(days).sort()[0], now = ymd(new Date()).slice(0,7);
  for (const m of new Set(Object.keys(days).map(k => k.slice(0,7)))) {
    if (first <= m+'-01' || m === now || !months[m]) { months[m] = sum(inPrefix(days, m)); est.delete(m); }
  }
  const level = num(entities.price?.attributes.tier);
  const tier = level ? { level: `第${level}档`, scope: '年', used: num(entities.tier_used?.state),
    limits: [276, 1280], price: entities.price.state } : null;
  return { days, months, tier, est };
}

/* ========== 视图组件 ========== */
const parts = x => PV.filter(([k]) => x?.[k] > 0).map(([k,,c]) => `<i style="flex:${x[k]};background:${c}"></i>`).join('');
const legend = x => {
  const total = PV.reduce((a, [k]) => a + (x?.[k] || 0), 0);
  return PV.filter(([k]) => x?.[k] > 0)
    .map(([k,n,c]) => `<span class="dot" style="--c:${c}">${n} ${f(x[k],0)} · ${f(x[k]/total*100,0)}%</span>`).join('');
};
const seg = (list, on, action) => `<div class="seg">${list.map(([v,t]) =>
  `<button class="${String(on) === String(v) ? 'on' : ''}" data-a="${action}" data-v="${v}">${t}</button>`).join('')}</div>`;
const chip = (now, old, label) => {
  if (!old?.use) return '';
  const p = (now - old.use) / old.use * 100;
  return `<span class="chip">${label} <b class="${p > 0 ? 'up' : 'down'}">${p > 0 ? '+' : '−'}${f(Math.abs(p),0)}%</b></span>`;
};

/** 线性阶梯条：三档三色，最高档无上限 */
function tierBar({ level, used, limits: [a, b], price }, unit) {
  const head = right => `<div class="row"><span>${level}${price ? ` <span class="sub">${price} 元/${unit}</span>` : ''}</span><span class="sub">${right}</span></div>`;
  if (!(a > 0 && b > a)) return `<div class="item">${head(`已用 ${f(used,0)} ${unit}`)}</div>`;
  const max = Math.max(b * 1.15, used * 1.05), pos = v => v / max * 100;
  const i = used >= b ? 2 : used >= a ? 1 : 0;
  const right = i === 2 ? `已超出最高档 ${f(used-b,0)} ${unit}` : `距下一档 ${f([a,b][i]-used,0)} ${unit}`;
  const zones = [[0,a],[a,b],[b,max]].map(([s,e], k) => `<span style="width:${pos(e-s)}%;--c:${TIER_COLORS[k]}">
    <i style="width:${Math.max(0, Math.min(1, (used-s)/(e-s)))*100}%"></i></span>`).join('');
  return `<div class="item">${head(right)}
    <div class="tier"><em style="left:clamp(24px,${pos(used)}%,100% - 24px)">${f(used,0)}</em><div class="zones">${zones}</div>
    <b class="pin" style="left:${pos(used)}%"></b>
    ${[a,b].map(v => `<small style="left:${pos(v)}%">${v}</small>`).join('')}<small class="zero">0</small></div></div>`;
}

/** 单调三次插值：平滑但不会画出数据里没有的起伏 */
function smoothPath(pts) {
  if (pts.length < 2) return '';
  const s = pts.slice(1).map((p, i) => (p[1]-pts[i][1]) / (p[0]-pts[i][0]));
  const m = pts.map((_, i) => i === 0 ? s[0] : i === pts.length-1 ? s[i-1]
    : s[i-1]*s[i] <= 0 ? 0 : 2*s[i-1]*s[i]/(s[i-1]+s[i]));
  return pts.slice(1).reduce((d, [x,y], i) => {
    const [px,py] = pts[i], h = (x-px)/3;
    return `${d}C${px+h},${py+m[i]*h} ${x-h},${y-m[i+1]*h} ${x},${y}`;
  }, `M${pts[0]}`);
}

/** 往年曲线 + 散点；缺数据处断开 */
function overlay(series, count, max) {
  return series.map((s, k) => {
    const segments = [[]];
    s.values.forEach((v, i) => v == null ? segments.push([]) : segments.at(-1).push([(i+.5)/count*100, 100-v/max*100]));
    return `<svg class="y${k}" viewBox="0 0 100 100" preserveAspectRatio="none">${segments.map(p => `<path d="${smoothPath(p)}"/>`).join('')}</svg>
      ${segments.flat().map(([x,y]) => `<u class="y${k}" style="left:${x}%;top:${y}%"></u>`).join('')}`;
  }).join('');
}

/* ========== 样式 ========== */
const CSS = `
ha-card{--efc-blue:#4c8dea;--efc-teal:#2fb3a1;--efc-amber:#eda73a;--efc-coral:#e9686b;--efc-wine:#b0445c;
  --efc-ref:color-mix(in srgb,var(--secondary-text-color) 55%,transparent);padding:16px;color:var(--primary-text-color);height:100%;box-sizing:border-box}
button{font:inherit;color:inherit;background:none;border:0;padding:0;cursor:pointer}
button:disabled{opacity:.3;cursor:default}
button:focus-visible{outline:2px solid var(--primary-color);outline-offset:1px}
.head{display:flex;align-items:center;gap:12px;margin-bottom:12px}
.icon{display:grid;place-items:center;width:40px;height:40px;border-radius:50%;color:var(--accent);background:color-mix(in srgb,var(--accent) 18%,transparent)}
.title{font-weight:500}.sub,.legend,.chip{font-size:12px;color:var(--secondary-text-color)}
.seg{display:flex;gap:2px;padding:3px;margin-top:8px;border-radius:12px;background:var(--secondary-background-color)}
.seg button{flex:1;padding:6px;border-radius:9px;font-size:13px;color:var(--secondary-text-color)}
.seg .on{background:var(--card-background-color);color:var(--primary-text-color);font-weight:500}
.hero{display:flex;align-items:baseline;gap:8px;width:100%;margin-top:16px}.big{font-size:32px}
.chips{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 4px}
.chip{padding:3px 10px;border-radius:12px;background:var(--secondary-background-color)}
.up{color:var(--efc-coral)}.down{color:var(--efc-teal)}
.item{border-top:1px solid var(--divider-color);padding-top:12px;margin-top:12px}
.row{display:flex;justify-content:space-between;align-items:center;gap:8px}
.bar{display:flex;gap:2px;height:6px;border-radius:3px;overflow:hidden;margin:8px 0 6px}
.tier{position:relative;padding:18px 0 16px}
.tier em{position:absolute;top:0;transform:translateX(-50%);font-size:12px;font-style:normal;font-weight:500}
.zones{display:flex;height:8px;border-radius:4px;overflow:hidden}
.zones span{background:color-mix(in srgb,var(--c) 22%,transparent)}.zones i{display:block;height:100%;background:var(--c)}
.pin{position:absolute;top:15px;width:3px;height:14px;margin-left:-1.5px;border-radius:2px;background:var(--primary-text-color)}
.tier small{position:absolute;bottom:0;transform:translateX(-50%);font-size:11px;color:var(--secondary-text-color)}
.tier .zero{left:0;transform:none}
.legend{display:flex;flex-wrap:wrap;gap:4px 12px}
.dot::before{content:'';display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:4px;background:var(--c)}
.nav{width:32px;height:32px;border-radius:50%;font-size:20px}.nav:hover,.month:hover{background:var(--secondary-background-color)}
.month{padding:4px 12px;border-radius:16px;font-weight:500}
.cal,.picker{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;text-align:center;margin:12px 0 8px}
.picker{grid-template-columns:repeat(4,1fr)}.picker button{height:44px;border-radius:10px;background:var(--secondary-background-color)}
.picker .on{background:var(--accent);color:var(--text-primary-color,#fff)}
.day{height:40px;border-radius:8px;font-size:10px;color:var(--secondary-text-color);background:color-mix(in srgb,var(--accent) var(--a),transparent)}
.day b{display:block;font-size:12px;font-weight:500;color:var(--primary-text-color);overflow:hidden}
.day.on{box-shadow:inset 0 0 0 2px var(--accent)}
.readout{min-height:58px;margin-top:12px}
.chart{position:relative;display:flex;height:140px;margin:16px 0 6px;border-top:1px dashed var(--divider-color);border-bottom:1px solid var(--divider-color)}
.max{position:absolute;right:0;top:-16px;font-size:11px;color:var(--secondary-text-color)}
.col{flex:1;min-width:0;display:flex;align-items:flex-end;justify-content:center}
.col.on{background:var(--secondary-background-color)}
.col span{width:70%;max-width:16px;display:flex;flex-direction:column-reverse;border-radius:3px 3px 0 0;overflow:hidden}
svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
path{fill:none;stroke:var(--efc-ref);stroke-width:1.5;stroke-linecap:round;vector-effect:non-scaling-stroke}
u{position:absolute;width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;background:var(--efc-ref);pointer-events:none}
.y1 path{stroke-dasharray:3 4;opacity:.7}u.y1{opacity:.7}
`;

/* ========== 卡片 ========== */
class EnergyFeeCard extends HTMLElement {
  setConfig(config) {
    const kind = KINDS[config.kind];
    if (!kind) throw new Error('kind 需为 electricity 或 gas');
    if (config.kind === 'electricity' && !config.entity) throw new Error('电费卡片需要 entity');
    Object.assign(this, { c: config, k: kind, tab: 0, mode: 'use', sel: null, picker: null, key: null, data: null,
      cal: ymd(new Date()).slice(0,7) });
    if (!this.shadowRoot) this.setup();
    this.shadowRoot.innerHTML = `<style>${CSS}</style><ha-card style="--accent:${kind.color}"></ha-card>`;
    this.card = this.shadowRoot.querySelector('ha-card');
  }
  getCardSize() { return 7; }
  getGridOptions() { return { columns: 12, min_columns: 9 }; }
  static getStubConfig() { return { kind: 'gas' }; }

  setup() {
    const root = this.attachShadow({ mode: 'open' });
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (b) this.actions[b.dataset.a].call(this, b.dataset.v, b);
    });
    root.addEventListener('pointerover', e => { const b = e.target.closest('.col'); if (b) this.pick(b); });
    let x0 = null;
    root.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
    root.addEventListener('touchend', e => {
      const dx = e.changedTouches[0].clientX - x0;
      if (this.tab === 1 && this.picker == null && Math.abs(dx) > 60) this.actions.cal.call(this, dx > 0 ? -1 : 1);
    });
  }

  actions = {
    tab(v) { this.tab = +v; this.sel = this.picker = null; this.render(); },
    mode(v) { this.mode = v; this.render(); },
    cal(v) { this.cal = addM(this.cal, +v); this.sel = this.picker = null; this.render(); },
    picker() { this.picker = this.picker == null ? +this.cal.slice(0,4) : null; this.render(); },
    year(v) { this.picker += +v; this.render(); },
    month(v) { this.cal = v; this.sel = this.picker = null; this.render(); },
    sel(v, el) {
      if (el.classList.contains('col')) return this.pick(el);
      this.sel = this.sel === v ? null : v; this.render();
    },
    more() {
      const entityId = this.c.kind === 'gas' ? this.entities.current_reading?.entity_id : this.c.entity;
      this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
    },
  };

  /** 只在实体注册表变化时查找一次燃气实体 */
  findGasEntities(hass) {
    if (this.registry !== hass.entities) {
      this.registry = hass.entities;
      const mine = Object.values(hass.entities).filter(e => e.platform === 'hangzhou_ranqi');
      const device = this.c.device_id || mine[0]?.device_id;
      this.ids = mine.filter(e => e.device_id === device && e.translation_key);
    }
    return Object.fromEntries(this.ids.map(e => [e.translation_key, hass.states[e.entity_id]]));
  }

  set hass(hass) { this._hass = hass; this.load(); }

  async load() {
    const hass = this._hass, gas = this.c.kind === 'gas';
    if (gas) this.entities = this.findGasEntities(hass);
    const watched = gas ? ['data_date','last_bill_amount','tier_used','price'].map(k => this.entities[k]) : [hass.states[this.c.entity]];
    const key = watched.map(s => s?.last_updated).join() + (gas ? Math.floor(Date.now()/36e5) : '');
    if (key === this.key || this.busy) return;
    this.busy = true;
    try {
      this.data = gas ? await gasData(hass, this.entities, this.c.account) : electricityData(watched[0]);
      this.dates = Object.keys(this.data.days).sort();
      this.err = null;
    } catch (e) { this.err = e.message || String(e); }
    this.key = key; this.busy = false; this.render();
  }

  /** 某月 1 日至 last 日合计；数据不全返回 null */
  period(m, last) {
    if (!this.dates.length || this.dates[0] > m+'-01') return null;
    const list = this.dates.filter(k => k.startsWith(m) && +k.slice(8) <= last).map(k => this.data.days[k]);
    return list.length ? sum(list) : null;
  }

  overview() {
    const { months, tier } = this.data, unit = this.k.unit;
    const m = ymd(new Date()).slice(0,7), cur = months[m] || sum([]), latest = this.dates.at(-1);
    const last = latest?.startsWith(m) ? +latest.slice(8) : 0;
    const year = sum(Object.keys(months).filter(k => k.startsWith(m.slice(0,4)) && k <= m).map(k => months[k]));
    const block = (title, x) => `<div class="item"><div class="row"><span>${title}</span><span><span class="sub">${f(x?.use,0)} ${unit}</span>　<b>¥${f(x?.cost,2)}</b></span></div>
      ${parts(x) ? `<div class="bar">${parts(x)}</div><div class="legend">${legend(x)}</div>` : ''}</div>`;
    return `<button class="hero" data-a="more"><span class="sub">${+m.slice(5)}月</span><span class="big">¥${f(cur.cost,2)}</span><span class="sub">${f(cur.use)} ${unit}</span></button>
      <div class="chips">${chip(cur.use, last && this.period(addM(m,-1), last), '较上月同期')}${chip(cur.use, last && this.period(addM(m,-12), last), '较去年同期')}</div>
      ${tier ? tierBar(tier, unit) : ''}${block('上月', months[addM(m,-1)])}${block('本年', year)}`;
  }

  monthPicker() {
    const now = ymd(new Date()).slice(0,7), y = this.picker;
    const has = m => m === now || this.data.months[m] || this.dates.some(d => d.startsWith(m));
    const min = +(Object.keys(this.data.months).sort()[0] || now).slice(0,4);
    return `<div class="row"><button class="nav" data-a="year" data-v="-1" ${y <= min ? 'disabled' : ''} aria-label="上一年">‹</button>
      <button class="month" data-a="picker">${y}年 ▴</button><button class="nav" data-a="year" data-v="1" ${y >= +now.slice(0,4) ? 'disabled' : ''} aria-label="下一年">›</button></div>
      <div class="picker">${Array.from({length:12}, (_, i) => { const m = `${y}-${pad(i+1)}`;
        return `<button class="${m === this.cal ? 'on' : ''}" data-a="month" data-v="${m}" ${has(m) ? '' : 'disabled'}>${i+1}月</button>`; }).join('')}</div>`;
  }

  calendar() {
    if (this.picker != null) return this.monthPicker();
    const [y, mo] = this.cal.split('-').map(Number), unit = this.k.unit;
    const blank = (new Date(y, mo-1, 1).getDay() + 6) % 7;
    const ids = Array.from({length: new Date(y, mo, 0).getDate()}, (_, i) => `${this.cal}-${pad(i+1)}`);
    const max = Math.max(1, ...ids.map(id => this.data.days[id]?.use || 0));
    const total = this.data.months[this.cal], pick = this.data.days[this.sel];
    const cell = (id, i) => {
      const x = this.data.days[id];
      return `<button class="day ${this.sel === id ? 'on' : ''}" data-a="sel" data-v="${id}" style="--a:${x ? Math.round(6 + x.use/max*30) : 0}%">${i+1}<b>${x && (this.mode === 'use' ? f(x.use) : x.cost == null ? '' : f(x.cost))  || ''}</b></button>`;
    };
    return `<div class="row"><button class="nav" data-a="cal" data-v="-1" aria-label="上一月">‹</button><button class="month" data-a="picker">${y}年${mo}月 ▾</button><button class="nav" data-a="cal" data-v="1" aria-label="下一月">›</button></div>
      <div class="cal">${[...'一二三四五六日'].map(d => `<span class="sub">${d}</span>`).join('')}${'<span></span>'.repeat(blank)}${ids.map(cell).join('')}</div>
      <div class="readout">${pick ? `<b>${this.sel.slice(5)}</b>　${f(pick.use,2)} ${unit}　${money(pick.cost)}<div class="legend">${legend(pick)}</div>`
        : `全月 <b>${f(total?.use)}</b> ${unit}　<b>¥${f(total?.cost,2)}</b>${this.data.est.has(this.cal) ? ' <span class="sub">账单分摊</span>' : ''}`}</div>
      ${seg([['use','用量'],['cost','费用']], this.mode, 'mode')}`;
  }

  chart(items, series = []) {
    const unit = this.mode === 'use' ? this.k.unit : '元';
    const max = Math.max(1e-9, ...items.map(x => x.a), ...series.flatMap(s => s.values.map(num)));
    const found = items.findIndex(x => x.id === this.sel), at = found < 0 ? items.length-1 : found;
    this.info = Object.fromEntries(items.map(x => [x.id, x.info]));
    return `<div class="readout">${items[at]?.info || '暂无数据'}</div>
      <div class="chart"><span class="max">${f(max,0)} ${unit}</span>
      ${items.map((x, i) => `<button class="col ${i === at ? 'on' : ''}" data-a="sel" data-v="${x.id}" aria-label="${x.id}">
        <span style="height:${x.a/max*100}%">${x.parts || '<i style="flex:1;background:var(--accent)"></i>'}</span></button>`).join('')}
      ${overlay(series, items.length, max)}</div>
      <div class="row sub"><span>${items[0]?.label || ''}</span><span>${series.map(s => s.name).join('　')}</span><span>${items.at(-1)?.label || ''}</span></div>
      ${seg([['use','用量'],['cost','费用']], this.mode, 'mode')}`;
  }

  month30() {
    return this.chart(this.dates.slice(-30).map(id => {
      const x = this.data.days[id];
      return { id, label: id.slice(5), a: x[this.mode] || 0, parts: this.mode === 'use' ? parts(x) : '',
        info: `<b>${id.slice(5)}</b>　${f(x.use,2)} ${this.k.unit}　${money(x.cost)}<div class="legend">${legend(x)}</div>` };
    }));
  }

  year12() {
    const now = ymd(new Date()).slice(0,7), { months, est } = this.data, unit = this.k.unit;
    const ids = Array.from({length:12}, (_, i) => addM(now, i-11));
    const past = [['━ 去年', -12], ['┅ 前年', -24]]
      .map(([name, off]) => ({ name, off, values: ids.map(id => months[addM(id,off)]?.[this.mode] ?? null) }))
      .filter(s => s.values.some(v => v != null));
    return this.chart(ids.map(id => {
      const x = months[id] || sum([]), o = months[addM(id,-12)], o2 = months[addM(id,-24)];
      const line = (name, y) => y ? `${name} ${f(y.use)} ${unit} ¥${f(y.cost,2)}　` : '';
      return { id, label: id, a: x[this.mode] || 0, parts: this.mode === 'use' ? parts(x) : '',
        info: `<b>${id}</b>　${f(x.use)} ${unit}　¥${f(x.cost,2)} ${id === now ? '' : chip(x.use, o, '同比')}${est.has(id) ? ' <span class="sub">账单分摊</span>' : ''}
          <div class="sub">${line('去年', o)}${line('前年', o2)}</div><div class="legend">${legend(x)}</div>` };
    }), past);
  }

  /** 悬停/点选柱子时只改读数，不重绘整卡 */
  pick(el) {
    const info = this.info?.[el.dataset.v];
    if (!info || this.sel === el.dataset.v) return;
    this.sel = el.dataset.v;
    this.card.querySelector('.col.on')?.classList.remove('on');
    el.classList.add('on');
    this.card.querySelector('.readout').innerHTML = info;
  }

  render() {
    const latest = this.dates?.at(-1);
    const view = [this.overview, this.calendar, this.month30, this.year12][this.tab];
    this.card.innerHTML = `<div class="head"><span class="icon"><ha-icon icon="${this.k.icon}"></ha-icon></span>
        <div><div class="title">${this.c.title || this.k.title}</div><div class="sub">${latest ? '更新至 ' + latest.slice(5) : ''}</div></div></div>
      ${seg([[0,'概览'],[1,'日历'],[2,'30天'],[3,'12个月']], this.tab, 'tab')}
      ${this.err ? `<div class="sub">${this.err}</div>` : !this.data ? '<div class="sub">加载中</div>' : view.call(this)}`;
  }
}
customElements.define('energy-fee-card', EnergyFeeCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'energy-fee-card', name: '能源费用卡片', description: '电费与燃气费通用' });
