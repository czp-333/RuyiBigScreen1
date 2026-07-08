import type { DashboardData } from '@/types/dashboard'
import { parseRealData } from './realDataParser'

export async function dashboardMock(): Promise<DashboardData> {
  return parseRealData()
}
