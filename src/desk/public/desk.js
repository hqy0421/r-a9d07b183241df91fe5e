const element = id => document.getElementById(id);
const region = element('region');
const version = element('version');
const through = element('through');
const slot = element('slot');
let desk;
let busy = false;

function node(tag, value, className) {
  const result = document.createElement(tag);
  if (value !== undefined) result.textContent = value;
  if (className) result.className = className;
  return result;
}

function options(select, choices, preferred = select.value) {
  select.replaceChildren(...choices.map(([value, label]) => new Option(label, value)));
  if (choices.some(([value]) => value === preferred)) select.value = preferred;
}

function notice(id, value) {
  const label = element(id);
  label.textContent = value;
  label.hidden = !value;
}

async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function selectedRegion() {
  return desk.station.regions.find(candidate => candidate.id === region.value);
}

function zoneOf(regionId) {
  if (regionId === '*') return desk.station.networkZone;
  return desk.station.regions.find(candidate => candidate.id === regionId)?.zone;
}

function partsAt(epoch, zone) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(epoch).map(part => [part.type, part.value]));
}

// Mirrors the server so the editor can offer both repeated local times before saving.
function localCandidates(date, time, zone) {
  if (!date || !time || !zone) return [];
  const nominal = Date.parse(date + 'T' + time + ':00Z');
  if (!Number.isFinite(nominal)) return [];
  const offsets = new Set();
  for (const delta of [-86400000, 0, 86400000]) {
    const epoch = nominal + delta;
    const part = partsAt(epoch, zone);
    offsets.add(Date.parse(part.year + '-' + part.month + '-' + part.day + 'T' + part.hour + ':' + part.minute + ':00Z') - epoch);
  }
  return [...offsets].map(offset => nominal - offset).filter(epoch => {
    const part = partsAt(epoch, zone);
    return part.year + '-' + part.month + '-' + part.day === date && part.hour + ':' + part.minute === time;
  }).toSorted((a, b) => a - b);
}

function offsetLabel(epoch, zone) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset'
  }).format(epoch);
}

function fillOccurrence(select, regionId, date, time) {
  const zone = zoneOf(regionId);
  if (!zone || !date || !time) return options(select, [['', '—']]);
  const hits = localCandidates(date, time, zone);
  if (!hits.length) return options(select, [['', '该本地时刻不存在']]);
  if (hits.length === 1) return options(select, [['', '该本地时刻仅出现一次']]);
  options(select, hits.map((epoch, index) => [String(index + 1), '第 ' + (index + 1) + ' 次 · ' + offsetLabel(epoch, zone)]));
}

function syncSlotOccurrence() {
  const fields = slot.elements;
  fillOccurrence(element('slot-occurrence'), fields.region.value, fields.date.value, fields.time.value);
}

function syncMakeupOccurrence() {
  const fields = element('makeup').elements;
  fillOccurrence(element('makeup-occurrence'), region.value, fields.date.value, fields.time.value);
}

function formatClock(epoch, zone) {
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'shortOffset'
  }).format(epoch);
}

function time(epoch) {
  return formatClock(epoch, selectedRegion().zone);
}

function segmentName(segment) {
  return segment.occurrence ? segment.title + '（第 ' + segment.occurrence + ' 次）' : segment.title;
}

function windowLabel(item) {
  return time(item.start) + ' 至 ' + time(item.end);
}

function segmentWindowLabel(segment) {
  return (segment.occurrence ? '第 ' + segment.occurrence + ' 次 · ' : '') + windowLabel(segment);
}

function list(values) {
  const ul = node('ul');
  ul.append(...values.map(value => node('li', value)));
  return values.length ? ul : '—';
}

function table(headers, rows) {
  const wrap = node('div', undefined, 'table-scroll');
  const table = node('table');
  const header = table.createTHead().insertRow();
  for (const label of headers) {
    const cell = node('th', label);
    cell.scope = 'col';
    header.append(cell);
  }
  const body = table.createTBody();
  for (const cells of rows) {
    const tr = body.insertRow();
    for (const value of cells) tr.insertCell().append(value);
  }
  wrap.append(table);
  return wrap;
}

function renderDraft() {
  const lane = desk.lanes.find(candidate => candidate.region === region.value);
  const conflicts = element('conflicts');
  conflicts.replaceChildren();
  if (desk.conflicts.length) conflicts.append(list(desk.conflicts.map(conflict => {
    const target = desk.lanes.find(item => item.region === conflict.region);
    const named = id => target?.segments.find(segment => segment.id === id);
    const describe = id => {
      const segment = named(id);
      if (!segment) return id;
      const label = segment.kind === 'announcement' ? segment.title : segmentName(segment);
      return label + ' · ' + segmentWindowLabel(segment);
    };
    const zone = desk.station.regions.find(item => item.id === conflict.region)?.zone ??
      desk.station.networkZone;
    return desk.station.regions.find(item => item.id === conflict.region).label + '：' +
      describe(conflict.left) + ' 与 ' + describe(conflict.right) + ' 重叠于 ' + formatClock(conflict.at, zone);
  })));
  element('publish').disabled = desk.conflicts.length !== 0 || busy;
  const timeline = element('timeline');
  timeline.replaceChildren();
  if (lane.segments.length) {
    const track = node('div', undefined, 'track');
    const start = lane.segments[0].start;
    const span = Math.max(...lane.segments.map(segment => segment.end)) - start;
    for (const segment of lane.segments) {
      const part = node('div', segmentName(segment), 'segment ' + segment.kind);
      part.title = segmentName(segment) + ' · ' + windowLabel(segment);
      part.style.left = (100 * (segment.start - start) / span) + '%';
      part.style.width = (100 * (segment.end - segment.start) / span) + '%';
      track.append(part);
    }
    timeline.append(track);
  }
  const kinds = { show: '节目', announcement: '公告', makeup: '补播' };
  element('draft-table').replaceChildren(table(['节目', '类型', '区域本地时段'], lane.segments.map(segment =>
    [segmentName(segment), kinds[segment.kind], segmentWindowLabel(segment)])));
}

let replayRequest = 0;
let replayContext;
async function renderReplay() {
  const request = ++replayRequest;
  replayContext = undefined;
  const current = { version: version.value, region: region.value, through: through.value };
  const query = new URLSearchParams({ version: current.version, region: current.region });
  if (current.through !== '') query.set('through', current.through);
  const playback = await api('/api/replay?' + query);
  if (request !== replayRequest) return;
  element('replay-meta').textContent = playback.version + ' · 签发 ' + playback.issuedAt +
    ' · 截至凭证 #' + playback.through;
  const names = { covered: '完整', partial: '部分', missing: '缺播' };
  const rows = playback.rows.map(row => [
    segmentName(row.segment), segmentWindowLabel(row.segment), node('span', names[row.status], row.status),
    list(row.missing.map(windowLabel)), list(row.outside.map(windowLabel)),
    list(row.receipts.map(entry => '#' + entry.sequence + ' ' + entry.id + ' · ' + entry.source + ' · ' + windowLabel(entry)))
  ]);
  element('comparison').replaceChildren(table(['计划片段', '计划时间', '覆盖', '缺口', '超出计划', '实播凭证'], rows));
  const interrupted = element('interruptions');
  interrupted.replaceChildren();
  if (playback.interrupted.length) interrupted.append(node('p', '公告切入'), list(playback.interrupted.map(item => {
    const plan = playback.rows.find(row => row.segment.slotId === item.slotId);
    return (plan ? segmentName(plan.segment) : item.title) + ' · ' + windowLabel(item) + ' · 公告 ' + item.announcementId;
  })));
  const unmatched = element('unmatched');
  unmatched.replaceChildren();
  if (playback.unmatched.length) unmatched.append(node('p', '无计划切片的凭证'), list(playback.unmatched.map(entry =>
    '#' + entry.sequence + ' ' + entry.id + ' · ' + entry.source + ' · ' + windowLabel(entry))));
  const segments = playback.rows.map(row => [row.segment.id, segmentName(row.segment) + ' · ' + windowLabel(row.segment)]);
  options(element('simulate').elements.segment, segments);
  options(element('receipt').elements.segment, [['', '计划外实播']].concat(segments));
  options(element('makeup').elements.segment, playback.rows
    .filter(row => row.segment.kind === 'show' && row.missing.length)
    .map(row => [row.segment.id, segmentName(row.segment) + ' · ' + windowLabel(row.segment)]));
  replayContext = current;
}

async function refresh(selectVersion) {
  desk = await api('/api/desk');
  const regions = desk.station.regions.map(item => [item.id, item.label + ' · ' + item.zone]);
  options(region, regions);
  for (const select of document.querySelectorAll('[data-regions]')) {
    options(select, [['*', '全部区域 · 联播时间 UTC']].concat(regions));
  }
  through.placeholder = '最新 #' + desk.sequence;
  const versions = desk.versions.map(item => [item.id, item.id + ' · ' + item.issuedAt]);
  options(version, versions, selectVersion ?? (version.value || versions.at(-1)[0]));
  options(element('edit-slot'), [['', '新节目']].concat(desk.draft.slots
    .filter(item => !item.makeupOf).map(item => [item.id, item.title + ' · ' + item.id])));
  options(element('replaces'), [['', '不替换']].concat(desk.draft.slots
    .filter(item => item.region === '*').map(item => [item.id, item.title])));
  if (!slot.elements.date.value) slot.elements.date.value = desk.sampleDay;
  if (!element('makeup').elements.date.value) element('makeup').elements.date.value = desk.sampleDay;
  syncSlotOccurrence();
  syncMakeupOccurrence();
  renderDraft();
  await renderReplay();
}

function populateSlot() {
  const selected = desk.draft.slots.find(item => item.id === element('edit-slot').value);
  const fields = selected ?? { id: '', title: '', region: '*', date: desk.sampleDay, time: '', minutes: 20 };
  for (const key of ['id', 'title', 'region', 'date', 'time', 'minutes', 'replaces']) {
    slot.elements[key].value = fields[key] ?? '';
  }
  syncSlotOccurrence();
  if (selected?.occurrence && slot.elements.occurrence.value) slot.elements.occurrence.value = String(selected.occurrence);
}

async function mutate(path, body, message, openNew = false) {
  if (busy) return;
  busy = true;
  const controls = [...document.querySelectorAll('button, select, input')];
  controls.forEach(control => { control.disabled = true; });
  notice('error', '');
  notice('message', '');
  try {
    const result = await api(path, body);
    if (openNew || path === '/api/receipt' || path === '/api/simulate') through.value = '';
    await refresh(openNew ? result.id : undefined);
    notice('message', message);
  } catch (error) {
    notice('error', error.message);
  } finally {
    busy = false;
    controls.forEach(control => { control.disabled = false; });
    if (desk) element('publish').disabled = desk.conflicts.length !== 0;
  }
}

function bind(formId, action) {
  element(formId).addEventListener('submit', event => {
    event.preventDefault();
    try {
      action(Object.fromEntries(new FormData(event.currentTarget)));
    } catch (error) {
      showError(error);
    }
  });
}

function utc(value) {
  return Date.parse(value + 'Z');
}

function context(body) {
  if (!replayContext || replayContext.version !== version.value ||
      replayContext.region !== region.value || replayContext.through !== through.value) {
    throw new Error('请等待所选区域和签发版本的对账结果载入');
  }
  return { ...body, version: version.value, region: region.value };
}

function showError(error) {
  notice('error', error.message);
}

element('edit-slot').addEventListener('change', populateSlot);
slot.elements.region.addEventListener('change', syncSlotOccurrence);
slot.elements.date.addEventListener('change', syncSlotOccurrence);
slot.elements.time.addEventListener('change', syncSlotOccurrence);
const makeupForm = element('makeup');
makeupForm.elements.date.addEventListener('change', syncMakeupOccurrence);
makeupForm.elements.time.addEventListener('change', syncMakeupOccurrence);
region.addEventListener('change', () => { syncMakeupOccurrence(); syncSlotOccurrence(); });
element('publish').addEventListener('click', () => mutate('/api/publish', {}, '已签发节目单', true));
region.addEventListener('change', () => { renderDraft(); renderReplay().catch(showError); });
version.addEventListener('change', () => renderReplay().catch(showError));
through.addEventListener('change', () => renderReplay().catch(showError));
bind('slot', body => mutate('/api/slot', { ...body, minutes: Number(body.minutes),
  occurrence: body.occurrence === '' ? undefined : Number(body.occurrence) }, '节目草稿已保存'));
bind('notice', body => mutate('/api/notice', {
  ...body, start: utc(body.start), end: utc(body.end), publish: body.publish === 'on'
}, '公告已提交', body.publish === 'on'));
bind('receipt', body => mutate('/api/receipt', context({
  ...body, segment: body.segment || null, start: utc(body.start), end: utc(body.end)
}), '设备凭证已记录'));
bind('simulate', body => mutate('/api/simulate', context({
  ...body, delay: Number(body.delay), trim: Number(body.trim)
}), '实播凭证已生成'));
bind('makeup', body => mutate('/api/makeup', context({
  ...body, occurrence: body.occurrence === '' ? undefined : Number(body.occurrence)
}), '补播版已签发', true));
refresh().catch(showError);
