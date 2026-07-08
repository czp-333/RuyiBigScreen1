import type { DashboardData } from '@/types/dashboard'

interface DiskRow {
  ts: number
  hostid: string
  type: string
  mod: string
  value: number
  tag: string
}

interface PrefRow {
  ts: number
  hostid: string
  type: string
  mod: string
  value: number
  tag: string
}

interface HostRow {
  hostid: string
  hostname: string
  owner: string
  model: string
  location1: string
  location2: string
}

interface ModRow {
  mod: string
  type: string
  desc: string
  unit: string
  tag: string
}

function parseTabLine(line: string): string[] {
  return line.split('\t')
}

function parseDiskData(raw: string): DiskRow[] {
  const lines = raw.split('\n')
  const result: DiskRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const parts = parseTabLine(line)
    result.push({
      ts: Number(parts[0]),
      hostid: parts[1],
      type: parts[2],
      mod: parts[3],
      value: Number(parts[4]),
      tag: parts[5]
    })
  }
  return result
}

function parsePrefData(raw: string): PrefRow[] {
  const lines = raw.split('\n')
  const result: PrefRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const parts = parseTabLine(line)
    result.push({
      ts: Number(parts[0]),
      hostid: parts[1],
      type: parts[2],
      mod: parts[3],
      value: Number(parts[4]),
      tag: parts[5]
    })
  }
  return result
}

function parseHostData(raw: string): HostRow[] {
  const lines = raw.split('\n')
  const result: HostRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const parts = parseTabLine(line)
    result.push({
      hostid: parts[0],
      hostname: parts[1],
      owner: parts[2],
      model: parts[3],
      location1: parts[4],
      location2: parts[5]
    })
  }
  return result
}

function parseModData(raw: string): ModRow[] {
  const lines = raw.split('\n')
  const result: ModRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    const parts = parseTabLine(line)
    result.push({
      mod: parts[0],
      type: parts[1],
      desc: parts[2],
      unit: parts[3],
      tag: parts[4]
    })
  }
  return result
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const h = d.getUTCHours().toString().padStart(2, '0')
  const m = d.getUTCMinutes().toString().padStart(2, '0')
  const s = d.getUTCSeconds().toString().padStart(2, '0')
  return `${h}:${m}:${s}`
}

function formatHour(ts: number): string {
  const d = new Date(ts)
  const h = d.getUTCHours().toString().padStart(2, '0')
  return `${h}:00`
}

async function fetchText(path: string): Promise<string> {
  const res = await fetch(path)
  if (!res.ok) {
    throw new Error(`Failed to fetch ${path}: ${res.statusText}`)
  }
  return res.text()
}

export async function parseRealData(): Promise<DashboardData> {
  const [diskRaw, prefRaw, hostRaw, modRaw] = await Promise.all([
    fetchText('/data/disk_tsar.dat'),
    fetchText('/data/pref_tsar.dat'),
    fetchText('/data/host_detail.dat'),
    fetchText('/data/mod_detail.dat')
  ])

  const diskRows = parseDiskData(diskRaw)
  const prefRows = parsePrefData(prefRaw)
  const hostRows = parseHostData(hostRaw)
  const modRows = parseModData(modRaw)

  const visits = diskRows.length
  const orders = prefRows.length
  const activeUsers = hostRows.length

  const cpuUsageValues = prefRows.filter(r => r.mod === 'cpu_usage').map(r => r.value)
  const cpuUsageAvg = cpuUsageValues.length > 0
    ? cpuUsageValues.reduce((sum, v) => sum + v, 0) / cpuUsageValues.length
    : 0
  const healthScore = Math.round(100 - cpuUsageAvg)

  const trendMap = new Map<number, { sum: number; count: number }>()
  for (const row of prefRows) {
    if (row.mod !== 'cpu_usage') continue
    const hourTs = Math.floor(row.ts / 3600000) * 3600000
    const existing = trendMap.get(hourTs)
    if (existing) {
      existing.sum += row.value
      existing.count += 1
    } else {
      trendMap.set(hourTs, { sum: row.value, count: 1 })
    }
  }
  const trend = Array.from(trendMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([ts, data]) => ({
      time: formatHour(ts),
      value: Math.round(data.sum / data.count * 100) / 100
    }))

  const typeCountMap = new Map<string, number>()
  for (const row of modRows) {
    typeCountMap.set(row.type, (typeCountMap.get(row.type) || 0) + 1)
  }
  const totalMods = modRows.length
  const categories = Array.from(typeCountMap.entries()).map(([name, value]) => ({
    name,
    value: Math.round(value / totalMods * 10000) / 100
  }))

  const regionCountMap = new Map<string, number>()
  for (const row of hostRows) {
    regionCountMap.set(row.location1, (regionCountMap.get(row.location1) || 0) + 1)
  }
  const ranking = Array.from(regionCountMap.entries())
    .map(([city, value]) => ({ city, value }))
    .sort((a, b) => b.value - a.value)

  const radarMods = ['cpu_idle', 'cpu_sys', 'cpu_usage', 'cpu_user', 'cpu_wait']
  const radarMap = new Map<string, { sum: number; count: number }>()
  for (const row of prefRows) {
    if (!radarMods.includes(row.mod)) continue
    const existing = radarMap.get(row.mod)
    if (existing) {
      existing.sum += row.value
      existing.count += 1
    } else {
      radarMap.set(row.mod, { sum: row.value, count: 1 })
    }
  }
  const radar = radarMods.map(mod => {
    const data = radarMap.get(mod)
    const avg = data ? data.sum / data.count : 0
    return {
      ability: mod,
      value: Math.round(avg * 100) / 100
    }
  })

  const alerts: { id: string; time: string; content: string; type: 'info' | 'warning' | 'error' }[] = []
  const alertThresholds: Record<string, { warning: number; error: number }> = {
    cpu_usage: { warning: 80, error: 90 },
    sda_util: { warning: 80, error: 90 },
    sdb_util: { warning: 80, error: 90 },
    sdc_util: { warning: 80, error: 90 },
    sdd_util: { warning: 80, error: 90 },
    sde_util: { warning: 80, error: 90 },
    sda_await: { warning: 30, error: 50 },
    sdb_await: { warning: 30, error: 50 },
    sdc_await: { warning: 30, error: 50 },
    sdd_await: { warning: 30, error: 50 },
    sde_await: { warning: 30, error: 50 },
  }

  const alertRows: { row: DiskRow | PrefRow; severity: 'warning' | 'error' }[] = []
  for (const row of diskRows) {
    const threshold = alertThresholds[row.mod]
    if (!threshold) continue
    if (row.value > threshold.error) {
      alertRows.push({ row, severity: 'error' })
    } else if (row.value > threshold.warning) {
      alertRows.push({ row, severity: 'warning' })
    }
  }
  for (const row of prefRows) {
    const threshold = alertThresholds[row.mod]
    if (!threshold) continue
    if (row.value > threshold.error) {
      alertRows.push({ row, severity: 'error' })
    } else if (row.value > threshold.warning) {
      alertRows.push({ row, severity: 'warning' })
    }
  }

  alertRows.sort((a, b) => b.row.ts - a.row.ts)

  const seenHosts = new Set<string>()
  for (const alert of alertRows) {
    if (alerts.length >= 10) break
    const key = `${alert.row.hostid}-${alert.row.mod}-${alert.severity}`
    if (seenHosts.has(key)) continue
    seenHosts.add(key)
    alerts.push({
      id: `${alert.row.ts}-${alert.row.hostid}-${alert.row.mod}`,
      time: formatTime(alert.row.ts),
      content: `${alert.row.hostid} ${alert.row.mod} 异常: ${alert.row.value.toFixed(2)}`,
      type: alert.severity
    })
  }

  if (alerts.length < 5) {
    const topCpu = [...prefRows]
      .filter(r => r.mod === 'cpu_usage')
      .sort((a, b) => b.value - a.value)
      .slice(0, 5)
    for (const row of topCpu) {
      if (alerts.length >= 10) break
      alerts.push({
        id: `${row.ts}-${row.hostid}-${row.mod}`,
        time: formatTime(row.ts),
        content: `${row.hostid} cpu_usage 峰值: ${row.value.toFixed(2)}%`,
        type: row.value > 80 ? 'warning' : 'info'
      })
    }
  }

  return {
    summary: {
      visits,
      orders,
      activeUsers,
      healthScore
    },
    trend,
    categories,
    ranking,
    radar,
    activities: alerts
  }
}
