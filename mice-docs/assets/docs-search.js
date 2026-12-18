// DevDocs-style instant docs search: index across page titles, headings, and full page text.
(function () {
  let searchIndex = []
  const roots = Array.from(document.querySelectorAll('.side-search'))

  function escapeHtml(value) {
    return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  }

  function search(query) {
    const normalized = query.trim().toLowerCase()
    if (normalized === '') return []
    const tokens = normalized.split(/\s+/).filter(Boolean)
    const scored = []
    for (const entry of searchIndex) {
      const name = String(entry.name || '').toLowerCase()
      const pageTitle = String(entry.pageTitle || '').toLowerCase()
      const text = String(entry.text || '').toLowerCase()
      const haystack = `${name} ${pageTitle} ${text}`
      if (!tokens.every(token => haystack.includes(token))) continue
      const isHeading = String(entry.href || '').includes('#')
      if (isHeading && !tokens.some(token => name.includes(token) || pageTitle.includes(token))) continue
      let score = 0
      if (name === normalized) score += 180
      else if (name.startsWith(normalized)) score += 130
      else if (name.includes(normalized)) score += 90
      else if (tokens.every(token => name.includes(token))) score += 72
      if (pageTitle === normalized) score += 60
      else if (pageTitle.startsWith(normalized)) score += 36
      else if (pageTitle.includes(normalized)) score += 20
      else if (tokens.every(token => pageTitle.includes(token))) score += 16
      if (haystack.includes(normalized)) score += 18
      for (const token of tokens) {
        if (name.startsWith(token)) score += 22
        else if (name.includes(token)) score += 14
        if (pageTitle.startsWith(token)) score += 8
        else if (pageTitle.includes(token)) score += 4
        if (text.includes(token)) score += 1
      }
      scored.push({ entry, score })
    }
    scored.sort((left, right) => right.score - left.score || left.entry.name.localeCompare(right.entry.name))
    return scored.slice(0, 16).map(item => item.entry)
  }

  function bind(root) {
    const input = root.querySelector('.side-search-input')
    const panel = root.querySelector('.search-results')
    const clear = root.querySelector('.side-search-clear')
    if (!input || !panel) return
    let items = []
    let active = -1

    function updateActive() {
      const links = Array.from(panel.querySelectorAll('.search-hit'))
      links.forEach((link, index) => link.classList.toggle('active', index === active))
      const selected = links[active]
      if (selected && typeof selected.scrollIntoView === 'function') selected.scrollIntoView({ block: 'nearest' })
    }

    function render() {
      const query = input.value
      if (clear) clear.hidden = query === ''
      if (query.trim() === '') {
        panel.hidden = true
        panel.innerHTML = ''
        items = []
        active = -1
        return
      }
      items = search(query)
      active = items.length > 0 ? 0 : -1
      if (items.length === 0) {
        panel.innerHTML = '<div class="search-empty">No results.</div>'
      } else {
        panel.innerHTML = items.map((entry, index) =>
          `<a class="search-hit${index === 0 ? ' active' : ''}" href="${escapeHtml(entry.href)}"><span class="search-hit-title">${escapeHtml(entry.name)}</span><span class="search-hit-meta">${escapeHtml(entry.type)} · ${escapeHtml(entry.pageTitle)}</span></a>`,
        ).join('')
      }
      panel.hidden = false
      updateActive()
    }

    input.addEventListener('input', render)
    input.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        if (items.length === 0) return
        event.preventDefault()
        active = (active + 1) % items.length
        updateActive()
      } else if (event.key === 'ArrowUp') {
        if (items.length === 0) return
        event.preventDefault()
        active = (active - 1 + items.length) % items.length
        updateActive()
      } else if (event.key === 'Enter') {
        const target = items[active] || items[0]
        if (target) {
          event.preventDefault()
          window.location.href = target.href
        }
      } else if (event.key === 'Escape') {
        input.value = ''
        panel.hidden = true
        input.blur()
      }
    })
    if (clear) clear.addEventListener('click', function () {
      input.value = ''
      render()
      input.focus()
    })
    document.addEventListener('click', function (event) {
      if (!root.contains(event.target)) panel.hidden = true
    })
    input.addEventListener('focus', function () { if (input.value.trim() !== '') render() })
  }

  roots.forEach(bind)

  document.addEventListener('keydown', function (event) {
    const target = event.target
    const tag = target && target.tagName ? target.tagName.toLowerCase() : ''
    if (event.key === '/' && !['input', 'textarea', 'select'].includes(tag) && !(target && target.isContentEditable)) {
      const input = document.querySelector('.sidebar .side-search-input') || document.querySelector('.side-search-input')
      if (input) {
        event.preventDefault()
        input.focus()
      }
    }
  })

  fetch('/search-index.json').then(function (response) { return response.ok ? response.json() : [] }).then(function (data) {
    searchIndex = Array.isArray(data) ? data : []
    roots.forEach(root => {
      const input = root.querySelector('.side-search-input')
      if (input && input.value.trim() !== '') input.dispatchEvent(new Event('input'))
    })
  }).catch(function () { searchIndex = [] })
})()
