const colors = ['#258d82', '#d3835d', '#668bb3', '#9b7cb4', '#b48d48', '#5c9b6c', '#be6f75', '#6c8993'];
const fmt = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const $ = (id) => document.getElementById(id);
const state = { service: 'all', region: 'all', days: 30, services: [], regions: [] };

function colorFor(name) { return colors[Math.max(0, state.services.indexOf(name)) % colors.length]; }
function dateLabel(value) { return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); }
function fullDate(value) { return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }); }
function rate(value) { return `${Number(value).toFixed(2)}%`; }
function latency(value) { return value == null ? '—' : `${Math.round(value)} ms`; }

async function loadOptions() {
  const response = await fetch('/api/services');
  if (!response.ok) throw new Error('Could not load available services.');
  const options = await response.json();
  state.services = options.services;
  state.regions = options.regions;
  $('service-count').textContent = state.services.length;
  $('service-filter').innerHTML = '<option value="all">All services</option>' + state.services.map((name) => `<option value="${name}">${name}</option>`).join('');
  $('region-filter').innerHTML = '<option value="all">All regions</option>' + state.regions.map((name) => `<option value="${name}">${name}</option>`).join('');
  $('service-nav').innerHTML = state.services.map((name) => `<button class="service-link" type="button" data-service="${name}" style="--service-color:${colorFor(name)}"><i class="service-swatch"></i><span class="service-name">${name}</span><span class="service-arrow" aria-hidden="true">↗</span></button>`).join('');
  $('service-nav').addEventListener('click', (event) => {
    const button = event.target.closest('[data-service]');
    if (button) { state.service = button.dataset.service; $('service-filter').value = state.service; refresh(); }
  });
}

function drawTrend(points) {
  const host = $('trend-chart');
  if (!points.length) { host.innerHTML = '<div class="loading-state">No records match these filters.</div>'; return; }
  const width = 720, height = 190, left = 38, right = 34, top = 9, bottom = 25;
  const plotWidth = width - left - right, plotHeight = height - top - bottom;
  const maxRequests = Math.max(1, ...points.map((p) => p.requests)) * 1.12;
  const maxErrors = Math.max(1, ...points.map((p) => p.errors)) * 1.12;
  const x = (i) => left + (points.length < 2 ? plotWidth / 2 : i * plotWidth / (points.length - 1));
  const y = (v, max) => top + plotHeight - (v / max) * plotHeight;
  const reqPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.requests, maxRequests).toFixed(1)}`).join(' ');
  const errorPath = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.errors, maxErrors).toFixed(1)}`).join(' ');
  const areaPath = `${reqPath} L${x(points.length - 1)},${top + plotHeight} L${x(0)},${top + plotHeight} Z`;
  const grid = [0, 1, 2, 3].map((i) => { const gy = top + plotHeight * i / 3; return `<line class="grid-line" x1="${left}" x2="${width - right}" y1="${gy}" y2="${gy}"/><text class="axis-text" x="0" y="${gy + 3}">${compact.format(maxRequests * (3 - i) / 3)}</text><text class="axis-text" text-anchor="end" x="${width}" y="${gy + 3}">${compact.format(maxErrors * (3 - i) / 3)}</text>`; }).join('');
  const labels = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => `<text class="axis-text" text-anchor="${i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}" x="${x(i)}" y="${height - 3}">${dateLabel(points[i].date)}</text>`).join('');
  host.innerHTML = `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="requestsFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#258d82" stop-opacity=".16"/><stop offset="1" stop-color="#258d82" stop-opacity="0"/></linearGradient></defs>${grid}<path class="requests-area" d="${areaPath}"/><path class="requests-line" d="${reqPath}"/><path class="errors-line" d="${errorPath}"/>${labels}</svg>`;
}

function renderInsight(item) {
  if (!item) { $('insight').hidden = true; return; }
  $('insight').hidden = false;
  $('insight-title').textContent = `${item.service} is worsening across error rate and latency`;
  $('insight-detail').textContent = `Error rate ${rate(item.prior_error_rate_pct)} → ${rate(item.recent_error_rate_pct)} (+${Number(item.error_rate_change_pp).toFixed(2)} pp) · Mean p95 ${Math.round(item.prior_mean_p95_ms)} → ${Math.round(item.recent_mean_p95_ms)} ms (+${Math.round(item.p95_change_pct)}%)`;
  $('insight-period').textContent = `${dateLabel(item.prior_start)}–${dateLabel(item.prior_end)}\nvs\n${dateLabel(item.recent_start)}–${dateLabel(item.recent_end)}`;
}

function renderRegions(regions) {
  const maximum = Math.max(1, ...regions.map((r) => r.requests));
  $('region-list').innerHTML = regions.length ? regions.sort((a, b) => b.requests - a.requests).map((item) => `<div><div class="region-row-head"><strong>${item.region}</strong><span>${compact.format(item.requests)} requests</span></div><div class="region-track"><i style="width:${item.requests / maximum * 100}%"></i></div><div class="region-meta"><span>${rate(item.error_rate_pct)} errors</span><span>${usd.format(item.cost_usd)} cost</span></div></div>`).join('') : '<div class="loading-state">No regional records.</div>';
}

function renderServices(services) {
  const maximum = Math.max(1, ...services.map((s) => s.requests));
  $('table-count').textContent = `${services.length} service${services.length === 1 ? '' : 's'}`;
  $('service-table').innerHTML = services.length ? services.sort((a, b) => b.requests - a.requests).map((item) => `<tr data-service="${item.service}" tabindex="0" aria-selected="${state.service === item.service}" style="--service-color:${colorFor(item.service)}"><td><span class="service-cell"><i class="table-swatch"></i>${item.service}</span></td><td class="requests-cell"><div class="requests-value"><span>${compact.format(item.requests)}</span><span>${(item.requests / maximum * 100).toFixed(0)}%</span></div><div class="request-track"><i style="width:${item.requests / maximum * 100}%"></i></div></td><td><span class="rate-value ${item.error_rate_pct > 1 ? 'high' : ''}">${rate(item.error_rate_pct)}</span></td><td class="latency-value">${latency(item.mean_p95_ms)}</td><td class="cost-value">${usd.format(item.cost_usd)}</td></tr>`).join('') : '<tr><td colspan="5" class="loading-state">No service records.</td></tr>';
  $('service-table').querySelectorAll('[data-service]').forEach((row) => {
    const choose = () => { state.service = state.service === row.dataset.service ? 'all' : row.dataset.service; $('service-filter').value = state.service; refresh(); };
    row.addEventListener('click', choose);
    row.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(); } });
  });
}

async function refresh() {
  $('error-state').hidden = true;
  $('refresh-button').disabled = true;
  try {
    const query = new URLSearchParams({ service: state.service, region: state.region, days: String(state.days) });
    const response = await fetch(`/api/analytics?${query}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || 'Analytics request failed.');
    $('metric-requests').textContent = compact.format(data.summary.requests);
    $('metric-errors-note').textContent = `${fmt.format(data.summary.errors)} errors in selected period`;
    $('metric-error-rate').textContent = rate(data.summary.error_rate_pct);
    $('metric-latency').textContent = latency(data.summary.mean_p95_ms);
    $('metric-cost').textContent = usd.format(data.summary.cost_usd);
    $('coverage-label').textContent = `${fullDate(data.start_date)} – ${fullDate(data.end_date)}`;
    $('chart-start').textContent = dateLabel(data.start_date);
    $('chart-end').textContent = dateLabel(data.end_date);
    $('record-count').textContent = `${fmt.format(data.rows)} records`;
    $('trend-subtitle').textContent = state.service === 'all' ? 'Requests and errors over time' : `Requests and errors · ${state.service}`;
    $('services-subtitle').textContent = state.service === 'all' ? 'Compare every service in the selected period' : `Filtered to ${state.service}`;
    drawTrend(data.trend);
    renderRegions(data.regions);
    renderServices(data.services);
    renderInsight(data.deterioration);
  } catch (error) {
    $('error-message').textContent = error.message;
    $('error-state').hidden = false;
  } finally { $('refresh-button').disabled = false; }
}

$('days-filter').addEventListener('change', (event) => { state.days = Number(event.target.value); refresh(); });
$('region-filter').addEventListener('change', (event) => { state.region = event.target.value; refresh(); });
$('service-filter').addEventListener('change', (event) => { state.service = event.target.value; refresh(); });
$('refresh-button').addEventListener('click', refresh);
$('retry-button').addEventListener('click', refresh);
loadOptions().then(refresh).catch((error) => { $('error-message').textContent = error.message; $('error-state').hidden = false; });
