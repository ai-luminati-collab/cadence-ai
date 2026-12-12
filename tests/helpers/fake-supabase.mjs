// In-memory Supabase-compatible client shared by v1 tests (moved from v1-phase1-core-loop.test.mjs).
/** Minimal in-memory Supabase-compatible client for testing posts, post_jobs, owner_questions, brand_documents, scheduled_posts, brand_connections. */
export function makeFakeSupabase(initial = {}) {
  const tables = {
    posts: [...(initial.posts || [])],
    post_jobs: [...(initial.post_jobs || [])],
    owner_questions: [...(initial.owner_questions || [])],
    brand_documents: [...(initial.brand_documents || [])],
    scheduled_posts: [...(initial.scheduled_posts || [])],
    brand_connections: [...(initial.brand_connections || [])],
    brand_plans: [...(initial.brand_plans || [])],
  }
  const writeCounts = { brand_documents: 0, posts: 0 }

  function from(tableName) {
    const state = {
      op: 'select',
      filters: [],
      inFilters: [],
      notFilters: [],
      lteFilters: [],
      gteFilters: [],
      neqFilters: [],
      payload: null,
      orderCols: [],
      limitN: null,
      singleMode: null,
    }

    const matchRows = (rows) =>
      rows.filter((r) => {
        for (const [k, v] of state.filters) {
          if (v === null ? r[k] !== null && r[k] !== undefined : r[k] !== v) return false
        }
        for (const [k, vals] of state.inFilters) {
          if (!vals.includes(r[k])) return false
        }
        for (const [k, op, val] of state.notFilters) {
          if (op === 'is' && val === null && (r[k] === null || r[k] === undefined)) return false
        }
        for (const [k, val] of state.lteFilters) {
          if (r[k] == null || String(r[k]) > String(val)) return false
        }
        for (const [k, val] of state.gteFilters) {
          if (r[k] == null || String(r[k]) < String(val)) return false
        }
        for (const [k, val] of state.neqFilters) {
          if (r[k] === val) return false
        }
        return true
      })

    const exec = async () => {
      const list = tables[tableName]
      if (!list) return { data: null, error: { code: '42P01', message: `Missing table ${tableName}` } }

      if (state.op === 'insert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload]
        const inserted = []
        for (const item of items) {
          if (tableName === 'post_jobs') {
            const dup = list.find(
              (r) =>
                r.post_id === item.post_id &&
                r.kind === item.kind &&
                r.input_hash === item.input_hash &&
                (r.status === 'queued' || r.status === 'running'),
            )
            if (dup) return { data: null, error: { code: '23505', message: 'duplicate active job' } }
          }
          if (tableName === 'posts') {
            const dup = list.find((r) => r.id === item.id)
            if (dup) return { data: null, error: { code: '23505', message: 'duplicate post id' } }
            writeCounts.posts++
          }
          const row = {
            id: item.id || `${tableName}_${crypto.randomUUID().slice(0, 8)}`,
            ...item,
          }
          list.push(row)
          inserted.push(row)
        }
        return { data: state.singleMode ? inserted[0] : inserted, error: null }
      }

      if (state.op === 'upsert') {
        const items = Array.isArray(state.payload) ? state.payload : [state.payload]
        for (const item of items) {
          const idx = list.findIndex((r) => r.id === item.id)
          if (idx === -1) {
            list.push({ version: 1, ...item })
            if (tableName === 'posts') writeCounts.posts++
          }
        }
        return { data: items, error: null }
      }

      if (state.op === 'update') {
        const matched = matchRows(list)
        if (tableName === 'brand_documents' && matched.length) writeCounts.brand_documents++
        if (tableName === 'posts' && matched.length) writeCounts.posts++
        for (const row of matched) {
          Object.assign(row, state.payload)
        }
        const out = state.singleMode === 'single' ? matched[0] || null : state.singleMode === 'maybeSingle' ? matched[0] || null : matched
        return { data: out, error: null }
      }

      if (state.op === 'delete') {
        const matched = new Set(matchRows(list))
        tables[tableName] = list.filter((r) => !matched.has(r))
        return { data: Array.from(matched), error: null }
      }

      let out = matchRows(list).map((r) => ({ ...r }))
      for (const { col, ascending } of state.orderCols) {
        out.sort((a, b) => {
          const av = a[col] ?? ''
          const bv = b[col] ?? ''
          return ascending ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av))
        })
      }
      if (state.limitN != null) out = out.slice(0, state.limitN)
      if (state.singleMode) return { data: out[0] || null, error: null }
      return { data: out, error: null }
    }

    const builder = {
      select() { return builder },
      insert(payload) { state.op = 'insert'; state.payload = payload; return builder },
      upsert(payload) { state.op = 'upsert'; state.payload = payload; return builder },
      update(payload) { state.op = 'update'; state.payload = payload; return builder },
      delete() { state.op = 'delete'; return builder },
      eq(k, v) { state.filters.push([k, v]); return builder },
      is(k, v) { state.filters.push([k, v]); return builder },
      in(k, vals) { state.inFilters.push([k, vals]); return builder },
      not(k, op, v) { state.notFilters.push([k, op, v]); return builder },
      lte(k, v) { state.lteFilters.push([k, v]); return builder },
      gte(k, v) { state.gteFilters.push([k, v]); return builder },
      neq(k, v) { state.neqFilters.push([k, v]); return builder },
      order(col, opts = {}) { state.orderCols.push({ col, ascending: opts.ascending !== false }); return builder },
      limit(n) { state.limitN = n; return builder },
      single() { state.singleMode = 'single'; return exec() },
      maybeSingle() { state.singleMode = 'maybeSingle'; return exec() },
      then(resolve, reject) { return exec().then(resolve, reject) },
    }
    return builder
  }

  return { from, tables, writeCounts }
}
