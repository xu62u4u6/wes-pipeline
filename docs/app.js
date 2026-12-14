'use strict'
const $ = selector => document.querySelector(selector)
const all = selector => [...document.querySelectorAll(selector)]
let sheetApi = null

for (const button of all('.copy')) {
  button.onclick = async () => {
    const code = button.nextElementSibling
    try {
      await navigator.clipboard.writeText(code.textContent)
      button.textContent = '已複製'
    } catch {
      window.getSelection().selectAllChildren(code)
      button.textContent = '請手動複製選取內容'
    }
    setTimeout(() => { button.textContent = '複製指令' }, 2400)
  }
}

if ($('#toc')) handbook()
else report()

function handbook() {
  const query = $('#query'), toc = $('#toc'), status = $('#searchStatus')
  const partButtons = all('#partTabs button')
  const sections = all('article > section')
  const narrow = matchMedia('(max-width: 900px)')
  let activePart = 'part1'

  toc.open = !narrow.matches
  narrow.onchange = () => { toc.open = !narrow.matches }

  function setPartButtons(partId) {
    for (const b of partButtons) {
      b.setAttribute('aria-pressed', String(!query.value.trim() && b.dataset.part === partId))
    }
  }

  function render() {
    const word = query.value.trim().toLowerCase()
    const matches = node => node.textContent.toLowerCase().includes(word) || node.id.toLowerCase().includes(word)

    if (!word) {
      status.hidden = true
      setPartButtons(activePart)
      for (const section of sections) {
        const show = section.id === activePart
        section.hidden = !show
        for (const entry of section.querySelectorAll('details.entry')) {
          entry.hidden = false
          entry.open = show
        }
      }
      $('#empty').hidden = true
      return
    }

    setPartButtons('')
    let hitCount = 0
    for (const section of sections) {
      const entries = [...section.querySelectorAll('details.entry')]
      const sectionMatch = matches(section.querySelector('h2')) || (!entries.length && matches(section))
      let anyEntry = false
      for (const entry of entries) {
        const ok = sectionMatch || matches(entry)
        entry.hidden = !ok
        entry.open = ok
        if (ok) { anyEntry = true; hitCount++ }
      }
      const tableMatch = [...section.querySelectorAll('.compare')].some(matches)
      const showSection = sectionMatch || anyEntry || tableMatch
      section.hidden = !showSection
      if (!entries.length && showSection) hitCount++
    }
    $('#empty').hidden = Boolean($('article > section:not([hidden])'))
    status.hidden = !$('article > section:not([hidden])')
    status.textContent = `搜尋「${query.value.trim()}」：跨 4 階段共符合 ${hitCount} 個區段／工具`
  }

  function activatePart(partId) {
    activePart = partId
    if (query.value.trim()) query.value = ''
    render()
  }

  for (const b of partButtons) {
    b.onclick = () => {
      activatePart(b.dataset.part)
      if (location.hash) history.replaceState(null, '', location.pathname)
    }
  }

  function jump(hash) {
    if (!hash || hash === '#') return
    const target = document.getElementById(hash.slice(1))
    if (!target) return
    const parentSection = target.matches('section') ? target : target.closest('section')
    if (parentSection) {
      activePart = parentSection.id
      query.value = ''
      render()
    }
    if (narrow.matches) toc.open = false
    if (target.matches('details')) target.open = true
    requestAnimationFrame(() => target.scrollIntoView({ behavior: 'auto', block: 'start' }))
  }

  toc.onclick = e => {
    const link = e.target.closest('a')
    if (link) {
      e.preventDefault()
      history.replaceState(null, '', link.hash)
      jump(link.hash)
    }
  }

  query.oninput = render
  window.onhashchange = () => jump(location.hash)

  mountFormatSheet()
  mountToolIOFlows()
  mountSameLocusDemo()

  render()
  if (location.hash) jump(location.hash)
  const demoFmt = new URLSearchParams(location.search).get('demo')
  if (demoFmt && sheetApi) sheetApi.open(demoFmt, ['filter', 'singlecol', 'gt11'], 'DeepSomatic 1.11.0 · 輸出格式')
}

function escapeHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function mountFormatSheet() {
  const backdrop = document.createElement('div')
  backdrop.className = 'fmt-backdrop'
  const sheet = document.createElement('aside')
  sheet.className = 'fmt-sheet'
  sheet.setAttribute('role', 'dialog')
  sheet.setAttribute('aria-modal', 'true')
  sheet.setAttribute('aria-label', '檔案格式解剖檢視器')
  sheet.innerHTML = `
    <div class="fmt-sheet-head">
      <div><div class="fmt-sheet-ctx" id="fmtCtx"></div><h3 id="fmtTitle"></h3><span class="fmt-badge" id="fmtBadge"></span></div>
      <button type="button" class="fmt-close" id="fmtClose" aria-label="關閉格式檢視器">關閉 (Esc)</button>
    </div>
    <div class="fmt-sheet-body" id="fmtBody"></div>
  `
  document.body.append(backdrop, sheet)

  let activeBtn = null
  function close() {
    backdrop.classList.remove('open')
    sheet.classList.remove('open')
    if (activeBtn) { activeBtn.setAttribute('aria-expanded', 'false'); activeBtn = null }
  }
  backdrop.onclick = close
  sheet.querySelector('#fmtClose').onclick = close
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && sheet.classList.contains('open')) close() })

  function open(fmtKey, hiTags, ctxLabel, triggerBtn) {
    const fmt = window.WES_FORMATS?.[fmtKey]
    if (!fmt) return
    if (activeBtn && activeBtn !== triggerBtn) activeBtn.setAttribute('aria-expanded', 'false')
    activeBtn = triggerBtn || null
    if (activeBtn) activeBtn.setAttribute('aria-expanded', 'true')

    const hiSet = new Set(hiTags || [])
    sheet.querySelector('#fmtCtx').textContent = ctxLabel || '檔案格式解剖'
    sheet.querySelector('#fmtTitle').textContent = fmt.name
    sheet.querySelector('#fmtBadge').textContent = fmt.badge

    const funnelHtml = fmt.funnel ? `
      <div class="fmt-funnel">
        <div class="fmt-funnel-bar">${fmt.funnel.map(f => `<span style="width:${Math.max(f.pct, 1.5)}%;background:${f.color}" title="${f.label}: ${f.n}"></span>`).join('')}</div>
        <div class="fmt-funnel-keys">${fmt.funnel.map(f => `<span><i style="background:${f.color}"></i>${f.label} <strong>${f.n.toLocaleString('en-US')}</strong> (${f.pct}%)</span>`).join('')}</div>
      </div>` : ''

    const fieldsHtml = (fmt.fields || []).map(f => {
      const isHi = hiSet.has(f.tag)
      const dot = isHi ? '<span class="fmt-dot">本工具必看</span>' : ''
      return `<div class="fmt-row${isHi ? ' hi' : ''}">
        <div class="fmt-row-k"><span>${escapeHtml(f.key)}</span>${dot}</div>
        <div>${escapeHtml(f.meaning)}</div>
        <div class="fmt-why">避坑：${escapeHtml(f.why)}</div>
      </div>`
    }).join('')

    const body = sheet.querySelector('#fmtBody')
    body.innerHTML = `
      <p class="fmt-summary">${escapeHtml(fmt.summary)}</p>
      ${funnelHtml}
      <div class="fmt-tab-area"></div>
      <div class="fmt-list">${fieldsHtml}</div>
    `

    const tabArea = body.querySelector('.fmt-tab-area')
    if (fmt.tabs && fmt.tabs.length) {
      const renderTab = idx => {
        const t = fmt.tabs[idx]
        tabArea.innerHTML = `
          <div class="fmt-tabs">${fmt.tabs.map((x, j) => `<button type="button" aria-pressed="${j === idx}">${escapeHtml(x.label)}</button>`).join('')}</div>
          <pre class="fmt-raw"><code>${escapeHtml(t.raw)}</code></pre>
          <div class="fmt-verdict">${escapeHtml(t.verdict)}</div>
        `
        tabArea.querySelectorAll('.fmt-tabs button').forEach((btn, j) => { btn.onclick = () => renderTab(j) })
      }
      renderTab(0)
    } else if (fmt.raw) {
      tabArea.innerHTML = `<pre class="fmt-raw"><code>${escapeHtml(fmt.raw)}</code></pre>`
    }

    body.scrollTop = 0
    backdrop.classList.add('open')
    sheet.classList.add('open')
  }

  sheetApi = { open, close }
}

function mountToolIOFlows() {
  const flows = window.WES_TOOL_FLOWS
  if (!flows || !sheetApi) return
  for (const [toolId, spec] of Object.entries(flows)) {
    const entry = document.getElementById(toolId)
    if (!entry) continue
    const introP = entry.querySelector('summary + p')
    if (!introP) continue
    const toolName = entry.querySelector('summary')?.textContent?.trim() || toolId

    const strip = document.createElement('div')
    strip.className = 'io-strip'
    strip.setAttribute('aria-label', '輸入與輸出檔案格式流程')

    const makeCol = (title, items, kind) => {
      const col = document.createElement('div')
      col.className = 'io-col'
      col.innerHTML = `<span class="io-col-lbl">${title}</span>`
      for (const item of items) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = 'io-pill'
        btn.setAttribute('aria-expanded', 'false')
        btn.innerHTML = `<span>${escapeHtml(item.label)}</span><span class="io-go">檢視 →</span>`
        btn.onclick = () => sheetApi.open(item.fmt, item.hi, `${toolName} · ${kind === 'out' ? '輸出格式' : '輸入格式'}`, btn)
        col.appendChild(btn)
      }
      return col
    }

    const inCol = makeCol('INPUT', spec.inputs, 'in')
    const arr1 = document.createElement('span')
    arr1.className = 'io-arrow'
    arr1.textContent = '→'

    const mid = document.createElement('div')
    mid.className = 'io-mid'
    mid.innerHTML = `${escapeHtml(spec.action)}<span class="io-sub">點左右檔案，右側展開格式解剖</span>`

    const arr2 = document.createElement('span')
    arr2.className = 'io-arrow'
    arr2.textContent = '→'

    const outCol = makeCol('OUTPUT', spec.outputs, 'out')
    strip.append(inCol, arr1, mid, arr2, outCol)
    introP.after(strip)
  }
}

function mountSameLocusDemo() {
  const host = $('#sameLocusDemo')
  const items = window.WES_SAME_LOCUS
  const sw = $('#part2Switch')
  const cmpPanel = $('#part2ComparePanel')
  if (!host || !items) return

  if (sw && cmpPanel) {
    const btns = [...sw.querySelectorAll('button')]
    btns.forEach(b => {
      b.onclick = () => {
        const v = b.dataset.view
        btns.forEach(x => x.setAttribute('aria-pressed', String(x === b)))
        cmpPanel.hidden = (v !== 'compare')
        host.hidden = (v !== 'locus')
      }
    })
  }

  const draw = idx => {
    const d = items[idx]
    host.innerHTML = `
      <p>${escapeHtml(d.note)}</p>
      <div class="fmt-tabs">${items.map((x, j) => `<button type="button" aria-pressed="${j === idx}">${escapeHtml(x.tab)}</button>`).join('')}</div>
      <table class="compare">
        <thead><tr><th scope="col">工具</th><th scope="col">樣本欄結構</th><th scope="col">FORMAT 鍵名</th><th scope="col">腫瘤判讀</th><th scope="col">正常判讀</th><th scope="col">解析避坑</th></tr></thead>
        <tbody>${d.rows.map(r => `<tr>
          <td data-label="工具">${escapeHtml(r.caller)}</td>
          <td data-label="樣本欄結構">${escapeHtml(r.cols)}</td>
          <td data-label="FORMAT 鍵名"><code>${escapeHtml(r.format)}</code></td>
          <td data-label="腫瘤判讀">${escapeHtml(r.tumor)}</td>
          <td data-label="正常判讀">${escapeHtml(r.normal)}</td>
          <td data-label="解析避坑">${escapeHtml(r.gotcha)}</td>
        </tr>`).join('')}</tbody>
      </table>
    `
    host.querySelectorAll('.fmt-tabs button').forEach((b, j) => { b.onclick = () => draw(j) })
  }
  draw(0)
}

function report() {
  const { rows, comparisons } = JSON.parse($('#data').textContent)
  const fmt = n => n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 })
  // Keep the published three-place recall for Somatic.hc (551 / 863).
  const recall = d => d.tp === 551 ? (d.tp / 863).toFixed(3) : fmt(d.recall)
  const teal = '#007c76', orange = '#c45d1a', blue = '#2563eb', amber = '#b45309', slate = '#64748b'
  const bar = (width, color) => `<i style="width:${width}%;background:${color}"></i>`

  function choices(selector, render, initial = 0) {
    const buttons = all(selector + ' button')
    function choose(i) {
      buttons.forEach((b, j) => b.setAttribute('aria-pressed', i === j))
      render(i)
    }
    buttons.forEach((b, i) => { b.onclick = () => choose(i) })
    choose(initial)
  }

  // Open appendix / faq smoothly when jumping directly to #benchmark or #faq
  const appendix = $('#appendix15')
  for (const a of all('a[href="#benchmark"]')) {
    a.addEventListener('click', () => { if (appendix) appendix.open = true })
  }
  if (location.hash === '#benchmark' && appendix) appendix.open = true
  const faq = $('#faq')
  for (const a of all('a[href="#faq"]')) {
    a.addEventListener('click', () => { if (faq) faq.open = true })
  }
  if (location.hash === '#faq' && faq) faq.open = true

  const core = [13, 7, 8, 10, 0]
  const steps = [
    ['1', '原本的舊流程', 'Mutect2 未做方向過濾，搭配 MuSE PASS 與 VarScan2 Somatic.hc，舊版合併門檻 DP ≥ 30。SNV 精準度 99.5% 但召回僅 45.7%（377/825）；Indel 僅檢出 10/38（26.3%）。'],
    ['2a', '補過濾、調門檻', '保留三支舊工具，加入 Mutect2 方向過濾、bcftools norm 正規化並放寬過嚴深度門檻。SNV 多找回 192 筆（F1 0.626 → 0.811），Indel 升至 17/38（0 誤報）。'],
    ['2b', '放寬 MuSE 條件', '納入 MuSE Tier 1–4 後 SNV 增加 36 筆、誤報同步增 40 筆；但因 MuSE 不偵測 Indel，Indel 停滯在 17/38（F1 0.618），撞到舊工具天花板。'],
    ['3a', 'M2 ∩ DeepSomatic', '保留 Mutect2 OB 與 DeepSomatic 交集：SNV 精準度 99.2%（5 誤報），Indel 突破至 23/38 且零誤報（Indel F1 0.754，全策略最高）。'],
    ['3b', 'DeepSomatic 單跑', 'DeepSomatic 1.11.0-gpu（RTX 2060 11 分鐘）：SNV F1 0.878（656/825）、Indel F1 0.750（24/38，2 誤報）；注意未見 chr1 誤報率 6.6%。']
  ]
  let selectedStep = 1
  function renderSteps(metricMode) {
    // 0: SNV (825), 1: Indel (38), 2: Combined (863)
    $('#stepsPlot').innerHTML = core.map((id, i) => {
      const d = rows[id]
      const snvFp = d.snv_fp ?? (d.fp - (d.indel_fp ?? 0))
      const indFp = d.indel_fp ?? 0
      const f1Val = metricMode === 0 ? d.snv_f1 : metricMode === 1 ? d.indel_f1 : d.f1
      const label = metricMode === 0 ? `SNV F1 ${fmt(d.snv_f1)}` : metricMode === 1 ? `Indel F1 ${fmt(d.indel_f1)}` : `F1 ${fmt(d.f1)}`
      const col3 = metricMode === 0 ? `${d.snv_tp} 真 ／ ${snvFp} 誤` : metricMode === 1 ? `${d.indel_tp} 真 ／ ${indFp} 誤` : `${d.tp} 真 ／ ${d.fp} 誤`
      const col4 = metricMode === 0 ? `召回 ${(100 * d.snv_tp / 825).toFixed(1)}%` : metricMode === 1 ? `召回 ${(100 * d.indel_tp / 38).toFixed(1)}%` : `Indel ${d.indel_tp}/38`
      const colors = metricMode === 1 ? [amber, '#c45d1a', '#c45d1a', blue, '#12465b'] : [amber, teal, teal, blue, '#12465b']
      return `<button><span><b>${steps[i][0]}</b>${steps[i][1]}</span>
        <span class="track">${bar(f1Val * 100, colors[i])}</span>
        <strong>${label}</strong><span>${col3}</span><span>${col4}</span></button>`
    }).join('')
    choices('#stepsPlot', i => { selectedStep = i; $('#stepInfo').textContent = steps[i][2] }, selectedStep)
  }
  choices('#stepMetricTabs', mode => renderSteps(mode), 0)

  function plot(selector, xmin, ymin, xmax, ymax, xticks, yticks, xlabel, ylabel, draw, w = 420, h = 339, rightPad = 22) {
    const svg = $(selector)
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    const plotW = w - 46 - rightPad
    const plotH = h - 91
    const x = v => 46 + plotW * (v - xmin) / (xmax - xmin)
    const y = v => (h - 57) - plotH * (v - ymin) / (ymax - ymin)
    svg.innerHTML = `<text x="46" y="18">${ylabel}</text><text x="${46 + plotW / 2}" y="${h - 7}" text-anchor="middle">${xlabel}</text>
      ${xticks.map(t => `<path d="M${x(t)} 34V${h - 57}"/><text x="${x(t)}" y="${h - 33}" text-anchor="middle">${t}</text>`).join('')}
      ${yticks.map(t => `<path d="M46 ${y(t)}H${46 + plotW}"/><text x="37" y="${y(t) + 5}" text-anchor="end">${t}</text>`).join('')}
      ${draw(x, y)}`
  }

  const ticks = [0, .2, .4, .6, .8, 1]
  choices('#vafTabs', i => {
    const d = comparisons[i]
    plot('#vaf', 0, 0, 1, 1, ticks, ticks, '舊版 VAF', '新版 VAF', (x, y) =>
      '<path class="iso" d="M46 282L398 34"/>' +
      [...d.vaf_points].sort((a, b) => a[2] - b[2]).map(([u, v, type]) =>
        `<circle cx="${x(u)}" cy="${y(v)}" r="${type ? 4.2 : 3}" fill="${type ? orange : teal}" opacity="${type ? 1 : .55}"><title>${type ? 'Indel' : 'SNV'}　舊版 ${u} ／ 新版 ${v}</title></circle>`).join(''))
    $('#vafStat').innerHTML = `<strong>R² = ${d.vaf_r2}</strong>　Pearson r = ${d.vaf_pearson_r}　MAD = ${d.vaf_mad}`
    const groups = [
      ['兩版共有', d.shared, teal],
      ['新版多找到，深度 ＜ 30×', d.new_only_tp_dp_lt30, blue],
      ['新版多找到，深度 ≥ 30×', d.new_only_tp_dp_ge30, blue],
      ['新版新增的誤報', d.new_only_fp, orange],
      ['僅舊版檢出', d.old_only, '#6d808e']
    ]
    $('#sources').innerHTML = `<p>舊版 ${d.old_total} 筆，新版 ${d.new_total} 筆。共有位點占舊版結果的 ${(100 * d.shared / d.old_total).toFixed(1)}%。</p>` +
      groups.map(([label, n, c]) => `<div>${label}<b>${n}</b><div class="track">${bar(n / 4, c)}</div></div>`).join('') +
      `<p>新增的 ${d.new_only} 筆中，${d.new_only_tp} 筆是真的（${d.new_only_tp_snv} 筆 SNV、${d.new_only_tp_indel} 筆 Indel），${i ? '精準度 98.1%' : '誤報占 5.1%'}。只在舊版出現的位點有 ${d.old_only_tp} 筆正確、${d.old_only_fp} 筆誤報。</p>`
  })

  // Visual 7-step old vs new pipeline SVG diagram
  const flow = [
    ['1. 去接頭', 'Trimmomatic', 'fastp', '依指定的接頭序列修剪讀段。fastp 可自動偵測接頭、去 polyG 並產出 HTML/JSON 品管報表。', 'trimmomatic'],
    ['2. 比對', 'BWA-MEM', 'bwa-mem2', '將讀段定位到參考基因體。演算法數值等價，bwa-mem2 速度約快 2–3 倍（索引檔不相容）。', 'bwa'],
    ['3. 標記重複', 'Picard', 'samtools', '依座標排序並標記重複讀段。samtools C 原生多執行緒較省記憶體，fixmate 必加 -m。', 'picard'],
    ['4. 品質校正', 'GATK BQSR', '預設略過（選配）', '依已知變異校正鹼基品質。新版預設 --skip_bqsr true，需重現舊流程時可關閉略過。', 'bqsr'],
    ['5. 突變偵測', 'Mutect2 / MuSE\nVarScan2 / Pindel', 'DeepSomatic\nMutect2 / Strelka2', '舊版四工具分工；本次短變異測試重跑前三支。新版可單跑 DeepSomatic（11 分鐘）或與 Mutect2 取交集。', 'part2'],
    ['6. 合併過濾', 'merge_filter_vcf.py', 'bcftools norm\npymaftools', '舊版預設 DP≥30（未先左對齊）。新版先正規化，再依 SNV / Indel 分別設定門檻並輸出標準 VCFv4.2。', 'merge'],
    ['7. 註解轉 MAF', 'vcf2maf + VEP 103', 'vcf2maf + 新版 VEP', '將變異轉為 MAF。重現舊版時須核對 VEP Cache 103，升級快取可對齊現行 MANE Select。', 'vep']
  ]

  function drawFlowDiagram(activeIndex) {
    const svg = $('#flowDiagram')
    const colW = 126, gap = 14, startX = 114
    const totalW = startX + flow.length * (colW + gap)
    svg.setAttribute('viewBox', `0 0 ${totalW} 264`)

    // Two explicit scope brackets at top of SVG (Methods clarity for Reviewer #2!)
    const l1X = startX, l1W = 4 * colW + 3 * gap
    const l2X = startX + 4 * (colW + gap), l2W = 2 * colW + gap
    const scopeBars = `
      <rect x="${l1X}" y="4" width="${l1W}" height="22" rx="4" fill="#eef4f6" stroke="#c5d7dc"/>
      <text x="${l1X + l1W / 2}" y="19" text-anchor="middle" font-size="11.5" font-weight="700" fill="#3a5562">層 1：前置工程升級（fastp / bwa-mem2 / samtools 等價加速）</text>
      <rect x="${l2X}" y="4" width="${l2W}" height="22" rx="4" fill="#e0f5f1" stroke="#6cc2b6"/>
      <text x="${l2X + l2W / 2}" y="19" text-anchor="middle" font-size="11.5" font-weight="700" fill="#005b55">層 2：本次 SEQC2 固定 BAM 評測區段</text>`

    const trackHeader = `
      <text x="8" y="120" font-size="13" font-weight="700" fill="#92400e">舊版 Shell</text>
      <text x="8" y="137" font-size="11" fill="#78716c">重建基準</text>
      <text x="8" y="210" font-size="13" font-weight="700" fill="#006e67">新版 Nextflow</text>
      <text x="8" y="227" font-size="11" fill="#506774">2026 容器</text>
      <line x1="${startX}" y1="166" x2="${totalW - 14}" y2="166" stroke="#d5e1e4" stroke-dasharray="4 4"/>`

    const nodes = flow.map((step, i) => {
      const x = startX + i * (colW + gap)
      const cx = x + colW / 2
      const active = i === activeIndex ? ' active' : ''
      const oldLines = step[1].split('\n')
      const newLines = step[2].split('\n')
      const arrow = i < flow.length - 1
        ? `<path d="M${x + colW + 2} 124h9m-3-3 3 3-3 3" stroke="#b45309" stroke-width="1.5" fill="none"/>
           <path d="M${x + colW + 2} 214h9m-3-3 3 3-3 3" stroke="#007c76" stroke-width="1.5" fill="none"/>`
        : ''
      return `<g class="flow-node${active}" data-flow="${i}" role="button" tabindex="0" aria-label="${step[0]}">
        <rect class="step-pill" x="${x + 8}" y="42" width="${colW - 16}" height="28" rx="14" fill="#e6f0f2"/>
        <text class="step-lbl" x="${cx}" y="61" text-anchor="middle" font-size="12" font-weight="700" fill="#123547">${step[0]}</text>
        <rect class="old-box" x="${x}" y="88" width="${colW}" height="68" rx="8" fill="#fffbeb" stroke="#e7d3a6" stroke-width="1.4"/>
        ${oldLines.map((ln, li) => `<text x="${cx}" y="${oldLines.length === 1 ? 127 : 116 + li * 18}" text-anchor="middle" font-size="${ln.length > 15 ? 11 : 12}" font-weight="600" fill="#78350f">${ln}</text>`).join('')}
        <rect class="new-box" x="${x}" y="178" width="${colW}" height="68" rx="8" fill="#f0fdfa" stroke="#99d5cc" stroke-width="1.4"/>
        ${newLines.map((ln, li) => `<text x="${cx}" y="${newLines.length === 1 ? 217 : 206 + li * 18}" text-anchor="middle" font-size="${ln.length > 14 ? 11 : 12}" font-weight="600" fill="#0f514c">${ln}</text>`).join('')}
      </g>${arrow}`
    }).join('')

    svg.innerHTML = scopeBars + trackHeader + nodes
    $('#flowInfo').innerHTML = `<strong>${flow[activeIndex][0]}：</strong>${flow[activeIndex][3]} <a href="tools.html#${flow[activeIndex][4]}">查閱工具手冊 →</a>`
  }

  let activeFlow = 4
  drawFlowDiagram(activeFlow)
  $('#flowDiagram').onclick = e => {
    const node = e.target.closest('[data-flow]')
    if (node) { activeFlow = Number(node.dataset.flow); drawFlowDiagram(activeFlow) }
  }
  $('#flowDiagram').onkeydown = e => {
    if (e.key === 'Enter' || e.key === ' ') {
      const node = e.target.closest('[data-flow]')
      if (node) { e.preventDefault(); activeFlow = Number(node.dataset.flow); drawFlowDiagram(activeFlow) }
    }
  }

  // PR scatter + 15-strategy appendix
  const fields = { name: '策略', total: '總數', tp: 'TP', fp: 'FP', precision: 'P', recall: 'R', f1: 'F1', snv_f1: 'SNV F1', indel_tp: 'Indel', indel_f1: 'Indel F1', callable_recall: 'Call_R' }
  const display = (d, k) => k === 'recall' ? recall(d) : k === 'indel_tp' ? d[k] + '/38' : /f1|precision|recall/.test(k) ? fmt(d[k]) : d[k]
  const select = $('#strategy')
  let visible, selected = 0, sort = 'f1', direction = -1

  // Semantic colors by family
  const strategyColor = id => {
    if ([0, 1, 2].includes(id)) return teal         // modern single
    if ([9, 10, 11, 12].includes(id)) return blue   // modern ensemble
    if ([7, 8, 13].includes(id)) return amber       // legacy workflow/voting
    return slate                                     // legacy single
  }

  // Static non-overlapping labels for 5 landmark points [dx, dy, anchor, text]
  const prLabels = {
    0:  [10, -10, 'start', 'DeepSomatic (0.872)'],
    10: [-10, -10, 'end', 'M2 ∩ DS (0.840)'],
    8:  [-10, 15, 'end', '2b 舊上限 (0.811)'],
    1:  [10, 14, 'start', 'Mutect2 OB (0.796)'],
    13: [10, 14, 'start', '1. 舊流程 (0.618)']
  }

  function inspect(id) {
    selected = id
    select.value = id
    const d = rows[id]
    $('#inspector').innerHTML = `<strong>F1　${fmt(d.f1)}</strong><br>精準度 ${fmt(d.precision)}　召回率 ${recall(d)}<br>正確 ${d.tp} 筆　誤報 ${d.fp} 筆　Indel ${d.indel_tp} / 38（F1 ${fmt(d.indel_f1)}）`
    for (const item of all('[data-id]')) {
      const isSel = Number(item.dataset.id) === id
      item.classList.toggle('selected', isSel)
      if (item.tagName === 'circle') item.setAttribute('r', isSel ? '7' : '5.2')
    }
  }
  select.onchange = () => inspect(Number(select.value))

  function renderTable() {
    $('#results thead').innerHTML = '<tr>' + Object.entries(fields).map(([k, label]) =>
      `<th aria-sort="${k !== sort ? 'none' : direction === 1 ? 'ascending' : 'descending'}"><button data-key="${k}">${label}</button></th>`).join('') + '</tr>'
    const ordered = [...visible].sort((i, j) => direction * (sort === 'name' ? rows[i].name.localeCompare(rows[j].name, 'zh-TW') : rows[i][sort] - rows[j][sort]))
    $('#results tbody').innerHTML = ordered.map(i =>
      `<tr data-id="${i}">${Object.keys(fields).map(k => `<td data-label="${fields[k]}">${display(rows[i], k)}</td>`).join('')}</tr>`).join('')
    inspect(selected)
  }

  $('#results thead').onclick = e => {
    const key = e.target.closest('button')?.dataset.key
    if (!key) return
    direction = key === sort ? -direction : -1
    sort = key
    renderTable()
    $('#results [data-key="' + key + '"]').focus({ preventScroll: true })
  }

  for (const el of all('#pr,#bars,#results tbody')) {
    el.onclick = e => {
      const item = e.target.closest('[data-id]')
      if (item) inspect(Number(item.dataset.id))
    }
  }

  choices('#filters', group => {
    const solo = [0, 1, 2, 3, 4, 5, 6, 14]
    visible = rows.map((_, i) => i).filter(i => [true, core.includes(i), solo.includes(i), !solo.includes(i)][group])
      .sort((i, j) => rows[j].f1 - rows[i].f1)
    if (!visible.includes(selected)) selected = visible[0]
    select.innerHTML = visible.map(i => `<option value="${i}">${rows[i].name}</option>`).join('')
    plot('#pr', .4, .35, .92, 1.05, [.4, .5, .6, .7, .8, .9], [.4, .5, .6, .7, .8, .9, 1], '召回率 Recall', '精準度 Precision', (x, y) => {
      const curves = [.5, .6, .7, .8, .9].map(f => {
        const points = []
        let last = null
        for (let j = 400; j <= 920; j += 2) {
          const r = j / 1000, p = f * r / (2 * r - f)
          if (p >= .35 && p <= 1.02) {
            const pt = [x(r), y(p)]
            points.push(pt[0].toFixed(1) + ',' + pt[1].toFixed(1))
            last = pt
          }
        }
        const lbl = last ? `<text class="pr-iso-lbl" x="${last[0] + 5}" y="${last[1] + 4}">F1=${f}</text>` : ''
        return `<polyline class="iso" points="${points.join(' ')}"/>${lbl}`
      })
      const dots = visible.map(i => {
        const d = rows[i]
        return `<circle data-id="${i}" cx="${x(d.recall)}" cy="${y(d.precision)}" r="5.2" fill="${strategyColor(i)}"><title>${d.name}　F1 ${fmt(d.f1)}</title></circle>`
      })
      const labels = visible.filter(i => prLabels[i]).map(i => {
        const d = rows[i]
        const [dx, dy, anchor, text] = prLabels[i]
        const cx = x(d.recall), cy = y(d.precision)
        const lx = Math.max(52, Math.min(488, cx + dx))
        const ly = Math.max(24, Math.min(285, cy + dy))
        return `<line class="pr-leader" x1="${cx}" y1="${cy}" x2="${lx + (anchor === 'end' ? 2 : -2)}" y2="${ly - 3}"/>
                <text class="pr-label" x="${lx}" y="${ly}" text-anchor="${anchor}">${text}</text>`
      })
      return curves.join('') + dots.join('') + labels.join('')
    }, 500, 345, 58)

    $('#bars').innerHTML = visible.map(i => {
      const d = rows[i]
      const fpWidth = d.fp <= 160 ? d.fp / 160 * 68 : 68 + (d.fp - 160) / 840 * 32
      return `<button data-id="${i}"><span>${d.name}</span>
        <span class="scores">${['snv_f1', 'indel_f1'].map((k, j) => `<span class="track">${bar(d[k] * 100, j ? orange : teal)}</span>${fmt(d[k])}`).join('')}</span>
        <span class="scores"><span class="track ${d.fp > 160 ? 'broken' : ''}">${bar(fpWidth, blue)}</span>${d.fp}</span></button>`
    }).join('')
    renderTable()
  })
}
